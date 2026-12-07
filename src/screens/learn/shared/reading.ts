// The reading of a word or phrase for the reading-aid views on Learn, Phrases and Search. Pure.
// (Sentences become kit transcript words with the app's `toLineWords`, src/app/lineWords.ts.)

import type { WordView } from '../../../core'

/** The reading of a whole word or phrase, syllable by syllable, for the reading-aid views. */
export interface Reading {
  readonly syllables: readonly { readonly text: string; readonly tone: number }[]
  /** Pinyin, words separated by spaces ("chī le ma"). */
  readonly pinyin: string
}

export function readingOf(words: readonly WordView[]): Reading {
  const syllables: { text: string; tone: number }[] = []
  const pinyin: string[] = []
  for (const w of words) {
    for (const r of w.readings) if (r.respelling !== '') syllables.push({ text: r.respelling, tone: r.tone })
    if (w.pinyin !== '') pinyin.push(w.pinyin)
  }
  return { syllables, pinyin: pinyin.join(' ') }
}
