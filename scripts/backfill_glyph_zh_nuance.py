"""Backfill English nuance for migrated glyph-zh notes without changing cards."""

from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
LOCAL_SERVICE_URL = "http://127.0.0.1:8766"
QUERY = 'note:"glyph-zh" tag:mnemo-migrated-chinese-sentence'


def request(url: str, payload: dict[str, Any], timeout: int = 90) -> Any:
    response_request = Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(response_request, timeout=timeout) as response:
        return json.load(response)


def invoke(action: str, **params: Any) -> Any:
    result = request(ANKI_URL, {"action": action, "version": 6, "params": params})
    if result.get("error"):
        raise RuntimeError(f"AnkiConnect {action} failed: {result['error']}")
    return result.get("result")


def generate_nuance(word: str, definition: str) -> str:
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            result = request(
                f"{LOCAL_SERVICE_URL}/api/enrich",
                {
                    "word": word,
                    "task": "nuance",
                    "definition": definition[:500],
                    "language": "en",
                },
            )
            nuance = str(result.get("nuance", "")).strip()
            if nuance:
                return nuance
            last_error = RuntimeError(f"Azure returned empty nuance for {word!r}.")
        except HTTPError as error:
            last_error = RuntimeError(
                f"Enrichment HTTP {error.code}: {error.read().decode(errors='replace')}"
            )
        except (URLError, OSError) as error:
            last_error = RuntimeError(
                f"Could not reach the local AI service for {word!r}: {error}"
            )
        if attempt < 2:
            time.sleep(2 ** attempt)
    raise last_error or RuntimeError(f"Could not generate nuance for {word!r}.")


def field_values(note: dict[str, Any]) -> dict[str, str]:
    return {name: value.get("value", "").strip() for name, value in note.get("fields", {}).items()}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Apply changes. Without this flag, only report candidates.")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent AI requests. Defaults to 8.")
    parser.add_argument("--limit", type=int, help="Process at most N notes.")
    parser.add_argument(
        "--report",
        type=Path,
        default=Path("data/glyph-zh-nuance-backfill-report.json"),
        help="JSON checkpoint/report path.",
    )
    args = parser.parse_args()

    note_ids = invoke("findNotes", query=QUERY) or []
    notes = invoke("notesInfo", notes=note_ids) if note_ids else []
    candidates = []
    for note in notes:
        fields = field_values(note)
        if fields.get("note_short", "") in ("", "N/A"):
            candidates.append(note)
    if args.limit is not None:
        candidates = candidates[:max(0, args.limit)]

    report: dict[str, Any] = {
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "mode": "apply" if args.apply else "dry-run",
        "query": QUERY,
        "candidates": len(candidates),
        "applied": 0,
        "failed": 0,
        "notes": [],
    }
    report_path = args.report if args.report.is_absolute() else Path(__file__).resolve().parents[1] / args.report

    def prepare(note: dict[str, Any]) -> tuple[dict[str, Any], str]:
        fields = field_values(note)
        word = fields.get("vocab", "")
        definition = fields.get("target_language_definition", "")
        if not definition or definition == "N/A":
            definition = fields.get("source_language_definition", "")
        return note, generate_nuance(word, definition or word)

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as executor:
        futures = {executor.submit(prepare, note): note for note in candidates}
        for future in as_completed(futures):
            original = futures[future]
            fields = field_values(original)
            entry = {"noteId": original["noteId"], "word": fields.get("vocab", "")}
            try:
                note, nuance = future.result()
                entry["nuance"] = nuance
                entry["status"] = "would-update" if not args.apply else "updated"
                if args.apply:
                    invoke("updateNoteFields", note={"id": note["noteId"], "fields": {"note_short": nuance}})
                    report["applied"] += 1
            except Exception as error:
                entry["status"] = "failed"
                entry["error"] = str(error)
                report["failed"] += 1
            report["notes"].append(entry)
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({
        "mode": report["mode"],
        "candidates": report["candidates"],
        "applied": report["applied"],
        "failed": report["failed"],
        "report": str(report_path),
    }, ensure_ascii=False))
    return 1 if report["failed"] else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Nuance backfill aborted: {error}", file=sys.stderr)
        raise SystemExit(2) from error
