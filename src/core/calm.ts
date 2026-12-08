/**
 * The calm transcript's decisions, as pure functions: which word of a
 * roommate's turn is its spotlight, where a conversation begins and ends, and
 * when the owner reads enough that the Chinese should lead. The stateful
 * parts (history, the current conversation) live in `conversation.ts`; the
 * core wires them together. See docs/learning-core.md, "Calm transcript".
 */
import type { AnnotatedToken } from './annotate'
import type { Dictionary } from './dict/dictionary'
import type { WordState } from './knowledge'
import { nameAt } from './sense'
import { dayKey } from './time'

// ---------------------------------------------------------------------------
// Conversations

/**
 * Silence that ends a conversation. A conversation is a run of utterances on
 * one local day with no gap longer than this between two consecutive starts.
 * History groups its rows by the same rule.
 */
export const CONVERSATION_GAP_MS = 10 * 60 * 1000

/** True when an utterance starting at `next` continues the conversation whose latest utterance started at `previous`. */
export function sameConversation(previous: number, next: number): boolean {
  return next - previous <= CONVERSATION_GAP_MS && dayKey(previous) === dayKey(next)
}

/** Splits utterances (oldest first) into conversations, oldest first. */
export function splitConversations<T extends { readonly time: number }>(utterances: readonly T[]): T[][] {
  const out: T[][] = []
  let current: T[] = []
  let last = -Infinity
  for (const utterance of utterances) {
    if (current.length > 0 && !sameConversation(last, utterance.time)) {
      out.push(current)
      current = []
    }
    current.push(utterance)
    last = Math.max(last, utterance.time)
  }
  if (current.length > 0) out.push(current)
  return out
}

// ---------------------------------------------------------------------------
// Spotlight

/** Dictionary cost (−ln p) of about the 5,000th most common word. Cheaper words count as common. */
export const SPOTLIGHT_COMMON_COST = 11.25
/** Longest spotlight word, in characters. */
export const SPOTLIGHT_MAX_CHARS = 3
/** Roommate turns that must pass without a spotlight before the next one in the same conversation (at most one in four). */
export const SPOTLIGHT_SPACING_TURNS = 3
/** Hearings beyond this stop adding to a word's rank, so frequency still decides among household words. */
export const SPOTLIGHT_HEARD_CAP = 5
/** Days a word rests after its 1st, 2nd, 3rd and later spotlights. */
export const SPOTLIGHT_COOLDOWN_DAYS: readonly number[] = [1, 3, 7, 14]

const DAY_MS = 24 * 60 * 60 * 1000

/** How long a word rests after being spotlighted `times` times. */
export function spotlightCooldownMs(times: number): number {
  if (times <= 0) return 0
  return SPOTLIGHT_COOLDOWN_DAYS[Math.min(times, SPOTLIGHT_COOLDOWN_DAYS.length) - 1]! * DAY_MS
}

/** Hesitation and filler words that are never worth a spotlight. */
const FILLER = new Set(['嗯', '呃', '额', '哦', '噢', '诶', '欸', '哎', '唉', '嘿', '哈', '哈哈', '嗯嗯', '哇', '喂', '哟', '那个', '就是', '对对', '对对对', '是是'])
/**
 * Grammar words: pronouns, the copula, adverbs, prepositions, conjunctions.
 * Worth knowing, but the English beside them already shows them, so a content
 * word in the same turn ranks first.
 */
const GRAMMAR = new Set([
  '我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '咱们', '您', '这', '那', '这个', '那个', '这些', '那些', '这样', '那样', '这么', '那么',
  '是', '在', '有', '也', '就', '都', '和', '跟', '与', '不', '没', '没有', '很', '太', '还', '又', '再', '才', '把', '被', '给', '让', '对', '到', '从',
  '向', '往', '比', '而', '但', '但是', '可是', '不过', '因为', '所以', '如果', '然后', '还是', '或者', '已经', '要', '会', '能', '可以', '想', '去', '来',
  '说', '好', '多', '大', '小', '个', '些', '点', '一点', '一下', '什么', '怎么', '为什么', '哪', '哪里', '谁', '几', '多少', '吗', '呢', '吧',
  '上', '下', '中', '里', '外', '前', '后', '人', '事', '时候', '可能', '还有', '一共',
])
const NUMERAL_WORD = /^[零〇一二三四五六七八九十百千万亿两几半]+$/
const NUMERAL_CLASSIFIER = /^[一二两三四五六七八九十几半]+[个只次件块天年位条张本遍岁]$/

