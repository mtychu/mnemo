declare module 'pinyin-to-zhuyin' {
  export function p2z(
    text: string,
    options?: { inputHasToneMarks?: boolean; tonemarks?: boolean; convertPunctuation?: boolean },
  ): string
}