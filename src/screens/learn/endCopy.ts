// The words on the session end (DESIGN-SYSTEM 14.5, learn-08). Pure; `bun test` runs it.

import type { SessionSummary } from './session'
import { count, digits, nextReviewWhen } from './shared/when'

export interface EndCopy {
  /** The title, cut around its number so the number can count up in place: before + number + after. */
  readonly title: { readonly before: string; readonly number: number; readonly after: string }
  readonly line?: string
  /** The count the line starts with ("14 more reviewed. …"), so it can count up too. */
  readonly lineNumber?: number
}

/** The title as one string ("You know 4 more words"). */
export function titleText(copy: EndCopy): string {
  return `${copy.title.before}${digits(copy.title.number)}${copy.title.after}`
}

/** Title and line for a summary. */
export function endCopy(summary: SessionSummary, now: number): EndCopy {
  const known = summary.knownWords.length
  const next = summary.next === null ? undefined : `Next review ${nextReviewWhen(summary.next.at, now)}.`
  if (summary.mode === 'practice') return { title: { before: '', number: summary.done, after: summary.done === 1 ? ' phrase practised' : ' phrases practised' } }
  if (known === 0) return { title: { before: '', number: summary.done, after: summary.done === 1 ? ' card reviewed' : ' cards reviewed' }, line: next }
  const others = summary.done - known
  const head = others > 0 ? `${count(others, 'more', 'more')} reviewed.` : undefined
  return {
    title: { before: 'You know ', number: known, after: known === 1 ? ' more word' : ' more words' },
    line: [head, next].filter((s) => s !== undefined).join(' ') || undefined,
    ...(head !== undefined ? { lineNumber: others } : {}),
  }
}
