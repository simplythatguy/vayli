// The live transcript as data. Engine transcript events (partial and final, per utterance) go through the
// learning core's live line (docs/learning-core.md, "Calm transcript") and come out as the kit's
// `TranscriptLineData`, one per turn, each a list of chunks with their English.
//
// The core decides the calm transcript's marks: the turn's spotlight (`learning.spotlight`, once per turn, at a
// sentence end), the dots on a practising word's first appearance, the chunks and the English under each, the
// gloss at the pause (`turnGloss`). This file turns them into rows and
// adds what is the screen's: speaker lines, partial tails, and logging each final utterance once.
//
// Hot path rules:
// - An event touches only its own turn. Every other turn keeps its `TranscriptLineData` object, so memoised
//   rows cannot re-render.
// - Inside a turn, words that did not change keep their `LineWord` object, and chunks that did not change keep
//   their `TranscriptChunk` object; a closed chunk is never rebuilt.
// - A word state change reaches only the turns that show that word: the core republishes those live lines.
// - Each final utterance is logged to the core exactly once.
import { formatClock } from '../core/time'
import { CONVERSATION_GAP_MS, OWNER_SPEAKER, STABLE_LOOKBACK, type LearningCore, type LineSnapshot, type LiveLine, type Utterance } from '../core'
import type { LiveEvent, TranscriptEvent } from '../live/types'
import type { LineWord, TranscriptAck, TranscriptChunk, TranscriptLineData } from '../ui'
import { toLineWords, type LineWordCache } from './lineWords'

/** Which side of the conversation a turn is. The owner speaks English; roommates speak Chinese. */
export type TurnSide = 'owner' | 'roommate'

/** The roommate speaker id until the engine reports who is speaking (it reports language only today). */
export const ROOMMATE_SPEAKER = 'S1'

export { CONVERSATION_GAP_MS }

/** After this much quiet, the speaker line carries the time again (calm transcript 10.2). */
export const SPEAKER_TIME_AFTER_MS = 5 * 60 * 1000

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
  /** Display name for a speaker id ("S1" → "Lin"). */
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
}

/** English words still being revised are drawn quieter: the last few while the text is not final. */
export const ENGLISH_PARTIAL_WORDS = 3

/** What the feed remembers about the conversation in progress (for speaker lines). */
interface Conversation {
  /** Roommates who have spoken (names show on every change once there are two). */
  readonly roommates: Set<string>
}

interface Turn {
  readonly id: string
  side: TurnSide
  /** The roommate speaking (the engine reports language only, so every roommate turn is S1 for now). */
  readonly speakerId: string
  readonly conversation: Conversation
  /** The speaker line carries the time (a conversation's first turn, or after 5 minutes of quiet). */
  readonly timed: boolean
  sourceText: string
  sourceFinal: boolean
  translationText: string
  translationFinal: boolean
  readonly startedAt: number
  endedAt: number | undefined
  readonly line: LiveLine
  readonly unsubscribe: () => void
  readonly words: LineWordCache
  /** The last object made for each chunk id; a closed chunk is frozen here and never rebuilt. */
  readonly chunkCache: Map<string, TranscriptChunk>
  /** Acknowledgements placed after a chunk, by the chunk's index (11.11). */
  readonly acks: Map<number, TranscriptAck[]>
  /** What the core was last given, so an unchanged stream is not passed again. */
  fedChinese: string
  fedEnglish: string
  /** The engine's clock at the last event (the core's time rules and `chunk.timing` run on it). */
  lastAt: number
  /** True while this feed itself is updating `line` (its listener then ignores the echo). */
  updating: boolean
  /** The spotlight's gloss, from `turnGloss` once the turn's pause has come. */
  gloss: { readonly wordId: string; readonly meaning: string } | undefined
  data: TranscriptLineData
  logged: boolean
  announced: boolean
}

function isChinese(language: string): boolean {
  const lower = language.toLowerCase()
  return lower.startsWith('zh') || lower.startsWith('cmn') || lower.startsWith('yue')
}

/** The script a text is written in: Chinese when it has more Han characters than Latin letters. */
function scriptOf(text: string): 'zh' | 'en' | undefined {
  let han = 0
  let latin = 0
  for (const ch of text) {
    if (/[㐀-鿿豈-﫿]/.test(ch)) han++
    else if (/[A-Za-z]/.test(ch)) latin++
  }
  if (han === 0 && latin === 0) return undefined
  return han * 2 >= latin ? 'zh' : 'en'
}

