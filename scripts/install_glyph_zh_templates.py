"""Install the current mnemo Glyph layout into the live glyph-zh model."""

import json
from typing import Any
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
MODEL_NAME = "glyph-zh"

FRONT = """<div class="mnemo-glyph-card mnemo-glyph-front">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>ZH · READING</span>
  </div>
  <div class="mnemo-front-content">
    <span class="mnemo-kicker">READ THE EXPRESSION</span>
    <div class="mnemo-expression" lang="zh-Hant">{{vocab}}</div>
    <div class="mnemo-example" lang="zh-Hant">{{example_sentence}}</div>
  </div>
  <div class="mnemo-footer"><span>01 / PROMPT</span><span>MNEMO × GLYPH</span></div>
</div>"""

BACK = """<div class="mnemo-glyph-card">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>ZH · READING</span>
  </div>
  <div class="mnemo-back-content">
    <div class="mnemo-expression" lang="zh-Hant">{{vocab_ruby}}</div>
    <div class="mnemo-reading-field">{{vocab_reading}}</div>
    <div class="mnemo-audio">{{vocab_audio}}{{example_audio}}</div>

    <div class="mnemo-definitions">
      <details class="mnemo-disclosure mnemo-optional">
        <summary class="mnemo-section-label">SOURCE LANGUAGE</summary>
        <p>{{source_language_definition}}</p>
      </details>
      <section class="mnemo-optional">
        <span class="mnemo-section-label" lang="zh-Hant">TARGET LANGUAGE</span>
        <p lang="zh-Hant">{{target_language_definition}}</p>
      </section>
    </div>

    <div class="mnemo-examples">
      <section class="mnemo-optional">
        <span class="mnemo-section-label">EXAMPLE 1</span>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence}}</p>
        <details class="mnemo-translation mnemo-disclosure mnemo-optional">
          <summary class="mnemo-section-label">TRANSLATION</summary>
          <p>{{example_sentence_translation}}</p>
        </details>
      </section>
      <section class="mnemo-optional">
        <span class="mnemo-section-label">EXAMPLE 2</span>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_2}}</p>
        <details class="mnemo-translation mnemo-disclosure mnemo-optional">
          <summary class="mnemo-section-label">TRANSLATION</summary>
          <p>{{example_sentence_translation_2}}</p>
        </details>
      </section>
      <section class="mnemo-optional">
        <span class="mnemo-section-label">EXAMPLE 3</span>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_3}}</p>
        <details class="mnemo-translation mnemo-disclosure mnemo-optional">
          <summary class="mnemo-section-label">TRANSLATION</summary>
          <p>{{example_sentence_translation_3}}</p>
        </details>
      </section>
    </div>

    <details class="mnemo-disclosure mnemo-details mnemo-optional">
      <summary class="mnemo-section-label">NUANCE</summary>
      <p>{{note_short}}</p>
    </details>
    <details class="mnemo-disclosure mnemo-details mnemo-optional">
      <summary class="mnemo-section-label">NOTES</summary>
      <p>{{note_full}}</p>
    </details>
    <section class="mnemo-context mnemo-optional">
      <span class="mnemo-section-label">CONTEXT</span>
      <p>{{context}}</p>
    </section>
  </div>
  <div class="mnemo-footer"><span>02 / ANSWER</span><span>MNEMO × GLYPH</span></div>
</div>
<script>
(() => {
  document.querySelectorAll('.mnemo-optional').forEach(element => {
    if ((element.textContent || '').trim() === 'N/A' || element.textContent.includes('N/A')) element.remove();
  });
})();
</script>"""

