import { useState } from 'react'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { Accordion, AccordionDetails, AccordionSummary, Button, ToggleButton, ToggleButtonGroup } from '@mui/material'
import './GlyphPreview.css'

interface GlyphPreviewProps {
  onBack: () => void
}

type CardFace = 'front' | 'back'
type CardTemplate = 'listening' | 'reading' | 'output'
type Language = 'zh' | 'ja'
type ReadingPresentation = 'ruby' | 'separate'

interface ReadingPart {
  text: string
  reading?: string
}

interface OutputAnswer {
  parts: ReadingPart[]
  nuance: string
}

interface GlyphNoteFields {
  index: string
  vocab: string
  vocab_reading: string
  source_language_definition: string
  target_language_definition: string
  part_of_speech: string
  vocab_ruby: string
  example_sentence: string
  example_sentence_translation: string
  example_sentence_2: string
  example_sentence_translation_2: string
  example_sentence_3: string
  example_sentence_translation_3: string
  vocab_audio: string
  example_audio: string
  note_short: string
  note_full: string
  cloze_before: string
  cloze_inside: string
  cloze_after: string
  context: string
}

interface ExampleSample {
  parts: ReadingPart[]
  translation: string
}

interface CardSample {
  languageName: string
  languageLabel: string
  htmlLanguage: string
  fields: GlyphNoteFields
  expressionParts: ReadingPart[]
  examples: [ExampleSample, ExampleSample, ExampleSample]
  alternateExpression?: string
  readingLabel: string
  readingPresentation: ReadingPresentation
  outputAnswers: OutputAnswer[]
}

function renderAnnotatedText(parts: ReadingPart[], showRuby: boolean) {
  return parts.map((part, partIndex) => (
    <span key={partIndex}>
      {showRuby && part.reading ? (
        <ruby>{part.text}<rt>{part.reading}</rt></ruby>
      ) : part.text}
    </span>
  ))
}

