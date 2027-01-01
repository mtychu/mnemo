"""Install the current mnemo Glyph layout into the live glyph-zh model."""

import json
from typing import Any
from urllib.request import Request, urlopen

ANKI_URL = "http://localhost:8765"
MODEL_NAME = "glyph-zh"
OUTPUT_MODEL_NAME = "glyph-zh-output"
OUTPUT_FIELDS = [
    "index", "part_of_speech", "output_prompt", "context", "note_full",
    "example_sentence", "example_sentence_translation", "example_sentence_pinyin", "example_sentence_zhuyin", "example_audio", "example_nuance",
    "example_sentence_2", "example_sentence_translation_2", "example_sentence_pinyin_2", "example_sentence_zhuyin_2", "example_audio_2", "example_nuance_2",
    "example_sentence_3", "example_sentence_translation_3", "example_sentence_pinyin_3", "example_sentence_zhuyin_3", "example_audio_3", "example_nuance_3",
]

FRONT = """<div class="mnemo-glyph-card mnemo-glyph-front">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>ZH · READING</span>
  </div>
  <div class="mnemo-front-content">
    <span class="mnemo-kicker">READ THE EXPRESSION</span>
    <div class="mnemo-vocab-row">
      <div class="mnemo-expression" lang="zh-Hant">{{vocab}}</div>
      <span class="mnemo-vocab-simplified mnemo-optional" lang="zh-Hans">{{vocab_simplified}}</span>
    </div>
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
    <div class="mnemo-vocab-row">
      <div class="mnemo-expression" lang="zh-Hant">{{vocab}}</div>
      <span class="mnemo-vocab-simplified mnemo-optional" lang="zh-Hans">{{vocab_simplified}}</span>
      <span class="mnemo-vocab-audio mnemo-audio-field mnemo-optional" data-audio-field>{{vocab_audio}}</span>
    </div>
    <div class="mnemo-vocab-pronunciation">
      <span class="mnemo-optional">{{vocab_reading}}</span>
      <span class="mnemo-optional" lang="zh-Bopo">{{vocab_zhuyin}}</span>
    </div>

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
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 1</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation}}</p>
          </details>
        </details>
      </section>
      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 2</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_2}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_2}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin_2}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin_2}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation_2}}</p>
          </details>
        </details>
      </section>
      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 3</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_3}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_3}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin_3}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin_3}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation_3}}</p>
          </details>
        </details>
      </section>
      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 4</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_4}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_4}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin_4}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin_4}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation_4}}</p>
          </details>
        </details>
      </section>
      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 5</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_5}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_5}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin_5}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin_5}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation_5}}</p>
          </details>
        </details>
      </section>
      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE 6</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_6}}</span>
        </div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_6}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show pronunciation"><span aria-hidden="true">ㄅ</span></summary>
          <div class="mnemo-pronunciation-values">
            <p>{{example_sentence_pinyin_6}}</p>
            <p lang="zh-Bopo">{{example_sentence_zhuyin_6}}</p>
          </div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">EN</summary>
            <p>{{example_sentence_translation_6}}</p>
          </details>
        </details>
      </section>
    </div>

    <details class="mnemo-disclosure mnemo-details mnemo-optional">
      <summary class="mnemo-section-label">NUANCE · {{nuance_source_language}}</summary>
      <p>{{note_short}}</p>
    </details>
    <details class="mnemo-disclosure mnemo-details mnemo-optional">
      <summary class="mnemo-section-label">NUANCE · {{nuance_target_language}}</summary>
      <p>{{nuance_target}}</p>
    </details>
    <details class="mnemo-disclosure mnemo-details">
      <summary class="mnemo-section-label">NOTES</summary>
      <p class="mnemo-note-placeholder">{{note_full}}</p>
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
  [...document.querySelectorAll('.mnemo-optional')].reverse().forEach(element => {
    if (!element.isConnected) return;
    const copy = element.cloneNode(true);
    copy.querySelectorAll('summary, .mnemo-section-label').forEach(label => label.remove());
    const rawValue = (copy.textContent || '').trim();
    if (element.hasAttribute('data-audio-field')) {
      if (rawValue === 'N/A') element.remove();
      return;
    }
    const value = rawValue.replace(/N\\/A/g, '').trim();
    if (!value || value === '-') element.remove();
  });
  document.querySelectorAll('.mnemo-note-placeholder').forEach(element => {
    if (element.textContent.trim() === 'N/A') element.textContent = 'No notes yet.';
  });
  document.querySelectorAll('.mnemo-audio-field .replay-button').forEach(button => {
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/><path d="M16 8.2a5 5 0 0 1 0 7.6M18.8 5.5a8.8 8.8 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    button.setAttribute('aria-label', 'Play audio');
    button.setAttribute('title', 'Play audio');
  });
})();
</script>"""

