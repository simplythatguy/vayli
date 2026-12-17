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
// - Each final utterance is logged to the core exactly once, and only once it is a turn on the feed.
//
// A short line of its own from someone other than the speaker holding the floor ("对对对" between two of her lines,
// "yeah" in her pause) may be a reaction. Its text is held off the feed until that is decided, and then placed once:
// as a turn, or as an acknowledgement after the speaker's newest chunk (calm transcript 11.11). See `hold`. Only a line
// short in speech is held: one whose voice has gone on longer than a reaction can last is placed at once (`hear`). The
// engine holds the translated voice of a line it cannot decide itself until the feed's decision (`onReactionDecided`).
import { formatClock } from '../core/time'
import { ACK_RULES, CONVERSATION_GAP_MS, OWNER_SPEAKER, STABLE_LOOKBACK, ackSize, endsWithQuestion, lineForm, type AckDecision, type LearningCore, type LineSnapshot, type LiveLine, type Utterance } from '../core'
import { displayWords, type ChunkLine } from '../core'
import type { LiveEvent, ReactionEvent, ReactionOutcome, TranscriptEvent, VoiceMark } from '../live/types'
import { joinEnglish, splitWords } from '../ui/transcript/words'
import type { LineWord, TranscriptAck, TranscriptChunk, TranscriptLineData } from '../ui'
import type { TurnSpeakers } from '../speakers/turnSpeakers'
import { toLineWords, type LineWordCache } from './lineWords'
import { SpeechTrack } from './speechTrack'

/**
 * Which side of the conversation a turn is. With speaker recognition it is the speaker (calm transcript 11.2, rule 3);
 * without it, the language: the owner speaks English, roommates speak Chinese.
 */
export type TurnSide = 'owner' | 'roommate'

/** The language a turn was said in. Without speaker recognition it is the side; with it, the two are independent. */
type Spoken = 'en' | 'zh'

/** The roommate speaker id until the engine reports who is speaking (it reports language only today). */
export const ROOMMATE_SPEAKER = 'S1'

export { CONVERSATION_GAP_MS }

/** After this much quiet, the speaker line carries the time again (calm transcript 10.2). */
export const SPEAKER_TIME_AFTER_MS = 5 * 60 * 1000

/**
 * A short line that may be a reaction waits off the feed for its decision at most this long, then is placed as a turn
 * (coordinator's decision, round 3). Its translated voice waits for the same decision in the engine (`onReactionDecided`),
 * at most the same 1.2 s from the voice's arrival (`VoiceGuard.appCapMs`).
 */
export const REACTION_HOLD_MS = 1200

/**
 * A short line may be a reaction only when it arrives this soon after the floor-holder's last text (S3 on the arrival
 * clock: the engine's `ReactionSettings.gapMs`, which includes the ~1 s cadence of transcript batches).
 */
export const REACTION_GAP_MS = 2500

/** Reactions kept after they were decided, so that every later event for them keeps their disposition. */
const KEPT_REACTIONS = 64

type LoggedAck = NonNullable<Utterance['acks']>[number]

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
  /** The stager's clock (`performance.now()` ms), for the voice marks' times. */
  readonly stageNow?: () => number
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
  /**
   * Speaker recognition (docs/speaker-id.md §8): when given, a turn's side is the voice's when the decision is sure at
   * its first chunk (the language otherwise), fixed from then on; its name may arrive or change later.
   */
  readonly speakers?: TurnSpeakers
  /** The owner is not known yet: one turn offers "This is me" (`offerTurn`). */
  readonly ownerUnknown?: () => boolean
  /** The voice is the owner's ("This is me", or inferred): its lines are logged as the owner's. */
  readonly isOwnerVoice?: (speakerId: string) => boolean
  /** Runs `run` after `ms`; returns the function that cancels it. Defaults to the runtime's timers. */
  readonly schedule?: (run: () => void, ms: number) => () => void
  /**
   * The feed's decision about a short run the engine reported (`ReactionEvent.reactionId`), once per run: `reaction`
   * when it became an acknowledgement, `turn` when it is a turn (placed, kept in what was said, or its hold ran out).
   * The engine's translated voice for the run follows it (`LiveEngine.resolveReaction`).
   */
  readonly onReactionDecided?: (reactionId: string, outcome: ReactionOutcome) => void
  /** A logged line was taken out of the log (it was decided a reaction): its saved clip goes too. */
  readonly onUnlogged?: (utteranceId: string) => void
}

