"""Regenerate migrated glyph-zh Example 1 cards at intermediate difficulty."""

from __future__ import annotations

import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from migrate_chinese_sentence_to_glyph import (
    MigrationError,
    clean_field,
    cloze_fields,
    invoke,
    schedule_snapshot,
    service_request,
    store_audio,
)

SOURCE_TAG = "mnemo-migrated-chinese-sentence"
COMPLETED_TAG = "mnemo-intermediate-example-1"
MODEL_NAME = "glyph-zh"


def field_values(note: dict[str, Any]) -> dict[str, str]:
    return {
        name: str(field.get("value", ""))
        for name, field in note.get("fields", {}).items()
    }


def generate_intermediate_example(word: str, definition: str, previous: list[str]) -> tuple[str, str]:
    required_text = re.sub(r"[\(（][^\)）]*[\)）]", "", word)
    required_characters = set(re.findall(r"[\u3400-\u9fff]", required_text))
    errors: list[str] = []
    for _ in range(3):
        result = service_request({
            "word": word,
            "task": "examples",
            "definition": definition[:500],
            "language": "zh",
            "exampleCount": 1,
            "includeTranslation": True,
            "difficulty": "intermediate",
            "avoidExamples": previous[-10:],
        })
        examples = result.get("examples", [])
        if len(examples) != 1:
            errors.append(f"received {len(examples)} examples")
            continue
        sentence = clean_field(examples[0].get("sentence", ""))
        translation = clean_field(examples[0].get("translation", ""))
        if not sentence or not translation:
            errors.append("sentence or translation was missing")
            continue
        if not required_characters or any(character not in sentence for character in required_characters):
            errors.append(f"omitted target characters: {sentence!r}")
            previous = [*previous, sentence]
            continue
        return sentence, translation
    raise MigrationError(f"Intermediate generation for {word!r} failed after 3 attempts: {'; '.join(errors)}.")


def process_note(note: dict[str, Any], cache_dir: Path) -> dict[str, Any]:
    note_id = int(note["noteId"])
    fields = field_values(note)
    word = clean_field(fields.get("vocab", ""))
    if not word:
        raise MigrationError(f"Note {note_id} has no vocabulary.")

    definitions = fields.get("target_language_definition", "") or fields.get("source_language_definition", "") or word
    previous = [
        clean_field(fields.get(name, ""))
        for name in ("example_sentence", "example_sentence_2", "example_sentence_3")
    ]
    sentence, translation = generate_intermediate_example(word, definitions, [value for value in previous if value and value != "N/A"])

    before_cards = invoke("cardsInfo", cards=note.get("cards", [])) if note.get("cards") else []
    expected_schedule = schedule_snapshot(before_cards)
    audio_report: list[dict[str, Any]] = []
    audio = store_audio("example", sentence, cache_dir, audio_report)
    before, inside, after = cloze_fields(word, sentence)
    values = {
        "example_sentence": sentence,
        "example_sentence_translation": translation,
        "example_audio": audio,
        "cloze_before": before,
        "cloze_inside": inside,
        "cloze_after": after,
    }
    invoke("updateNoteFields", note={"id": note_id, "fields": values})
    updated_note = invoke("notesInfo", notes=[note_id])[0]
    updated_fields = field_values(updated_note)
    if any(updated_fields.get(name) != value for name, value in values.items()):
        raise MigrationError(f"Field verification failed for note {note_id} ({word}).")

    after_cards = invoke("cardsInfo", cards=updated_note.get("cards", [])) if updated_note.get("cards") else []
    if schedule_snapshot(after_cards) != expected_schedule:
        raise MigrationError(f"Review schedule changed for note {note_id} ({word}).")

    invoke("addTags", notes=[note_id], tags=COMPLETED_TAG)
    return {
        "noteId": note_id,
        "word": word,
        "sentence": sentence,
        "translation": translation,
        "audio": audio,
        "audioReport": audio_report,
        "status": "applied",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, help="Process at most this many remaining notes.")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent regeneration workers. Defaults to 4.")
    parser.add_argument("--cache-dir", type=Path, default=Path.home() / ".cache" / "mnemo" / "intermediate-example-audio")
    parser.add_argument("--report", type=Path, default=Path("data/intermediate-example-regeneration-report.json"))
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    report_path = args.report if args.report.is_absolute() else root / args.report
    note_ids = invoke("findNotes", query=f'note:"{MODEL_NAME}" tag:{SOURCE_TAG} -tag:{COMPLETED_TAG}') or []
    if args.limit is not None:
        note_ids = note_ids[:max(0, args.limit)]
    notes = invoke("notesInfo", notes=note_ids) if note_ids else []

    report: dict[str, Any] = {
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "difficulty": "intermediate",
        "difficultyLabel": "intermediate",
        "selected": len(notes),
        "applied": 0,
        "failed": 0,
        "notes": [],
    }
    cache_dir = args.cache_dir.expanduser()
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as executor:
        futures = {executor.submit(process_note, note, cache_dir): note for note in notes}
        for future in as_completed(futures):
            note = futures[future]
            try:
                report["notes"].append(future.result())
                report["applied"] += 1
            except Exception as error:
                fields = field_values(note)
                report["failed"] += 1
                report["notes"].append({
                    "noteId": note.get("noteId"),
                    "word": clean_field(fields.get("vocab", "")),
                    "status": "failed",
                    "error": str(error),
                })
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({key: report[key] for key in ("difficulty", "selected", "applied", "failed")}, ensure_ascii=False))
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