OUTPUT_FRONT = """<div class="mnemo-glyph-card mnemo-output-card mnemo-glyph-front">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>ZH · OUTPUT</span>
  </div>
  <div class="mnemo-front-content mnemo-output-front-content">
    <span class="mnemo-kicker">EXPRESS THIS IN ZH</span>
    <p class="mnemo-output-prompt">{{output_prompt}}</p>
    <p class="mnemo-output-context mnemo-optional">{{context}}</p>
  </div>
  <div class="mnemo-footer"><span>01 / PROMPT</span><span>MNEMO × GLYPH</span></div>
</div>"""

OUTPUT_BACK = """<div class="mnemo-glyph-card mnemo-output-card">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>ZH · OUTPUT</span>
  </div>
  <div class="mnemo-back-content mnemo-output-back-content">
    <div class="mnemo-output-answer-group">
      <span class="mnemo-section-label">SAMPLE RESPONSES</span>
      <section class="mnemo-output-answer mnemo-optional">
        <div class="mnemo-example-heading"><span class="mnemo-output-rank">01</span><span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio}}</span></div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence}}</p>
        <div class="mnemo-pronunciation-values mnemo-optional"><p>{{example_sentence_pinyin}}</p><p lang="zh-Bopo">{{example_sentence_zhuyin}}</p></div>
        <p class="mnemo-output-nuance mnemo-optional">{{example_nuance}}</p>
      </section>
      <section class="mnemo-output-answer mnemo-optional">
        <div class="mnemo-example-heading"><span class="mnemo-output-rank">02</span><span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_2}}</span></div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_2}}</p>
        <div class="mnemo-pronunciation-values mnemo-optional"><p>{{example_sentence_pinyin_2}}</p><p lang="zh-Bopo">{{example_sentence_zhuyin_2}}</p></div>
        <p class="mnemo-output-nuance mnemo-optional">{{example_nuance_2}}</p>
      </section>
      <section class="mnemo-output-answer mnemo-optional">
        <div class="mnemo-example-heading"><span class="mnemo-output-rank">03</span><span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{example_audio_3}}</span></div>
        <p class="mnemo-sentence" lang="zh-Hant">{{example_sentence_3}}</p>
        <div class="mnemo-pronunciation-values mnemo-optional"><p>{{example_sentence_pinyin_3}}</p><p lang="zh-Bopo">{{example_sentence_zhuyin_3}}</p></div>
        <p class="mnemo-output-nuance mnemo-optional">{{example_nuance_3}}</p>
      </section>
    </div>
    <section class="mnemo-context mnemo-optional"><span class="mnemo-section-label">CONTEXT</span><p>{{context}}</p></section>
    <details class="mnemo-disclosure mnemo-details"><summary class="mnemo-section-label">NOTES</summary><p class="mnemo-note-placeholder">{{note_full}}</p></details>
  </div>
  <div class="mnemo-footer"><span>02 / ANSWER</span><span>MNEMO × GLYPH</span></div>
</div>
<script>
(() => {
  [...document.querySelectorAll('.mnemo-optional')].reverse().forEach(element => {
    if (!element.isConnected) return;
    const copy = element.cloneNode(true);
    copy.querySelectorAll('.mnemo-section-label').forEach(label => label.remove());
    const rawValue = (copy.textContent || '').trim();
    if (element.hasAttribute('data-audio-field')) {
      if (rawValue === 'N/A') element.remove();
      return;
    }
    const value = rawValue.replace(/N\\/A/g, '').trim();
    if (!value) element.remove();
  });
  document.querySelectorAll('.mnemo-note-placeholder').forEach(element => {
    if (element.textContent.trim() === 'N/A') element.textContent = 'No notes yet.';
  });
  document.querySelectorAll('.mnemo-audio-field .replay-button').forEach(button => {
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/><path d="M16 8.2a5 5 0 0 1 0 7.6M18.8 5.5a8.8 8.8 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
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
  font-size: 0.72rem;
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
.mnemo-vocab-row {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 10px;
}
.mnemo-vocab-simplified {
  color: inherit;
  font-size: 1.35rem;
  opacity: 0.68;
}
.mnemo-vocab-pronunciation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px 10px;
  margin-bottom: 16px;
  color: #bf5843;
  font-family: var(--sans, sans-serif);
  font-size: 1rem;
  opacity: 0.72;
}
.mnemo-vocab-pronunciation [lang="zh-Bopo"] { font-size: 0.8em; }
.mnemo-vocab-audio,
.mnemo-example-audio {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  font-family: var(--sans, sans-serif);
  line-height: 1;
}
.mnemo-audio-field .replay-button {
  display: inline-flex;
  width: 18px;
  height: 18px;
  min-width: 18px;
  min-height: 18px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: #4f786e;
  vertical-align: middle;
}
.nightMode .mnemo-audio-field .replay-button,
.night_mode .mnemo-audio-field .replay-button { color: #d4e2de; }
@media (prefers-color-scheme: dark) {
  .mnemo-audio-field .replay-button { color: #d4e2de; }
}
.mnemo-audio-field .replay-button svg,
.mnemo-audio-field .replay-button img {
  display: block;
  width: 14px;
  height: 14px;
  max-width: 14px;
  max-height: 14px;
}
.mnemo-example-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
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
  font-size: 1.65rem;
  line-height: 1.6;
}
.mnemo-reading,
.mnemo-translation { opacity: 0.85; }
.mnemo-reading > .mnemo-pronunciation-toggle {
  width: fit-content;
  min-width: 36px;
  color: #bf5843;
  font-family: var(--sans, sans-serif);
  font-size: 1rem;
}
.mnemo-pronunciation-values {
  display: grid;
  gap: 2px;
  margin-top: 6px;
}
.mnemo-reading p {
  font-family: var(--sans, sans-serif);
  font-size: 1rem;
}
.mnemo-reading > .mnemo-translation {
  margin-top: 6px;
}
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
.mnemo-language-detail { margin-top: 8px; padding-left: 14px; }
.mnemo-language-detail summary { color: #bf5843; letter-spacing: 0.04em; }
.mnemo-language-detail p { font-family: var(--sans, sans-serif); font-size: 1rem; }
.mnemo-footer { margin-top: 14px; padding-top: 13px; border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent); }
.mnemo-details p { font-family: var(--sans, sans-serif); }
.mnemo-output-front-content { text-align: center; }
.mnemo-output-prompt {
  max-width: 560px;
  margin: 0 auto;
  padding: 18px 20px;
  border-left: 3px solid #bf5843;
  font-family: var(--sans, sans-serif);
  font-size: 1.55rem;
  line-height: 1.45;
  text-align: left;
}
.mnemo-output-context {
  margin: 12px auto 0;
  max-width: 520px;
  font-family: var(--sans, sans-serif);
  font-size: 0.95rem;
  opacity: 0.72;
}
.mnemo-output-answer-group { display: grid; gap: 10px; margin-top: 6px; }
.mnemo-output-answer { padding: 12px 0; border-bottom: 1px solid color-mix(in srgb, currentColor 22%, transparent); }
.mnemo-output-answer:last-child { border-bottom: 0; }
.mnemo-output-rank { font-family: var(--mono, monospace); font-size: 0.72rem; opacity: 0.72; }
.mnemo-output-nuance { color: inherit; font-family: var(--sans, sans-serif); font-size: 0.95rem; opacity: 0.78; }
@media (max-width: 520px) {
  .mnemo-glyph-card { padding: 18px 16px 14px; }
  .mnemo-expression { font-size: 3rem; }
  .mnemo-definitions { grid-template-columns: 1fr; }
  .mnemo-sentence, .mnemo-example { font-size: 1.4rem; }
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
    fields = invoke("modelFieldNames", modelName=MODEL_NAME)
    for field in (
        "vocab_simplified",
        "vocab_zhuyin",
        "nuance_target", "nuance_source_language", "nuance_target_language",
        "example_sentence_pinyin", "example_sentence_zhuyin",
        "example_sentence_pinyin_2", "example_sentence_zhuyin_2",
        "example_sentence_pinyin_3", "example_sentence_zhuyin_3",
        "example_sentence_4", "example_sentence_translation_4",
        "example_sentence_pinyin_4", "example_sentence_zhuyin_4", "example_audio_4",
        "example_sentence_5", "example_sentence_translation_5",
        "example_sentence_pinyin_5", "example_sentence_zhuyin_5", "example_audio_5",
        "example_sentence_6", "example_sentence_translation_6",
        "example_sentence_pinyin_6", "example_sentence_zhuyin_6", "example_audio_6",
        "example_audio_2", "example_audio_3",
    ):
        if field not in fields:
            invoke("modelFieldAdd", modelName=MODEL_NAME, fieldName=field)
    invoke("updateModelTemplates", model={"name": MODEL_NAME, "templates": {"Card 1": {"Front": FRONT, "Back": BACK}}})
    invoke("updateModelStyling", model={"name": MODEL_NAME, "css": CSS})

    output_template = {"Output 1": {"Front": OUTPUT_FRONT, "Back": OUTPUT_BACK}}
    if OUTPUT_MODEL_NAME not in invoke("modelNames"):
        invoke("createModel", modelName=OUTPUT_MODEL_NAME, inOrderFields=OUTPUT_FIELDS, css=CSS, cardTemplates=[{"Name": "Output 1", "Front": OUTPUT_FRONT, "Back": OUTPUT_BACK}], isCloze=False)
    else:
        existing_output_fields = invoke("modelFieldNames", modelName=OUTPUT_MODEL_NAME)
        if set(existing_output_fields) != set(OUTPUT_FIELDS):
            notes = invoke("findNotes", query=f'note:"{OUTPUT_MODEL_NAME}"')
            if notes:
                raise RuntimeError(f"Refusing to resize non-empty {OUTPUT_MODEL_NAME}.")
            for field in existing_output_fields:
                if field not in OUTPUT_FIELDS:
                    invoke("modelFieldRemove", modelName=OUTPUT_MODEL_NAME, fieldName=field)
            if set(invoke("modelFieldNames", modelName=OUTPUT_MODEL_NAME)) != set(OUTPUT_FIELDS):
                raise RuntimeError(f"Unable to reduce {OUTPUT_MODEL_NAME} to its three-response fields.")
        invoke("updateModelTemplates", model={"name": OUTPUT_MODEL_NAME, "templates": output_template})
        invoke("updateModelStyling", model={"name": OUTPUT_MODEL_NAME, "css": CSS})
    print(f"Installed mnemo preview templates and styles on {MODEL_NAME} and {OUTPUT_MODEL_NAME}")


if __name__ == "__main__":
    main()
