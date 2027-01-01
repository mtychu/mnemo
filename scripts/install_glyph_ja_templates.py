"""Install the current Glyph layout into glyph-ja without changing its fields."""

from scripts.install_glyph_zh_templates import CSS, invoke

MODEL_NAME = "glyph-ja"
OUTPUT_MODEL_NAME = "glyph-ja-output"
EXPECTED_FIELDS = [
    "index",
    "vocab",
    "vocab_reading",
    "source_language_definition",
    "target_language_definition",
    "part_of_speech",
    "vocab_ruby",
    "example_sentence",
    "example_sentence_translation",
    "example_sentence_2",
    "example_sentence_translation_2",
    "example_sentence_3",
    "example_sentence_translation_3",
    "vocab_audio",
    "example_audio",
    "note_short",
    "note_full",
    "cloze_before",
    "cloze_inside",
    "cloze_after",
    "context",
]
READING_EXTRA_FIELDS = [
    "example_sentence_reading", "example_sentence_reading_2", "example_sentence_reading_3",
    "example_sentence_reading_4", "example_sentence_reading_5", "example_sentence_reading_6",
    "example_sentence_4", "example_sentence_translation_4", "example_audio_4",
    "example_sentence_5", "example_sentence_translation_5", "example_audio_5",
    "example_sentence_6", "example_sentence_translation_6", "example_audio_6",
    "example_audio_2", "example_audio_3",
]
EXPECTED_READING_FIELDS = EXPECTED_FIELDS + READING_EXTRA_FIELDS
OUTPUT_FIELDS = [
    "index",
    "part_of_speech",
    "output_prompt",
    "context",
    "note_full",
    "example_sentence", "example_sentence_translation", "example_sentence_reading", "example_audio", "example_nuance",
    "example_sentence_2", "example_sentence_translation_2", "example_sentence_reading_2", "example_audio_2", "example_nuance_2",
    "example_sentence_3", "example_sentence_translation_3", "example_sentence_reading_3", "example_audio_3", "example_nuance_3",
]

FRONT = """<div class="mnemo-glyph-card mnemo-glyph-front">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>JA · READING</span>
  </div>
  <div class="mnemo-front-content">
    <span class="mnemo-kicker">READ THE EXPRESSION</span>
    <div class="mnemo-expression" lang="ja">{{vocab}}</div>
    <div class="mnemo-example" lang="ja">{{example_sentence}}</div>
  </div>
  <div class="mnemo-footer"><span>01 / PROMPT</span><span>MNEMO × GLYPH</span></div>
</div>"""

BACK = """<div class="mnemo-glyph-card">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>JA · READING</span>
  </div>
  <div class="mnemo-back-content">
    <div class="mnemo-vocab-row">
      <div class="mnemo-expression" lang="ja">{{furigana:vocab_ruby}}</div>
      <span class="mnemo-vocab-audio mnemo-audio-field mnemo-optional" data-audio-field>{{vocab_audio}}</span>
    </div>
    <div class="mnemo-vocab-pronunciation mnemo-optional" lang="ja">{{vocab_reading}}</div>

    <div class="mnemo-definitions">
      <details class="mnemo-disclosure mnemo-optional">
        <summary class="mnemo-section-label">SOURCE LANGUAGE</summary>
        <p>{{source_language_definition}}</p>
      </details>
      <details class="mnemo-disclosure mnemo-optional">
        <summary class="mnemo-section-label">TARGET LANGUAGE · JA</summary>
        <p lang="ja">{{target_language_definition}}</p>
      </details>
    </div>

    <div class="mnemo-examples">
      {reading_examples}
    </div>

    <details class="mnemo-disclosure mnemo-details mnemo-optional">
      <summary class="mnemo-section-label">NUANCE</summary>
      <p>{{note_short}}</p>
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
    const value = rawValue.replace(/N[/]A/g, '').trim();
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
    <span>JA · OUTPUT</span>
  </div>
  <div class="mnemo-front-content mnemo-output-front-content">
    <span class="mnemo-kicker">EXPRESS THIS IN JA</span>
    <p class="mnemo-output-prompt">{{output_prompt}}</p>
    <p class="mnemo-output-context mnemo-optional">{{context}}</p>
  </div>
  <div class="mnemo-footer"><span>01 / PROMPT</span><span>MNEMO × GLYPH</span></div>
</div>"""

OUTPUT_BACK = """<div class="mnemo-glyph-card mnemo-output-card">
  <div class="mnemo-topline">
    <span>#{{index}}</span>
    <span class="mnemo-optional">{{part_of_speech}}</span>
    <span>JA · OUTPUT</span>
  </div>
  <div class="mnemo-back-content mnemo-output-back-content">
    <div class="mnemo-output-answer-group">
      <span class="mnemo-section-label">SAMPLE RESPONSES</span>
      {responses}
    </div>
    <section class="mnemo-context mnemo-optional"><span class="mnemo-section-label">CONTEXT</span><p>{{{{context}}}}</p></section>
    <details class="mnemo-disclosure mnemo-details"><summary class="mnemo-section-label">NOTES</summary><p class="mnemo-note-placeholder">{{{{note_full}}}}</p></details>
  </div>
  <div class="mnemo-footer"><span>02 / ANSWER</span><span>MNEMO × GLYPH</span></div>
</div>
<script>
(() => {{
  [...document.querySelectorAll('.mnemo-optional')].reverse().forEach(element => {{
    if (!element.isConnected) return;
    const copy = element.cloneNode(true);
    copy.querySelectorAll('.mnemo-section-label').forEach(label => label.remove());
    const rawValue = (copy.textContent || '').trim();
    if (element.hasAttribute('data-audio-field')) {{
      if (rawValue === 'N/A') element.remove();
      return;
    }}
    if (!rawValue.replace(/N[/]A/g, '').trim()) element.remove();
  }});
  document.querySelectorAll('.mnemo-note-placeholder').forEach(element => {{
    if (element.textContent.trim() === 'N/A') element.textContent = 'No notes yet.';
  }});
  document.querySelectorAll('.mnemo-audio-field .replay-button').forEach(button => {{
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/><path d="M16 8.2a5 5 0 0 1 0 7.6M18.8 5.5a8.8 8.8 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  }});
}})();
</script>"""