declare function setTimeout(callback: () => void, ms: number): unknown
declare function clearTimeout(handle: unknown): void
const defaultSchedule = (run: () => void, ms: number) => {
  const handle = setTimeout(run, ms)
  return () => clearTimeout(handle)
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
  /**
   * `held`: a short line that may be a reaction, off the feed until decided (`hold`). `placed`: a turn on the feed.
   * `reaction`: decided a reaction; never on the feed, never logged, kept so later events keep that.
   */
  state: 'held' | 'placed' | 'reaction'
  /** While held or a reaction: the turn whose speaker held the floor when it began. */
  holder: Turn | undefined
  /** Cancels the hold's cap. */
  cancelHold: (() => void) | undefined
  /** When its voice began, on the engine's clock (`TranscriptEvent.speechStartMs`). */
  readonly speechStartMs: number
  /**
   * The engine's latest report of it as a short line of its own, while the engine has not seen the holder go on: the
   * feed passes it on as `reaction` when the voice activity shows the holder went on first (`resumedByVoice`).
   */
  run: ReactionEvent | undefined
  /** As a reaction: the turn its acknowledgement was placed in, and the acknowledgement's id there. */
  ack: { readonly turn: Turn; readonly id: string } | undefined
  /** Reactions recorded on this turn's line: written to its logged line (`Utterance.acks`). */
  readonly reactions: LoggedAck[]
  side: TurnSide
  /** The language said (the first source event's). Fixed with speaker recognition, like the side. */
  spoken: Spoken
  /** The side came from the voice and is fixed (speaker recognition); otherwise it follows the language. */
  sideFixed: boolean
  /**
   * Its first chunk is on screen (`markPresented`). Until then a sure voice decision may still change the side; after,
   * the side and so the lead never change (only the name line does).
   */
  presented: boolean
  /** The roommate speaking (the engine reports language only, so every roommate turn is S1 for now). */
  readonly speakerId: string
  readonly conversation: Conversation
  /** The speaker line carries the time (a conversation's first turn, or after 5 minutes of quiet). */
  timed: boolean
  /** It opened after 5 minutes of quiet (its line is timed if it is a roommate's). */
  readonly afterQuiet: boolean
  sourceText: string
  sourceFinal: boolean
  /** The turn's own translation (ZH's Chinese for the owner, EN's English for a roommate), from `translations`. */
  translationText: string
  translationFinal: boolean
  /** Each session's translation, kept apart (a mixed turn has both; one must not overwrite the other). */
  readonly translations: { en: { text: string; final: boolean }; zh: { text: string; final: boolean } }
  /** The source event's text by spoken language (learning-core.md, reactions inside a turn). */
  segments: TranscriptEvent['segments']
  /** When each piece of a translation's voice reaches the ear (§4h), on the stager's clock, by voice language. */
  readonly voice: { en: VoicePoint[]; zh: VoicePoint[] }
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
  fedZh: string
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

/** Whether a line's text ends a sentence (。？！.?!…), past closing quotes and brackets. */
function endsSentence(text: string): boolean {
  return /[。？！.?!…]$/u.test(text.replace(/[\s」』”"’）)]+$/u, ''))
}

/** The language said, from one event (see `sideOf`). */
function spokenOf(event: TranscriptEvent): Spoken {
  return sideOf(event) === 'owner' ? 'en' : 'zh'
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

/** A translation's voice: from `playAt` (stager clock), the text up to `textLength` of its stream is being spoken. */
interface VoicePoint {
  readonly textLength: number
  readonly playAt: number
}

/** The translation stream a transcript event belongs to: by its session (EN's English, ZH's Chinese). */
function sessionOf(event: TranscriptEvent): 'en' | 'zh' {
  return isChinese(event.session) ? 'zh' : 'en'
}

/** A line's words as the kit draws them, each with its end in the line's stream (Chinese: the segmenter's words). */
function drawnEnds(line: ChunkLine): number[] {
  if (line.language === 'zh') {
    // Each of the line's words ends where the display unit holding it ends: with the mark that rides on it ("吗？"),
    // so a word is final only once its mark is known.
    const units = displayWords(line)
    return line.words.map((word) => {
      const start = word.start - line.offset
      const unit = units.find((u) => start >= u.start && start < u.end)
      return line.offset + (unit?.end ?? word.end - line.offset)
    })
  }
  const ends: number[] = []
  for (const word of displayWords(line)) {
    // An English unit is one or more space-separated words; the kit splits on spaces.
    const parts = word.text.trim().split(/\s+/).length
    for (let i = 0; i < parts; i++) ends.push(line.offset + word.end)
  }
  return ends
}

/**
 * The Chinese line's words before its still-revising tail (the last characters the segmenter can still re-split: "我"
 * became "我们", "谢" became "谢谢" on the back-and-forth). The core's settled length does not cover that re-split on a
 * translation line yet, so the screen also waits for it.
 */
function firstPartial(words: readonly LineWord[]): number {
  const i = words.findIndex((word) => word.isPartial)
  return i < 0 ? words.length : i
}

/** How many of a line's drawn words, in order, are final for its chunk (`ChunkLine.settled`). */
function settledWords(line: ChunkLine): number {
  if (line.done) return Number.POSITIVE_INFINITY
  let n = 0
  for (const end of drawnEnds(line)) {
    if (end - line.offset > line.settled) break
    n++
  }
  return n
}

/**
 * When each of a translated lead line's words is spoken (§4h): the first voice mark whose text reaches the word's end.
 * Undefined when the line is what was said, or no voice has been heard for it yet.
 */
function voiceTimes(line: ChunkLine, voice: readonly VoicePoint[], joined: boolean): readonly (number | undefined)[] | undefined {
  if (line.said || joined || voice.length === 0) return undefined
  const out: (number | undefined)[] = []
  let k = 0
  for (const end of drawnEnds(line)) {
    while (k < voice.length && voice[k]!.textLength < end) k++
    out.push(k < voice.length ? voice[k]!.playAt : undefined)
  }
  return out.some((t) => t !== undefined) ? out : undefined
}

function sameTimes(a: readonly (number | undefined)[] | undefined, b: readonly (number | undefined)[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  return a.every((t, i) => t === b[i])
}

function sameChunk(a: TranscriptChunk, b: TranscriptChunk): boolean {
  return (
    a.closed === b.closed &&
    a.leadSettled === b.leadSettled &&
    sameTimes(a.leadVoiceAt, b.leadVoiceAt) &&
    a.english === b.english &&
    a.englishPartial === b.englishPartial &&
    a.spoken === b.spoken &&
    a.lead === b.lead &&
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
  /** The turn whose name line offers "This is me" now (at most one). */
  private offered: string | undefined
  /** The first turn in which a voice the module is unsure of spoke Chinese while the owner was not known. */
  private unsureChinese: string | undefined
  private readonly stageNow: () => number
  /** Stager clock minus engine clock (voice marks are on the engine's). */
  private clockOffset = Number.POSITIVE_INFINITY
  private readonly schedule: (run: () => void, ms: number) => () => void
  /** Utterances decided reactions, newest last (their turns are kept for later events, up to `KEPT_REACTIONS`). */
  private readonly reactionIds: string[] = []
  /** Reactions older than that: every event for them is ignored. */
  private readonly gone = new Set<string>()
  /** The engine's run id of each short line of its own, for the core's decisions about it. */
  private readonly runs = new Map<string, string>()
  /** Reaction events that came before their utterance's first text. */
  private readonly early = new Map<string, ReactionEvent>()
  /** Runs of the other language inside a turn-holder's utterance, decided by the core in place (`reaction`). */
  private readonly inlineRuns = new Set<string>()
  /** What the engine was last told about each run's voice (`onReactionDecided`): `turn` after `reaction` is an upgrade. */
  private readonly answered = new Map<string, ReactionOutcome>()
  /** Voice activity, so that a line is held only while it is short in speech. */
  private readonly speech = new SpeechTrack()
  /** Turns held off the feed now. */
  private readonly held = new Set<Turn>()
  private readonly stopDecisions: () => void
  private offerDue: (() => void) | undefined

  constructor(options: LiveFeedOptions) {
    this.options = options
    this.now = options.now ?? (() => Date.now())
    this.stageNow = options.stageNow ?? (() => performance.now())
    this.maxTurns = options.maxTurns ?? 200
    this.schedule = options.schedule ?? defaultSchedule
    // The meaning check answers after the engine's event: a short line waiting for it is placed then.
    this.stopDecisions = options.core.acks.subscribe((decision) => {
      if (this.inlineRuns.has(decision.id)) return this.answerInline(decision)
      const id = this.runs.get(decision.id)
      const turn = id === undefined ? undefined : this.byId.get(id)
      if (turn !== undefined) this.decided(turn, decision)
    })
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
    else if (event.type === 'reaction') this.reaction(event.event)
    else if (event.type === 'voice') this.voice(event.event)
  }

  /**
   * A run of the other language inside the turn-holder's utterance, with the engine's decision (learning-core.md,
   * "Reactions inside a turn"): a reaction leaves what was said and becomes the chunk's acknowledgement; a decision
   * kept inline (a turn, a word such as Costco) changes nothing here.
   */
  private reaction(event: ReactionEvent): void {
    const turn = this.byId.get(event.utteranceId)
    if (turn === undefined) {
      if (this.gone.has(event.utteranceId)) return
      this.early.set(event.utteranceId, event)
      if (this.early.size > 32) this.early.delete(this.early.keys().next().value as string)
      return
    }
    // The run is what this utterance said (a line of its own), not a run of the other language inside it.
    if (isChinese(event.language) === (turn.spoken === 'zh')) {
      this.ownReaction(turn, event)
      return
    }
    turn.updating = true
    let inline = false
    this.inlineRuns.add(event.reactionId)
    if (this.inlineRuns.size > 256) this.inlineRuns.delete(this.inlineRuns.values().next().value as string)
    try {
      const decision = this.options.core.acks.reaction(event, turn.line)
      inline = decision.inline === true
      this.answerInline(decision)
    } finally {
      turn.updating = false
    }
    if (inline) return
    const index = this.turns.indexOf(turn)
    if (this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
  }

  /**
   * The engine's decision about a short line said as a line of its own: a reaction in a pause of its own, or one in the
   * holder's language told apart by a sure change of voice (docs/speaker-id.md §7.7, docs/live-engine.md §4i). The
   * core applies its rules to it (S6, S7, the meaning check: a line it would keep as a turn is a turn) and the feed
   * places it once (`decided`). A turn already on screen stays a turn: nothing shown moves or goes.
   */
  private ownReaction(turn: Turn, event: ReactionEvent): void {
    // On screen as a turn (or with nobody before it), it stays one: so does its voice.
    if (turn.state === 'placed' && turn.presented) return this.answer(event.reactionId, 'turn')
    const holder = turn.holder ?? this.turns[this.turns.indexOf(turn) - 1]
    if (holder === undefined) return this.answer(event.reactionId, 'turn')
    turn.holder = holder
    this.runs.set(event.reactionId, turn.id)
    if (this.runs.size > 256) this.runs.delete(this.runs.keys().next().value as string)
    turn.run = event.decision === 'pending' ? event : undefined
    // The core's decision reaches `decided` through its listener.
    this.options.core.acks.reaction(event, holder.line, { own: true })
    if (turn.state === 'held' && turn.run !== undefined) this.resumedByVoice(turn, event.timestampMs)
  }

  /**
   * S4 on the voice clock: a held line whose voice has ended, followed within `ACK_RULES.resumeMs` by a new utterance's
   * voice (the holder going on), is passed to the core as the engine's `reaction` would be. The engine decides S4 only
   * when the holder's next words are transcribed, about 1.1–1.4 s after they begin (tools/live-probe runs), which with a
   * meaning check or a reaction by form is often past the 1.2 s cap. The core's rules then decide it as before (a
   * reaction by its form or by the check's answer is a reaction; anything else is a turn).
   */
  private resumedByVoice(turn: Turn, atMs: number): void {
    const run = turn.run
    if (run === undefined || turn.holder === undefined || !this.speech.resumedAfter(turn.speechStartMs, atMs, ACK_RULES.resumeMs)) return
    turn.run = undefined
    this.options.core.acks.reaction({ ...run, decision: 'reaction' }, turn.holder.line, { own: true })
  }

  /** A short line's decision, from the engine's event or the meaning check's answer. */
  private decided(turn: Turn, decision: AckDecision): void {
    if (decision.kind === 'pending' || (decision.kind === 'ack' && decision.checking === true)) return
    if (decision.kind === 'ack') this.toReaction(turn)
    else if (turn.state === 'held') this.place(turn)
    else if (turn.state === 'reaction') this.upgrade(turn)
    this.answer(decision.id, turn.state === 'reaction' ? 'reaction' : 'turn')
  }

  /** A run inside the holder's utterance: its voice follows the core's decision once it no longer waits for a check. */
  private answerInline(decision: AckDecision): void {
    if (decision.kind === 'turn') this.answer(decision.id, 'turn')
    else if (decision.kind === 'ack' && decision.checking !== true) this.answer(decision.id, 'reaction')
  }

  /**
   * Tells the engine what a run is: its held translated voice is dropped (a reaction) or played (a turn). Each run is
   * told once, except that a reaction that grew into a turn is told `turn` again (the engine then plays the voice of it
   * that arrives from then on); a turn is never told `reaction`.
   */
  private answer(reactionId: string, outcome: ReactionOutcome): void {
    const before = this.answered.get(reactionId)
    if (before === outcome || before === 'turn') return
    this.answered.delete(reactionId)
    this.answered.set(reactionId, outcome)
    if (this.answered.size > 512) this.answered.delete(this.answered.keys().next().value as string)
    this.options.onReactionDecided?.(reactionId, outcome)
  }

  /**
   * Whether a new utterance is a short line that may be a reaction, and to whom: a short line (S2) whose own form
   * neither asks nor tells (S6), from someone other than the floor-holder (S1: another language, or with speaker
   * recognition possibly another voice), arriving inside or just after the holder's speech (S3), and not after a
   * question (S5: a short line then is an answer). Returns the holder.
   */
  private floorHolder(turn: Turn, event: TranscriptEvent): Turn | undefined {
    if (event.role !== 'source' || !this.isShort(turn)) return undefined
    const holder = this.turns[this.turns.length - 1]
    if (holder === undefined || event.timestampMs - holder.lastAt > REACTION_GAP_MS) return undefined
    if (endsWithQuestion(holder.sourceText)) return undefined
    if (holder.spoken === turn.spoken) {
      const speakers = this.options.speakers
      if (speakers === undefined) return undefined
      const a = speakers.turn(holder.id)?.speakerId
      const b = speakers.turn(turn.id)?.speakerId
      if (a !== undefined && b !== undefined && a === b) return undefined
    }
    return holder
  }

  /** What was said is short (S2) and its form neither asks nor tells (S6). */
  private isShort(turn: Turn): boolean {
    const text = turn.sourceText.trim()
    if (text === '') return false
    const limit = turn.spoken === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn
    return ackSize(text, turn.spoken) <= limit && !lineForm(text, turn.spoken).turn
  }

  /**
   * Whether a line is still short in speech (S2): its voice, as far as the engine's voice activity tells, has not gone
   * on longer than a reaction can last (`ACK_RULES.maxSpeechMs`). The first piece of a reply arrives about a second
   * into it, while it is still being said; a reaction has usually ended by then (calm transcript 11.11).
   *
   * With no voice activity for its end (no meter readings, or the phone's own voice muted the meter while the line was
   * being said), the transcript's shape tells instead (round 6). Gemini closes a short line that is already over when
   * its first piece arrives with a sentence mark ("No way.", 没错。, "When?") and leaves a line still being said open
   * ("Sure,", 好啊,, 几点): in the 13 recorded simulator runs, 15 of 18 short lines whole at their first piece ended a
   * sentence, and no line that went on did except 可以。, revised to 可以， 17 ms later. So a line whose text ends a
   * sentence is short and may be held like any other; one that does not is still being said and is placed at once
   * (`isShort` has already checked the text against the S2 limits). Voice heard past the limit before the phone cut it
   * still makes it long.
   */
  private shortInSpeech(turn: Turn, atMs: number): boolean {
    const speech = this.speech.of(turn.speechStartMs, atMs)
    if (speech !== undefined && (!speech.cut || speech.spokenMs > ACK_RULES.maxSpeechMs)) return speech.spokenMs <= ACK_RULES.maxSpeechMs
    return endsSentence(turn.sourceText)
  }

  /**
   * A voice-activity reading from the engine (the meter's `isVoice`, 250 ms hangover; or the level's
   * `isSpeechDetected`, 600 ms): a held line whose voice has now gone on longer than a reaction can last is a turn and
   * is placed at once. `gated`: the microphone is muted for the phone's own voice.
   */
  hear(voice: boolean, atMs: number, hangoverMs: number, gated = false): void {
    this.speech.note(voice, atMs, hangoverMs, gated)
    for (const turn of [...this.held]) {
      if (!this.shortInSpeech(turn, atMs)) this.place(turn)
      else this.resumedByVoice(turn, atMs)
    }
  }

  /**
   * Holds a short line off the feed until it is decided (round 3): the meaning check answers, or the engine sees the
   * holder go on (a reaction) or stop (a turn). After `REACTION_HOLD_MS` it is placed as a turn, and at once if its
   * voice goes on past a reaction's length (`hear`). Either way it is placed once and never reclassified on screen.
   */
  private hold(turn: Turn, holder: Turn): void {
    turn.state = 'held'
    turn.holder = holder
    this.held.add(turn)
    turn.cancelHold = this.schedule(() => this.place(turn), REACTION_HOLD_MS)
  }

  /** A reaction event that came before its utterance's first text, applied once the utterance has a turn. */
  private applyEarly(id: string): void {
    const early = this.early.get(id)
    if (early === undefined) return
    this.early.delete(id)
    this.reaction(early)
  }

  /** Puts a turn on the feed, as its newest turn, and logs it once final. */
  private place(turn: Turn): void {
    if (turn.state === 'placed' || !this.byId.has(turn.id)) return
    turn.cancelHold?.()
    turn.cancelHold = undefined
    this.held.delete(turn)
    turn.state = 'placed'
    // A turn: the voice of every run the engine reported for it plays (a hold that ran out, or a line that grew).
    for (const [reactionId, turnId] of this.runs) if (turnId === turn.id) this.answer(reactionId, 'turn')
    const changes: FeedChange[] = []
    this.insert(turn, changes)
    this.syncOffer(changes)
    this.emit(changes)
    this.settle(turn)
  }

  private insert(turn: Turn, changes: FeedChange[]): void {
    // The time goes on the first roommate turn after a start or 5 minutes of quiet (owners have no speaker line).
    if (turn.side === 'roommate') {
      turn.timed = turn.conversation.roommates.size === 0 || turn.afterQuiet
      turn.conversation.roommates.add(ROOMMATE_SPEAKER)
    }
    const index = this.turns.length
    this.turns.push(turn)
    this.linesDirty = true
    this.rebuild(turn, index)
    changes.push({ kind: 'insert', index, line: turn.data })
    while (this.turns.length > this.maxTurns) {
      const dropped = this.turns.shift()!
      this.forget(dropped)
      changes.push({ kind: 'remove', index: 0, id: dropped.id })
    }
  }

  private forget(turn: Turn): void {
    turn.cancelHold?.()
    this.held.delete(turn)
    this.byId.delete(turn.id)
    turn.unsubscribe()
    this.options.speakers?.closeTurn(turn.id)
    turn.line.dispose()
  }

  /**
   * Decided a reaction while not on screen: it leaves the feed (and the log, if it was logged before it was decided)
   * and becomes the acknowledgement after the holder's newest chunk, recorded on that line in the log. Nothing in it
   * counts as heard. It keeps this disposition for every later event, unless it grows into a turn (`upgrade`).
   */
  private toReaction(turn: Turn): void {
    if (turn.state === 'reaction' || (turn.state === 'placed' && turn.presented)) return
    const holder = turn.holder
    if (holder === undefined || !this.byId.has(holder.id)) return
    turn.cancelHold?.()
    turn.cancelHold = undefined
    this.held.delete(turn)
    if (turn.state === 'placed') {
      const index = this.turns.indexOf(turn)
      this.turns.splice(index, 1)
      this.linesDirty = true
      if (this.offered === turn.id) this.offered = undefined
      this.emit([{ kind: 'remove', index, id: turn.id }])
    }
    turn.state = 'reaction'
    if (turn.logged) {
      this.options.core.log.remove([turn.id])
      turn.logged = false
      this.options.onUnlogged?.(turn.id)
    }
    // After the holder's newest chunk: the holder's turn, or the newest turn of the same speaker after it.
    const target = this.continuing(holder)
    // Without the mark that closed it as a line ("Yeah." is "Yeah" between her chunks); a question or exclamation keeps it.
    const text = turn.sourceText.trim().replace(/[,，、;；:：.。]+$/u, '')
    const id = `${turn.id}:ack`
    turn.ack = { turn: target, id }
    target.line.addAck({ id, text, language: turn.spoken, chunk: Math.max(0, target.line.currentChunk()) })
    target.reactions.push({ id: turn.id, text, language: turn.spoken, speaker: this.loggedSpeaker(turn), chunk: Math.max(0, target.line.currentChunk()) })
    this.writeReactions(target)
    this.reactionIds.push(turn.id)
    while (this.reactionIds.length > KEPT_REACTIONS) {
      const old = this.byId.get(this.reactionIds.shift()!)
      if (old === undefined) continue
      this.forget(old)
      this.gone.add(old.id)
      if (this.gone.size > 500) this.gone.delete(this.gone.values().next().value as string)
    }
    const changes: FeedChange[] = []
    this.syncOffer(changes)
    this.emit(changes)
  }

  /**
   * A reaction that grew into a turn (more words, or words that ask or tell) or that the meaning check made one: its
   * acknowledgement goes if it was not shown yet (if it was, it stays exactly as it is), and the turn opens as the
   * newest on the feed.
   */
  private upgrade(turn: Turn): void {
    if (turn.state !== 'reaction') return
    const ack = turn.ack
    if (ack !== undefined) {
      ack.turn.line.upgradeAck(ack.id)
      const at = ack.turn.reactions.findIndex((item) => item.id === turn.id)
      if (at >= 0) ack.turn.reactions.splice(at, 1)
      this.writeReactions(ack.turn)
      turn.ack = undefined
    }
    const at = this.reactionIds.indexOf(turn.id)
    if (at >= 0) this.reactionIds.splice(at, 1)
    this.place(turn)
  }

  /**
   * Where the acknowledgement goes: after the holder's chunk it followed, unless the holder has gone on in a turn that is
   * on screen already (then after that turn's newest chunk, once it closes: an acknowledgement never pushes shown text).
   */
  private continuing(holder: Turn): Turn {
    for (let i = this.turns.length - 1; i >= 0; i--) {
      const turn = this.turns[i]!
      if (turn === holder) break
      if (turn.presented && turn.side === holder.side && turn.spoken === holder.spoken) return turn
    }
    return holder
  }

  /** The reactions recorded on a logged line. */
  private writeReactions(turn: Turn): void {
    if (!turn.logged) return
    const log = this.options.core.log
    const logged = log.get(turn.id)
    if (logged === undefined || (turn.reactions.length === 0 && logged.acks === undefined)) return
    log.update(turn.id, { acks: turn.reactions.length === 0 ? undefined : [...turn.reactions] })
  }

  /** When a piece of translated voice reaches the ear (§4h): the lead line's words keep time with it. */
  private voice(mark: VoiceMark): void {
    const turn = this.byId.get(mark.utteranceId)
    if (turn === undefined || mark.isEstimate || !Number.isFinite(this.clockOffset)) return
    const list = turn.voice[isChinese(mark.language) ? 'zh' : 'en']
    const last = list[list.length - 1]
    if (last !== undefined && mark.textLength <= last.textLength) return
    list.push({ textLength: mark.textLength, playAt: mark.playAtMs + this.clockOffset })
    const index = this.turns.indexOf(turn)
    if (index >= 0 && this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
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
    if (index >= 0 && this.rebuild(turn, index)) this.emit([{ kind: 'update', index, line: turn.data }])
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

  /**
   * The turn's first chunk is on screen (the stager opened it, or it was there when the feed was shown): from now on
   * its side, and so which line leads, never changes; a later decision changes only its name.
   */
  markPresented(turnId: string): void {
    const turn = this.byId.get(turnId)
    if (turn === undefined || turn.presented) return
    turn.presented = true
    // "This is me" goes only on a turn that is on screen: it may move here now. Not from inside the stager's own
    // update (it calls this while it advances), so a moment later.
    if (this.options.speakers === undefined || this.offerDue !== undefined) return
    this.offerDue = this.schedule(() => {
      this.offerDue = undefined
      const changes: FeedChange[] = []
      this.syncOffer(changes)
      this.emit(changes)
    }, 0)
  }

  /** Re-reads speaker names (after a rename). */
  refreshSpeakers(): void {
    const changes: FeedChange[] = []
    this.turns.forEach((turn, index) => {
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
    })
    this.syncOffer(changes)
    this.emit(changes)
  }

  clear(): void {
    const changes: FeedChange[] = []
    for (let index = this.turns.length - 1; index >= 0; index--) changes.push({ kind: 'remove', index, id: this.turns[index]!.id })
    for (const turn of [...this.byId.values()]) this.forget(turn)
    this.turns.length = 0
    this.byId.clear()
    this.reactionIds.length = 0
    this.held.clear()
    this.speech.clear()
    this.linesDirty = true
    this.conversation = undefined
    this.offered = undefined
    this.emit(changes)
  }

  dispose(): void {
    for (const turn of [...this.byId.values()]) {
      turn.cancelHold?.()
      turn.unsubscribe()
      turn.line.dispose()
    }
    this.offerDue?.()
    this.stopDecisions()
    this.turns.length = 0
    this.byId.clear()
    this.listeners.clear()
  }

  private transcript(event: TranscriptEvent): void {
    // The engine's clock against the stager's: the least difference seen is the one with the least delivery delay.
    this.clockOffset = Math.min(this.clockOffset, this.stageNow() - event.timestampMs)
    const changes: FeedChange[] = []
    let turn = this.byId.get(event.utteranceId)
    if (turn === undefined) {
      // A reaction decided long ago: its late translation or a revision opens nothing.
      if (event.text.trim() === '' || this.gone.has(event.utteranceId)) return
      turn = this.create(event)
      this.byId.set(turn.id, turn)
      this.apply(turn, event)
      const holder = this.floorHolder(turn, event)
      if (holder !== undefined && this.shortInSpeech(turn, event.timestampMs)) {
        this.hold(turn, holder)
        this.applyEarly(turn.id)
        return
      }
      turn.state = 'placed'
      this.insert(turn, changes)
      this.syncOffer(changes)
      this.emit(changes)
      this.settle(turn)
      this.applyEarly(turn.id)
      return
    } else if (turn.state === 'held') {
      this.apply(turn, event)
      // It grew past the limits, its words now ask or tell, or its voice went on too long: a turn, at once.
      if (event.role === 'source' && (!this.isShort(turn) || !this.shortInSpeech(turn, event.timestampMs))) this.place(turn)
      return
    } else if (turn.state === 'reaction') {
      // Every later event keeps it a reaction (its translation is not shown), unless it grows into a turn.
      this.apply(turn, event)
      if (event.role === 'source' && !this.isShort(turn)) this.upgrade(turn)
      return
    } else {
      const index = this.turns.indexOf(turn)
      this.apply(turn, event)
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
    }
    this.syncOffer(changes)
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
    const spoken = spokenOf(event)
    // The side at the turn's first chunk: the voice when the decision is sure by now, else the language. Fixed then.
    const speaker = this.options.speakers?.openTurn(event.utteranceId, event.utteranceId, spoken)
    const side: TurnSide = speaker?.side ?? (spoken === 'en' ? 'owner' : 'roommate')
    // A turn said in English is chunked on what was said, with ZH's Chinese for it (10.17); the side sets the lead.
    const line = this.options.core.createLiveLine(event.utteranceId, {
      ...(spoken === 'en' ? { said: 'en' as const } : {}),
      ...(speaker === undefined ? {} : { side }),
    })
    const { conversation, quietFor } = this.conversationFor(now)
    const turn: Turn = {
      id: event.utteranceId,
      state: 'held',
      holder: undefined,
      cancelHold: undefined,
      speechStartMs: event.speechStartMs,
      run: undefined,
      ack: undefined,
      reactions: [],
      side,
      spoken,
      sideFixed: speaker !== undefined,
      presented: false,
      speakerId: ROOMMATE_SPEAKER,
      conversation,
      // Set when it is placed (`insert`): a reaction never takes the conversation's first time line.
      timed: false,
      afterQuiet: quietFor > SPEAKER_TIME_AFTER_MS,
      sourceText: '',
      sourceFinal: false,
      translationText: '',
      translationFinal: false,
      translations: { en: { text: '', final: false }, zh: { text: '', final: false } },
      segments: undefined,
      voice: { en: [], zh: [] },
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
      fedZh: '',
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
      if (!turn.sideFixed) {
        turn.side = sideOf(event)
        turn.spoken = spokenOf(event)
      }
      turn.sourceText = event.text
      turn.sourceFinal = event.isFinal
      turn.segments = event.segments
    } else {
      // An utterance the service misheard arrives as a translation only: its side comes from the translation.
      if (turn.sourceText === '' && !turn.sideFixed) {
        turn.side = sideOf(event)
        turn.spoken = spokenOf(event)
      }
      turn.translations[sessionOf(event)] = { text: event.text, final: event.isFinal }
    }
    // The translation of what was said: ZH's Chinese for English, EN's English for Chinese.
    const own = turn.translations[turn.spoken === 'en' ? 'zh' : 'en']
    turn.translationText = own.text
    turn.translationFinal = own.final
    if (event.isFinal && turn.sourceFinal && turn.translationFinal) turn.endedAt = this.now()
    this.lastActivity = this.now()
  }

  /** Feeds the core what changed and reads its snapshot (spotlight chosen at a sentence end). */
  private snapshotOf(turn: Turn): LineSnapshot {
    const saidEnglish = turn.spoken === 'en'
    const chinese = saidEnglish ? turn.translationText : turn.sourceText
    const chineseFinal = saidEnglish ? turn.translationFinal : turn.sourceFinal
    const english = saidEnglish ? turn.sourceText : turn.translationText
    const englishFinal = saidEnglish ? turn.sourceFinal : turn.translationFinal
    const core = this.options.core
    turn.updating = true
    try {
      const at = turn.lastAt
      // What was said, then its translation, each with the engine's time (learning-core.md, "The Live screen's use").
      const said = saidEnglish ? english : chinese
      const saidFinal = saidEnglish ? englishFinal : chineseFinal
      const saidKey = `${said}|${saidFinal ? 1 : 0}`
      if (turn.fedChinese !== saidKey) {
        turn.fedChinese = saidKey
        turn.line.updateSaid(said, { final: saidFinal, at, ...(turn.segments === undefined ? {} : { segments: turn.segments }) })
      }
      // Each session's translation on its own (EN's English over what was said in Chinese, ZH's Chinese over the
      // English): a mixed turn needs both, and the read-back filter needs each stream whole.
      for (const language of ['en', 'zh'] as const) {
        const { text, final } = turn.translations[language]
        const key = `${text}|${final ? 1 : 0}`
        if (text === '' || (language === 'en' ? turn.fedEnglish : turn.fedZh) === key) continue
        if (language === 'en') turn.fedEnglish = key
        else turn.fedZh = key
        turn.line.updateTranslation(language, text, { final, at })
      }
      // Cheap, and does nothing once chosen: considers complete sentences only until the turn is final. Only Chinese a
      // roommate said: never the owner's own Chinese, never Ting's translation of a roommate's English (11.5, 11.6).
      if (turn.side === 'roommate' && !saidEnglish && chinese !== '') core.spotlight({ id: turn.id, speaker: turn.speakerId, text: chinese, final: chineseFinal, line: turn.line })
    } finally {
      turn.updating = false
    }
    return turn.line.getSnapshot()
  }

  /** Recomputes a turn's data. Returns true when it changed (and the turn has a new data object). */
  private rebuild(turn: Turn, index: number): boolean {
    const saidEnglish = turn.spoken === 'en'
    const snapshot = this.snapshotOf(turn)
    const chinese = snapshot.text
    const chineseFinal = saidEnglish ? turn.translationFinal : turn.sourceFinal
    const englishText = saidEnglish ? turn.sourceText : turn.translationText
    const englishFinal = saidEnglish ? turn.sourceFinal : turn.translationFinal
    // Words still being revised. ZH's Chinese for the owner's English says where its words are final (round 6: as soon
    // as no text still to come can re-split them); what a roommate said keeps the last `STABLE_LOOKBACK` characters open.
    const partialFrom = chineseFinal
      ? Number.POSITIVE_INFINITY
      : saidEnglish
        ? (snapshot.words.find((word) => word.end > snapshot.stableEnd)?.start ?? Number.POSITIVE_INFINITY)
        : Math.max(0, chinese.length - STABLE_LOOKBACK)
    const words = toLineWords(turn.id, snapshot.words, partialFrom, turn.words)
    const chunks = this.chunks(turn, snapshot, words, englishFinal)
    const { english, englishPartial } = splitEnglish(englishText, englishFinal)
    const { speaker, slot, isMe } = this.speakerLine(turn, index)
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
      old.speakerSlot === slot &&
      old.offerIsMe === isMe &&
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
      ...(slot ? { speakerSlot: true } : {}),
      ...(isMe ? { offerIsMe: true } : {}),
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
      const leadWordCount = c.lead.language === 'zh' ? chunkWords.length : splitWords(joinEnglish(c.joined ? '' : english.text, c.joined ? undefined : english.partial)).length
      const voiceAt = voiceTimes(c.lead, turn.voice[c.lead.language === 'zh' ? 'zh' : 'en'], c.joined)
      return {
        id: `${turn.id}#${c.id}`,
        words: chunkWords,
        // The core's settled signal: how many of the lead's drawn words are final for this chunk (learning-core.md,
        // "Settled text and display words").
        leadSettled: c.joined ? 0 : Math.min(leadWordCount, settledWords(c.lead), c.lead.language === 'zh' ? firstPartial(chunkWords) : Number.POSITIVE_INFINITY),
        ...(voiceAt === undefined ? {} : { leadVoiceAt: voiceAt }),
        english: c.joined ? '' : english.text,
        ...(c.joined || english.partial === '' ? {} : { englishPartial: english.partial }),
        // Frozen for the screen once both of its lines are done.
        closed: c.closed && c.lead.done && c.secondary.done,
        spoken: c.said,
        // The core leads by side; say so when that is not the language not said (speaker recognition, 11.5, 11.6).
        ...(c.lead.language !== (c.said === 'zh' ? 'en' : 'zh') ? { lead: c.lead.language as 'zh' | 'en' } : {}),
        ...(waiting === undefined || c.joined ? {} : { reserve: waiting }),
        ...(c.joined ? { continues: true } : {}),
        ...(acks === undefined ? {} : { acks }),
      }
    })
    return fresh.map((chunk) => {
      const old = turn.chunkCache.get(chunk.id)
      // A closed chunk is frozen; only an acknowledgement placed after it (a new list), or the voice of its last words
      // reaching the ear after it closed, rebuilds it.
      if (old !== undefined && ((old.closed && chunk.closed && ackKey(old.acks) === ackKey(chunk.acks) && sameTimes(old.leadVoiceAt, chunk.leadVoiceAt)) || sameChunk(old, chunk))) return old
      turn.chunkCache.set(chunk.id, chunk)
      return chunk
    })
  }

  /**
   * Speaker line (calm transcript 10.2): a roommate's first turn in the conversation, and every change of speaker
   * once two or more roommates have spoken; the 12-hour time at a conversation's start or after 5 minutes of quiet.
   * Never for the owner.
   *
   * With speaker recognition (docs/speaker-id.md §4, §8.4) the name is the voice's (`label`: a name or "Speaker N";
   * none for a provisional voice or the owner), and it may arrive or change after the turn is on screen. So that
   * nothing moves then, every turn keeps its name line's room inside the turn gap (`speakerSlot`); a timed line (the
   * first turn, or after a quiet) shows the time at once and the name joins it. A roommate speaking English is always
   * named: it is not obvious who spoke (11.5).
   */
  private speakerLine(turn: Turn, index: number): { speaker: string | undefined; slot: boolean; isMe: boolean } {
    const { speaker, slot } = this.nameLine(turn, index)
    return { speaker, slot, isMe: this.offered === turn.id }
  }

  /**
   * "This is me" (docs/speaker-id.md §8.5), while the owner is not known, on one turn only: the most recent turn that
   * shows a voice's name, or the first turn in which a voice the module is unsure of spoke Chinese (that may be the
   * owner practising: until the owner is known, their own Chinese is translated back into their ear).
   */
  private offerTurn(): string | undefined {
    const speakers = this.options.speakers
    if (speakers === undefined || this.options.ownerUnknown?.() !== true) return undefined
    if (this.unsureChinese === undefined) {
      const first = this.turns.find((t) => t.spoken === 'zh' && speakers.turn(t.id)?.speakerId === undefined && speakers.turn(t.id)?.unsureId !== undefined)
      this.unsureChinese = first?.id
    }
    for (let index = this.turns.length - 1; index >= 0; index--) {
      const turn = this.turns[index]!
      // Only on a turn on screen, and never beside a voice someone has named ("Lin  This is me").
      if (!turn.presented) continue
      if (turn.id === this.unsureChinese) return turn.id
      const voice = speakers.turn(turn.id)
      const label = voice?.label
      if (label !== undefined && voice?.named !== true && this.nameLine(turn, index).speaker?.startsWith(label) === true) return turn.id
    }
    return undefined
  }

  /** Moves the offer when the turn it belongs on changed, rebuilding the turn it leaves and the one it joins. */
  private syncOffer(changes: FeedChange[]): void {
    const next = this.offerTurn()
    if (next === this.offered) return
    const previous = this.offered
    this.offered = next
    for (const id of [previous, next]) {
      const turn = id === undefined ? undefined : this.byId.get(id)
      if (turn === undefined) continue
      const index = this.turns.indexOf(turn)
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
    }
  }

  private nameLine(turn: Turn, index: number): { speaker: string | undefined; slot: boolean } {
    const slot = this.options.speakers !== undefined
    if (turn.side === 'owner') {
      // Drawn on the owner's side, but the voice is surely a roommate's (decided after it was shown): name them in the
      // room the turn keeps; the text stays where it is.
      const corrected = this.options.speakers?.voiceSide(turn.id) === 'roommate' ? this.options.speakers.turn(turn.id)?.label : undefined
      return { speaker: corrected, slot }
    }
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
    const speakers = this.options.speakers
    if (speakers !== undefined) {
      const voice = speakers.turn(turn.id)
      const label = voice?.label
      const timed = turn.timed || first
      if (timed) {
        const time = formatClock(turn.startedAt)
        return { speaker: label === undefined ? time : `${label} · ${time}`, slot }
      }
      const before = previousRoommate === undefined ? undefined : speakers.turn(previousRoommate.id)?.speakerId
      const changed = voice?.speakerId !== undefined && before !== undefined && before !== voice.speakerId
      const show = label !== undefined && (changed || turn.spoken === 'en')
      return { speaker: show ? label : undefined, slot }
    }
    const changed = convo.roommates.size >= 2 && previousRoommate !== undefined && previousRoommate.speakerId !== turn.speakerId
    if (!first && !changed && !turn.timed) return { speaker: undefined, slot }
    const name = this.options.speakerName(turn.speakerId)
    return { speaker: turn.timed ? `${name} · ${formatClock(turn.startedAt)}` : name, slot }
  }

  /** Speaker recognition changed these turns' names (a late or corrected decision, a rename, a merge, a forget). */
  relabel(turnIds: readonly string[]): void {
    const changes: FeedChange[] = []
    for (const id of new Set(turnIds)) {
      const turn = this.byId.get(id)
      if (turn === undefined) continue
      const index = this.turns.indexOf(turn)
      if (!turn.presented) this.reside(turn)
      if (index < 0) continue
      if (this.rebuild(turn, index)) changes.push({ kind: 'update', index, line: turn.data })
      // A line already logged takes the correction too: the voice decided late, or "This is me".
      if (turn.logged) {
        const speaker = this.loggedSpeaker(turn)
        const logged = this.options.core.log.get(turn.id)
        if (logged !== undefined && logged.speaker !== speaker) this.options.core.log.update(turn.id, { speaker })
      }
      // A later roommate turn's "change of speaker" depends on this one.
      const next = this.turns[index + 1]
      if (next !== undefined && this.rebuild(next, index + 1)) changes.push({ kind: 'update', index: index + 1, line: next.data })
    }
    this.syncOffer(changes)
    this.emit(changes)
  }

  /** A turn not shown yet takes the side its voice now surely decides (Sol X1: a roommate's English filed as the owner's). */
  private reside(turn: Turn): void {
    const side = this.options.speakers?.reside(turn.id)
    if (side === undefined) return
    turn.side = side
    turn.sideFixed = true
    turn.line.setSide(side)
    // Nothing of it is shown yet, so its frozen chunks may be rebuilt with the new lead.
    turn.chunkCache.clear()
    if (side === 'roommate') {
      turn.timed = turn.conversation.roommates.size === 0 || turn.afterQuiet
      turn.conversation.roommates.add(ROOMMATE_SPEAKER)
    } else {
      turn.timed = false
    }
  }

  /**
   * Who said a turn, for the log: the voice, when speaker recognition is sure of it and of the owner (the owner's id for
   * the owner's voice), whatever side the turn is drawn on; else the owner for the owner's side or the owner's voice;
   * else the voice when sure; else the one roommate id.
   */
  private loggedSpeaker(turn: Turn): string {
    const speakers = this.options.speakers
    const voice = speakers?.turn(turn.id)?.speakerId
    const sure = speakers?.voiceSide(turn.id)
    if (sure !== undefined && voice !== undefined) return sure === 'owner' ? OWNER_SPEAKER : voice
    if (turn.side === 'owner' || (voice !== undefined && this.options.isOwnerVoice?.(voice) === true)) return OWNER_SPEAKER
    return voice ?? turn.speakerId
  }

  /** Logs the utterance once its source is final, and adds the translation when that is final too. */
  private settle(turn: Turn): void {
    if (turn.state !== 'placed') return
    const core = this.options.core
    if (turn.sourceFinal && !turn.logged && (this.options.shouldLog?.() ?? true)) {
      turn.logged = true
      const other = turn.spoken === 'en' ? 'zh' : 'en'
      // The voice when it is known by now; a later decision or "This is me" corrects the log (`relabel`).
      const utterance = core.finalizeUtterance({
        id: turn.id,
        time: turn.startedAt,
        speaker: this.loggedSpeaker(turn),
        language: turn.spoken,
        text: turn.sourceText,
        ...(turn.translationFinal ? { translation: turn.line.translationText(other) } : {}),
        line: turn.line,
      })
      if (utterance !== undefined) this.options.onLogged?.(utterance)
      this.writeReactions(turn)
    }
    if (turn.logged && turn.translationFinal && turn.translationText !== '') {
      // The kept translation (read-back text dropped), not the raw stream.
      const kept = turn.line.translationText(turn.spoken === 'en' ? 'zh' : 'en')
      const logged = core.log.get(turn.id)
      if (logged !== undefined && kept !== '' && logged.translation !== kept) core.log.update(turn.id, { translation: kept })
    }
    if (turn.sourceFinal && !turn.announced) {
      turn.announced = true
      const saidEnglish = turn.spoken === 'en'
      this.options.onTurnFinal?.({
        id: turn.id,
        side: turn.side,
        hasSpotlight: turn.side === 'roommate' && turn.data.words.some((w) => w.spotlight === true),
        chinese: saidEnglish ? turn.translationText : turn.sourceText,
        english: saidEnglish ? turn.sourceText : turn.translationText,
      })
    }
  }

  private emit(changes: readonly FeedChange[]): void {
    if (changes.length === 0) return
    for (const listener of [...this.listeners]) listener(changes)
  }
}