/** Everything the rule needs to know about the owner and the household. */
export interface SpotlightFacts {
  readonly dictionary: Dictionary
  state(word: string): WordState
  /** Separate lines the word was heard in before this turn. */
  heardBefore(word: string): number
  /** How often the word has been a spotlight, and when last (epoch ms). */
  spotlit(word: string): { readonly times: number; readonly lastAt: number | null }
  /** Decision time, epoch ms. */
  readonly now: number
  /** The owner's HSK level (Settings' seed level; 0 for a beginner). Words at or below level + 2 qualify. */
  readonly level: number
  /** Roommate turns finished since the last spotlight in this conversation; null when it has had none. */
  readonly turnsSinceSpotlight: number | null
}

export type SpotlightRejection = 'name' | 'number' | 'filler' | 'known' | 'practising' | 'too-long' | 'rare' | 'resting'

/** Why a word won, for tests and tuning. */
export interface SpotlightReason {
  readonly state: 'new' | 'heard'
  readonly heardBefore: number
  /** Dictionary cost (−ln p); lower is more common. */
  readonly cost: number
  readonly hsk: number
  readonly chars: number
  /** Spotlights before this one. */
  readonly timesBefore: number
  /** A grammar word (pronoun, copula, adverb, preposition…): ranked after content words. */
  readonly grammar: boolean
  /** Words that qualified in this turn. */
  readonly candidates: number
}

export interface Spotlight {
  readonly word: string
  /** UTF-16 offsets into the turn's Chinese. */
  readonly start: number
  readonly end: number
  /** Index of the chunk the word is in (see `chunks.ts`); 0 when the turn was not chunked. */
  readonly chunk: number
  readonly reason: SpotlightReason
}

export interface SpotlightDecision {
  readonly spotlight: Spotlight | null
  /** Why there is none: one was shown too recently in this conversation, or nothing qualified. */
  readonly none?: 'spacing' | 'no-candidate'
  /** Learnable words that did not qualify, and why. */
  readonly rejected: readonly { readonly word: string; readonly start: number; readonly because: SpotlightRejection }[]
}

function isName(dictionary: Dictionary, token: AnnotatedToken): boolean {
  const entry = dictionary.entry(token.entryId)
  if (entry.properOnly) return true
  const first = entry.readings[0]?.senses[0] ?? ''
  return /^surname\b/i.test(first) || /^\(name\)|^name of\b/i.test(first)
}

function rejection(token: AnnotatedToken, facts: SpotlightFacts): SpotlightRejection | null {
  if (isName(facts.dictionary, token)) return 'name'
  if (NUMERAL_WORD.test(token.text) || NUMERAL_CLASSIFIER.test(token.text)) return 'number'
  if (FILLER.has(token.text)) return 'filler'
  const state = facts.state(token.text)
  if (state === 'known') return 'known'
  if (state === 'practising') return 'practising'
  if (token.text.length > SPOTLIGHT_MAX_CHARS) return 'too-long'
  const heard = facts.heardBefore(token.text)
  if (heard === 0) {
    const id = token.entryId
    const hsk = facts.dictionary.hsk(id)
    const common = facts.dictionary.cost(id) <= SPOTLIGHT_COMMON_COST
    const atLevel = hsk > 0 && hsk <= facts.level + 2
    if (!common && !atLevel) return 'rare'
  }
  const history = facts.spotlit(token.text)
  if (history.lastAt !== null && facts.now - history.lastAt < spotlightCooldownMs(history.times)) return 'resting'
  return null
}

/**
 * Picks at most one word of a roommate's turn for the owner's attention.
 * `tokens` are the turn's words so far (only complete sentences, or the whole
 * turn once final); `chunkOf` maps a word's start to its chunk index.
 *
 * Candidates: learnable words (not particles, names, numbers, filler) that
 * are new or heard, 1–3 characters, common (or at the owner's level, or heard
 * at home before), and not resting after a recent spotlight. Rank: content
 * words before grammar words, then heard at home most (capped), then most
 * common, then shortest, then earliest.
 * Deterministic for the same facts.
 */
