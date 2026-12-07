/**
 * The quick view's "How it sounds" layer (calm-transcript 14.2): one
 * respelled line under a Chinese line, words separated by a space, with each
 * syllable's spoken tone for its pitch line. Derived from the words the line
 * already carries, so it costs no dictionary work; cached per words array, so
 * a paragraph's unchanged chunks cost a map lookup.
 */
import type { SyllableReading } from './annotate'
import type { WordView } from './live'
import type { Tone } from './pinyin'

/** How a spelling is written: the setting `spelling` (Sound it out, Pinyin, Both). */
export type Spelling = 'respelling' | 'pinyin' | 'both'

export interface SoundWord {
  /** The word's offset in its line's stream (to pair it with the word above). */
  readonly start: number
  /** The word as written in the line ("jyow-dz", or "jiǎozi"; in Both, the respelling). */
  readonly text: string
  /** Pinyin, in Both. */
  readonly pinyin: string
  /** One per spoken syllable, in order: its spelling and spoken tone (after tone changes). */
  readonly syllables: readonly { readonly text: string; readonly tone: Tone }[]
}

export interface SoundLine {
  readonly words: readonly SoundWord[]
  /** The words joined with spaces: the line as plain text. */
  readonly text: string
}

const EMPTY: SoundLine = { words: [], text: '' }
const cache: Record<Spelling, WeakMap<readonly WordView[], SoundLine>> = { respelling: new WeakMap(), pinyin: new WeakMap(), both: new WeakMap() }

const syllableText = (reading: SyllableReading, spelling: Spelling) => (spelling === 'pinyin' ? reading.pinyin : reading.respelling)

/** The sound line for a Chinese line's words (`chunk.lead.words` or `chunk.secondary.words`, whichever is Chinese). */
export function soundLine(words: readonly WordView[], spelling: Spelling = 'respelling'): SoundLine {
  if (words.length === 0) return EMPTY
  const hit = cache[spelling].get(words)
  if (hit !== undefined) return hit
  const out: SoundWord[] = []
  for (const word of words) {
    if (word.readings.length > 0) {
      const syllables = word.readings.map((reading) => ({ text: syllableText(reading, spelling), tone: reading.tone }))
      out.push({ start: word.start, text: spelling === 'pinyin' ? word.pinyin : word.respelling, pinyin: spelling === 'both' ? word.pinyin : '', syllables })
    } else if (word.kind === 'latin' || word.kind === 'number') {
      // A Latin run or digits inside Chinese read as they are.
      out.push({ start: word.start, text: word.text, pinyin: '', syllables: [] })
    }
  }
  const line: SoundLine = { words: out, text: out.map((word) => word.text).join(' ') }
  cache[spelling].set(words, line)
  return line
}
