// The reply on a speaking card laid out as syllable columns (DESIGN-SYSTEM 14.5): one column per
// spoken syllable with its glyph, reading aid and tone; punctuation and non-Chinese text as plain
// columns between them. Pure; `bun test` runs it.

import type { WordView } from '../../core'
import type { ExpectedSyllable, Tone } from './tone'

export type ReplyColumn =
  | {
      readonly kind: 'syllable'
      /** Index into the expected syllables (and the recorder's results). */
      readonly index: number
      readonly text: string
      readonly respelling: string
      readonly pinyin: string
      readonly tone: Tone
    }
  | { readonly kind: 'plain'; readonly text: string }

function toTone(n: number): Tone {
  return n >= 1 && n <= 4 ? (n as Tone) : 5
}

export function replyColumns(words: readonly WordView[]): ReplyColumn[] {
  const out: ReplyColumn[] = []
  let index = 0
  for (const w of words) {
    if (w.kind === 'space') continue
    const chars = [...w.text]
    if (w.readings.length === 0) {
      out.push({ kind: 'plain', text: w.text })
      continue
    }
    // One reading per character; an erhua 儿 has no reading of its own and joins the syllable before it.
    for (let r = 0; r < w.readings.length; r++) {
      const reading = w.readings[r]!
      const last = r === w.readings.length - 1
      const text = last ? chars.slice(r).join('') : chars[r] ?? ''
      out.push({ kind: 'syllable', index: index++, text, respelling: reading.respelling, pinyin: reading.pinyin, tone: toTone(reading.tone) })
    }
  }
  return out
}

export function expectedOf(columns: readonly ReplyColumn[]): ExpectedSyllable[] {
  const out: ExpectedSyllable[] = []
  for (const c of columns) if (c.kind === 'syllable') out.push({ text: c.text, pinyin: c.pinyin, tone: c.tone })
  return out
}
