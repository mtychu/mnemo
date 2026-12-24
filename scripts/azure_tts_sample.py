"""Generate a Taiwan Mandarin speech sample using Azure Speech."""

import argparse
import os
import random
import re
import sys
import tempfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree

VOICES = (
    "zh-TW-HsiaoChenNeural",
    "zh-TW-YunJheNeural",
)
DEFAULT_TEXT = "\u9019\u5bb6\u5496\u5561\u5e97\u7684\u5496\u5561\u5f88\u597d\u559d\u3002"
DEFAULT_OUTPUT = Path(tempfile.gettempdir()) / "mnemo-azure-speech.mp3"


def build_request(text: str, voice: str, region: str, key: str) -> Request:
    if not re.fullmatch(r"[a-z0-9]+", region):
        raise ValueError("Speech region must be a region ID such as eastus.")
    if not text.strip():
        raise ValueError("Text must not be empty.")

    speak = ElementTree.Element("speak", {
        "version": "1.0",
        "xmlns": "http://www.w3.org/2001/10/synthesis",
        "xml:lang": "zh-TW",
    })
    ElementTree.SubElement(speak, "voice", {"name": voice}).text = text
    return Request(
        f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
        data=ElementTree.tostring(speak, encoding="utf-8"),
        headers={
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "mnemo-tts-sample",
        },
        method="POST",
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--text", default=DEFAULT_TEXT, help="Text to synthesize")
    parser.add_argument(
        "--voice", choices=("all", "random", *VOICES), default="all",
        help="Taiwan Mandarin voice (default: both approved voices)",
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Output WAV path or base path for all voices")
    args = parser.parse_args()

    key = os.environ.get("AZURE_SPEECH_KEY", "").strip()
    region = os.environ.get("AZURE_SPEECH_REGION", "").strip()
    if not key or not region:
        print("Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION first.", file=sys.stderr)
        return 1
    if not args.output.parent.is_dir():
        print(f"Output directory does not exist: {args.output.parent}", file=sys.stderr)
        return 1

    if args.voice == "all":
        outputs = [
            (voice, args.output.with_name(f"{args.output.stem}-{voice}{args.output.suffix}"))
            for voice in VOICES
        ]
    elif args.voice == "random":
        outputs = [(random.choice(VOICES), args.output)]
    else:
        outputs = [(args.voice, args.output)]

    for _, output_path in outputs:
        if output_path.exists():
            print(f"Output already exists: {output_path}. Choose another path.", file=sys.stderr)
            return 1

    for voice, output_path in outputs:
        try:
            request = build_request(args.text, voice, region, key)
            with urlopen(request, timeout=30) as response:
                audio = response.read()
            if not audio:
                raise ValueError("Azure returned an empty audio response.")
            with output_path.open("xb") as output:
                output.write(audio)
        except HTTPError as error:
            print(f"Azure Speech returned HTTP {error.code} for {voice}; check the key, region, and quota.", file=sys.stderr)
            return 1
        except (URLError, OSError, ValueError) as error:
            print(f"Could not create {voice} speech sample: {error}", file=sys.stderr)
            return 1

        print(f"Saved {voice} sample to {output_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())