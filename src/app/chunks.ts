// A turn as short chunks, each its Chinese with its own English (calm transcript, "Chunks").
//
// STAND-IN. The core worker is adding chunking and chunk-by-chunk English alignment to `src/core`
// (docs/learning-core.md, "Calm transcript"). Until then: a chunk is one sentence, the k-th Chinese sentence
// goes with the k-th English sentence, and a chunk closes once both of its sentences are complete (another
// sentence has begun after them, or the text is final). A closed chunk is frozen by the caller and never
// re-breaks. Splitting a long sentence at a clause, and aligning by meaning rather than by count, are the
// core's to add.

import type { LineWord, TranscriptChunk } from '../ui'
import { splitEnglish } from './liveFeed'

interface Sentence {
  readonly start: number
  readonly end: number
  readonly text: string
  /** Its end mark is in and more text follows (or the text is final). */
  readonly complete: boolean
}

const ZH_END = '。？！?!；;…'
const EN_END = '.?!…'
const CLOSERS = '"”’)」』'

/** Sentences of `text`; a sentence is complete when text follows its end mark (or `final`). */
export function sentences(text: string, ends: string, final: boolean, stableEnd = text.length): Sentence[] {
  const out: Sentence[] = []
  let start = 0
  let i = 0
  while (i < text.length) {
    if (ends.includes(text[i]!)) {
      let end = i + 1
      while (end < text.length && (CLOSERS.includes(text[end]!) || ends.includes(text[end]!))) end++
      const rest = text.slice(end)
      const followed = rest.trim() !== ''
      // Chinese runs words together: a sentence end inside the still-revising tail is not trusted yet.
      if (end <= stableEnd) {
        out.push({ start, end, text: text.slice(start, end), complete: followed || final })
        while (end < text.length && text[end] === ' ') end++
        start = end
        i = end
        continue
      }
    }
    i++
  }
  if (start < text.length && text.slice(start).trim() !== '') out.push({ start, end: text.length, text: text.slice(start), complete: final })
  return out
}

export interface ChunkInput {
  readonly turnId: string
  readonly owner: boolean
  readonly chinese: string
  readonly chineseFinal: boolean
  /** Characters before this offset no longer change. */
  readonly chineseStable: number
  readonly english: string
  readonly englishFinal: boolean
  /** The turn's words, with ids `${turnId}:${start}`. */
  readonly words: readonly LineWord[]
}

/** The chunks of a turn, newly computed. The caller keeps closed chunks from before (they never change). */
export function chunkTurn(input: ChunkInput): TranscriptChunk[] {
  const zh = sentences(input.chinese, ZH_END, input.chineseFinal, input.chineseStable)
  const en = sentences(input.english, EN_END, input.englishFinal)
  const count = Math.max(zh.length, en.length, 1)
  const startOf = (word: LineWord) => Number(word.id.slice(word.id.lastIndexOf(':') + 1))
  const chunks: TranscriptChunk[] = []
  for (let k = 0; k < count; k++) {
    const z = zh[k]
    // The last chunk takes whatever English is left (the translation can run ahead of or behind the Chinese).
    const englishParts = k === count - 1 ? en.slice(k) : en[k] !== undefined ? [en[k]!] : []
    const englishText = englishParts.map((p) => p.text.trim()).join(' ')
    const englishComplete = englishParts.length > 0 && englishParts.every((p) => p.complete)
    const closed = z !== undefined && z.complete && englishComplete && k < count - 1 ? true : input.chineseFinal && input.englishFinal
    const words = z === undefined ? [] : input.words.filter((w) => startOf(w) >= z.start && startOf(w) < z.end)
    const { english, englishPartial } = splitEnglish(englishText, closed || englishComplete)
    chunks.push({
      id: `${input.turnId}#${k}`,
      words,
      english,
      ...(englishPartial === undefined ? {} : { englishPartial }),
      closed,
    })
  }
  return chunks
}
