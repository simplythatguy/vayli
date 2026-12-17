// What the word sheet shows for a word or phrase (design system 14.3), computed from the learning core.
// Pure apart from reading the core, so it can be tested without rendering.
import type { LearningCore, WordView } from '../../core'
import { formatClock } from '../../core/time'
import { calendarDaysBetween, heardDay } from '../learn/shared/when'
import type { AidSyllable, LineWord, TranscriptLineData } from '../../ui'

export interface WordSheetTarget {
  /** The word or phrase, in Chinese. */
  readonly text: string
  /** The word as the transcript drew it; its id marks it in the source sentence. */
  readonly word?: LineWord
  /** Where the owner heard it. Absent for a word from Search that was never heard (no source section). */
  readonly source?: {
    readonly line: TranscriptLineData
    /** "Lin", "You", "Speaker 2". */
    readonly speaker: string
    /** The saved clip of the sentence, when there is one. */
    readonly clip?: string
  }
}

export interface WordSheetModel {
  readonly text: string
  readonly kind: 'word' | 'phrase'
  readonly syllables: readonly AidSyllable[]
  readonly pinyin: string
  readonly respelling: string
  /** The meaning in this sentence ('' when the dictionary has none). */
  readonly meaning: string
  /** Shown only when it differs from the meaning. */
  readonly literal: string | undefined
  /**
   * "You said it, 9:42 PM" (calm transcript 11.6): the owner said this word in their own speech; the day instead of
   * the time before today. Absent when they never did, or when the sheet's sentence is that very line of theirs.
   */
  readonly said: string | undefined
}

/** The sentence text a transcript line draws (its words with their punctuation). */
export function lineText(line: Pick<TranscriptLineData, 'words'>): string {
  return line.words.map((word) => word.text + (word.trailing ?? '')).join('')
}

/** The target word inside its sentence: readings as said there, and its meaning there (`core.wordInLine`, as History shows it). */
function inContext(core: LearningCore, target: WordSheetTarget): Pick<WordView, 'readings' | 'pinyin' | 'respelling' | 'gloss'> | undefined {
  const word = target.word
  const line = target.source?.line
  if (word === undefined || line === undefined) return undefined
  const start = Number(word.id.slice(word.id.lastIndexOf(':') + 1))
  // A logged line's own Chinese (the drawn sentence drops spaces, so its offsets are the log's); a live line's as drawn.
  const logged = core.log.get(line.id)
  const ref = logged !== undefined ? { id: line.id, text: logged.language === 'zh' ? logged.text : logged.translation } : { id: line.id, text: lineText(line), translation: line.english }
  const found = core.wordInLine(ref, start)
  if (found !== undefined && found.word === word.text) return { readings: found.readings, pinyin: found.pinyin, respelling: found.respelling, gloss: found.meaning }
  const text = lineText(line)
  const views = core.view(text)
  return views.find((view) => view.start === start && view.text === word.text) ?? views.find((view) => view.text === word.text)
}

function saidFact(core: LearningCore, target: WordSheetTarget, now: number): string | undefined {
  const at = core.describeWord(target.text).saidAt
  if (at === null) return undefined
  const line = target.source?.line
  if (line?.source === 'owner' && line.startedAt === at) return undefined
  return `You said it, ${calendarDaysBetween(at, now) <= 0 ? formatClock(at) : heardDay(at, now)}`
}

export function wordSheetModel(core: LearningCore, target: WordSheetTarget, now = Date.now()): WordSheetModel {
  const text = target.text
  const alone = core.view(text).filter((view) => view.kind !== 'punct' && view.kind !== 'space')
  const kind: 'word' | 'phrase' = alone.length <= 1 ? 'word' : 'phrase'
  const context = kind === 'word' ? inContext(core, target) : undefined
  const views = context !== undefined ? [context] : alone
  const syllables: AidSyllable[] = []
  for (const view of views) for (const reading of view.readings) syllables.push(reading)
  const pinyin = views.map((view) => view.pinyin).join(' ')
  const respelling = views.map((view) => view.respelling).filter((part) => part !== '').join(' ')

  const phrase = core.phraseMeaning(text)
  const gloss = context?.gloss ?? (kind === 'word' ? alone[0]?.gloss ?? core.describeWord(text).gloss : '')
  const meaning = kind === 'word' ? gloss || phrase.meaning : phrase.meaning
  const literal = phrase.literal.trim()
  const differs = literal !== '' && literal.toLowerCase() !== meaning.trim().toLowerCase() && [...text].length > 1
  const said = kind === 'word' ? saidFact(core, target, now) : undefined
  return { text, kind, syllables, pinyin, respelling, meaning, literal: differs ? literal : undefined, said }
}
