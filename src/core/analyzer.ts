import { annotate, type AnnotatedToken, type SyllableReading } from './annotate'
import type { Dictionary } from './dict/dictionary'
import { Segmenter } from './segment'

/** Splits and annotates text with one shared dictionary and segmenter. */
export class Analyzer {
  readonly dictionary: Dictionary
  readonly segmenter: Segmenter

  constructor(dictionary: Dictionary) {
    this.dictionary = dictionary
    this.segmenter = new Segmenter(dictionary)
  }

  split(text: string): AnnotatedToken[] {
    return annotate(this.dictionary, this.segmenter.segment(text))
  }

  /** Spoken pinyin of a sentence, words separated by spaces: "bú kèqi". */
  pinyin(text: string): string {
    return joinWords(this.split(text), (token) => token.pinyin)
  }

  /** English-style respelling of a sentence, words separated by spaces: "boo-kuh-chee". */
  respelling(text: string): string {
    return joinWords(this.split(text), (token) => token.respelling)
  }

  /** Every spoken syllable of a word or sentence with pinyin, respelling and tone. */
  syllables(text: string): SyllableReading[] {
    return this.split(text).flatMap((token) => token.readings)
  }
}

function joinWords(tokens: readonly AnnotatedToken[], pick: (token: AnnotatedToken) => string): string {
  return tokens
    .filter((token) => pick(token).length > 0 || token.kind === 'latin' || token.kind === 'number')
    .map((token) => (pick(token).length > 0 ? pick(token) : token.text))
    .join(' ')
}
