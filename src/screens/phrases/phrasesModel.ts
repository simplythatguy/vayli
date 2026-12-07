// What Phrases lists (DESIGN-SYSTEM 14.6): saved phrases first, then the core's phrase bank from real
// conversations in its own ranking. Each row is a result row (13.20): the Chinese with its reading aid,
// the real meaning, `literally "…"` when it differs, and who said it and when. Pure; `bun test` runs it.

import type { LearningCore, PhraseEntry } from '../../core'
import type { ResultRowData } from '../learn/shared/ResultRow'
import { meaningOf } from '../learn/shared/context'
import { readingOf } from '../learn/shared/reading'
import { savedPhrases } from '../learn/shared/phraseSaved'
import { heardDay } from '../learn/shared/when'

export const PHRASE_LIMIT = 60

/** Who said it, the last time: "Heard from Lin, Tuesday". */
export function heardFact(core: LearningCore, entry: Pick<PhraseEntry, 'utteranceIds'>, now: number, speakerName: (id: string) => string): string | undefined {
  for (let i = entry.utteranceIds.length - 1; i >= 0; i--) {
    const line = core.log.get(entry.utteranceIds[i]!)
    if (line !== undefined) return `Heard from ${speakerName(line.speaker)}, ${heardDay(line.time, now)}`
  }
  return undefined
}

export function phraseRow(core: LearningCore, text: string, entry: PhraseEntry | undefined, now: number, speakerName: (id: string) => string): ResultRowData {
  const meaning = meaningOf(core, text, 'phrase')
  return {
    key: `phrase:${text}`,
    text,
    reading: readingOf(core.view(text)),
    // Every phrase here is the owner's to learn: plain ink, no mark (14.6).
    mark: 'plain',
    meaning: meaning.meaning,
    literal: meaning.literal,
    fact: entry === undefined ? undefined : heardFact(core, entry, now, speakerName),
  }
}

export function phraseRows(
  core: LearningCore,
  now: number,
  speakerName: (id: string) => string,
  hidden: ReadonlySet<string> = new Set(),
): ResultRowData[] {
  const rows: ResultRowData[] = []
  const seen = new Set<string>()
  const add = (text: string, entry: PhraseEntry | undefined) => {
    if (seen.has(text) || hidden.has(text)) return
    seen.add(text)
    rows.push(phraseRow(core, text, entry, now, speakerName))
  }
  for (const saved of savedPhrases(core)) {
    if (typeof saved === 'string') add(saved, undefined)
    else add(saved.text, saved)
  }
  for (const entry of core.topPhrases(PHRASE_LIMIT)) add(entry.text, entry)
  return rows
}
