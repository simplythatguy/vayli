// What Learn shows: today's queue as a wall of words, or nothing due. Pure; `bun test` runs it.

import type { LearningCore, ReviewCard } from '../../core'
import { color } from '../../theme/tokens'
import { coreNextReview, type NextReview } from './session'
import { count, nextReviewWhen } from './shared/when'

const WEEK_MS = 7 * 86_400_000

export interface WallItem {
  readonly text: string
  /** Ink steps every four items so the wall fades toward the end of the queue (DESIGN-SYSTEM 14.5). */
  readonly ink: number
}

export type LearnView =
  | {
      readonly kind: 'queue'
      readonly wall: readonly WallItem[]
      /** "15 words and 3 phrases from this week" */
      readonly line: string
      /** Cards in the session, for "Review 18". */
      readonly reviews: number
    }
  | {
      readonly kind: 'empty'
      /** "Next review on Tuesday, 9 words", or undefined when it is not known. */
      readonly line?: string
      /** Recent phrases exist to practise speaking with. */
      readonly canPractise: boolean
    }

const INK_STEPS = [color.ink, color.inkSecondary, color.inkTranslation, color.inkTertiary] as const

export function wallInk(position: number): number {
  return INK_STEPS[Math.min(INK_STEPS.length - 1, Math.floor(position / 4))]!
}

export function queueLine(cards: readonly ReviewCard[], now: number): string {
  const words = new Set<string>()
  const phrases = new Set<string>()
  let recent = cards.length > 0
  for (const c of cards) {
    ;(c.kind === 'word' ? words : phrases).add(c.text)
    if (now - c.createdAt > WEEK_MS) recent = false
  }
  const parts: string[] = []
  if (words.size > 0) parts.push(count(words.size, 'word', 'words'))
  if (phrases.size > 0) parts.push(count(phrases.size, 'phrase', 'phrases'))
  return parts.join(' and ') + (recent ? ' from this week' : '')
}

export function emptyLine(next: NextReview | null, now: number): string | undefined {
  if (next === null) return undefined
  const when = `Next review ${nextReviewWhen(next.at, now)}`
  return next.count === undefined ? when : `${when}, ${count(next.count, 'word', 'words')}`
}

export function learnView(core: LearningCore, now: number): LearnView {
  const due = core.dueCards()
  if (due.length === 0) {
    const next = coreNextReview(core)?.() ?? null
    return { kind: 'empty', line: emptyLine(next, now), canPractise: core.topPhrases(1).length > 0 }
  }
  const seen = new Set<string>()
  const wall: WallItem[] = []
  for (const c of due) {
    if (seen.has(c.text)) continue
    seen.add(c.text)
    wall.push({ text: c.text, ink: wallInk(wall.length) })
  }
  return { kind: 'queue', wall, line: queueLine(due, now), reviews: due.length }
}
