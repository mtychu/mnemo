"""Rotate Glyph example sentences for notes reviewed since the last run.

Each rotation moves example 2 into the displayed slot, example 3 into slot 2,
and the old first example to the end; translations move with their sentences.
The first run only records review counts, so nothing is rotated until a later
run sees new reviews. Run with Anki open and AnkiConnect enabled.
"""

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
DEFAULT_MODELS = ["Glyph", "glyph-zh", "glyph-ja"]
DEFAULT_STATE = Path(__file__).resolve().parent.parent / "data" / "example_rotation_state.json"

EXAMPLE_FIELDS = [
    ("example_sentence", "example_sentence_translation"),
    ("example_sentence_2", "example_sentence_translation_2"),
    ("example_sentence_3", "example_sentence_translation_3"),
]
AUDIO_FIELD = "example_audio"
REQUIRED_FIELDS = [name for pair in EXAMPLE_FIELDS for name in pair] + [AUDIO_FIELD]
SOUND_TAG = re.compile(r"\[sound:[^\]]+\]")


def invoke(action: str, _timeout: int = 10, **params: Any) -> Any:
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode()
    request = Request(
        ANKI_URL,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=_timeout) as response:
        result = json.load(response)
    if result.get("error"):
        raise RuntimeError(f"AnkiConnect error for {action}: {result['error']}")
    return result["result"]


def load_state(path: Path) -> dict[str, int]:
    return json.loads(path.read_text()) if path.exists() else {}


def save_state(path: Path, state: dict[str, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(state, indent=2, sort_keys=True))
    temp.replace(path)


def rotated_fields(fields: dict[str, str]) -> tuple[dict[str, str], bool]:
    """Return changed fields and whether audio was left alone despite existing."""
    slots = [i for i, (sentence, _) in enumerate(EXAMPLE_FIELDS) if fields[sentence].strip()]
    if len(slots) < 2:
        return {}, False

    pairs = [(fields[EXAMPLE_FIELDS[i][0]], fields[EXAMPLE_FIELDS[i][1]]) for i in slots]
    pairs = pairs[1:] + pairs[:1]

    updates: dict[str, str] = {}
    for slot, (sentence, translation) in zip(slots, pairs):
        updates[EXAMPLE_FIELDS[slot][0]] = sentence
        updates[EXAMPLE_FIELDS[slot][1]] = translation

    # Audio rotates only when there is exactly one sound per example.
    sounds = SOUND_TAG.findall(fields[AUDIO_FIELD])
    if len(sounds) == len(slots):
        updates[AUDIO_FIELD] = "".join(sounds[1:] + sounds[:1])
    return updates, bool(sounds) and len(sounds) != len(slots)


def process_model(model: str, deck: str | None, state: dict[str, int], dry_run: bool) -> int:
    if model not in invoke("modelNames"):
        print(f"{model}: not found; skipping")
        return 0

    missing = [name for name in REQUIRED_FIELDS if name not in invoke("modelFieldNames", modelName=model)]
    if missing:
        print(f"{model}: missing fields {', '.join(missing)}; skipping")
        return 0

    query = f'note:"{model}"' + (f' deck:"{deck}"' if deck else "")
    card_ids = invoke("findCards", query=query)
    if not card_ids:
        print(f"{model}: no cards")
        return 0

    # A note's cards share its fields, so any review of any card counts.
    reps_by_note: dict[int, int] = defaultdict(int)
    for card in invoke("cardsInfo", cards=card_ids):
        reps_by_note[card["note"]] += card["reps"]

    rotated = baselined = audio_skipped = 0
    for note in invoke("notesInfo", notes=list(reps_by_note)):
        note_id = note["noteId"]
        reps = reps_by_note[note_id]
        previous = state.get(str(note_id))

        if previous is None:
            baselined += 1
        elif reps > previous:
            fields = {name: value["value"] for name, value in note["fields"].items()}
            updates, audio_unmatched = rotated_fields(fields)
            audio_skipped += audio_unmatched
            if updates:
                if not dry_run:
                    invoke("updateNoteFields", note={"id": note_id, "fields": updates})
                rotated += 1

        if not dry_run:
            state[str(note_id)] = reps

    print(
        f"{model}: {len(reps_by_note)} notes, {rotated} rotated, "
        f"{baselined} baselined, {audio_skipped} with audio left unrotated"
    )
    return rotated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", nargs="+", default=DEFAULT_MODELS, help="Note types to process")
    parser.add_argument("--deck", help="Limit to one deck")
    parser.add_argument("--state", type=Path, default=DEFAULT_STATE, help="Review-count state file")
    parser.add_argument("--sync", action="store_true", help="Sync with AnkiWeb before and after")
    parser.add_argument("--dry-run", action="store_true", help="Report changes without writing")
    args = parser.parse_args()

    state = load_state(args.state)

    # Sync first so reviews done on other devices are counted.
    if args.sync:
        invoke("sync", _timeout=180)

    total_rotated = 0
    try:
        for model in args.models:
            total_rotated += process_model(model, args.deck, state, args.dry_run)
    finally:
        if not args.dry_run:
            save_state(args.state, state)

    if args.sync and total_rotated:
        invoke("sync", _timeout=180)


if __name__ == "__main__":
    main()