export function decideSpotlight(tokens: readonly AnnotatedToken[], facts: SpotlightFacts, chunkOf: (start: number) => number = () => 0): SpotlightDecision {
  if (facts.turnsSinceSpotlight !== null && facts.turnsSinceSpotlight < SPOTLIGHT_SPACING_TURNS) return { spotlight: null, none: 'spacing', rejected: [] }
  const rejected: { word: string; start: number; because: SpotlightRejection }[] = []
  const seen = new Set<string>()
  let best: { token: AnnotatedToken; content: boolean; heard: number; cost: number } | undefined
  let candidates = 0
  for (const [index, token] of tokens.entries()) {
    if (!token.learnable || token.entryId < 0 || seen.has(token.text)) continue
    seen.add(token.text)
    // 老王, 小李 split in two: each half is part of a name (sense.ts), whatever the dictionary says of 王 alone.
    const because = nameAt(facts.dictionary, tokens, index) !== undefined ? 'name' : rejection(token, facts)
    if (because !== null) {
      rejected.push({ word: token.text, start: token.start, because })
      continue
    }
    candidates++
    const content = !GRAMMAR.has(token.text)
    const heard = Math.min(facts.heardBefore(token.text), SPOTLIGHT_HEARD_CAP)
    const cost = facts.dictionary.cost(token.entryId)
    if (best === undefined || ranksAbove({ content, heard, cost, chars: token.text.length }, { ...best, chars: best.token.text.length })) {
      best = { token, content, heard, cost }
    }
  }
  if (best === undefined) return { spotlight: null, none: 'no-candidate', rejected }
  const { token } = best
  const state = facts.state(token.text) as 'new' | 'heard'
  return {
    spotlight: {
      word: token.text,
      start: token.start,
      end: token.end,
      chunk: chunkOf(token.start),
      reason: {
        state,
        heardBefore: facts.heardBefore(token.text),
        cost: best.cost,
        hsk: facts.dictionary.hsk(token.entryId),
        chars: token.text.length,
        timesBefore: facts.spotlit(token.text).times,
        grammar: !best.content,
        candidates,
      },
    },
    rejected,
  }
}

interface Rank {
  readonly content: boolean
  readonly heard: number
  readonly cost: number
  readonly chars: number
}

/** Content words first, then heard at home most, then most common, then shortest. Earlier words win ties. */
function ranksAbove(a: Rank, b: Rank): boolean {
  if (a.content !== b.content) return a.content
  if (a.heard !== b.heard) return a.heard > b.heard
  if (a.cost !== b.cost) return a.cost < b.cost
  return a.chars < b.chars
}

const SENTENCE_END = /[。？！?!…]/

/** Offset just after the last sentence-final mark in `text`, or 0 when no sentence is complete yet. */
export function completeSentencesEnd(text: string): number {
  for (let i = text.length - 1; i >= 0; i--) {
    if (SENTENCE_END.test(text.charAt(i))) {
      let end = i + 1
      while (end < text.length && /[」』”"’）)]/.test(text.charAt(end))) end++
      return end
    }
  }
  return 0
}

// ---------------------------------------------------------------------------
// How much the owner understands

export type ReadingStage = 'beginner' | 'reading'

/** Days of roommate speech the share is measured over. */
export const UNDERSTANDING_WINDOW_DAYS = 14
/** Share of heard words known or practising at which the Chinese starts to lead. */
export const READING_ENTER_SHARE = 0.8
/** Share below which a reader drops back to the beginner layout. The gap is the hysteresis. */
export const READING_LEAVE_SHARE = 0.7
/** Running words needed in the window before the stage can change at all. */
export const UNDERSTANDING_MIN_WORDS = 300

/** The next stage, with hysteresis: enter at 80%, leave below 70%, and never on fewer than 300 words. */
export function nextReadingStage(stage: ReadingStage, share: number, words: number): ReadingStage {
  if (words < UNDERSTANDING_MIN_WORDS) return stage
  if (stage === 'beginner' && share >= READING_ENTER_SHARE) return 'reading'
  if (stage === 'reading' && share < READING_LEAVE_SHARE) return 'beginner'
  return stage
}