READING_EXAMPLE = """      <section class="mnemo-optional">
        <div class="mnemo-example-heading">
          <span class="mnemo-section-label">EXAMPLE {index}</span>
          <span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{{{example_audio{suffix}}}}}</span>
        </div>
        <p class="mnemo-sentence" lang="ja">{{{{example_sentence{suffix}}}}}</p>
        <details class="mnemo-reading mnemo-disclosure mnemo-optional">
          <summary class="mnemo-pronunciation-toggle" aria-label="Show reading"><span aria-hidden="true">読</span></summary>
          <div class="mnemo-pronunciation-values"><p lang="ja">{{{{example_sentence_reading{suffix}}}}}</p></div>
          <details class="mnemo-translation mnemo-disclosure mnemo-optional">
            <summary class="mnemo-section-label">TRANSLATION</summary>
            <p>{{{{example_sentence_translation{suffix}}}}}</p>
          </details>
        </details>
      </section>"""

OUTPUT_RESPONSE = """      <section class="mnemo-output-answer mnemo-optional">
        <div class="mnemo-example-heading"><span class="mnemo-output-rank">{rank}</span><span class="mnemo-example-audio mnemo-audio-field mnemo-optional" data-audio-field>{{{{example_audio{suffix}}}}}</span></div>
        <p class="mnemo-sentence" lang="ja">{{{{example_sentence{suffix}}}}}</p>
        <div class="mnemo-pronunciation-values mnemo-optional"><p lang="ja">{{{{example_sentence_reading{suffix}}}}}</p></div>
        <p class="mnemo-output-nuance mnemo-optional">{{{{example_nuance{suffix}}}}}</p>
        <details class="mnemo-translation mnemo-disclosure mnemo-optional">
          <summary class="mnemo-section-label">TRANSLATION</summary>
          <p>{{{{example_sentence_translation{suffix}}}}}</p>
        </details>
      </section>"""


def main() -> None:
    fields = invoke("modelFieldNames", modelName=MODEL_NAME)
    if fields != EXPECTED_READING_FIELDS:
        if fields == EXPECTED_FIELDS and not invoke("findNotes", query=f'note:"{MODEL_NAME}"'):
            for field in READING_EXTRA_FIELDS:
                invoke("modelFieldAdd", modelName=MODEL_NAME, fieldName=field)
            fields = invoke("modelFieldNames", modelName=MODEL_NAME)
        if fields != EXPECTED_READING_FIELDS:
            raise RuntimeError(
                f"Refusing to update {MODEL_NAME}: expected the original empty 21-field or final 38-field schema."
            )

    reading_examples = "\n".join(
        READING_EXAMPLE.format(index=index, suffix="" if index == 1 else f"_{index}")
        for index in range(1, 7)
    )
    invoke("updateModelTemplates", model={
        "name": MODEL_NAME,
        "templates": {"Card 1": {"Front": FRONT, "Back": BACK.replace("{reading_examples}", reading_examples)}},
    })
    invoke("updateModelStyling", model={"name": MODEL_NAME, "css": CSS})

    responses = "\n".join(
        OUTPUT_RESPONSE.format(rank=f"{index:02d}", suffix="" if index == 1 else f"_{index}")
        for index in range(1, 4)
    )
    output_templates = {"Output 1": {"Front": OUTPUT_FRONT, "Back": OUTPUT_BACK.format(responses=responses)}}
    if OUTPUT_MODEL_NAME not in invoke("modelNames"):
        invoke("createModel", modelName=OUTPUT_MODEL_NAME, inOrderFields=OUTPUT_FIELDS, css=CSS, cardTemplates=[{
            "Name": "Output 1",
            "Front": OUTPUT_FRONT,
            "Back": output_templates["Output 1"]["Back"],
        }], isCloze=False)
    else:
        existing_fields = invoke("modelFieldNames", modelName=OUTPUT_MODEL_NAME)
        if set(existing_fields) != set(OUTPUT_FIELDS):
            notes = invoke("findNotes", query=f'note:"{OUTPUT_MODEL_NAME}"')
            if notes:
                raise RuntimeError(f"Refusing to resize non-empty {OUTPUT_MODEL_NAME}.")
            for field in existing_fields:
                if field not in OUTPUT_FIELDS:
                    invoke("modelFieldRemove", modelName=OUTPUT_MODEL_NAME, fieldName=field)
            if set(invoke("modelFieldNames", modelName=OUTPUT_MODEL_NAME)) != set(OUTPUT_FIELDS):
                raise RuntimeError(f"Unable to reduce {OUTPUT_MODEL_NAME} to its Output fields.")
        invoke("updateModelTemplates", model={"name": OUTPUT_MODEL_NAME, "templates": output_templates})
        invoke("updateModelStyling", model={"name": OUTPUT_MODEL_NAME, "css": CSS})

    if set(invoke("modelFieldNames", modelName=OUTPUT_MODEL_NAME)) != set(OUTPUT_FIELDS):
        raise RuntimeError(f"Output template update unexpectedly changed {OUTPUT_MODEL_NAME} fields.")
    print(f"Updated {MODEL_NAME} and installed {OUTPUT_MODEL_NAME} without changing Reading fields.")


if __name__ == "__main__":
    main()
