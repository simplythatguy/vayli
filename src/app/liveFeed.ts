// The live transcript as data. Engine transcript events (partial and final, per utterance) go through
// the learning core's live caption API and come out as the kit's `TranscriptLineData`, one per turn.
//
// Hot path rules:
// - An event touches only its own turn. Every other turn keeps its `TranscriptLineData` object, so
//   memoised rows cannot re-render.
// - Inside a turn, words that did not change keep their `LineWord` object (see lineWords.ts).
// - A word state change (marked known, saved, heard enough times) reaches only the turns that show
//   that word: the core republishes those live lines and nothing else.
// - Each final utterance is logged to the core exactly once.
import { OWNER_SPEAKER, STABLE_LOOKBACK, type LearningCore, type LiveLine, type Utterance, type WordView } from '../core'
import type { LiveEvent, TranscriptEvent } from '../live/types'
import type { TranscriptChunk, TranscriptLineData } from '../ui'
import { chunkTurn } from './chunks'
import type { LineWord } from '../ui'
import type { CalmCore, ReadingStage } from './calm'
import { toLineWords, type LineWordCache } from './lineWords'

/** Which side of the conversation a turn is. The owner speaks English; roommates speak Chinese. */
export type TurnSide = 'owner' | 'roommate'

/** The roommate speaker id until the engine reports who is speaking (it reports language only today). */
export const ROOMMATE_SPEAKER = 'S1'

export type FeedChange =
  | { readonly kind: 'insert'; readonly index: number; readonly line: TranscriptLineData }
  | { readonly kind: 'update'; readonly index: number; readonly line: TranscriptLineData }
  | { readonly kind: 'remove'; readonly index: number; readonly id: string }

export interface FinalTurn {
  readonly id: string
  readonly side: TurnSide
  /** The turn has a spotlight word, so its gloss is due at the next pause. */
  readonly hasSpotlight: boolean
  /** Chinese of the turn (what the roommate said, or the owner's words in Chinese). */
  readonly chinese: string
  readonly english: string
}

export interface LiveFeedOptions {
  readonly core: LearningCore
  /** Display name for a speaker id ("S1" → "Lin"); the owner is always "You". */
  readonly speakerName: (speakerId: string) => string
  /** Wall clock (epoch ms). */
  readonly now?: () => number
  /** Oldest turns beyond this are dropped from the feed (they stay in the conversation log). */
  readonly maxTurns?: number
  /**
   * Whether final utterances go to the conversation log and word counts. The app turns this off for the
   * demo conversation, so scripted lines never count as heard. Defaults to always.
   */
  readonly shouldLog?: () => boolean
  /** After an utterance is logged (once per id). */
  readonly onLogged?: (utterance: Utterance) => void
  /** After a turn's source text is final. */
  readonly onTurnFinal?: (turn: FinalTurn) => void
  /** The calm transcript's spotlight, meanings and reading stage (src/app/calm.ts). Without it nothing is marked. */
  readonly calm?: CalmCore
}

function sameChunk(a: TranscriptChunk, b: TranscriptChunk): boolean {
  return (
    a.closed === b.closed &&
    a.english === b.english &&
    a.englishPartial === b.englishPartial &&
    a.words.length === b.words.length &&
    a.words.every((w, i) => w === b.words[i])
  )
}

/** A pause longer than this starts a new conversation (spotlights, first appearances and names start over). */
export const CONVERSATION_GAP_MS = 10 * 60 * 1000

/** Where a Chinese sentence ends. */
const SENTENCE_END = /[。？！?!；;…]/g

/** The end (exclusive) of the last complete sentence in `text` before `stableEnd`, or -1. */
function lastSentenceEnd(text: string, stableEnd: number): number {
  let end = -1
  SENTENCE_END.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = SENTENCE_END.exec(text)) !== null) {
    if (m.index >= stableEnd) break
    end = m.index + 1
  }
  return end
}

