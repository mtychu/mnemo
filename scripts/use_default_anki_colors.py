"""Let Anki control the glyph-zh card surface colors."""

import json
import re
from typing import Any
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
MODEL_NAME = "glyph-zh"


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


def use_default_colors(css: str) -> str:
    match = re.search(r"(?m)^\.card\s*\{(?P<body>.*?)^\}", css, re.DOTALL)
    if not match:
        raise RuntimeError("Could not find the root .card CSS rule")
    body = re.sub(
        r"(?m)^\s*(?:color|background(?:-color)?)\s*:[^;]+;\s*",
        "",
        match.group("body"),
    )
    if body == match.group("body"):
        return css
    replacement = f".card {{\n{body.rstrip()}\n}}"
    return css[:match.start()] + replacement + css[match.end():]


def main() -> None:
    css = invoke("modelStyling", modelName=MODEL_NAME)["css"]
    updated = use_default_colors(css)
    if updated == css:
        print(f"{MODEL_NAME} already uses Anki's default surface colors")
        return
    invoke("updateModelStyling", model={"name": MODEL_NAME, "css": updated})
    print(f"Updated {MODEL_NAME} to use Anki's default surface colors")


if __name__ == "__main__":
    main()
