"""Download the Shiberu Traditional Chinese (Taiwan) frequency list."""

from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "frontend" / "public"
BASE_URL = "https://shiberu.app/data/frequency"
FILES = {
    "zh-hant-frequency-latest.tsv": "zh-hant-frequency.tsv",
    "zh-hant-frequency-2026-README.txt": "zh-hant-frequency-README.txt",
    "LICENSE-CC-BY-SA-4.0.txt": "zh-hant-frequency-LICENSE.txt",
}


def download(filename: str) -> bytes:
    request = Request(f"{BASE_URL}/{filename}", headers={"User-Agent": "mnemo/1.0"})
    with urlopen(request, timeout=60) as response:
        return response.read()


def main() -> None:
    TARGET.mkdir(parents=True, exist_ok=True)
    for source, destination in FILES.items():
        output = TARGET / destination
        output.write_bytes(download(source))
        print(f"Downloaded {output.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
