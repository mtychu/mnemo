"""Serve Taiwan Mandarin speech to the local mnemo frontend."""

import json
import os
import random
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

from scripts.azure_tts_sample import build_request

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
VOICES = ("zh-TW-HsiaoChenNeural", "zh-TW-YunJheNeural")
MAX_BODY_BYTES = 4096


def load_config(path: Path = ENV_FILE) -> dict[str, str]:
    values = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            name, separator, value = line.partition("=")
            if separator and name.strip() in ("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"):
                values[name.strip()] = value.strip()
    return {
        name: os.environ.get(name, values.get(name, "")).strip()
        for name in ("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION")
    }


class SpeechHandler(BaseHTTPRequestHandler):
    def respond(self, status: int, content_type: str, data: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def error_response(self, status: int, message: str) -> None:
        self.respond(status, "application/json", json.dumps({"error": message}).encode())

    def do_POST(self) -> None:
        origin = self.headers.get("Origin")
        host = urlsplit(f"http://{self.headers.get('Host', '')}").hostname
        if host not in ("localhost", "127.0.0.1"):
            self.error_response(403, "Invalid host.")
            return
        if origin:
            parsed_origin = urlsplit(origin)
            if parsed_origin.scheme != "http" or parsed_origin.hostname not in ("localhost", "127.0.0.1"):
                self.error_response(403, "Invalid origin.")
                return
        if self.path != "/api/tts":
            self.error_response(404, "Not found.")
            return
        if self.headers.get_content_type() != "application/json":
            self.error_response(415, "Expected JSON.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY_BYTES:
                raise ValueError("Invalid request size.")
            payload = json.loads(self.rfile.read(length))
            text = payload.get("text") if isinstance(payload, dict) else None
            if not isinstance(text, str) or not text.strip() or len(text) > 500:
                raise ValueError("Text must contain 1 to 500 characters.")
        except (ValueError, UnicodeDecodeError):
            self.error_response(400, "Provide valid text (1 to 500 characters).")
            return

        config = load_config()
        if not config["AZURE_SPEECH_KEY"] or not config["AZURE_SPEECH_REGION"]:
            self.error_response(503, "Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in .env.")
            return
        try:
            request = build_request(text, random.choice(VOICES), config["AZURE_SPEECH_REGION"], config["AZURE_SPEECH_KEY"])
            with urlopen(request, timeout=30) as response:
                audio = response.read()
            if not audio:
                raise ValueError("Empty audio response.")
        except (HTTPError, URLError, OSError, ValueError):
            self.error_response(502, "Azure Speech request failed. Check your key, region, and quota.")
            return
        self.respond(200, "audio/wav", audio)

    def log_message(self, format: str, *args: object) -> None:
        return


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 8766), SpeechHandler)
    print("mnemo speech service listening on http://127.0.0.1:8766", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()