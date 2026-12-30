"""Migrate Chinese Sentence notes to glyph-zh while preserving review history.

This uses AnkiConnect's updateNoteModel action, which performs Anki's native
in-place note conversion. A dry run is the default. The apply mode prepares
examples and audio before converting each note, verifies the card IDs and
scheduling fields afterward, and records rollback data in a report.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import re
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
LOCAL_SERVICE_URL = "http://127.0.0.1:8766"
SOURCE_MODEL = "Chinese Sentence"
TARGET_MODEL = "glyph-zh"
SCHEDULE_FIELDS = ("cardId", "ord", "factor", "interval", "type", "queue", "due", "reps", "lapses", "left")
GLYPH_FIELDS = (
    "index",
    "vocab",
    "vocab_reading",
    "source_language_definition",
    "target_language_definition",
    "part_of_speech",
    "vocab_ruby",
    "example_sentence",
    "example_sentence_translation",
    "example_sentence_2",
    "example_sentence_translation_2",
    "example_sentence_3",
    "example_sentence_translation_3",
    "vocab_audio",
    "example_audio",
    "note_short",
    "note_full",
    "cloze_before",
    "cloze_inside",
    "cloze_after",
    "context",
    "vocab_simplified",
    "vocab_zhuyin",
    "nuance_target",
    "nuance_source_language",
    "nuance_target_language",
    "example_sentence_pinyin",
    "example_sentence_zhuyin",
    "example_sentence_pinyin_2",
    "example_sentence_zhuyin_2",
    "example_sentence_pinyin_3",
    "example_sentence_zhuyin_3",
    "example_sentence_4",
    "example_sentence_translation_4",
    "example_sentence_pinyin_4",
    "example_sentence_zhuyin_4",
    "example_audio_4",
    "example_sentence_5",
    "example_sentence_translation_5",
    "example_sentence_pinyin_5",
    "example_sentence_zhuyin_5",
    "example_audio_5",
    "example_sentence_6",
    "example_sentence_translation_6",
    "example_sentence_pinyin_6",
    "example_sentence_zhuyin_6",
    "example_audio_6",
    "example_audio_2",
    "example_audio_3",
)
POS_LABELS = {
    "adj": "形容詞",
    "adv": "副詞",
    "noun": "名詞",
    "verb": "動詞",
    "classifier": "量詞",
    "conj": "連接詞",
    "det": "限定詞",
    "intj": "感嘆詞",
    "name": "專有名詞",
    "num": "數詞",
    "particle": "助詞",
    "phrase": "詞組",
    "postp": "後置詞",
    "prep": "介系詞",
    "pron": "代名詞",
    "proverb": "諺語",
    "suffix": "後綴",
    "prefix": "前綴",
}
TAG_RE = re.compile(r"<[^>]+>")
SPACE_RE = re.compile(r"\s+")
SOUND_RE = re.compile(r"\[sound:[^\]]+\]")


class MigrationError(RuntimeError):
    """A migration operation failed before it could be considered complete."""


def request_json(url: str, payload: dict[str, Any], timeout: int = 30) -> Any:
    request = Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def invoke(action: str, *, timeout: int = 30, **params: Any) -> Any:
    result = request_json(ANKI_URL, {"action": action, "version": 6, "params": params}, timeout)
    if result.get("error"):
        raise MigrationError(f"AnkiConnect {action} failed: {result['error']}")
    return result.get("result")


def service_request(payload: dict[str, Any]) -> dict[str, Any]:
    last_error: Exception | None = None
    for attempt in range(3):
        request = Request(
            f"{LOCAL_SERVICE_URL}/api/enrich",
            data=json.dumps(payload, ensure_ascii=False).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(request, timeout=90) as response:
                return json.load(response)
        except HTTPError as error:
            detail = error.read().decode(errors="replace")
            last_error = MigrationError(f"Enrichment HTTP {error.code}: {detail}")
        except (URLError, OSError) as error:
            last_error = MigrationError(
                "Could not reach the local AI service. Start `python3 -m scripts.azure_tts_server`."
            )
        if attempt < 2:
            time.sleep(2 ** attempt)
    raise last_error or MigrationError("Enrichment failed without an error response.")


def speech(text: str) -> bytes:
    last_error: Exception | None = None
    for attempt in range(3):
        request = Request(
            f"{LOCAL_SERVICE_URL}/api/tts",
            data=json.dumps({"text": text}, ensure_ascii=False).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(request, timeout=60) as response:
                audio = response.read()
                content_type = response.headers.get_content_type()
            if content_type != "audio/mpeg" or not audio:
                raise MigrationError(f"Expected non-empty MP3 audio for {text!r}, received {content_type or 'no content type'}.")
            return audio
        except HTTPError as error:
            detail = error.read().decode(errors="replace")
            last_error = MigrationError(f"TTS HTTP {error.code}: {detail}")
        except (URLError, OSError) as error:
            last_error = MigrationError(
                "Could not reach the local speech service. Start `python3 -m scripts.azure_tts_server`."
            )
        if attempt < 2:
            time.sleep(2 ** attempt)
    raise last_error or MigrationError("TTS failed without an error response.")


def clean_field(value: str) -> str:
    value = html.unescape(str(value or ""))
    value = SOUND_RE.sub(" ", value)
    value = TAG_RE.sub("", value)
    return SPACE_RE.sub(" ", value).strip()


def sentence_length(value: str) -> int:
    return len(clean_field(value).replace(" ", ""))


def unique(values: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        cleaned = clean_field(value)
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    with path.open(encoding="utf-8") as file:
        return json.load(file)


class Dictionaries:
    def __init__(self, root: Path) -> None:
        cedict = load_json(root / "data" / "cedict.json", [])
        moe = load_json(root / "data" / "moe-dictionary.json", [])
        wiktionary = load_json(root / "data" / "wiktionary-chinese.json", [])
        frequency_rows = (root / "frontend" / "public" / "zh-hant-frequency.tsv").read_text(encoding="utf-8").splitlines()[1:]

        self.cedict: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for entry in cedict:
            if isinstance(entry, dict):
                self.cedict[str(entry.get("t", ""))].append(entry)
                self.cedict[str(entry.get("s", ""))].append(entry)

        self.moe: dict[str, list[str]] = defaultdict(list)
        for entry in moe:
            title = str(entry.get("title", "")) if isinstance(entry, dict) else ""
            if not title:
                continue
            for heteronym in entry.get("heteronyms", []):
                for definition in heteronym.get("definitions", []):
                    value = clean_field(definition.get("def", ""))
                    if value:
                        self.moe[title].append(value)

        self.wiktionary_pos: dict[str, set[str]] = defaultdict(set)
        for entry in wiktionary:
            if not isinstance(entry, dict) or not entry.get("pos"):
                continue
            label = POS_LABELS.get(str(entry["pos"]), str(entry["pos"]))
            self.wiktionary_pos[str(entry.get("t", ""))].add(label)
            self.wiktionary_pos[str(entry.get("s", ""))].add(label)

        self.frequency: dict[str, int] = {}
        for row in frequency_rows:
            rank, lemma, _ = row.split("\t", 2)
            self.frequency.setdefault(lemma, int(rank))

    def for_word(self, word: str) -> dict[str, Any]:
        entries = self.cedict.get(word, [])
        pinyin = next((clean_field(str(entry.get("p", ""))) for entry in entries if entry.get("p")), "")
        english = unique([definition for entry in entries for definition in entry.get("d", [])])
        chinese = unique(self.moe.get(word, []))
        positions = sorted(self.wiktionary_pos.get(word, []))
        return {
            "pinyin": pinyin,
            "simplified": next((clean_field(str(entry.get("s", ""))) for entry in entries if entry.get("s")), word),
            "english": english,
            "chinese": chinese,
            "positions": positions,
            "frequency": self.frequency.get(word),
        }


def ai_definition(word: str, definition: str, language: str) -> list[str]:
    result = service_request({
        "word": word,
        "task": "definitions",
        "definition": definition[:500],
        "language": language,
    })
    return unique(result.get("definitions", []))


def ai_pos(word: str, definition: str) -> str:
    result = service_request({
        "word": word,
        "task": "part_of_speech",
        "definition": definition[:500],
        "language": "zh",
    })
    return clean_field(result.get("partOfSpeech", ""))


def ai_translation(sentence: str) -> str:
    result = service_request({
        "word": sentence,
        "task": "translate_example",
        "sentence": sentence,
        "language": "en",
    })
    translation = clean_field(result.get("translation", ""))
    if not translation:
        raise MigrationError(f"Expected an English translation for retained example {sentence!r}.")
    return translation


def ai_examples(word: str, definition: str, count: int, avoid: list[str]) -> list[dict[str, str]]:
    result = service_request({
        "word": word,
        "task": "examples",
        "definition": definition[:500],
        "language": "zh",
        "exampleCount": count,
        "includeTranslation": True,
        "difficulty": "intermediate",
        "avoidExamples": avoid,
    })
    examples = []
    for item in result.get("examples", []):
        sentence = clean_field(item.get("sentence", ""))
        if sentence:
            examples.append({"sentence": sentence, "translation": clean_field(item.get("translation", ""))})
    if len(examples) != count:
        raise MigrationError(f"Expected {count} generated example(s) for {word!r}, received {len(examples)}.")
    return examples


def cloze_fields(word: str, sentence: str) -> tuple[str, str, str]:
    index = sentence.find(word)
    if index < 0:
        return "N/A", "N/A", "N/A"
    return sentence[:index] or "N/A", word, sentence[index + len(word):] or "N/A"


def media_filename(kind: str, text: str) -> str:
    digest = hashlib.sha256(f"{kind}:{text}".encode()).hexdigest()[:24]
    return f"mnemo-{kind}-{digest}.mp3"


def store_audio(kind: str, text: str, cache_dir: Path, report: list[dict[str, Any]]) -> str:
    filename = media_filename(kind, text)
    cache_file = cache_dir / filename
    if cache_file.exists():
        audio = cache_file.read_bytes()
    else:
        audio = speech(text)
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_file.write_bytes(audio)
    stored = invoke("storeMediaFile", filename=filename, data=base64.b64encode(audio).decode(), deleteExisting=True, timeout=60)
    report.append({"kind": kind, "text": text, "filename": str(stored), "bytes": len(audio)})
    return f"[sound:{stored}]"


def note_field_values(note: dict[str, Any]) -> dict[str, str]:
    return {name: value.get("value", "") for name, value in note.get("fields", {}).items()}


def schedule_snapshot(cards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{key: card.get(key) for key in SCHEDULE_FIELDS} for card in cards]


def assert_schedule_preserved(note_id: int, expected: list[dict[str, Any]]) -> list[dict[str, Any]]:
    converted = invoke("notesInfo", notes=[note_id])[0]
    cards = invoke("cardsInfo", cards=converted.get("cards", [])) if converted.get("cards") else []
    actual = schedule_snapshot(cards)
    if actual != expected:
        raise MigrationError(f"Review history changed for note {note_id}: expected {expected!r}, received {actual!r}.")
    return cards


def build_plan(note: dict[str, Any], dictionaries: Dictionaries, use_ai: bool, cache_dir: Path, audio_report: list[dict[str, Any]]) -> dict[str, Any]:
    source = note_field_values(note)
    word = clean_field(source.get("Word", ""))
    if not word:
        raise MigrationError(f"Source note {note['noteId']} has no vocabulary.")

    dictionary = dictionaries.for_word(word)
    old_chinese = unique([source.get("Definition - Chinese", "")])
    old_english = unique([source.get("Definition - English", "")])
    target_definitions = old_chinese or dictionary["chinese"]
    source_definitions = old_english or dictionary["english"]
    pinyin = clean_field(source.get("Pinyin", "")) or dictionary["pinyin"]
    positions = dictionary["positions"]

    ai_used: list[str] = []
    definition = next(iter(target_definitions), next(iter(source_definitions), word))
    if not source_definitions and use_ai:
        source_definitions = ai_definition(word, definition, "en")
        ai_used.append("source_definition")
    if not target_definitions and use_ai:
        target_definitions = ai_definition(word, "; ".join(source_definitions), "zh")
        ai_used.append("target_definition")
    if not positions and use_ai:
        positions = [ai_pos(word, "; ".join(target_definitions or source_definitions))]
        ai_used.append("part_of_speech")

    retained = clean_field(source.get("Example Sentence 1", ""))
    retain_as_second = bool(retained) and sentence_length(retained) < 20
    generated_count = 1 if retain_as_second else 2
    generated: list[dict[str, str]] = []
    retained_translation = ""
    warnings: list[str] = []
    if use_ai:
        generated = ai_examples(
            word,
            "; ".join(target_definitions or source_definitions),
            generated_count,
            [retained] if retain_as_second else [],
        )
        ai_used.append(f"{generated_count}_example(s)")
        if retain_as_second:
            try:
                retained_translation = ai_translation(retained)
                ai_used.append("retained_example_translation")
            except MigrationError as error:
                warnings.append(f"Retained example translation unavailable: {error}")

    examples = generated + ([{"sentence": retained, "translation": retained_translation}] if retain_as_second else [])
    first = examples[0] if examples else {"sentence": "N/A", "translation": "N/A"}
    second = examples[1] if len(examples) > 1 else {"sentence": "N/A", "translation": "N/A"}
    first_sentence = first["sentence"]
    before, inside, after = cloze_fields(word, first_sentence)

    vocab_audio = store_audio("word", word, cache_dir, audio_report) if use_ai else "N/A"
    example_audio = store_audio("example", first_sentence, cache_dir, audio_report) if use_ai and first_sentence != "N/A" else "N/A"

    fields = {
        "index": str(dictionary["frequency"]) if dictionary.get("frequency") is not None else "N/A",
        "vocab": word,
        "vocab_reading": pinyin or "N/A",
        "source_language_definition": "; ".join(source_definitions) or "N/A",
        "target_language_definition": "; ".join(target_definitions) or "N/A",
        "part_of_speech": positions[0] if positions else "N/A",
        "vocab_ruby": f"<ruby>{word}<rt>{pinyin}</rt></ruby>" if pinyin else word,
        "example_sentence": first_sentence,
        "example_sentence_translation": first.get("translation") or "N/A",
        "example_sentence_2": second["sentence"],
        "example_sentence_translation_2": second.get("translation") or "N/A",
        "example_sentence_3": "N/A",
        "example_sentence_translation_3": "N/A",
        "vocab_audio": vocab_audio,
        "example_audio": example_audio,
        "note_short": "N/A",
        "note_full": clean_field(source.get("Notes", "")) or "N/A",
        "cloze_before": before,
        "cloze_inside": inside,
        "cloze_after": after,
        "context": "N/A",
        "vocab_simplified": dictionary["simplified"] or word,
        "example_sentence_pinyin": "N/A",
        "example_sentence_zhuyin": "N/A",
        "example_sentence_pinyin_2": "N/A",
        "example_sentence_zhuyin_2": "N/A",
        "example_sentence_pinyin_3": "N/A",
        "example_sentence_zhuyin_3": "N/A",
        "example_sentence_4": "N/A",
        "example_sentence_translation_4": "N/A",
        "example_sentence_pinyin_4": "N/A",
        "example_sentence_zhuyin_4": "N/A",
        "example_audio_4": "N/A",
        "example_sentence_5": "N/A",
        "example_sentence_translation_5": "N/A",
        "example_sentence_pinyin_5": "N/A",
        "example_sentence_zhuyin_5": "N/A",
        "example_audio_5": "N/A",
        "example_sentence_6": "N/A",
        "example_sentence_translation_6": "N/A",
        "example_sentence_pinyin_6": "N/A",
        "example_sentence_zhuyin_6": "N/A",
        "example_audio_6": "N/A",
        "example_audio_2": "N/A",
        "example_audio_3": "N/A",
        "vocab_zhuyin": "N/A",
        "nuance_target": "N/A",
        "nuance_source_language": "EN",
        "nuance_target_language": "ZH",
    }
    if set(fields) != set(GLYPH_FIELDS):
        raise MigrationError(f"Target fields for {word!r} do not match glyph-zh exactly.")
    return {
        "word": word,
        "sourceSentence": retained,
        "sourceSentenceLength": sentence_length(retained),
        "retainAsExample2": retain_as_second,
        "generatedExamples": generated_count,
        "dictionary": {
            "pinyin": bool(pinyin),
            "sourceDefinitions": bool(source_definitions),
            "targetDefinitions": bool(target_definitions),
            "partOfSpeech": bool(positions),
            "frequency": dictionary.get("frequency") is not None,
        },
        "aiUsed": ai_used,
        "warnings": warnings,
        "fields": fields,
    }


def rollback_note(note: dict[str, Any]) -> None:
    invoke(
        "updateNoteModel",
        note={
            "id": note["noteId"],
            "modelName": SOURCE_MODEL,
            "fields": note_field_values(note),
            "tags": note.get("tags", []),
        },
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Apply the migration. Without this flag, only write a dry-run report.")
    parser.add_argument("--limit", type=int, help="Limit apply/dry-run to the first N source notes.")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent AI/TTS preparation workers during apply. Defaults to 4.")
    parser.add_argument("--report", type=Path, default=Path("data/chinese-sentence-to-glyph-report.json"), help="Output report path.")
    parser.add_argument("--cache-dir", type=Path, default=Path.home() / ".cache" / "mnemo" / "anki-migration-audio", help="Local MP3 cache directory.")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    report_path = args.report if args.report.is_absolute() else root / args.report
    cache_dir = args.cache_dir.expanduser()
    source_models = invoke("modelNames")
    if SOURCE_MODEL not in source_models or TARGET_MODEL not in source_models:
        raise MigrationError(f"Both {SOURCE_MODEL} and {TARGET_MODEL} must exist.")
    source_templates = list((invoke("modelTemplates", modelName=SOURCE_MODEL) or {}).keys())
    target_templates = list((invoke("modelTemplates", modelName=TARGET_MODEL) or {}).keys())
    if source_templates != target_templates or len(source_templates) != 1:
        raise MigrationError(f"Template mismatch: source={source_templates}, target={target_templates}. Expected one matching template named Card 1.")
    target_fields = invoke("modelFieldNames", modelName=TARGET_MODEL)
    if target_fields != list(GLYPH_FIELDS):
        raise MigrationError(f"glyph-zh fields changed. Expected {list(GLYPH_FIELDS)!r}, received {target_fields!r}.")

    note_ids = invoke("findNotes", query=f'note:"{SOURCE_MODEL}"') or []
    if args.limit is not None:
        note_ids = note_ids[:max(0, args.limit)]
    notes = invoke("notesInfo", notes=note_ids) if note_ids else []
    dictionaries = Dictionaries(root)
    report: dict[str, Any] = {
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "mode": "apply" if args.apply else "dry-run",
        "sourceModel": SOURCE_MODEL,
        "targetModel": TARGET_MODEL,
        "sourceNotes": len(notes),
        "applied": 0,
        "failed": 0,
        "dictionaryAvailability": {
            "cedictWords": sum(1 for entry in dictionaries.cedict if entry),
            "moeWords": len(dictionaries.moe),
            "wiktionaryWords": len(dictionaries.wiktionary_pos),
            "frequencyWords": len(dictionaries.frequency),
        },
        "summary": {"retainShortSentenceAsExample2": 0, "regenerateTwoExamples": 0, "needsAi": 0},
        "notes": [],
    }

    def prepare(note: dict[str, Any], use_ai: bool) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        audio_report: list[dict[str, Any]] = []
        return build_plan(note, dictionaries, use_ai, cache_dir, audio_report), audio_report

    def record(entry: dict[str, Any]) -> None:
        report["notes"].append(entry)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    def record_plan(note: dict[str, Any], plan: dict[str, Any], *, status: str) -> dict[str, Any]:
        entry = {"noteId": note["noteId"], "word": clean_field(note_field_values(note).get("Word", ""))}
        entry.update({key: value for key, value in plan.items() if key != "fields"})
        entry["status"] = status
        report["summary"]["retainShortSentenceAsExample2" if plan["retainAsExample2"] else "regenerateTwoExamples"] += 1
        if plan["aiUsed"] or not args.apply:
            report["summary"]["needsAi"] += 1
        return entry

    if args.apply:
        batch_size = max(1, args.workers) * 2
        for offset in range(0, len(notes), batch_size):
            batch = notes[offset:offset + batch_size]
            prepared: dict[int, tuple[dict[str, Any], list[dict[str, Any]]]] = {}
            preparation_errors: dict[int, str] = {}
            with ThreadPoolExecutor(max_workers=max(1, args.workers)) as executor:
                futures = {executor.submit(prepare, note, True): note for note in batch}
                for future in as_completed(futures):
                    note = futures[future]
                    try:
                        prepared[note["noteId"]] = future.result()
                    except Exception as error:
                        preparation_errors[note["noteId"]] = str(error)

            for note in batch:
                note_id = note["noteId"]
                if note_id in preparation_errors:
                    entry = {"noteId": note_id, "word": clean_field(note_field_values(note).get("Word", "")), "status": "failed", "error": preparation_errors[note_id]}
                    report["failed"] += 1
                    record(entry)
                    continue
                plan, audio_report = prepared[note_id]
                entry = record_plan(note, plan, status="migrating")
                try:
                    original_schedule = schedule_snapshot(invoke("cardsInfo", cards=note.get("cards", [])))
                    invoke(
                        "updateNoteModel",
                        note={
                            "id": note_id,
                            "modelName": TARGET_MODEL,
                            "fields": plan["fields"],
                            "tags": [*note.get("tags", []), "mnemo-migrated-chinese-sentence"],
                        },
                    )
                    try:
                        assert_schedule_preserved(note_id, original_schedule)
                    except Exception:
                        rollback_note(note)
                        raise
                    entry["schedule"] = original_schedule
                    entry["audio"] = audio_report
                    entry["status"] = "migrated"
                    report["applied"] += 1
                except Exception as error:
                    entry["status"] = "failed"
                    entry["error"] = str(error)
                    report["failed"] += 1
                record(entry)
    else:
        for note in notes:
            audio_report: list[dict[str, Any]] = []
            try:
                plan = build_plan(note, dictionaries, False, cache_dir, audio_report)
                missing = [name for name, available in plan["dictionary"].items() if not available and name != "frequency"]
                entry = record_plan(note, plan, status="planned")
                entry["missingDictionaryFields"] = missing
            except Exception as error:
                entry = {"noteId": note["noteId"], "word": clean_field(note_field_values(note).get("Word", "")), "status": "failed", "error": str(error)}
                report["failed"] += 1
            record(entry)

    print(json.dumps({
        "mode": report["mode"],
        "sourceNotes": report["sourceNotes"],
        "applied": report["applied"],
        "failed": report["failed"],
        "summary": report["summary"],
        "report": str(report_path),
    }, ensure_ascii=False))
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (MigrationError, HTTPError, URLError, OSError, ValueError, json.JSONDecodeError) as error:
        print(f"Migration aborted: {error}", file=sys.stderr)
        raise SystemExit(2) from error