/** What the calm transcript remembers about the conversation in progress. */
interface Conversation {
  /** Words already spotlighted (at most once per conversation). */
  readonly spotlighted: Set<string>
  /** A practising word's first appearance: word text → word id. Only that one is dotted. */
  readonly firstPractising: Map<string, string>
  /** Roommates who have spoken (names show on every change once there are two). */
  readonly roommates: Set<string>
  /** Decided when the conversation starts, never during it. */
  readonly stage: ReadingStage
}

/** English words still being revised are drawn quieter: the last few while the text is not final. */
export const ENGLISH_PARTIAL_WORDS = 3

interface Turn {
  readonly id: string
  side: TurnSide
  /** The roommate speaking (the engine reports language only, so every roommate turn is S1 for now). */
  readonly speakerId: string
  /** The conversation this turn belongs to. */
  readonly conversation: Conversation
  /** The spotlight word's id, once chosen; `spotlightDecided` when no further sentence can change it. */
  spotlightId: string | undefined
  spotlightDecided: boolean
  gloss: { wordId: string; meaning: string } | undefined
  glossVisible: boolean
  /** The last object made for each chunk id; a closed chunk is frozen here and never recomputed. */
  readonly chunkCache: Map<string, TranscriptChunk>
  sourceText: string
  sourceFinal: boolean
  translationText: string
  translationFinal: boolean
  readonly startedAt: number
  endedAt: number | undefined
  readonly line: LiveLine
  readonly unsubscribe: () => void
  readonly words: LineWordCache
  /** True while this feed itself is updating `line` (its listener then ignores the echo). */
  updating: boolean
  data: TranscriptLineData
  logged: boolean
  announced: boolean
}

function isChinese(language: string): boolean {
  const lower = language.toLowerCase()
  return lower.startsWith('zh') || lower.startsWith('cmn') || lower.startsWith('yue')
}

/** The speaker's side from one event: the source language when known, else the opposite of the translation's. */
function sideOf(event: TranscriptEvent): TurnSide {
  const language = event.language !== '' ? event.language : event.session
  const chinese = isChinese(language)
  if (event.role === 'source') return chinese ? 'roommate' : 'owner'
  return chinese ? 'owner' : 'roommate'
}

/** Splits English into a settled head and a still-revising tail of the last few words. */
export function splitEnglish(text: string, isFinal: boolean): { english: string; englishPartial: string | undefined } {
  if (isFinal || text === '') return { english: text, englishPartial: undefined }
  let cut = text.length
  let words = 0
  while (cut > 0 && words < ENGLISH_PARTIAL_WORDS) {
    while (cut > 0 && text.charCodeAt(cut - 1) === 32) cut--
    while (cut > 0 && text.charCodeAt(cut - 1) !== 32) cut--
    words++
  }
  if (cut === 0) return { english: '', englishPartial: text }
  return { english: text.slice(0, cut), englishPartial: text.slice(cut) }
}

export class LiveFeed {
  private readonly turns: Turn[] = []
  private readonly byId = new Map<string, Turn>()
  private readonly listeners = new Set<(changes: readonly FeedChange[]) => void>()
  private readonly options: LiveFeedOptions
  private readonly now: () => number
  private readonly maxTurns: number
  private lines: readonly TranscriptLineData[] = []
  private linesDirty = false
  private conversation: Conversation | undefined
  private lastActivity = 0

  constructor(options: LiveFeedOptions) {
    this.options = options
    this.now = options.now ?? (() => Date.now())
    this.maxTurns = options.maxTurns ?? 200
  }

  /** Every turn, oldest first. The array is new after any change; unchanged turns keep their object. */
  getLines(): readonly TranscriptLineData[] {
    if (this.linesDirty) {
      this.lines = this.turns.map((turn) => turn.data)
      this.linesDirty = false
    }
    return this.lines
  }

  get size(): number {
    return this.turns.length
  }

