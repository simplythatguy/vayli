// What Phrases lists (DESIGN-SYSTEM 14.6): the owner's saved phrases, most recently saved first (every
// phrase here is saved). The bank of phrases heard at home feeds speaking practice and suggestions. Each row is a result row (13.20) cut to what scanning a list needs:
// the Chinese with its reading aid and the real meaning. The literal meaning and where it was heard are
// in the phrase sheet. Pure; `bun test` runs it.

import type { LearningCore, PhraseEntry } from '../../core'
import type { ResultRowData } from '../learn/shared/ResultRow'
import { meaningOf } from '../learn/shared/context'
import { readingOf } from '../learn/shared/reading'

export function phraseRow(core: LearningCore, text: string): ResultRowData {
  return {
    key: `phrase:${text}`,
    text,
    reading: readingOf(core.view(text)),
    // Every phrase here is the owner's to learn: plain ink, no mark (14.6).
    dots: false,
    meaning: meaningOf(core, text, 'phrase').meaning,
  }
}

export function phraseRows(core: LearningCore): ResultRowData[] {
  const rows: ResultRowData[] = []
  const seen = new Set<string>()
  const add = ({ text }: PhraseEntry) => {
    if (seen.has(text)) return
    seen.add(text)
    rows.push(phraseRow(core, text))
  }
  for (const saved of core.savedPhrases()) add(saved)
  return rows
}