const samples: Record<Language, CardSample> = {
  zh: {
    languageName: 'Chinese',
    languageLabel: 'ZH',
    htmlLanguage: 'zh-Hant',
    fields: {
      index: '01',
      vocab: '便宜',
      vocab_reading: 'piányi',
      source_language_definition: 'inexpensive; cheap',
      target_language_definition: '價格低；不貴',
      part_of_speech: '形容詞',
      vocab_ruby: '<ruby>便宜<rt>piányi</rt></ruby>',
      example_sentence: '這家店的咖啡很便宜。',
      example_sentence_translation: 'Coffee at this shop is inexpensive.',
      example_sentence_2: '這家咖啡店的價格很實惠。',
      example_sentence_translation_2: 'This coffee shop has very reasonable prices.',
      example_sentence_3: '這裡的東西不貴，品質也很好。',
      example_sentence_translation_3: 'Things here are not expensive, and the quality is good too.',
      vocab_audio: '[sound:zh-bianyi.mp3]',
      example_audio: '[sound:zh-bianyi-example.mp3]',
      note_short: 'Often used for prices; it can sound blunt when describing people.',
      note_full: '便宜 describes a low price. 實惠 is often more positive and suggests good value for the price. Use 不貴 for a softer, conversational way to say something is not expensive.',
      cloze_before: '這家咖啡店的價格很',
      cloze_inside: '實惠',
      cloze_after: '。',
      context: 'This coffee shop is cheap.',
    },
    expressionParts: [{ text: '便宜', reading: 'piányi' }],
    examples: [
      {
        parts: [
          { text: '這', reading: 'zhè' },
          { text: '家', reading: 'jiā' },
          { text: '店', reading: 'diàn' },
          { text: '的', reading: 'de' },
          { text: '咖啡', reading: 'kā fēi' },
          { text: '很', reading: 'hěn' },
          { text: '便宜', reading: 'piányi' },
          { text: '。' },
        ],
        translation: 'Coffee at this shop is inexpensive.',
      },
      {
        parts: [
          { text: '這', reading: 'zhè' },
          { text: '家', reading: 'jiā' },
          { text: '咖啡', reading: 'kā fēi' },
          { text: '店', reading: 'diàn' },
          { text: '的', reading: 'de' },
          { text: '價格', reading: 'jià gé' },
          { text: '很', reading: 'hěn' },
          { text: '實惠', reading: 'shí huì' },
          { text: '。' },
        ],
        translation: 'This coffee shop has very reasonable prices.',
      },
      {
        parts: [
          { text: '這裡', reading: 'zhè lǐ' },
          { text: '的', reading: 'de' },
          { text: '東西', reading: 'dōng xī' },
          { text: '不貴', reading: 'bú guì' },
          { text: '，' },
          { text: '品質', reading: 'pǐn zhí' },
          { text: '也', reading: 'yě' },
          { text: '很好', reading: 'hěn hǎo' },
          { text: '。' },
        ],
        translation: 'Things here are not expensive, and the quality is good too.',
      },
    ],
    alternateExpression: '便宜',
    readingLabel: 'PINYIN',
    readingPresentation: 'ruby',
    outputAnswers: [
      {
        parts: [
          { text: '這', reading: 'zhè' },
          { text: '家', reading: 'jiā' },
          { text: '咖啡', reading: 'kā fēi' },
          { text: '店', reading: 'diàn' },
          { text: '很', reading: 'hěn' },
          { text: '便宜', reading: 'piányi' },
          { text: '。' },
        ],
        nuance: 'Direct and conversational.',
      },
      {
        parts: [
          { text: '這', reading: 'zhè' },
          { text: '家', reading: 'jiā' },
          { text: '咖啡', reading: 'kā fēi' },
          { text: '店', reading: 'diàn' },
          { text: '的', reading: 'de' },
          { text: '價格', reading: 'jià gé' },
          { text: '很', reading: 'hěn' },
          { text: '實惠', reading: 'shí huì' },
          { text: '。' },
        ],
        nuance: 'More positive: the prices are good value.',
      },
    ],
  },
  ja: {
    languageName: 'Japanese',
    languageLabel: 'JA',
    htmlLanguage: 'ja',
    fields: {
      index: '01',
      vocab: '安い',
      vocab_reading: 'やすい',
      source_language_definition: 'inexpensive; cheap',
      target_language_definition: '値段が低いこと。',
      part_of_speech: 'い形容詞',
      vocab_ruby: '安[やす]い',
      example_sentence: 'この喫茶店は安いです。',
      example_sentence_translation: 'This coffee shop is inexpensive.',
      example_sentence_2: 'この店は値段が手頃です。',
      example_sentence_translation_2: 'This shop has reasonable prices.',
      example_sentence_3: 'このカフェは安くて、雰囲気もいいです。',
      example_sentence_translation_3: 'This cafe is inexpensive and has a nice atmosphere.',
      vocab_audio: '[sound:ja-yasui.mp3]',
      example_audio: '[sound:ja-yasui-example.mp3]',
      note_short: '安い is direct; 手頃 emphasizes a reasonable or manageable price.',
      note_full: '安い describes something with a low price. Depending on context, it can sound blunt. 手頃 is useful when you want to say a price is reasonable, while お得 emphasizes getting good value.',
      cloze_before: 'この店は値段が',
      cloze_inside: '手頃',
      cloze_after: 'です。',
      context: 'This coffee shop is cheap.',
    },
    expressionParts: [{ text: '安', reading: 'やす' }, { text: 'い' }],
    examples: [
      {
        parts: [
          { text: 'この' },
          { text: '喫茶店', reading: 'きっさてん' },
          { text: 'は' },
          { text: '安', reading: 'やす' },
          { text: 'いです。' },
        ],
        translation: 'This coffee shop is inexpensive.',
      },
      {
        parts: [
          { text: 'この' },
          { text: '店', reading: 'みせ' },
          { text: 'は' },
          { text: '値段', reading: 'ねだん' },
          { text: 'が' },
          { text: '手頃', reading: 'てごろ' },
          { text: 'です。' },
        ],
        translation: 'This shop has reasonable prices.',
      },
      {
        parts: [
          { text: 'この' },
          { text: 'カフェは' },
          { text: '安', reading: 'やす' },
          { text: 'くて、' },
          { text: '雰囲気', reading: 'ふんいき' },
          { text: 'もいいです。' },
        ],
        translation: 'This cafe is inexpensive and has a nice atmosphere.',
      },
    ],
    readingLabel: 'HIRAGANA',
    readingPresentation: 'ruby',
    outputAnswers: [
      {
        parts: [
          { text: 'この' },
          { text: '喫茶店', reading: 'きっさてん' },
          { text: 'は' },
          { text: '安', reading: 'やす' },
          { text: 'い。' },
        ],
        nuance: 'Direct and conversational.',
      },
      {
        parts: [
          { text: 'この' },
          { text: '店', reading: 'みせ' },
          { text: 'は' },
          { text: '値段', reading: 'ねだん' },
          { text: 'が' },
          { text: '手頃', reading: 'てごろ' },
          { text: 'だ。' },
        ],
        nuance: 'Emphasizes that the price is reasonable.',
      },
    ],
  },
}

