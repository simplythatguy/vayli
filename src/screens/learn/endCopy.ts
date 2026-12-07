// The words on the session end (DESIGN-SYSTEM 14.5, learn-08). Pure; `bun test` runs it.

import type { SessionSummary } from './session'
import { count, nextReviewWhen } from './shared/when'

/** Title and line for a summary.  */
export function endCopy(summary: SessionSummary, now: number): { title: string; line?: string } {
  const known = summary.knownWords.length
  const next = summary.next === null ? undefined : `Next review ${nextReviewWhen(summary.next.at, now)}.`
  if (summary.mode === 'practice') return { title: `${count(summary.done, 'phrase', 'phrases')} practised` }
  if (known === 0) return { title: `${count(summary.done, 'card', 'cards')} reviewed`, line: next }
  const others = summary.done - known
  const head = others > 0 ? `${count(others, 'more', 'more')} reviewed.` : undefined
  return {
    title: `You know ${known} more ${known === 1 ? 'word' : 'words'}`,
    line: [head, next].filter((s) => s !== undefined).join(' ') || undefined,
  }
}