/**
 * The speaker's side from one event. A source event: the language the service reports, else the script of what was
 * said (its segments, its text); never the session, which is the language it translates into, not the one spoken (a
 * real-key replay drew a roommate's Chinese as the owner's turn that way). A translation: its language, else its
 * session (the target), the opposite side.
 */
function sideOf(event: TranscriptEvent): TurnSide {
  if (event.role === 'source') {
    const spoken = event.language !== '' ? (isChinese(event.language) ? 'zh' : 'en') : (event.segments?.[0]?.language as 'zh' | 'en' | undefined) ?? scriptOf(event.text)
    // Nothing to tell by yet: a roommate (Ting is for the owner's roommates' Chinese first).
    return spoken === 'en' ? 'owner' : 'roommate'
  }
  const language = event.language !== '' ? event.language : event.session
  return isChinese(language) ? 'owner' : 'roommate'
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

/** Acknowledgements compare by what they say (the core hands a new list on every update). */
function ackKey(acks: readonly TranscriptAck[] | undefined): string {
  return acks === undefined ? '' : acks.map((a) => a.text).join(' · ')
}

function sameChunk(a: TranscriptChunk, b: TranscriptChunk): boolean {
  return (
    a.closed === b.closed &&
    a.english === b.english &&
    a.englishPartial === b.englishPartial &&
    a.spoken === b.spoken &&
    a.reserve === b.reserve &&
    ackKey(a.acks) === ackKey(b.acks) &&
    a.words.length === b.words.length &&
    a.words.every((w, i) => w === b.words[i])
  )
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
  private lastActivity = Number.NEGATIVE_INFINITY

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

  /**
   * An acknowledgement (calm transcript 11.11): the other side's short reaction while this turn's speaker keeps the
   * turn. Placed after the chunk it fell in once that chunk has closed; the same listener's reactions in one gap
   * join on one line (at most three shown). The core's detector calls this; fixtures call it directly today.
   */
  addAck(turnId: string, afterChunk: number, ack: TranscriptAck): void {
    const turn = this.byId.get(turnId)
    if (turn === undefined) return
    const list = turn.acks.get(afterChunk) ?? []
    if (list.some((a) => a.text === ack.text)) return
    turn.acks.set(afterChunk, [...list, ack])
    const index = this.turns.indexOf(turn)
    if (this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
  }

  /**
   * A silence inside the turn being spoken, measured from the level events (the core cannot hear): 450 ms closes the
   * open chunk when it stands alone; 250–449 ms closes it after a sentence-final particle (calm transcript 10.3).
   */
  pause(gapMs: number): void {
    const turn = [...this.turns].reverse().find((t) => t.endedAt === undefined)
    if (turn === undefined) return
    turn.updating = true
    try {
      turn.line.pause(gapMs, { at: turn.lastAt + gapMs })
    } finally {
      turn.updating = false
    }
    const index = this.turns.indexOf(turn)
    if (this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
  }

  /**
   * The pause after a turn: its spotlight's gloss arrives (no-op when it has none, is not logged yet, or shows it).
   * Only under the newest chunk of the newest turn, where it grows into the empty room below: a gloss under any other
   * chunk would push the chunks after it, and nothing shown moves (docs/MOTION.md, "How text arrives"). Otherwise the
   * word keeps its spotlight and the gloss stays in the sheet and History.
   */
  revealGloss(turnId: string): void {
    const turn = this.byId.get(turnId)
    if (turn === undefined || turn.gloss !== undefined || turn.side !== 'roommate') return
    if (this.turns[this.turns.length - 1] !== turn) return
    const gloss = this.options.core.turnGloss(turnId)
    if (gloss === null || gloss.meaning === '') return
    const wordId = `${turn.id}:${gloss.start}`
    const last = turn.data.chunks?.[turn.data.chunks.length - 1]
    if (last !== undefined && !last.words.some((w) => w.id === wordId)) return
    turn.gloss = { wordId, meaning: gloss.meaning }
    const index = this.turns.indexOf(turn)
    if (this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
  }

  /** The turn ids whose spotlight word is chosen (their gloss is due at the next pause). */
  hasSpotlight(turnId: string): boolean {
    const turn = this.byId.get(turnId)
    return turn !== undefined && turn.data.words.some((w) => w.spotlight === true)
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
      this.apply(turn, event)
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
    }
    this.emit(changes)
    this.settle(turn)
  }

  /** The conversation a new turn joins: the current one, or a fresh one after a long pause. */
  private conversationFor(now: number): { conversation: Conversation; quietFor: number } {
    const quietFor = now - this.lastActivity
    if (this.conversation === undefined || quietFor > CONVERSATION_GAP_MS) {
      this.conversation = { roommates: new Set() }
    }
    this.lastActivity = now
    return { conversation: this.conversation, quietFor }
  }

  private create(event: TranscriptEvent): Turn {
    const now = this.now()
    const side = sideOf(event)
    // A turn said in English (the owner today) is chunked on what was said, with ZH's Chinese over it (10.17).
    const line = this.options.core.createLiveLine(event.utteranceId, side === 'owner' ? { said: 'en' } : undefined)
    const { conversation, quietFor } = this.conversationFor(now)
    // The time goes on the first roommate turn after a start or 5 minutes of quiet (owners have no speaker line).
    const firstRoommate = side === 'roommate' && conversation.roommates.size === 0
    if (side === 'roommate') conversation.roommates.add(ROOMMATE_SPEAKER)
    const turn: Turn = {
      id: event.utteranceId,
      side,
      speakerId: ROOMMATE_SPEAKER,
      conversation,
      timed: side === 'roommate' && (firstRoommate || quietFor > SPEAKER_TIME_AFTER_MS),
      sourceText: '',
      sourceFinal: false,
      translationText: '',
      translationFinal: false,
      // Event times are on the engine's monotonic clock; only their difference is used.
      startedAt: now - Math.max(0, event.timestampMs - event.speechStartMs),
      endedAt: undefined,
      line,
      unsubscribe: () => {},
      words: new Map(),
      chunkCache: new Map(),
      acks: new Map(),
      fedChinese: '',
      fedEnglish: '',
      lastAt: event.timestampMs,
      updating: false,
      gloss: undefined,
      data: { id: event.utteranceId, source: side, words: [], english: '', startedAt: 0 },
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
    turn.lastAt = event.timestampMs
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

  /** Feeds the core what changed and reads its snapshot (spotlight chosen at a sentence end). */
  private snapshotOf(turn: Turn): LineSnapshot {
    const owner = turn.side === 'owner'
    const chinese = owner ? turn.translationText : turn.sourceText
    const chineseFinal = owner ? turn.translationFinal : turn.sourceFinal
    const english = owner ? turn.sourceText : turn.translationText
    const englishFinal = owner ? turn.sourceFinal : turn.translationFinal
    const core = this.options.core
    turn.updating = true
    try {
      const at = turn.lastAt
      // What was said, then its translation, each with the engine's time (learning-core.md, "The Live screen's use").
      const said = owner ? english : chinese
      const saidFinal = owner ? englishFinal : chineseFinal
      const translation = owner ? chinese : english
      const translationFinal = owner ? chineseFinal : englishFinal
      const saidKey = `${said}|${saidFinal ? 1 : 0}`
      if (turn.fedChinese !== saidKey) {
        turn.fedChinese = saidKey
        turn.line.updateSaid(said, { final: saidFinal, at })
      }
      const translationKey = `${translation}|${translationFinal ? 1 : 0}`
      if (turn.fedEnglish !== translationKey && translation !== '') {
        turn.fedEnglish = translationKey
        turn.line.updateTranslation(owner ? 'zh' : 'en', translation, { final: translationFinal, at })
      }
      // Cheap, and does nothing once chosen: considers complete sentences only until the turn is final.
      if (!owner && chinese !== '') core.spotlight({ id: turn.id, speaker: turn.speakerId, text: chinese, final: chineseFinal, line: turn.line })
    } finally {
      turn.updating = false
    }
    return turn.line.getSnapshot()
  }

  /** Recomputes a turn's data. Returns true when it changed (and the turn has a new data object). */
  private rebuild(turn: Turn, index: number): boolean {
    const owner = turn.side === 'owner'
    const snapshot = this.snapshotOf(turn)
    const chinese = snapshot.text
    const chineseFinal = owner ? turn.translationFinal : turn.sourceFinal
    const englishText = owner ? turn.sourceText : turn.translationText
    const englishFinal = owner ? turn.sourceFinal : turn.translationFinal
    const partialFrom = chineseFinal ? Number.POSITIVE_INFINITY : Math.max(0, chinese.length - STABLE_LOOKBACK)
    const words = toLineWords(turn.id, snapshot.words, partialFrom, turn.words)
    const chunks = this.chunks(turn, snapshot, words, englishFinal)
    const { english, englishPartial } = splitEnglish(englishText, englishFinal)
    const speaker = this.speakerLabel(turn, index)
    const gloss = turn.gloss

    const old = turn.data
    const sameWords = old.words.length === words.length && old.words.every((word, i) => word === words[i])
    const sameChunks = old.chunks !== undefined && old.chunks.length === chunks.length && old.chunks.every((c, i) => c === chunks[i])
    if (
      old.source === turn.side &&
      sameWords &&
      sameChunks &&
      old.english === english &&
      old.englishPartial === englishPartial &&
      old.speaker === speaker &&
      old.endedAt === turn.endedAt &&
      old.startedAt === turn.startedAt &&
      old.gloss === gloss
    ) {
      return false
    }
    turn.data = {
      id: turn.id,
      source: turn.side,
      words: sameWords ? old.words : words,
      chunks: sameChunks ? old.chunks! : chunks,
      english,
      startedAt: turn.startedAt,
      ...(englishPartial === undefined ? {} : { englishPartial }),
      ...(speaker === undefined ? {} : { speaker }),
      ...(turn.endedAt === undefined ? {} : { endedAt: turn.endedAt }),
      ...(gloss === undefined ? {} : { gloss, glossVisible: true }),
    }
    this.linesDirty = true
    return true
  }

  /**
   * The core's chunks as the kit's: each chunk's words, and its English (a chunk the translator joined to the one
   * before shows none; a closed chunk still waiting for its English reserves one line). The owner's English that
   * has arrived ahead of its Chinese shows as a last, open chunk. Unchanged chunks keep their object; a closed one
   * is never rebuilt.
   */
  private chunks(turn: Turn, snapshot: LineSnapshot, words: readonly LineWord[], _englishFinal: boolean): TranscriptChunk[] {
    const byId = new Map<string, LineWord>()
    for (const word of words) byId.set(word.id, word)
    const fresh: TranscriptChunk[] = snapshot.chunks.map((c) => {
      // By role (10.17): the core says which line leads, what each holds, and which still waits for its text.
      const chinese = c.lead.language === 'zh' ? c.lead : c.secondary
      const english = c.lead.language === 'en' ? c.lead : c.secondary
      const chunkWords = chinese.words.map((view) => byId.get(`${turn.id}:${view.start}`)).filter((w): w is LineWord => w !== undefined)
      const waiting = c.lead.waiting ? c.lead.language : c.secondary.waiting ? c.secondary.language : undefined
      const acks = turn.acks.get(c.index) ?? (c.ack !== null ? [{ id: `${turn.id}#${c.id}:ack`, text: c.ack.text, language: c.ack.language }] : undefined)
      return {
        id: `${turn.id}#${c.id}`,
        words: chunkWords,
        english: c.joined ? '' : english.text,
        ...(c.joined || english.partial === '' ? {} : { englishPartial: english.partial }),
        // Frozen for the screen once both of its lines are done.
        closed: c.closed && c.lead.done && c.secondary.done,
        spoken: c.said,
        ...(waiting === undefined || c.joined ? {} : { reserve: waiting }),
        ...(acks === undefined ? {} : { acks }),
      }
    })
    return fresh.map((chunk) => {
      const old = turn.chunkCache.get(chunk.id)
      // A closed chunk is frozen; only an acknowledgement placed after it (a new list) rebuilds it, once.
      if (old !== undefined && ((old.closed && chunk.closed && ackKey(old.acks) === ackKey(chunk.acks)) || sameChunk(old, chunk))) return old
      turn.chunkCache.set(chunk.id, chunk)
      return chunk
    })
  }

  /**
   * Speaker line (calm transcript 10.2): a roommate's first turn in the conversation, and every change of speaker
   * once two or more roommates have spoken; the 12-hour time at a conversation's start or after 5 minutes of quiet.
   * Never for the owner.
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
    const changed = convo.roommates.size >= 2 && previousRoommate !== undefined && previousRoommate.speakerId !== turn.speakerId
    if (!first && !changed && !turn.timed) return undefined
    const name = this.options.speakerName(turn.speakerId)
    return turn.timed ? `${name} · ${formatClock(turn.startedAt)}` : name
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
        speaker: owner ? OWNER_SPEAKER : turn.speakerId,
        language: owner ? 'en' : 'zh',
        text: turn.sourceText,
        ...(turn.translationFinal ? { translation: turn.translationText } : {}),
        line: turn.line,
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
        hasSpotlight: !owner && turn.data.words.some((w) => w.spotlight === true),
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
