"""Ensure TEST glyph-zh notes have compressed vocab and first-example audio."""

import base64
import hashlib
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
TTS_URL = "http://127.0.0.1:8766/api/tts"
DECK = "TEST"
MODEL = "glyph-zh"
CACHE_DIR = Path.home() / ".cache" / "mnemo" / "anki-audio"
SOUND_REFERENCE = re.compile(r"\[sound:(.+?)\]")


def invoke(action: str, **params: object) -> object:
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode()
    request = Request(ANKI_URL, data=payload, headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=30) as response:
        result = json.load(response)
    if result.get("error"):
        raise RuntimeError(f"AnkiConnect error for {action}: {result['error']}")
    return result["result"]


def speech(text: str) -> bytes:
    payload = json.dumps({"text": text}, ensure_ascii=False).encode()
    request = Request(TTS_URL, data=payload, headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        audio = response.read()
        content_type = response.headers.get_content_type()
    if not audio:
        raise RuntimeError(f"Empty audio for {text}")
    if content_type != "audio/mpeg":
        raise RuntimeError(f"Expected MP3 audio, received {content_type}")
    return audio


def media_filename(kind: str, text: str) -> str:
    digest = hashlib.sha256(f"{kind}:{text}".encode()).hexdigest()[:24]
    return f"mnemo-{kind}-{digest}.mp3"


def has_resolved_mp3(value: str, media: set[str]) -> bool:
    match = SOUND_REFERENCE.fullmatch(value.strip())
    return bool(match and match.group(1).endswith(".mp3") and match.group(1) in media)


def ensure_media(kind: str, text: str, existing: set[str]) -> str:
    filename = media_filename(kind, text)
    if filename not in existing:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache_file = CACHE_DIR / filename
        audio = cache_file.read_bytes() if cache_file.exists() else speech(text)
        cache_file.write_bytes(audio)
        stored = invoke(
            "storeMediaFile",
            filename=filename,
            data=base64.b64encode(audio).decode(),
            deleteExisting=True,
        )
        existing.add(str(stored))
        print(f"Uploaded {stored} ({len(audio):,} bytes)")
    return f"[sound:{filename}]"


def main() -> None:
    notes = invoke("findNotes", query=f'deck:"{DECK}" note:"{MODEL}"')
    infos = invoke("notesInfo", notes=notes) if notes else []
    existing = set(invoke("getMediaFilesNames", pattern="mnemo-*"))
    updated = []
    for note in infos:
        fields = {name: value["value"].strip() for name, value in note["fields"].items()}
        vocab = fields.get("vocab", "")
        sentence = fields.get("example_sentence", "")
        if not vocab or vocab == "N/A":
            continue
        fields_to_update = {}
        if not has_resolved_mp3(fields.get("vocab_audio", ""), existing):
            fields_to_update["vocab_audio"] = ensure_media("word", vocab, existing)
        if sentence and sentence != "N/A" and not has_resolved_mp3(fields.get("example_audio", ""), existing):
            fields_to_update["example_audio"] = ensure_media("example", sentence, existing)
        if fields_to_update:
            invoke("updateNoteFields", note={"id": note["noteId"], "fields": fields_to_update})
            updated.append({"noteId": note["noteId"], "vocab": vocab, "fields": list(fields_to_update)})
            print(f"Updated {vocab}: {', '.join(fields_to_update)}")
    print(json.dumps({"notes_updated": len(updated), "notes": updated}, ensure_ascii=False))


if __name__ == "__main__":
    main()