  /** Changes since the last call, in order. Apply them to a `List` data source one by one. */
  subscribe(listener: (changes: readonly FeedChange[]) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Feeds one engine event. Only transcript events change the feed. */
  handle(event: LiveEvent): void {
    if (event.type === 'transcript') this.transcript(event.event)
  }

  /** The pause after a turn: its spotlight's gloss arrives (no-op when it has none or already shows it). */
  revealGloss(turnId: string): void {
    const turn = this.byId.get(turnId)
    if (turn === undefined || turn.gloss === undefined || turn.glossVisible) return
    turn.glossVisible = true
    const index = this.turns.indexOf(turn)
    if (this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
  }

  /** Re-reads speaker names (after a rename). */
  refreshSpeakers(): void {
    const changes: FeedChange[] = []
    this.turns.forEach((turn, index) => {
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
    })
    this.emit(changes)
  }

  clear(): void {
    const changes: FeedChange[] = []
    for (let index = this.turns.length - 1; index >= 0; index--) {
      const turn = this.turns[index]!
      turn.unsubscribe()
      turn.line.dispose()
      changes.push({ kind: 'remove', index, id: turn.id })
    }
    this.turns.length = 0
    this.byId.clear()
    this.linesDirty = true
    this.conversation = undefined
    this.emit(changes)
  }

  dispose(): void {
    for (const turn of this.turns) {
      turn.unsubscribe()
      turn.line.dispose()
    }
    this.turns.length = 0
    this.byId.clear()
    this.listeners.clear()
  }

  private transcript(event: TranscriptEvent): void {
    const changes: FeedChange[] = []
    let turn = this.byId.get(event.utteranceId)
    let index: number
    if (turn === undefined) {
      if (event.text.trim() === '') return
      turn = this.create(event)
      index = this.turns.length
      this.turns.push(turn)
      this.byId.set(turn.id, turn)
      this.linesDirty = true
      this.apply(turn, event)
      this.rebuild(turn, index)
      changes.push({ kind: 'insert', index, line: turn.data })
      while (this.turns.length > this.maxTurns) {
        const dropped = this.turns.shift()!
        this.byId.delete(dropped.id)
        dropped.unsubscribe()
        dropped.line.dispose()
        changes.push({ kind: 'remove', index: 0, id: dropped.id })
        index--
      }
    } else {
      index = this.turns.indexOf(turn)
      const sideBefore = turn.side
      this.apply(turn, event)
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
      // A change of side changes whether the next turn shows its speaker name.
      const next = this.turns[index + 1]
      if (turn.side !== sideBefore && next !== undefined && this.rebuild(next, index + 1)) {
        changes.push({ kind: 'update', index: index + 1, line: next.data })
      }
    }
    this.emit(changes)
    this.settle(turn)
  }

  /** The conversation a new turn joins: the current one, or a fresh one after a long pause. */
  private conversationFor(now: number): Conversation {
    if (this.conversation === undefined || now - this.lastActivity > CONVERSATION_GAP_MS) {
      this.conversation = {
        spotlighted: new Set(),
        firstPractising: new Map(),
        roommates: new Set(),
        stage: this.options.calm?.readingStage() ?? 'beginner',
      }
    }
    this.lastActivity = now
    return this.conversation
  }

  private create(event: TranscriptEvent): Turn {
    const line = this.options.core.createLiveLine()
    const conversation = this.conversationFor(this.now())
    const side = sideOf(event)
    if (side === 'roommate') conversation.roommates.add(ROOMMATE_SPEAKER)
    const turn: Turn = {
      id: event.utteranceId,
      side,
      speakerId: ROOMMATE_SPEAKER,
      conversation,
      spotlightId: undefined,
      spotlightDecided: false,
      gloss: undefined,
      glossVisible: false,
      chunkCache: new Map(),
      sourceText: '',
      sourceFinal: false,
      translationText: '',
      translationFinal: false,
      // Event times are on the engine's monotonic clock; only their difference is used.
      startedAt: this.now() - Math.max(0, event.timestampMs - event.speechStartMs),
      endedAt: undefined,
      line,
      unsubscribe: () => {},
      words: new Map(),
      updating: false,
      data: { id: event.utteranceId, source: 'roommate', words: [], english: '', startedAt: 0 },
      logged: false,
      announced: false,
    }
    // The core republishes this line when one of its words changes state; rebuild only this turn then.
    const unsubscribe = line.subscribe(() => {
      if (turn.updating) return
      const index = this.turns.indexOf(turn)
      if (index >= 0 && this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
    })
    ;(turn as { unsubscribe: () => void }).unsubscribe = unsubscribe
    return turn
  }

  private apply(turn: Turn, event: TranscriptEvent): void {
    if (event.role === 'source') {
      turn.side = sideOf(event)
      turn.sourceText = event.text
      turn.sourceFinal = event.isFinal
    } else {
      if (turn.sourceText === '') turn.side = sideOf(event)
      turn.translationText = event.text
      turn.translationFinal = event.isFinal
    }
    if (event.isFinal && turn.sourceFinal && turn.translationFinal) turn.endedAt = this.now()
    this.lastActivity = this.now()
  }

  /**
   * The calm transcript's marks for a roommate turn (section 5): the spotlight, chosen once the first sentence
   * ends (or the next one, if nothing in it qualifies), and the practising words on their first appearance.
   */
  private marks(turn: Turn, chinese: string, chineseFinal: boolean, partialFrom: number, words: readonly WordView[]): { spotlightId?: string; dots?: ReadonlySet<string> } {
    const calm = this.options.calm
    if (calm === undefined) return {}
    const convo = turn.conversation
    if (turn.side === 'roommate' && !turn.spotlightDecided) {
      const end = chineseFinal ? chinese.length : lastSentenceEnd(chinese, partialFrom)
      if (end > 0) {
        const pick = calm.spotlightFor(
          words.filter((w) => w.end <= end),
          convo.spotlighted,
        )
        if (pick !== undefined) {
          turn.spotlightId = `${turn.id}:${pick.start}`
          turn.spotlightDecided = true
          convo.spotlighted.add(pick.text)
          const meaning = calm.meaningIn(pick)
          if (meaning !== '') turn.gloss = { wordId: turn.spotlightId, meaning }
        } else if (chineseFinal) {
          turn.spotlightDecided = true
        }
      }
    }
    let dots: Set<string> | undefined
    for (const w of words) {
      if (w.state !== 'practising' || w.start >= partialFrom) continue
      const id = `${turn.id}:${w.start}`
      const first = convo.firstPractising.get(w.text)
      if (first === undefined) convo.firstPractising.set(w.text, id)
      if (first === undefined || first === id) (dots ??= new Set()).add(id)
    }
    return {
      ...(turn.spotlightId === undefined ? {} : { spotlightId: turn.spotlightId }),
      ...(dots === undefined ? {} : { dots }),
    }
  }

  /** Recomputes a turn's data. Returns true when it changed (and the turn has a new data object). */
  private rebuild(turn: Turn, index: number): boolean {
    const owner = turn.side === 'owner'
    const chinese = owner ? turn.translationText : turn.sourceText
    const chineseFinal = owner ? turn.translationFinal : turn.sourceFinal
    const englishText = owner ? turn.sourceText : turn.translationText
    const englishFinal = owner ? turn.sourceFinal : turn.translationFinal

    turn.updating = true
    let snapshot
    try {
      snapshot = turn.line.update(chinese)
    } finally {
      turn.updating = false
    }
    const partialFrom = chineseFinal ? Number.POSITIVE_INFINITY : Math.max(0, chinese.length - STABLE_LOOKBACK)
    const marks = this.marks(turn, chinese, chineseFinal, Math.min(partialFrom, chinese.length), snapshot.words)
    const words = toLineWords(turn.id, snapshot.words, partialFrom, turn.words, marks)
    const { english, englishPartial } = splitEnglish(englishText, englishFinal)
    const speaker = this.speakerLabel(turn, index)
    const stage = turn.conversation.stage
    const gloss = turn.gloss
    const chunks = this.chunks(turn, chinese, chineseFinal, Math.min(partialFrom, chinese.length), englishText, englishFinal, words)

    const old = turn.data
    const sameWords = old.words.length === words.length && old.words.every((word, i) => word === words[i])
    const sameChunks = old.chunks !== undefined && old.chunks.length === chunks.length && old.chunks.every((c, i) => c === chunks[i])
    if (
      old.source === turn.side &&
      sameWords &&
      old.english === english &&
      old.englishPartial === englishPartial &&
      old.speaker === speaker &&
      old.endedAt === turn.endedAt &&
      old.startedAt === turn.startedAt &&
      old.stage === stage &&
      old.gloss === gloss &&
      sameChunks &&
      (old.glossVisible === true) === turn.glossVisible
    ) {
      return false
    }
    turn.data = {
      id: turn.id,
      source: turn.side,
      words: sameWords ? old.words : words,
      english,
      startedAt: turn.startedAt,
      ...(englishPartial === undefined ? {} : { englishPartial }),
      ...(speaker === undefined ? {} : { speaker }),
      ...(turn.endedAt === undefined ? {} : { endedAt: turn.endedAt }),
      stage,
      chunks: sameChunks ? old.chunks! : chunks,
      ...(gloss === undefined ? {} : { gloss }),
      ...(turn.glossVisible ? { glossVisible: true } : {}),
    }
    this.linesDirty = true
    return true
  }

  /** The turn's chunks, keeping every unchanged chunk's object and never touching a closed one. */
  private chunks(turn: Turn, chinese: string, chineseFinal: boolean, chineseStable: number, english: string, englishFinal: boolean, words: readonly LineWord[]): TranscriptChunk[] {
    const fresh = chunkTurn({ turnId: turn.id, owner: turn.side === 'owner', chinese, chineseFinal, chineseStable, english, englishFinal, words })
    return fresh.map((chunk) => {
      const old = turn.chunkCache.get(chunk.id)
      if (old !== undefined && (old.closed || sameChunk(old, chunk))) return old
      turn.chunkCache.set(chunk.id, chunk)
      return chunk
    })
  }

  /**
   * Speaker names (section 1, "What shows when"): a roommate's name on their first turn in the conversation,
   * and on every change of speaker once two or more roommates have spoken. "You" is never shown.
   */
  private speakerLabel(turn: Turn, index: number): string | undefined {
    if (turn.side === 'owner') return undefined
    const convo = turn.conversation
    let previousRoommate: Turn | undefined
    for (let i = index - 1; i >= 0; i--) {
      const t = this.turns[i]!
      if (t.conversation !== convo) break
      if (t.side === 'roommate') {
        previousRoommate = t
        break
      }
    }
    const first = previousRoommate === undefined
    const changed = convo.roommates.size >= 2 && (previousRoommate === undefined || previousRoommate.speakerId !== turn.speakerId)
    return first || changed ? this.options.speakerName(turn.speakerId) : undefined
  }

  /** Logs the utterance once its source is final, and adds the translation when that is final too. */
  private settle(turn: Turn): void {
    const core = this.options.core
    if (turn.sourceFinal && !turn.logged && (this.options.shouldLog?.() ?? true)) {
      turn.logged = true
      const owner = turn.side === 'owner'
      const utterance = core.finalizeUtterance({
        id: turn.id,
        time: turn.startedAt,
        speaker: owner ? OWNER_SPEAKER : ROOMMATE_SPEAKER,
        language: owner ? 'en' : 'zh',
        text: turn.sourceText,
        ...(turn.translationFinal ? { translation: turn.translationText } : {}),
        ...(owner ? {} : { line: turn.line }),
      })
      if (utterance !== undefined) this.options.onLogged?.(utterance)
    }
    if (turn.logged && turn.translationFinal && turn.translationText !== '') {
      const logged = core.log.get(turn.id)
      if (logged !== undefined && logged.translation !== turn.translationText) core.log.update(turn.id, { translation: turn.translationText })
    }
    if (turn.sourceFinal && !turn.announced) {
      turn.announced = true
      const owner = turn.side === 'owner'
      this.options.onTurnFinal?.({
        id: turn.id,
        side: turn.side,
        hasSpotlight: turn.gloss !== undefined,
        chinese: owner ? turn.translationText : turn.sourceText,
        english: owner ? turn.sourceText : turn.translationText,
      })
    }
  }

  private emit(changes: readonly FeedChange[]): void {
    if (changes.length === 0) return
    for (const listener of [...this.listeners]) listener(changes)
  }
}
