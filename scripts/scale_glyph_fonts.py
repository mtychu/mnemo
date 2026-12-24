"""Scale every explicit glyph-zh font size by one typographic step."""

import json
import re
from typing import Any
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
MODEL_NAME = "glyph-zh"
MARKER = "/* mnemo-font-scale: 1.125 */"
FONT_SIZE = re.compile(r"font-size:\s*([0-9]*\.?[0-9]+)(px|em|rem)\s*;")


def invoke(action: str, **params: Any) -> Any:
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode()
    request = Request(
        ANKI_URL,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=10) as response:
        result = json.load(response)
    if result.get("error"):
        raise RuntimeError(f"AnkiConnect error for {action}: {result['error']}")
    return result["result"]


def scale_font(match: re.Match[str]) -> str:
    value = float(match.group(1)) * 1.125
    rendered = f"{value:.2f}".rstrip("0").rstrip(".")
    return f"font-size: {rendered}{match.group(2)};"


def main() -> None:
    css = invoke("modelStyling", modelName=MODEL_NAME)["css"]
    if MARKER in css:
        print(f"{MODEL_NAME} fonts are already scaled")
        return
    scaled, replacements = FONT_SIZE.subn(scale_font, css)
    if replacements == 0:
        raise RuntimeError(f"No font-size declarations found in {MODEL_NAME}")
    invoke("updateModelStyling", model={"name": MODEL_NAME, "css": f"{MARKER}\n{scaled}"})
    print(f"Scaled {replacements} font-size declarations in {MODEL_NAME}")


if __name__ == "__main__":
    main()
