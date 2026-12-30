"""Backfill missing target definitions and part-of-speech labels on glyph-zh notes."""

from __future__ import annotations

import argparse
import json
import re
from typing import Any

from migrate_chinese_sentence_to_glyph import MigrationError, clean_field, invoke, service_request

MODEL_NAME = "glyph-zh"


def field_values(note: dict[str, Any]) -> dict[str, str]:
    return {name: str(field.get("value", "")) for name, field in note.get("fields", {}).items()}


def is_missing(value: str) -> bool:
    return not value.strip() or value.strip() in {"N/A", "-"}


def normalize_chinese_spacing(value: str) -> str:
    return re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])", "", clean_field(value))


def generate_target_definition(word: str, source_definition: str) -> str:
    result = service_request({
        "word": word,
        "task": "definitions",
        "definition": source_definition[:500],
        "language": "zh",
    })
    definitions = [clean_field(value) for value in result.get("definitions", [])]
    definition = next((normalize_chinese_spacing(value) for value in definitions if value), "")
    if not definition:
        raise MigrationError(f"No target-language definition was generated for {word!r}.")
    return definition


def generate_part_of_speech(word: str, definition: str) -> str:
    result = service_request({
        "word": word,
        "task": "part_of_speech",
        "definition": definition[:500],
        "language": "zh",
    })
    position = clean_field(result.get("partOfSpeech", ""))
    if is_missing(position):
        raise MigrationError(f"No part-of-speech label was generated for {word!r}.")
    return position


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write generated values to Anki.")
    args = parser.parse_args()

    note_ids = invoke("findNotes", query=f'note:"{MODEL_NAME}" -tag:mnemo-migrated-chinese-sentence') or []
    notes = invoke("notesInfo", notes=note_ids) if note_ids else []
    updates: list[dict[str, Any]] = []
    failures: list[dict[str, Any]] = []

    for note in notes:
        fields = field_values(note)
        word = clean_field(fields.get("vocab", ""))
        values: dict[str, str] = {}
        try:
            source_definition = clean_field(fields.get("source_language_definition", ""))
            target_definition = normalize_chinese_spacing(fields.get("target_language_definition", ""))
            if target_definition != fields.get("target_language_definition", ""):
                values["target_language_definition"] = target_definition
            if is_missing(target_definition):
                target_definition = generate_target_definition(word, source_definition or word)
                values["target_language_definition"] = target_definition
            if is_missing(fields.get("part_of_speech", "")):
                values["part_of_speech"] = generate_part_of_speech(word, target_definition or source_definition or word)
            if values:
                updates.append({"noteId": note["noteId"], "word": word, "fields": values})
                if args.apply:
                    invoke("updateNoteFields", note={"id": note["noteId"], "fields": values})
                    stored = field_values(invoke("notesInfo", notes=[note["noteId"]])[0])
                    if any(stored.get(name) != value for name, value in values.items()):
                        raise MigrationError(f"Verification failed for note {note['noteId']}.")
        except Exception as error:
            failures.append({"noteId": note.get("noteId"), "word": word, "error": str(error)})

    print(json.dumps({
        "mode": "apply" if args.apply else "dry-run",
        "newNotes": len(notes),
        "updates": len(updates),
        "failed": len(failures),
        "notes": updates,
        "failures": failures,
    }, ensure_ascii=False, indent=2))
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
