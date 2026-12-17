import { Rating, State, createEmptyCard, fsrs, generatorParameters, type Card, type FSRS, type Grade } from 'ts-fsrs'
import type { KeyValueStorage } from './storage'
import { dayKey, endOfDay } from './time'

/** What a card is about. */
export type CardKind = 'word' | 'phrase'
/**
 * - `listen`: hear the Chinese, recall the meaning.
 * - `speak`: see the English, say the Chinese.
 */
export type CardDirection = 'listen' | 'speak'
/** 1 again, 2 hard, 3 good, 4 easy (FSRS grades). */
export type ReviewRating = 1 | 2 | 3 | 4
export type CardStage = 'new' | 'learning' | 'review' | 'relearning'

export interface ReviewCard {
  readonly id: string
  readonly kind: CardKind
  readonly direction: CardDirection
  /** The Chinese word or phrase. */
  readonly text: string
  readonly due: number
  readonly stage: CardStage
  /** FSRS stability in days: the interval at which recall probability falls to 90%. */
  readonly stability: number
  readonly difficulty: number
  readonly reps: number
  readonly lapses: number
  readonly lastReview: number | null
  readonly createdAt: number
}

export interface DailySummary {
  readonly day: string
  /** Cards due now (including new cards). */
  readonly dueNow: number
  /** Cards due before local midnight. */
  readonly dueToday: number
  readonly newCards: number
  readonly reviewedToday: number
  readonly againToday: number
  /** Share of today's reviews not rated "again"; null with no reviews. */
  readonly retentionToday: number | null
  readonly totalCards: number
}

export interface NextReview {
  /** Epoch ms when the next card comes due. */
  readonly at: number
  /** Cards due from `at` until the end of that local day. */
  readonly count: number
}

/** Stability at which a word counts as known: about three weeks. */
export const KNOWN_STABILITY_DAYS = 21

interface StoredCard {
  k: CardKind
  d: CardDirection
  t: string
  due: number
  s: number
  df: number
  sd: number
  ls: number
  r: number
  lp: number
  st: number
  lr: number | null
  c: number
}

interface DayStats {
  reviews: number
  again: number
}

const CARD = 's/c/'
const DAY = 's/d/'

const STAGES: Record<number, CardStage> = {
  [State.New]: 'new',
  [State.Learning]: 'learning',
  [State.Review]: 'review',
  [State.Relearning]: 'relearning',
}

export function cardId(kind: CardKind, direction: CardDirection, text: string): string {
  return `${kind === 'word' ? 'w' : 'p'}:${direction === 'listen' ? 'l' : 's'}:${text}`
}

function toCard(stored: StoredCard): Card {
  return {
    due: new Date(stored.due),
    stability: stored.s,
    difficulty: stored.df,
    scheduled_days: stored.sd,
    learning_steps: stored.ls,
    reps: stored.r,
    lapses: stored.lp,
    state: stored.st as State,
    last_review: stored.lr === null ? undefined : new Date(stored.lr),
  }
}

function fromCard(base: Pick<StoredCard, 'k' | 'd' | 't' | 'c'>, card: Card): StoredCard {
  return {
    ...base,
    due: card.due.getTime(),
    s: card.stability,
    df: card.difficulty,
    sd: card.scheduled_days,
    ls: card.learning_steps,
    r: card.reps,
    lp: card.lapses,
    st: card.state,
    lr: card.last_review === undefined ? null : card.last_review.getTime(),
  }
}

function view(id: string, stored: StoredCard): ReviewCard {
  return {
    id,
    kind: stored.k,
    direction: stored.d,
    text: stored.t,
    due: stored.due,
    stage: STAGES[stored.st] ?? 'new',
    stability: stored.s,
    difficulty: stored.df,
    reps: stored.r,
    lapses: stored.lp,
    lastReview: stored.lr,
    createdAt: stored.c,
  }
}

export interface ReviewSchedulerOptions {
  /** Target probability of recall at review time. Default 0.9. */
  readonly requestRetention?: number
  /** Randomise intervals slightly so cards added together spread out. Default true. */
  readonly enableFuzz?: boolean
}

/**
 * FSRS review deck (ts-fsrs). Cards load from storage on first use and stay
 * in memory; every change is written through to storage.
 */
export class ReviewScheduler {
  private readonly storage: KeyValueStorage
  private readonly scheduler: FSRS
  private cards: Map<string, StoredCard> | null = null

  constructor(storage: KeyValueStorage, options: ReviewSchedulerOptions = {}) {
    this.storage = storage
    this.scheduler = fsrs(
      generatorParameters({
        request_retention: options.requestRetention ?? 0.9,
        enable_fuzz: options.enableFuzz ?? true,
      }),
    )
  }

  /** Adds the listen and speak cards for a word or phrase. Existing cards are kept. */
  add(kind: CardKind, text: string, now: number): ReviewCard[] {
    const out: ReviewCard[] = []
    for (const direction of ['listen', 'speak'] as const) {
      const id = cardId(kind, direction, text)
      let stored = this.all().get(id)
      if (stored === undefined) {
        stored = fromCard({ k: kind, d: direction, t: text, c: now }, createEmptyCard(new Date(now)))
        this.put(id, stored)
      }
      out.push(view(id, stored))
    }
    return out
  }

  /** Removes both cards of a word or phrase. */
  remove(kind: CardKind, text: string): void {
    for (const direction of ['listen', 'speak'] as const) {
      const id = cardId(kind, direction, text)
      if (this.all().delete(id)) this.storage.remove(CARD + id)
    }
  }

