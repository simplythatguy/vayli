// Where a word or phrase came from: the logged line it was heard in, and the line just before it from
// someone else (what the roommate asked). Review cards, phrase rows and search results show these, so
// the owner practises with real conversation, never invented sentences. Pure; `bun test` runs it.

import type { LearningCore, Utterance } from '../../../core'
import { OWNER_SPEAKER } from '../../../core/replies'

/** A prompt older than this before its answer is a different exchange. */
const PROMPT_WINDOW_MS = 2 * 60_000
const PROMPT_LOOKBACK = 3

export interface HeardContext {
  /** The newest logged Chinese line that contains the text, preferring a roommate's line. */
  readonly source?: Utterance
  /** The line just before `source` from a different speaker, within two minutes. */
  readonly prompt?: Utterance
}

const NONE: HeardContext = {}

export function findHeardContext(core: LearningCore, text: string): HeardContext {
  const anchor = core.view(text).find((w) => w.learnable)
  if (anchor === undefined) return NONE
  const lines = core.log.byWord(anchor.text).filter((u) => u.language === 'zh' && u.text.includes(text))
  if (lines.length === 0) return NONE
  const fromRoommate = lines.filter((u) => u.speaker !== OWNER_SPEAKER)
  const source = (fromRoommate.length > 0 ? fromRoommate : lines).at(-1)!
  return { source, prompt: findPrompt(core, source) }
}

function findPrompt(core: LearningCore, source: Utterance): Utterance | undefined {
  const day = core.log.byDay(source.time)
  const at = day.findIndex((u) => u.id === source.id)
  for (let i = at - 1; i >= 0 && i >= at - PROMPT_LOOKBACK; i--) {
    const line = day[i]!
    if (source.time - line.time > PROMPT_WINDOW_MS) return undefined
    if (line.speaker !== source.speaker) return line
  }
  return undefined
}

/** True when a Chinese line reads as a question (it ends in a question mark or a question particle). */
export function isQuestion(text: string): boolean {
  return /[？?]\s*$|[吗呢吧]\s*[。.!！]?\s*$/.test(text)
}

export interface Meaning {
  /** What it means as people use it ("hello"). */
  readonly meaning: string
  /** Word by word, shown only when it differs from the meaning ("you good"). */
  readonly literal?: string
}

/** The real meaning of a word or phrase, with its literal meaning when that differs. */
export function meaningOf(core: LearningCore, text: string, kind: 'word' | 'phrase'): Meaning {
  if (kind === 'word') {
    const gloss = core.describeWord(text).gloss
    if (gloss !== '') return { meaning: gloss }
  }
  const phrase = core.phraseMeaning(text)
  const literal = phrase.literal.trim()
  const meaning = phrase.meaning.trim() || literal
  return literal !== '' && literal.toLowerCase() !== meaning.toLowerCase() ? { meaning, literal } : { meaning }
}