const templates: Array<{ id: CardTemplate; label: string }> = [
  { id: 'listening', label: 'Listening' },
  { id: 'reading', label: 'Reading' },
  { id: 'output', label: 'Output' },
]

export function GlyphPreview({ onBack }: GlyphPreviewProps) {
  const [face, setFace] = useState<CardFace>('front')
  const [template, setTemplate] = useState<CardTemplate>('listening')
  const [language, setLanguage] = useState<Language>('zh')
  const sample = samples[language]

  const selectTemplate = (nextTemplate: CardTemplate) => {
    setTemplate(nextTemplate)
    setFace('front')
  }

  const selectLanguage = (nextLanguage: Language) => {
    setLanguage(nextLanguage)
    setFace('front')
  }

  return (
    <main className="glyph-lab">
      <header className="glyph-lab-header">
        <Button className="glyph-back" onClick={onBack} startIcon={<ArrowLeft size={16} aria-hidden="true" />}>
          Dictionary
        </Button>
        <p className="glyph-kicker">GLYPH / CARD STUDY</p>
        <h1>{sample.languageName} {templates.find(item => item.id === template)?.label}</h1>
        <p className="glyph-subtitle">Card design study · no Anki changes</p>
      </header>

      <div className="glyph-control-group glyph-template-group">
        <p className="glyph-control-label">CARD TEMPLATE</p>
        <ToggleButtonGroup
          className="glyph-controls"
          exclusive
          value={template}
          onChange={(_, value: CardTemplate | null) => { if (value) selectTemplate(value) }}
          aria-label="Card template"
          size="small"
        >
          {templates.map(item => <ToggleButton key={item.id} value={item.id}>{item.label}</ToggleButton>)}
        </ToggleButtonGroup>
      </div>

      <div className="glyph-control-row">
        <div className="glyph-control-group">
          <p className="glyph-control-label">LANGUAGE</p>
          <ToggleButtonGroup
            className="glyph-controls"
            exclusive
            value={language}
            onChange={(_, value: Language | null) => { if (value) selectLanguage(value) }}
            aria-label="Card language"
            size="small"
          >
            <ToggleButton value="zh">Chinese</ToggleButton>
            <ToggleButton value="ja">Japanese</ToggleButton>
          </ToggleButtonGroup>
        </div>
        <div className="glyph-control-group">
          <p className="glyph-control-label">CARD SIDE</p>
          <ToggleButtonGroup
            className="glyph-controls"
            exclusive
            value={face}
            onChange={(_, value: CardFace | null) => { if (value) setFace(value) }}
            aria-label="Card side"
            size="small"
          >
            <ToggleButton value="front">Front</ToggleButton>
            <ToggleButton value="back">Back</ToggleButton>
          </ToggleButtonGroup>
        </div>
      </div>

      <section className={`glyph-card glyph-card-${face}`} aria-label={`${face} of ${sample.languageName} ${template} card`}>
        <div className="glyph-card-topline">
          <span>#{sample.fields.index}</span>
          <span>{sample.fields.part_of_speech}</span>
          <span>{sample.languageLabel} · {template.toUpperCase()}</span>
        </div>

        {face === 'front' ? (
          <div className="glyph-front-content">
            {template === 'listening' && (
              <>
                <p className="glyph-prompt-label">LISTEN</p>
                <div className="glyph-audio-mark" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <div className="glyph-audio-references">
                  <span>Expression · {sample.fields.vocab_audio}</span>
                  <span>Example · {sample.fields.example_audio}</span>
                </div>
              </>
            )}
            {template === 'reading' && (
              <>
                <p className="glyph-prompt-label">READ THE EXPRESSION</p>
                <p lang={sample.htmlLanguage} className="glyph-reading-front glyph-ruby">{sample.fields.vocab}</p>
                {sample.alternateExpression && sample.alternateExpression !== sample.fields.vocab && (
                  <p className="glyph-alternate-front">{sample.alternateExpression}</p>
                )}
              </>
            )}
            {template === 'output' && (
              <div className="glyph-output-prompt">
                <p className="glyph-prompt-label">EXPRESS THIS IN {sample.languageLabel}</p>
                <p lang="en">{sample.fields.context}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="glyph-back-content">
            {template === 'output' ? (
              <div className="glyph-output-answers">
                <span className="glyph-section-label">SAMPLE RESPONSES</span>
                {sample.outputAnswers.map((answer, answerIndex) => (
                  <div className="glyph-output-answer" key={answerIndex}>
                    <p lang={sample.htmlLanguage} className="glyph-sentence glyph-ruby">
                      {renderAnnotatedText(answer.parts, sample.readingPresentation === 'ruby')}
                    </p>
                    <p className="glyph-output-nuance">{answer.nuance}</p>
                  </div>
                ))}
                <p className="glyph-cloze-result">
                  {sample.fields.cloze_before}<strong>{sample.fields.cloze_inside}</strong>{sample.fields.cloze_after}
                </p>
              </div>
            ) : (
              <>
                <div className="glyph-expression-row">
                  <span lang={sample.htmlLanguage} className="glyph-expression glyph-ruby">
                    {renderAnnotatedText(sample.expressionParts, sample.readingPresentation === 'ruby')}
                  </span>
                  {sample.alternateExpression && sample.alternateExpression !== sample.fields.vocab && (
                    <span className="glyph-simplified">{sample.alternateExpression}</span>
                  )}
                </div>
                {sample.readingPresentation === 'separate' && (
                  <p className="glyph-reading">
                    <span className="glyph-reading-label">{sample.readingLabel}</span>
                    {sample.fields.vocab_reading}
                  </p>
                )}
                <div className="glyph-definition-pair">
                  <div className="glyph-definition">
                    <span className="glyph-section-label">SOURCE LANGUAGE</span>
                    <p>{sample.fields.source_language_definition}</p>
                  </div>
                  <div className="glyph-definition">
                    <span className="glyph-section-label">TARGET LANGUAGE</span>
                    <p lang={sample.htmlLanguage}>{sample.fields.target_language_definition}</p>
                  </div>
                </div>
                <div className="glyph-examples">
                  {sample.examples.map((example, exampleIndex) => (
                    <div className="glyph-example" key={exampleIndex}>
                      <span className="glyph-section-label">EXAMPLE {exampleIndex + 1}</span>
                      <p lang={sample.htmlLanguage} className="glyph-sentence glyph-ruby">
                        {renderAnnotatedText(example.parts, sample.readingPresentation === 'ruby')}
                      </p>
                      <p className="glyph-translation">{example.translation}</p>
                      {exampleIndex === 0 && <span className="glyph-audio-inline">{sample.fields.example_audio}</span>}
                    </div>
                  ))}
                </div>
                <p className="glyph-note-short">{sample.fields.note_short}</p>
                <Accordion className="glyph-note-details" disableGutters elevation={0}>
                  <AccordionSummary expandIcon={<ChevronDown size={18} aria-hidden="true" />}>Full note</AccordionSummary>
                  <AccordionDetails><p>{sample.fields.note_full}</p></AccordionDetails>
                </Accordion>
                <p className="glyph-context">
                  <span className="glyph-section-label">CONTEXT</span>
                  <span>{sample.fields.context}</span>
                </p>
              </>
            )}
          </div>
        )}

        <div className="glyph-card-footer">
          <span>{face === 'front' ? '01 / PROMPT' : '02 / ANSWER'}</span>
          <span>MNEMO × GLYPH</span>
        </div>
      </section>

      <p className="glyph-preview-note">
        This is a visual study of possible Glyph templates, not the current Anki templates.
      </p>

      <Accordion className="glyph-fields-panel" defaultExpanded disableGutters>
        <AccordionSummary expandIcon={<ChevronDown size={18} aria-hidden="true" />}>Sample note data · {Object.keys(sample.fields).length} populated fields</AccordionSummary>
        <AccordionDetails>
          <dl>
            {Object.entries(sample.fields).map(([fieldName, value]) => (
              <div className="glyph-field-row" key={fieldName}>
                <dt>{fieldName}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="glyph-fields-disclaimer">Sound values are sample filenames; audio files are not included.</p>
        </AccordionDetails>
      </Accordion>
    </main>
  )
}