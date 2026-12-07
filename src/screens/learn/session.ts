// The review session as plain data and pure steps, so `bun test` drives it against the real scheduler.
//
// - `startReview` takes the core's due cards in the scheduler's order. The one change: a card never
//   directly follows its sibling (the listen and speak cards of one text, which the scheduler lists
//   together when both are new); the sibling moves back one place.
// - `grade` records the rating with the core at once, so leaving mid-session keeps every grade given.
// - When the queue runs out, `grade` appends cards that came due again during the session (a card
//   rated Again is due a minute later), so the owner finishes with nothing due.
// - `summarize` names the words that crossed into Known during the session and the next review.
// - `startPractice` is speaking only, from recent phrases, and never touches the scheduler.

import type { LearningCore, ReviewCard, ReviewRating, WordState } from '../../core'

export interface SessionItem {
  /** Scheduler card; `null` for an ungraded practice item. */
  readonly card: ReviewCard | null
  readonly text: string
  readonly kind: 'word' | 'phrase'
  readonly direction: 'listen' | 'speak'
}

export interface GradedItem {
  readonly item: SessionItem
  readonly rating: ReviewRating
  /** The card as the scheduler left it. */
  readonly after: ReviewCard
}

export interface SessionState {
  readonly mode: 'review' | 'practice'
  readonly items: readonly SessionItem[]
  /** Index of the current item; `items.length` when finished. */
  readonly index: number
  readonly graded: readonly GradedItem[]
  /** Word states when each word first entered the session, to find what crossed into Known. */
  readonly statesBefore: ReadonlyMap<string, WordState>
  readonly startedAt: number
}

export interface KnownWord {
  readonly text: string
}

export interface NextReview {
  readonly at: number
  /** Cards due on that local day, when the core can say. */
  readonly count?: number
}

export interface SessionSummary {
  readonly mode: 'review' | 'practice'
  /** Words that became Known during this session, in the order they were reviewed. */
  readonly knownWords: readonly KnownWord[]
  /** Cards graded (review) or items said (practice). */
  readonly done: number
  readonly next: NextReview | null
}

function itemOf(card: ReviewCard): SessionItem {
  return { card, text: card.text, kind: card.kind, direction: card.direction }
}

/** Moves a card back one place when it would directly follow the other card of the same text. */
export function spreadSiblings<T extends { readonly text: string }>(items: readonly T[]): T[] {
  const out = [...items]
  for (let i = 1; i < out.length; i++) {
    if (out[i]!.text !== out[i - 1]!.text) continue
    const swap = out.findIndex((other, j) => j > i && other.text !== out[i - 1]!.text)
    if (swap === -1) break
    const [moved] = out.splice(swap, 1)
    out.splice(i, 0, moved!)
  }
  return out
}

function recordStates(core: LearningCore, items: readonly SessionItem[], into: Map<string, WordState>): Map<string, WordState> {
  for (const item of items) {
    if (item.kind === 'word' && !into.has(item.text)) into.set(item.text, core.getState(item.text))
  }
  return into
}

export function startReview(core: LearningCore, now: number): SessionState {
  const items = spreadSiblings(core.dueCards().map(itemOf))
  return { mode: 'review', items, index: 0, graded: [], statesBefore: recordStates(core, items, new Map()), startedAt: now }
}

/** Speaking practice from recent phrases, outside the schedule (Learn with nothing due). */
export function startPractice(core: LearningCore, now: number, limit = 8): SessionState {
  const items: SessionItem[] = core
    .topPhrases(limit)
    .map((p) => ({ card: null, text: p.text, kind: 'phrase' as const, direction: 'speak' as const }))
  return { mode: 'practice', items, index: 0, graded: [], statesBefore: new Map(), startedAt: now }
}

export function currentItem(state: SessionState): SessionItem | undefined {
  return state.items[state.index]
}

export function isFinished(state: SessionState): boolean {
  return state.index >= state.items.length
}

/** Records the rating for the current card and moves on. Practice items move on without a grade. */
export function grade(core: LearningCore, state: SessionState, rating: ReviewRating): SessionState {
  const item = currentItem(state)
  if (item === undefined) return state
  if (item.card === null) return { ...state, index: state.index + 1 }
  const after = core.review(item.card.id, rating)
  let next: SessionState = { ...state, index: state.index + 1, graded: [...state.graded, { item, rating, after }] }
  if (isFinished(next)) next = appendDueAgain(core, next)
  return next
}

/** Moves on without grading (an item that cannot be shown). */
export function skip(state: SessionState): SessionState {
  return isFinished(state) ? state : { ...state, index: state.index + 1 }
}

function appendDueAgain(core: LearningCore, state: SessionState): SessionState {
  const again = core.dueCards().map(itemOf)
  if (again.length === 0) return state
  const items = [...state.items, ...spreadSiblings(again)]
  return { ...state, items, statesBefore: recordStates(core, again, new Map(state.statesBefore)) }
}

/**
 * The next review time. The core's own `nextReview()` is used when it has one (see
 * docs/screens-learn.md, "Asks of the learning core"); until then the earliest due time among the
 * cards graded this session stands in. That fallback cannot see cards that were not due today.
 */
export function nextReviewOf(core: LearningCore, graded: readonly GradedItem[], now: number): NextReview | null {
  const fromCore = coreNextReview(core)
  if (fromCore !== undefined) return fromCore()
  let at = Infinity
  for (const g of graded) if (g.after.due > now && g.after.due < at) at = g.after.due
  return at === Infinity ? null : { at }
}

type NextReviewApi = () => NextReview | null

/** The core's `nextReview()` when it exists. Typed loosely on purpose: the core does not have it yet. */
export function coreNextReview(core: LearningCore): NextReviewApi | undefined {
  const candidate = (core as { readonly nextReview?: unknown }).nextReview
  if (typeof candidate !== 'function') return undefined
  return () => (candidate as (this: LearningCore) => NextReview | null).call(core)
}

export function summarize(core: LearningCore, state: SessionState, now: number): SessionSummary {
  const knownWords: KnownWord[] = []
  const seen = new Set<string>()
  for (const { item } of state.graded) {
    if (item.kind !== 'word' || seen.has(item.text)) continue
    seen.add(item.text)
    const before = state.statesBefore.get(item.text)
    if (before !== 'known' && core.getState(item.text) === 'known') knownWords.push({ text: item.text })
  }
  const done = state.mode === 'review' ? state.graded.length : state.index
  const next = state.mode === 'review' ? nextReviewOf(core, state.graded, now) : null
  return { mode: state.mode, knownWords, done, next }
}
