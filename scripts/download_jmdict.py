#!/usr/bin/env python3
"""Download JMdict and export a compact English dictionary for Mnemo.

JMdict is copyright EDRDG and distributed under CC BY-SA 4.0.
Source: https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project
Licence: https://www.edrdg.org/edrdg/licence.html
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree

SOURCE_URL = "http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz"
OUTPUT_PATH = Path(__file__).resolve().parents[1] / "frontend" / "public" / "jmdict.json"
ENTITY_PATTERN = re.compile(rb"&([A-Za-z0-9_-]+);")
POS_LABELS = {
    "adj-i": "adjective (i)",
    "adj-na": "adjectival noun",
    "adv": "adverb",
    "aux": "auxiliary",
    "conj": "conjunction",
    "exp": "expression",
    "int": "interjection",
    "n": "noun",
    "n-adv": "adverbial noun",
    "n-t": "temporal noun",
    "num": "numeral",
    "pn": "pronoun",
    "pref": "prefix",
    "prt": "particle",
    "suf": "suffix",
    "v1": "ichidan verb",
    "v5b": "godan verb (bu)",
    "v5g": "godan verb (gu)",
    "v5k": "godan verb (ku)",
    "v5m": "godan verb (mu)",
    "v5n": "godan verb (nu)",
    "v5r": "godan verb (ru)",
    "v5s": "godan verb (su)",
    "v5t": "godan verb (tsu)",
    "v5u": "godan verb (u)",
    "vi": "intransitive verb",
    "vs": "suru verb",
    "vt": "transitive verb",
}


def download() -> bytes:
    request = Request(SOURCE_URL, headers={"User-Agent": "Mnemo-JMdict/1.0"})
    with urlopen(request, timeout=120) as response:
        return response.read()


def convert(compressed: bytes) -> list[dict[str, object]]:
    xml = gzip.decompress(compressed)
    xml = ENTITY_PATTERN.sub(lambda match: match.group(1), xml)
    root = ElementTree.fromstring(xml)
    rows: list[dict[str, object]] = []

    for entry in root.findall("entry"):
        sequence = (entry.findtext("ent_seq") or "").strip()
        readings = []
        for reading_element in entry.findall("r_ele"):
            reading = (reading_element.findtext("reb") or "").strip()
            restrictions = [item.text.strip() for item in reading_element.findall("re_restr") if item.text]
            if reading:
                readings.append((reading, restrictions))
        if not readings:
            continue

        spellings = [(item.findtext("keb") or "").strip() for item in entry.findall("k_ele")]
        spellings = [item for item in spellings if item]
        if not spellings:
            spellings = [readings[0][0]]

        definitions: list[str] = []
        parts_of_speech: list[str] = []
        for sense in entry.findall("sense"):
            definitions.extend((item.text or "").strip() for item in sense.findall("gloss") if (item.text or "").strip())
            for item in sense.findall("pos"):
                raw = (item.text or "").strip()
                if raw:
                    parts_of_speech.append(POS_LABELS.get(raw, raw))
        definitions = list(dict.fromkeys(definitions))
        pos = "; ".join(dict.fromkeys(parts_of_speech)) or None
        if not definitions:
            continue

        for spelling in spellings:
            applicable = [reading for reading, restrictions in readings if not restrictions or spelling in restrictions]
            if not applicable:
                applicable = [reading for reading, _ in readings]
            for reading in applicable:
                rows.append({
                    "t": spelling,
                    "s": reading,
                    "p": reading,
                    "d": definitions,
                    **({"pos": pos} if pos else {}),
                    "senseId": f"jmdict-{sequence}",
                })

    unique: dict[str, dict[str, object]] = {}
    for row in rows:
        key = json.dumps([row["t"], row["s"], row["p"], row["d"], row.get("pos"), row["senseId"]], ensure_ascii=False)
        unique.setdefault(key, row)
    return list(unique.values())


def main() -> int:
    print("Downloading JMdict English edition...")
    compressed = download()
    print(f"Downloaded {len(compressed):,} bytes")
    entries = convert(compressed)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed_path = OUTPUT_PATH.with_suffix(".json.gzip")
    import gzip as gzip_module
    compressed_path.write_bytes(gzip_module.compress(payload, compresslevel=9, mtime=0))
    print(f"Wrote {len(entries):,} entries to {compressed_path} ({len(payload):,} bytes uncompressed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
