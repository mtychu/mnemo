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
  translation: string
  reading: string
  nuance: string
}

interface GlyphNoteFields {
  index: string
  vocab: string
  vocab_reading: string
  vocab_simplified: string
  vocab_zhuyin: string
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
  example_sentence_pinyin: string
  example_sentence_zhuyin: string
  example_sentence_pinyin_2: string
  example_sentence_zhuyin_2: string
  example_sentence_pinyin_3: string
  example_sentence_zhuyin_3: string
  example_sentence_4: string
  example_sentence_translation_4: string
  example_sentence_pinyin_4: string
  example_sentence_zhuyin_4: string
  example_audio_4: string
  example_sentence_5: string
  example_sentence_translation_5: string
  example_sentence_pinyin_5: string
  example_sentence_zhuyin_5: string
  example_audio_5: string
  example_sentence_6: string
  example_sentence_translation_6: string
  example_sentence_pinyin_6: string
  example_sentence_zhuyin_6: string
  example_audio_6: string
  vocab_audio: string
  example_audio: string
  example_audio_2: string
  example_audio_3: string
  note_short: string
  note_full: string
  nuance_target: string
  nuance_source_language: string
  nuance_target_language: string
  cloze_before: string
  cloze_inside: string
  cloze_after: string
  context: string
  output_prompt: string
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
  examples: [ExampleSample, ExampleSample, ExampleSample, ExampleSample, ExampleSample, ExampleSample]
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
      vocab_simplified: 'N/A',
      vocab_zhuyin: 'ㄆㄧㄢˊ ㄧ˙',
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
      example_sentence_pinyin: 'Zhè jiā diàn de kā fēi hěn piányi.',
      example_sentence_zhuyin: 'ㄓㄜˋ ㄐㄧㄚ ㄉㄧㄢˋ ㄉㄜ ˙ㄎㄚ ㄈㄟ ㄏㄣˇ ㄆㄧㄢˊ ㄧ˙',
      example_sentence_pinyin_2: 'Zhè jiā kā fēi diàn de jià gé hěn shí huì.',
      example_sentence_zhuyin_2: 'ㄓㄜˋ ㄐㄧㄚ ㄎㄚ ㄈㄟ ㄉㄧㄢˋ ㄉㄜ ㄐㄧㄚˋ ㄍㄜˊ ㄏㄣˇ ㄕˊ ㄏㄨㄟˋ',
      example_sentence_pinyin_3: 'Zhè lǐ de dōng xī bú guì, pǐn zhí yě hěn hǎo.',
      example_sentence_zhuyin_3: 'ㄓㄜˋ ㄌㄧˇ ㄉㄜ ㄉㄨㄥ ㄒㄧ ㄅㄨˊ ㄍㄨㄟˋ ㄆㄧㄣˇ ㄓˊ ㄧㄝˇ ㄏㄣˇ ㄏㄠˇ',
      example_sentence_4: '這個價錢算便宜，先買一小包試試。',
      example_sentence_translation_4: 'That price is inexpensive; buy a small pack to try first.',
      example_sentence_pinyin_4: 'Zhè ge jià qián suàn piányi, xiān mǎi yì xiǎo bāo shì shi.',
      example_sentence_zhuyin_4: 'ㄓㄜˋ ㄍㄜ ㄐㄧㄚˋ ㄑㄧㄢˊ ㄙㄨㄢˋ ㄆㄧㄢˊ ㄧ˙， ㄒㄧㄢ ㄇㄞˇ ㄧˋ ㄒㄧㄠˇ ㄅㄠ ㄕˋ ㄕ˙',
      example_audio_4: 'N/A',
      example_sentence_5: '便宜的東西不一定划算，要看耐不耐用。',
      example_sentence_translation_5: 'Cheap things are not always good value; durability matters.',
      example_sentence_pinyin_5: 'Piányi de dōng xi bù yí dìng huá suàn, yào kàn nài bú nài yòng.',
      example_sentence_zhuyin_5: 'ㄆㄧㄢˊ ㄧ˙ ㄉㄜ ˙ㄉㄨㄥ ㄒㄧ ㄅㄨˊ ㄧˊ ㄉㄧㄥˋ ㄏㄨㄚˊ ㄙㄨㄢˋ， ㄧㄠˋ ㄎㄢˋ ㄋㄞˋ ㄅㄨˊ ㄋㄞˋ ㄩㄥˋ',
      example_audio_5: 'N/A',
      example_sentence_6: '我只挑便宜但可信的店家。',
      example_sentence_translation_6: 'I only choose shops that are inexpensive but trustworthy.',
      example_sentence_pinyin_6: 'Wǒ zhǐ tiāo piányi dàn kě xìn de diàn jiā.',
      example_sentence_zhuyin_6: 'ㄨㄛˇ ㄓˇ ㄊㄧㄠ ㄆㄧㄢˊ ㄧ˙ ㄉㄢˋ ㄎㄜˇ ㄒㄧㄣˋ ㄉㄜ ㄉㄧㄢˋ ㄐㄧㄚ',
      example_audio_6: 'N/A',
      vocab_audio: '[sound:zh-bianyi.mp3]',
      example_audio: '[sound:zh-bianyi-example.mp3]',
      example_audio_2: 'N/A',
      example_audio_3: 'N/A',
      note_short: 'Often used for prices; it can sound blunt when describing people.',
      note_full: 'Compare 實惠 for a more positive sense of value and 不貴 for softer everyday phrasing.',
      nuance_target: '便宜多用來形容價格；用在人身上時，語氣可能顯得直接或失禮。',
      nuance_source_language: 'EN',
      nuance_target_language: 'ZH',
      cloze_before: '這家咖啡店的價格很',
      cloze_inside: '實惠',
      cloze_after: '。',
      context: 'Ordering at a café and finishing the order.',
      output_prompt: 'That’s it for now.',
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
      {
        parts: [{ text: '這個價錢算便宜，先買一小包試試。' }],
        translation: 'That price is inexpensive; buy a small pack to try first.',
      },
      {
        parts: [{ text: '便宜的東西不一定划算，要看耐不耐用。' }],
        translation: 'Cheap things are not always good value; durability matters.',
      },
      {
        parts: [{ text: '我只挑便宜但可信的店家。' }],
        translation: 'I only choose shops that are inexpensive but trustworthy.',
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
        translation: 'Coffee at this shop is inexpensive.',
        reading: 'zhè jiā kā fēi diàn hěn piányi',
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
        translation: 'This coffee shop’s prices are reasonable.',
        reading: 'zhè jiā kā fēi diàn de jià gé hěn shí huì',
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
      vocab_simplified: 'N/A',
      vocab_zhuyin: 'N/A',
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
      example_sentence_pinyin: 'N/A',
      example_sentence_zhuyin: 'N/A',
      example_sentence_pinyin_2: 'N/A',
      example_sentence_zhuyin_2: 'N/A',
      example_sentence_pinyin_3: 'N/A',
      example_sentence_zhuyin_3: 'N/A',
      example_sentence_4: 'N/A',
      example_sentence_translation_4: 'N/A',
      example_sentence_pinyin_4: 'N/A',
      example_sentence_zhuyin_4: 'N/A',
      example_audio_4: 'N/A',
      example_sentence_5: 'N/A',
      example_sentence_translation_5: 'N/A',
      example_sentence_pinyin_5: 'N/A',
      example_sentence_zhuyin_5: 'N/A',
      example_audio_5: 'N/A',
      example_sentence_6: 'N/A',
      example_sentence_translation_6: 'N/A',
      example_sentence_pinyin_6: 'N/A',
      example_sentence_zhuyin_6: 'N/A',
      example_audio_6: 'N/A',
      vocab_audio: '[sound:ja-yasui.mp3]',
      example_audio: '[sound:ja-yasui-example.mp3]',
      example_audio_2: 'N/A',
      example_audio_3: 'N/A',
      note_short: '安い is direct; 手頃 emphasizes a reasonable or manageable price.',
      note_full: 'Use 手頃 for a reasonable price and お得 when emphasizing good value.',
      nuance_target: '安いは直接的です。手頃は価格が妥当であることを強調します。',
      nuance_source_language: 'EN',
      nuance_target_language: 'JA',
      cloze_before: 'この店は値段が',
      cloze_inside: '手頃',
      cloze_after: 'です。',
      context: 'Ordering at a café and finishing the order.',
      output_prompt: 'That’s it for now.',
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
      {
        parts: [{ text: '値段', reading: 'ねだん' }, { text: 'は手頃ですが、品質' , reading: 'てごろですが、ひんしつ' }, { text: 'も良いです。' }],
        translation: 'The price is reasonable, and the quality is good too.',
      },
      {
        parts: [{ text: '安', reading: 'やす' }, { text: 'いだけで選ぶと、すぐ壊れることがあります。' }],
        translation: 'Choosing only because it is cheap can mean it breaks quickly.',
      },
      {
        parts: [{ text: 'この店は安くて、サービスも良いです。' }],
        translation: 'This shop is inexpensive, and the service is good too.',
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
        translation: 'This coffee shop is inexpensive.',
        reading: 'このきっさてんはやすい。',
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
        translation: 'This shop’s prices are reasonable.',
        reading: 'このみせはねだんがてごろだ。',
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

const japaneseReadingFields = [
  'index', 'vocab', 'vocab_reading', 'source_language_definition', 'target_language_definition',
  'part_of_speech', 'vocab_ruby', 'example_sentence', 'example_sentence_translation',
  'example_sentence_2', 'example_sentence_translation_2', 'example_sentence_3',
  'example_sentence_translation_3', 'vocab_audio', 'example_audio', 'note_short', 'note_full',
  'cloze_before', 'cloze_inside', 'cloze_after', 'context', 'example_sentence_reading',
  'example_sentence_reading_2', 'example_sentence_reading_3', 'example_sentence_reading_4',
  'example_sentence_reading_5', 'example_sentence_reading_6', 'example_sentence_4',
  'example_sentence_translation_4', 'example_audio_4', 'example_sentence_5',
  'example_sentence_translation_5', 'example_audio_5', 'example_sentence_6',
  'example_sentence_translation_6', 'example_audio_6', 'example_audio_2', 'example_audio_3',
]

function previewFields(sample: CardSample, language: Language, template: CardTemplate): Record<string, string> {
  if (template === 'output') {
    const fields: Record<string, string> = {
      index: sample.fields.index,
      part_of_speech: sample.fields.part_of_speech,
      output_prompt: sample.fields.output_prompt,
      context: sample.fields.context,
      note_full: sample.fields.note_full,
    }
    for (let index = 0; index < 3; index += 1) {
      const suffix = index === 0 ? '' : `_${index + 1}`
      const sentence = index < sample.outputAnswers.length
        ? sample.outputAnswers[index].parts.map(part => part.text).join('')
        : 'N/A'
      fields[`example_sentence${suffix}`] = sentence
      fields[`example_sentence_translation${suffix}`] = sample.outputAnswers[index]?.translation ?? 'N/A'
      fields[language === 'ja' ? `example_sentence_reading${suffix}` : `example_sentence_pinyin${suffix}`] = sample.outputAnswers[index]?.reading ?? 'N/A'
      fields[`example_audio${suffix}`] = index === 0 ? sample.fields.example_audio : 'N/A'
      fields[`example_nuance${suffix}`] = sample.outputAnswers[index]?.nuance ?? 'N/A'
      if (language === 'zh') fields[`example_sentence_zhuyin${suffix}`] = 'N/A'
    }
    return fields
  }

  const fields = { ...sample.fields } as Record<string, string>
  delete fields.output_prompt
  if (language === 'ja') {
    const readingFields: Record<string, string> = { ...fields }
    sample.examples.forEach((example, index) => {
      const suffix = index === 0 ? '' : `_${index + 1}`
      readingFields[`example_sentence${suffix}`] = example.parts.map(part => part.text).join('')
      readingFields[`example_sentence_translation${suffix}`] = example.translation
      readingFields[`example_sentence_reading${suffix}`] = example.parts.map(part => part.reading ?? part.text).join('')
      if (index > 0) readingFields[`example_audio${suffix}`] = 'N/A'
    })
    return Object.fromEntries(japaneseReadingFields.map(field => [field, readingFields[field] ?? 'N/A']))
  }
  return fields
}

export function GlyphPreview({ onBack }: GlyphPreviewProps) {
  const [face, setFace] = useState<CardFace>('front')
  const [template, setTemplate] = useState<CardTemplate>('reading')
  const [language, setLanguage] = useState<Language>('zh')
  const sample = samples[language]
  const visibleExamples = sample.examples
  const visibleFields = previewFields(sample, language, template)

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
        <p className="glyph-subtitle">Reading and Output mirror the live Chinese and Japanese Glyph models · Listening remains a future design</p>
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
                {sample.fields.vocab_simplified !== 'N/A' && sample.fields.vocab_simplified !== sample.fields.vocab && (
                  <p className="glyph-alternate-front">({sample.fields.vocab_simplified})</p>
                )}
                <p className="glyph-reading-example" lang={sample.htmlLanguage}>{sample.fields.example_sentence}</p>
              </>
            )}
            {template === 'output' && (
              <div className="glyph-output-prompt">
                <p className="glyph-prompt-label">EXPRESS THIS IN {sample.languageLabel}</p>
                <p lang="en">{sample.fields.output_prompt}</p>
                <p className="glyph-output-context" lang="en">{sample.fields.context}</p>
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
                    <div className="glyph-output-answer-heading"><span>{String(answerIndex + 1).padStart(2, '0')}</span></div>
                    <p lang={sample.htmlLanguage} className="glyph-sentence glyph-ruby">
                      {renderAnnotatedText(answer.parts, sample.readingPresentation === 'ruby')}
                    </p>
                    <p className="glyph-output-reading" lang={sample.htmlLanguage}>{answer.reading}</p>
                    <p className="glyph-output-nuance">{answer.nuance}</p>
                    <Accordion className="glyph-example-translation" disableGutters elevation={0}>
                      <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>TRANSLATION</AccordionSummary>
                      <AccordionDetails><p>{answer.translation}</p></AccordionDetails>
                    </Accordion>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="glyph-expression-row">
                  <span lang={sample.htmlLanguage} className="glyph-expression glyph-ruby">
                    {renderAnnotatedText(sample.expressionParts, language === 'ja' && sample.readingPresentation === 'ruby')}
                  </span>
                  {sample.fields.vocab_simplified !== 'N/A' && sample.fields.vocab_simplified !== sample.fields.vocab && (
                    <span className="glyph-simplified">{sample.fields.vocab_simplified}</span>
                  )}
                </div>
                {language === 'zh' ? (
                  <div className="glyph-vocab-pronunciation glyph-vocab-pronunciation-back">
                    <span>{sample.fields.vocab_reading}</span>
                    {sample.fields.vocab_zhuyin !== 'N/A' && <span lang="zh-Bopo">{sample.fields.vocab_zhuyin}</span>}
                  </div>
                ) : sample.readingPresentation === 'separate' && (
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
                  {visibleExamples.map((example, exampleIndex) => (
                    <div className="glyph-example" key={exampleIndex}>
                      <span className="glyph-section-label">EXAMPLE {exampleIndex + 1}</span>
                      <p lang={sample.htmlLanguage} className="glyph-sentence glyph-ruby">
                        {renderAnnotatedText(example.parts, language === 'ja' && sample.readingPresentation === 'ruby')}
                      </p>
                      {language === 'zh' ? (
                        <Accordion className="glyph-example-pronunciation" disableGutters elevation={0}>
                          <AccordionSummary expandIcon={<ChevronDown size={15} aria-hidden="true" />} aria-label={`Pronunciation and translation for example ${exampleIndex + 1}`}>ㄅ</AccordionSummary>
                          <AccordionDetails>
                            <p>{sample.fields[`example_sentence_pinyin${exampleIndex ? `_${exampleIndex + 1}` : ''}` as keyof GlyphNoteFields]}</p>
                            <p lang="zh-Bopo">{sample.fields[`example_sentence_zhuyin${exampleIndex ? `_${exampleIndex + 1}` : ''}` as keyof GlyphNoteFields]}</p>
                            <Accordion className="glyph-example-translation" disableGutters elevation={0}>
                              <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>EN</AccordionSummary>
                              <AccordionDetails><p>{example.translation}</p></AccordionDetails>
                            </Accordion>
                          </AccordionDetails>
                        </Accordion>
                      ) : <p className="glyph-translation">{example.translation}</p>}
                      {exampleIndex === 0 && <span className="glyph-audio-inline">{sample.fields.example_audio}</span>}
                    </div>
                  ))}
                </div>
                <Accordion className="glyph-note-details glyph-nuance-details" disableGutters elevation={0}>
                  <AccordionSummary expandIcon={<ChevronDown size={18} aria-hidden="true" />}>NUANCE</AccordionSummary>
                  <AccordionDetails>
                    <Accordion className="glyph-language-nuance" disableGutters elevation={0}>
                      <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>{sample.fields.nuance_source_language}</AccordionSummary>
                      <AccordionDetails><p>{sample.fields.note_short}</p></AccordionDetails>
                    </Accordion>
                    <Accordion className="glyph-language-nuance" disableGutters elevation={0}>
                      <AccordionSummary expandIcon={<ChevronDown size={14} aria-hidden="true" />}>{sample.fields.nuance_target_language}</AccordionSummary>
                      <AccordionDetails><p lang={sample.htmlLanguage}>{sample.fields.nuance_target}</p></AccordionDetails>
                    </Accordion>
                  </AccordionDetails>
                </Accordion>
                <Accordion className="glyph-note-details" disableGutters elevation={0}>
                  <AccordionSummary expandIcon={<ChevronDown size={18} aria-hidden="true" />}>NOTES</AccordionSummary>
                  <AccordionDetails><p>{sample.fields.note_full !== 'N/A' ? sample.fields.note_full : 'No notes yet.'}</p></AccordionDetails>
                </Accordion>
                {sample.fields.context !== 'N/A' && (
                  <section className="glyph-context">
                    <span className="glyph-section-label">CONTEXT</span>
                    <p>{sample.fields.context}</p>
                  </section>
                )}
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
        Reading and Output mirror the live Glyph models. Listening is retained as a future design.
      </p>

      <Accordion className="glyph-fields-panel" defaultExpanded disableGutters>
        <AccordionSummary expandIcon={<ChevronDown size={18} aria-hidden="true" />}>Sample note data · {Object.keys(visibleFields).length} model fields</AccordionSummary>
        <AccordionDetails>
          <dl>
            {Object.entries(visibleFields).map(([fieldName, value]) => (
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