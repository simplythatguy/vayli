// What Learn shows: today's queue as a wall of words, or nothing due. Pure; `bun test` runs it.

import type { LearningCore, NextReview } from '../../core'
import type { ColorRole } from '../../theme/tokens'
import { count, nextReviewWhen } from './shared/when'

export interface WallItem {
  readonly text: string
  /** Ink steps every four items so the wall fades toward the end of the queue (DESIGN-SYSTEM 14.5). A role: the
   * screen resolves it, so a cached view survives a change of appearance. */
  readonly ink: ColorRole
}

export type LearnView =
  | {
      readonly kind: 'queue'
      readonly wall: readonly WallItem[]
      /** Cards in the session, for "Review 18". */
      readonly reviews: number
    }
  | {
      readonly kind: 'empty'
      /** "Next review on Tuesday, 9 cards", or undefined when nothing is scheduled. */
      readonly line?: string
      /** Recent phrases exist to practise speaking with. */
      readonly canPractise: boolean
    }

const INK_STEPS = ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary'] as const satisfies readonly ColorRole[]

export function wallInk(position: number): ColorRole {
  return INK_STEPS[Math.min(INK_STEPS.length - 1, Math.floor(position / 4))]!
}

/** The core counts cards (a new word has a listen and a speak card), so the line says cards, as "Review 18" does. */
export function emptyLine(next: NextReview | null, now: number): string | undefined {
  if (next === null) return undefined
  return `Next review ${nextReviewWhen(next.at, now)}, ${count(next.count, 'card', 'cards')}`
}

export function learnView(core: LearningCore, now: number): LearnView {
  const due = core.dueCards()
  if (due.length === 0) {
    return { kind: 'empty', line: emptyLine(core.nextReview(), now), canPractise: core.topPhrases(1).length > 0 }
  }
  const seen = new Set<string>()
  const wall: WallItem[] = []
  for (const c of due) {
    if (seen.has(c.text)) continue
    seen.add(c.text)
    wall.push({ text: c.text, ink: wallInk(wall.length) })
  }
  // No count line under the wall: "Review 18" and the wall already say it (calm-transcript.md section 6).
  return { kind: 'queue', wall, reviews: due.length }
}
