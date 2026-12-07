"""Download the MOE Revised Mandarin Chinese Dictionary in its JSON format."""

import argparse
import lzma
import shutil
from pathlib import Path
from urllib.request import urlopen

DICTIONARY_URL = "https://raw.githubusercontent.com/g0v/moedict-data/main/dict-revised.json.xz"
DEFAULT_OUTPUT = Path(__file__).resolve().parent.parent / "data" / "moe-dictionary.json"


def download_dictionary(output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as destination:
        try:
            with urlopen(DICTIONARY_URL, timeout=60) as response:
                with lzma.LZMAFile(response) as source:
                    shutil.copyfileobj(source, destination)
        except Exception:
            destination.close()
            output.unlink()
            raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    download_dictionary(args.output)
    print(f"Downloaded MOE dictionary to {args.output}")


if __name__ == "__main__":
    main()