CSS = """@font-face {
  font-family: textbook;
  src: url("_KleeOne-Regular.ttf");
}
.mnemo-glyph-card {
  box-sizing: border-box;
  width: min(720px, 96%);
  min-height: 380px;
  margin: 12px auto;
  padding: 24px 28px 18px;
  color: inherit;
  font-family: textbook, "localnoto", "Hiragino Mincho Pro", serif;
  font-size: 1.125rem;
  text-align: left;
}
.mnemo-glyph-card * { box-sizing: border-box; }
.mnemo-topline,
.mnemo-footer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  font-family: var(--mono, monospace);
  font-size: 0.88rem;
  font-weight: 700;
  letter-spacing: 0.07em;
  opacity: 0.82;
}
.mnemo-topline > :first-child,
.mnemo-footer > :first-child { justify-self: start; }
.mnemo-topline > :nth-child(2),
.mnemo-footer > :nth-child(2) { justify-self: center; text-align: center; }
.mnemo-topline > :last-child,
.mnemo-footer > :last-child { justify-self: end; text-align: right; }
.mnemo-front-content {
  display: flex;
  min-height: 300px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.mnemo-kicker,
.mnemo-section-label {
  display: block;
  font-family: var(--mono, monospace);
  font-size: 0.86rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  opacity: 0.72;
}
.mnemo-kicker { margin-bottom: 22px; }
.mnemo-expression {
  margin: 8px 0;
  font-family: textbook, "Noto Serif CJK TC", serif;
  font-size: 4rem;
  line-height: 1.1;
  text-align: left;
}
.mnemo-front-content .mnemo-expression { text-align: center; }
.mnemo-expression rt {
  color: #bf5843;
  font-family: var(--sans, sans-serif);
  font-size: 0.42em;
  line-height: 1;
}
.mnemo-reading-field { display: none; }
.mnemo-audio { margin: 8px 0 16px; font-size: 1rem; text-align: left; }
.mnemo-back-content { padding: 16px 0; }
.mnemo-definitions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.mnemo-definitions section,
.mnemo-definitions details,
.mnemo-examples section,
.mnemo-details,
.mnemo-context {
  padding: 11px 14px;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  border-radius: 6px;
}
.mnemo-definitions section,
.mnemo-definitions details { border-left: 3px solid #bf5843; }
.mnemo-definitions p,
.mnemo-examples p,
.mnemo-details p,
.mnemo-context p { margin: 5px 0 0; font-size: 1.12rem; line-height: 1.55; }
.mnemo-examples { display: grid; gap: 10px; margin-top: 18px; }
.mnemo-sentence,
.mnemo-example {
  font-family: textbook, "Noto Serif CJK TC", serif;
  font-size: 1.4rem;
  line-height: 1.55;
}
.mnemo-translation { opacity: 0.85; }
.mnemo-disclosure summary {
  cursor: pointer;
  list-style-position: inside;
}
.mnemo-disclosure p { margin-top: 8px; }
.mnemo-details,
.mnemo-context { margin-top: 14px; }
.mnemo-details summary {
  font-family: var(--mono, monospace);
  font-size: 0.86rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  opacity: 0.72;
}
.mnemo-footer { margin-top: 14px; padding-top: 13px; border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent); }
.mnemo-details p { font-family: var(--sans, sans-serif); }
@media (max-width: 520px) {
  .mnemo-glyph-card { padding: 18px 16px 14px; }
  .mnemo-expression { font-size: 3rem; }
  .mnemo-definitions { grid-template-columns: 1fr; }
  .mnemo-sentence, .mnemo-example { font-size: 1.2rem; }
}
"""


def invoke(action: str, **params: Any) -> Any:
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode()
    request = Request(ANKI_URL, data=payload, headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=10) as response:
        result = json.load(response)
    if result.get("error"):
        raise RuntimeError(f"AnkiConnect error for {action}: {result['error']}")
    return result["result"]


def main() -> None:
    invoke("updateModelTemplates", model={"name": MODEL_NAME, "templates": {"Card 1": {"Front": FRONT, "Back": BACK}}})
    invoke("updateModelStyling", model={"name": MODEL_NAME, "css": CSS})
    print(f"Installed mnemo preview template and styles on {MODEL_NAME}")


if __name__ == "__main__":
    main()
