"""Stream Kaikki Chinese data and write a compact mnemo sense index."""

import argparse
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

SOURCE_URL = "https://kaikki.org/dictionary/Chinese/kaikki.org-dictionary-Chinese.jsonl"
ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "data" / "wiktionary-chinese.json"
DEFAULT_CEDICT = ROOT / "frontend" / "public" / "cedict.json"


def pinyin_from_record(record: dict[str, object]) -> str:
    sounds = record.get("sounds")
    if not isinstance(sounds, list):
        return ""
    candidates: list[tuple[int, str]] = []
    for sound in sounds:
        if not isinstance(sound, dict):
            continue
        tags = sound.get("tags")
        pronunciation = sound.get("zh_pron")
        if not isinstance(tags, list) or not isinstance(pronunciation, str):
            continue
        if "Mandarin" not in tags or "Pinyin" not in tags:
            continue
        score = 2 if "Standard-Chinese" in tags else 1
        candidates.append((score, pronunciation.strip()))
    return max(candidates, default=(0, ""), key=lambda item: item[0])[1]


def simplified_form(record: dict[str, object], word: str) -> str:
    forms = record.get("forms")
    if not isinstance(forms, list):
        return word
    for form in forms:
        if not isinstance(form, dict):
            continue
        tags = form.get("tags")
        value = form.get("form")
        if isinstance(tags, list) and "simplified" in tags and isinstance(value, str):
            return value
    return word


def normalized_gloss(gloss: str) -> str:
    text = re.sub(r"\([^)]*\)", " ", gloss.lower())
    text = re.sub(r"[^a-z0-9' -]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--cedict", type=Path, default=DEFAULT_CEDICT)
    parser.add_argument("--all-chinese", action="store_true", help="Keep words that are absent from CC-CEDICT.")
    args = parser.parse_args()

    allowed_words: set[str] | None = None
    if not args.all_chinese:
        with args.cedict.open(encoding="utf-8") as file:
            cedict = json.load(file)
        allowed_words = {entry[key] for entry in cedict for key in ("t", "s") if entry.get(key)}

    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp_output = args.output.with_suffix(args.output.suffix + ".tmp")
    kept: dict[tuple[str, str, str, str], dict[str, object]] = {}
    request = Request(SOURCE_URL, headers={"User-Agent": "mnemo/1.0"})
    print(f"Streaming {SOURCE_URL}")
    with urlopen(request, timeout=300) as response:
        for line_number, raw_line in enumerate(response, start=1):
            try:
                record = json.loads(raw_line)
            except (json.JSONDecodeError, UnicodeDecodeError):
                continue
            word = record.get("word")
            pos = record.get("pos")
            if not isinstance(word, str) or not word.strip() or not isinstance(pos, str) or pos == "soft-redirect":
                continue
            if allowed_words is not None and word not in allowed_words:
                continue
            pinyin = pinyin_from_record(record)
            simplified = simplified_form(record, word)
            senses = record.get("senses")
            if not isinstance(senses, list):
                continue
            for sense in senses:
                if not isinstance(sense, dict) or not isinstance(sense.get("glosses"), list):
                    continue
                glosses = [item.strip() for item in sense["glosses"] if isinstance(item, str) and item.strip()]
                if not glosses:
                    continue
                definition = glosses[0]
                key = (word, simplified, pos, normalized_gloss(definition))
                entry = {
                    "t": word,
                    "s": simplified,
                    "p": pinyin,
                    "d": [definition],
                    "pos": pos,
                    "senseId": sense.get("id") if isinstance(sense.get("id"), str) else "",
                    "source": "Wiktionary (Kaikki)",
                    "definitionLanguage": "en",
                }
                if key not in kept:
                    kept[key] = entry
            if line_number % 100_000 == 0:
                print(f"Processed {line_number:,} records; kept {len(kept):,} senses")

    with temp_output.open("w", encoding="utf-8") as file:
        json.dump(list(kept.values()), file, ensure_ascii=False, separators=(",", ":"))
    temp_output.replace(args.output)
    size_mb = args.output.stat().st_size / 1024 / 1024
    print(f"Wrote {len(kept):,} Wiktionary senses to {args.output} ({size_mb:.1f} MB)")
    print("Attribution: English Wiktionary contributors, via Kaikki/Wiktextract, CC BY-SA 3.0.")


if __name__ == "__main__":
    main()