  get(id: string): ReviewCard | undefined {
    const stored = this.all().get(id)
    return stored === undefined ? undefined : view(id, stored)
  }

  cardsFor(kind: CardKind, text: string): ReviewCard[] {
    return (['listen', 'speak'] as const).flatMap((direction) => {
      const card = this.get(cardId(kind, direction, text))
      return card === undefined ? [] : [card]
    })
  }

  /** Records a review and returns the rescheduled card. */
  review(id: string, rating: ReviewRating, now: number): ReviewCard {
    const stored = this.all().get(id)
    if (stored === undefined) throw new Error(`No review card ${id}`)
    const result = this.scheduler.next(toCard(stored), new Date(now), rating as Grade)
    const next = fromCard(stored, result.card)
    this.put(id, next)
    const key = DAY + dayKey(now)
    const raw = this.storage.getString(key)
    const stats: DayStats = raw === undefined ? { reviews: 0, again: 0 } : (JSON.parse(raw) as DayStats)
    stats.reviews++
    if (rating === 1) stats.again++
    this.storage.set(key, JSON.stringify(stats))
    return view(id, next)
  }

  /**
   * A successful recall outside a review session: the owner said the word in conversation ("You said it"). Each of the
   * word's cards is rated Good at `now`, so its next review moves further out. It is not a review: the day's review
   * counts do not change. Returns the cards it rescheduled; none when the word is not in the deck.
   */
  recall(kind: CardKind, text: string, now: number): ReviewCard[] {
    const out: ReviewCard[] = []
    for (const direction of ['listen', 'speak'] as const) {
      const id = cardId(kind, direction, text)
      const stored = this.all().get(id)
      if (stored === undefined) continue
      const next = fromCard(stored, this.scheduler.next(toCard(stored), new Date(now), Rating.Good).card)
      this.put(id, next)
      out.push(view(id, next))
    }
    return out
  }

  /**
   * The word's or phrase's cards exactly as they are, as one string: equal strings mean nothing changed them. `"{}"`
   * when it has no cards. `restore` puts them back.
   */
  snapshot(kind: CardKind, text: string): string {
    const cards: Partial<Record<CardDirection, StoredCard>> = {}
    for (const direction of ['listen', 'speak'] as const) {
      const stored = this.all().get(cardId(kind, direction, text))
      if (stored !== undefined) cards[direction] = stored
    }
    return JSON.stringify(cards)
  }

  /** Puts back cards taken with `snapshot`: each card in it is written as it was; a card not in it is removed. */
  restore(kind: CardKind, text: string, snapshot: string): void {
    const cards = JSON.parse(snapshot) as Partial<Record<CardDirection, StoredCard>>
    for (const direction of ['listen', 'speak'] as const) {
      const id = cardId(kind, direction, text)
      const stored = cards[direction]
      if (stored !== undefined) this.put(id, stored)
      else if (this.all().delete(id)) this.storage.remove(CARD + id)
    }
  }

  /**
   * Cards due at `now`: cards already in review first (most overdue first),
   * then new cards in the order they were added, up to `newLimit`.
   */
  due(now: number, options: { limit?: number; newLimit?: number } = {}): ReviewCard[] {
    const limit = options.limit ?? Infinity
    const newLimit = options.newLimit ?? 20
    const seen: ReviewCard[] = []
    const fresh: ReviewCard[] = []
    for (const [id, stored] of this.all()) {
      if (stored.due > now) continue
      if (stored.st === State.New) fresh.push(view(id, stored))
      else seen.push(view(id, stored))
    }
    seen.sort((a, b) => a.due - b.due)
    fresh.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
    return [...seen, ...fresh.slice(0, newLimit)].slice(0, limit)
  }

  /**
   * The earliest due time after `now`, and how many cards come due from then
   * until that local day ends. null when no card is due later.
   */
  next(now: number): NextReview | null {
    let at = Infinity
    for (const stored of this.all().values()) if (stored.due > now && stored.due < at) at = stored.due
    if (at === Infinity) return null
    const midnight = endOfDay(at)
    let count = 0
    for (const stored of this.all().values()) if (stored.due >= at && stored.due < midnight) count++
    return { at, count }
  }

  summary(now: number): DailySummary {
    const midnight = endOfDay(now)
    let dueNow = 0
    let dueToday = 0
    let newCards = 0
    for (const stored of this.all().values()) {
      if (stored.due <= now) dueNow++
      if (stored.due < midnight) dueToday++
      if (stored.st === State.New) newCards++
    }
    const day = dayKey(now)
    const raw = this.storage.getString(DAY + day)
    const stats: DayStats = raw === undefined ? { reviews: 0, again: 0 } : (JSON.parse(raw) as DayStats)
    return {
      day,
      dueNow,
      dueToday,
      newCards,
      reviewedToday: stats.reviews,
      againToday: stats.again,
      retentionToday: stats.reviews === 0 ? null : (stats.reviews - stats.again) / stats.reviews,
      totalCards: this.all().size,
    }
  }

  private all(): Map<string, StoredCard> {
    if (this.cards !== null) return this.cards
    const cards = new Map<string, StoredCard>()
    for (const key of this.storage.keys(CARD)) {
      const raw = this.storage.getString(key)
      if (raw !== undefined) cards.set(key.slice(CARD.length), JSON.parse(raw) as StoredCard)
    }
    this.cards = cards
    return cards
  }

  private put(id: string, stored: StoredCard): void {
    this.all().set(id, stored)
    this.storage.set(CARD + id, JSON.stringify(stored))
  }
}
