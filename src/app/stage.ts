// Settled reveal (docs/MOTION.md, "How text arrives"; owner, 2026-12-07: "maybe should there be a slight delay until it
// appears visually so it doesnt change the text midway", and "just the words fade/blur in one by one that way it doesnt
// look like lag but its intentional"). The live feed says what is known; this decides when each piece is shown:
//
// 1. A chunk opens on screen with its lead line (the translation) only, as the last thing in the column. Its words are
//    released one at a time, whole, through a short queue at an even cadence (`Cadence`): never the instant the network
//    delivers them, never part of a word, never text that may still move to the next chunk.
// 2. When the chunk has closed (its lead complete, what was said final), its said line resolves under the lead, once.
// 3. Only then does the next chunk open (the column's one step), and its lead starts below.
//
// So only one line grows at a time and it grows into empty space; nothing shown changes or moves except the column's
// step between chunks. Turns already on screen when the stager starts, and turns it has finished presenting, pass
// through as they are (no stage: everything is simply there). Every other turn is presented, word by word, however it
// arrives: nothing (a chunk closing, the next one ready, the turn ending, a pile-up of events) releases more than one
// word at a time.
//
// Times are `performance.now()` milliseconds; the kit hands each word's time to the native line, which starts the
// resolve on the render server's clock (so the cadence stays even when the main thread is busy).
import { transcript } from '../theme/tokens'
import type { ChunkStage, TranscriptChunk, TranscriptLineData } from '../ui/transcript/types'
import { joinEnglish, splitWords } from '../ui/transcript/words'

/** What the stager reads: the live feed's turns and their changes. */
export interface StageSource {
  getLines(): readonly TranscriptLineData[]
  subscribe(listener: () => void): () => void
}

export interface StageClock {
  now(): number
  later(fn: () => void, ms: number): () => void
}

const realClock: StageClock = {
  now: () => performance.now(),
  later: (fn, ms) => {
    const handle = setTimeout(fn, Math.max(0, ms))
    return () => clearTimeout(handle)
  },
}

export interface StageOptions {
  readonly clock?: StageClock
  /** Milliseconds from a chunk opening (the column's step) to its first word. */
  readonly stepMs?: number
  /** The said line: as one piece (0) or word by word this many ms apart. */
  readonly saidStepMs?: number
  /** Reduce Motion: no queue, no steps; text shows as it is settled. */
  readonly reduced?: () => boolean
  /** A turn is on screen for the first time (its first chunk opened, or it was there when the stager started). */
  readonly onPresented?: (turnId: string) => void
}

/** One lead word as it went through the queue (for the measurements in docs/MOTION.md). */
export interface WordLog {
  readonly chunk: string
  readonly index: number
  readonly text: string
  /** When it was known and settled. */
  readonly knownAt: number
  /** When it began to resolve. */
  readonly at: number
}

export interface ChunkLog {
  readonly chunk: string
  readonly openAt: number
  /** When the chunk was first seen closed (its lead complete and what was said final). */
  readonly closedAt: number | undefined
  readonly saidAt: number | undefined
}

const C = transcript.cadence

/**
 * The share of the said line's resolve after which the next chunk may open: all of it, so the column's step never
 * starts while the said line is still coming into focus (one thing at a time: last lead word → said line → step →
 * the next chunk's first word).
 */
export const SAID_SETTLED = 1

/**
 * The word clock: when each word is released. Even by default (the stream's own word rate, eased), faster while a
 * queue builds (each word past `backlog` shortens the gap by `speedUp`, never under `minIntervalMs`), and never sooner
 * than `queueMs` after the word is known. Past the lag ceiling (a word would start more than `lagCeilingMs` after it
 * was known) the gap eases on down in proportion, never under `catchUpMs`: an even, faster run of single words that
 * catches up, never a flush. One word per call, so one start per gap: nothing at any boundary releases more.
 */
export class Cadence {
  private last = Number.NEGATIVE_INFINITY
  private interval: number = C.intervalMs
  private readonly arrivals: number[] = []

  /** The next word's start: known at `now`, not before `earliest`, with `backlog` words queued ahead of it. */
  next(now: number, earliest: number, backlog: number): number {
    this.arrivals.push(now)
    while (this.arrivals.length > 0 && now - this.arrivals[0]! > 4000) this.arrivals.shift()
    // The stream's own word rate over the last 4 s sets the steady gap, eased so it never jumps.
    if (this.arrivals.length >= 4) {
      const span = Math.max(1000, now - this.arrivals[0]!)
      const rate = 1000 / (span / (this.arrivals.length - 1))
      const target = Math.min(C.maxIntervalMs, Math.max(C.minIntervalMs, rate))
      this.interval += (target - this.interval) * 0.25
    }
    const over = Math.max(0, backlog - C.backlog)
    let gap = Math.max(C.minIntervalMs, this.interval / (1 + C.speedUp * over))
    const lag = this.last + gap - now
    if (lag > C.lagCeilingMs) gap = Math.max(C.catchUpMs, (gap * C.lagCeilingMs) / lag)
    const at = Math.max(now + C.queueMs, earliest, this.last + gap)
    this.last = at
    return at
  }
}

interface ChunkState {
  openAt: number
  /** The earliest its first word may start: after the column's step (and a new turn's speaker name). */
  firstAt: number
  /** Start time of each released lead word. */
  lead: number[]
  /** When each lead word was first seen final (waiting for its voice mark). */
  knownAt: number[]
  leadTexts: string[]
  closedAt: number | undefined
  said: { at: number; step: number } | undefined
  stage: ChunkStage
  out: TranscriptChunk | undefined
  source: TranscriptChunk | undefined
}

interface TurnState {
  readonly id: string
  /** False: shown as it is (it was on screen before the stager started, or it is presented). */
  staged: boolean
  readonly chunks: Map<string, ChunkState>
  speakerAt: number | undefined
  /** The engine's voice marks reach this turn: its lead words keep time with the voice. */
  voiced: boolean
  out: TranscriptLineData | undefined
  source: TranscriptLineData | undefined
}

/**
 * A chunk's lead line as the kit draws it (one entry per word the native line reveals: English words with their
 * punctuation, the Chinese line's words with their marks), and how many of them may show now: the ones the core says
 * are final for this chunk (`leadSettled`, from `ChunkLine.settled`: they will never change or move to another chunk),
 * all of them once the chunk has closed. The stager never guesses where the aligner could still break.
 */
export function leadWords(line: TranscriptLineData, chunk: TranscriptChunk): { readonly words: readonly string[]; readonly stable: number } {
  const spoken = chunk.spoken ?? (line.source === 'owner' ? 'en' : 'zh')
  const words = spoken === 'zh' ? splitWords(joinEnglish(chunk.english, chunk.englishPartial)) : chunk.words.map((w) => w.text + (w.trailing ?? ''))
  if (chunk.closed) return { words, stable: words.length }
  return { words, stable: Math.max(0, Math.min(words.length, chunk.leadSettled ?? 0)) }
}

/** The said line's words (for a word-by-word said line). */
function saidCount(line: TranscriptLineData, chunk: TranscriptChunk): number {
  const spoken = chunk.spoken ?? (line.source === 'owner' ? 'en' : 'zh')
  return spoken === 'zh' ? chunk.words.length : splitWords(chunk.english).length
}


export class StagedFeed {
  private readonly source: StageSource
  private readonly clock: StageClock
  private readonly stepMs: number
  private readonly saidStepMs: number
  private readonly reduced: () => boolean
  private readonly onPresented: ((turnId: string) => void) | undefined
  private readonly presented = new Set<string>()
  private readonly cadence = new Cadence()
  private readonly turns = new Map<string, TurnState>()
  private readonly listeners = new Set<() => void>()
  private lines: readonly TranscriptLineData[] = []
  private cancelTimer: (() => void) | undefined
  private timerAt = Number.POSITIVE_INFINITY
  private readonly unsubscribe: () => void
  readonly words: WordLog[] = []
  readonly chunkLog = new Map<string, ChunkLog>()
  /** Lead words that changed after they were released (the translation stream revised shown text). */
  revisions = 0

  constructor(source: StageSource, options: StageOptions = {}) {
    this.source = source
    this.clock = options.clock ?? realClock
    this.stepMs = options.stepMs ?? transcript.step.glideMs
    this.saidStepMs = options.saidStepMs ?? 0
    this.reduced = options.reduced ?? (() => false)
    this.onPresented = options.onPresented
    // What is already there when the stager starts is simply there.
    for (const line of source.getLines()) this.turns.set(line.id, { id: line.id, staged: false, chunks: new Map(), speakerAt: undefined, voiced: false, out: undefined, source: undefined })
    this.unsubscribe = source.subscribe(() => this.advance())
    this.advance(true)
  }

  getLines(): readonly TranscriptLineData[] {
    return this.lines
  }

  get size(): number {
    return this.lines.length
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    this.unsubscribe()
    this.cancelTimer?.()
    this.listeners.clear()
  }

  /** Recomputes what shows now; notifies when it changed. */
  advance(quiet = false): void {
    const now = this.clock.now()
    const reduced = this.reduced()
    const source = this.source.getLines()
    const out: TranscriptLineData[] = []
    let gate = true
    let freeAt = Number.NEGATIVE_INFINITY
    let wake = Number.POSITIVE_INFINITY
    // Words known but not shown yet, for the cadence's backlog.
    let waiting = 0
    for (const line of source) {
      let turn = this.turns.get(line.id)
      if (turn === undefined) {
        // Every turn that appears after the stager started is presented, even one that arrives already over (a short
        // turn whose final came with its first text, or events that piled up while the app was busy): shown as it
        // is, all its words would land in one frame.
        turn = { id: line.id, staged: !reduced, chunks: new Map(), speakerAt: undefined, voiced: false, out: undefined, source: undefined }
        this.turns.set(line.id, turn)
      }
      if (!turn.staged) {
        if (gate) out.push(line)
        continue
      }
      if (!gate) break
      const chunks = line.chunks ?? []
      const shown: TranscriptChunk[] = []
      let complete = line.endedAt !== undefined
      for (let k = 0; k < chunks.length; k++) {
        const chunk = chunks[k]!
        let state = turn.chunks.get(chunk.id)
        const lead = leadWords(line, chunk)
        if (state === undefined) {
          if (!gate) {
            waiting += lead.stable
            complete = false
            continue
          }
          const noLead = chunk.closed && lead.stable === 0
          if (lead.stable === 0 && !noLead) {
            gate = false
            complete = false
            continue
          }
          if (freeAt > now) {
            // The said line before it is still resolving: open when it has.
            wake = Math.min(wake, freeAt)
            gate = false
            waiting += lead.stable
            complete = false
            continue
          }
          // A new turn's speaker name resolves after the column's step, and its first word one beat later.
          const speaker = shown.length === 0 && turn.speakerAt === undefined
          state = { openAt: now, knownAt: [], firstAt: now + this.stepMs + (speaker && !reduced ? C.speakerBeatMs : 0), lead: [], leadTexts: [], closedAt: undefined, said: undefined, stage: { lead: [] }, out: undefined, source: undefined }
          turn.chunks.set(chunk.id, state)
          if (speaker) turn.speakerAt = now + this.stepMs
          this.chunkLog.set(chunk.id, { chunk: chunk.id, openAt: now, closedAt: undefined, saidAt: undefined })
        }
        // Release the lead's settled words through the queue.
        let changed = false
        // A shown word taken back (the aligner moved it on) or rewritten: counted, so the measurements can say how often.
        if (lead.words.length < state.leadTexts.length) {
          this.revisions += state.leadTexts.length - lead.words.length
          state.leadTexts.length = lead.words.length
        }
        for (let i = 0; i < state.leadTexts.length && i < lead.stable; i++) {
          if (lead.words[i]!.trimEnd() !== state.leadTexts[i]!.trimEnd()) {
            this.revisions++
            state.leadTexts[i] = lead.words[i]!
          }
        }
        if (chunk.leadVoiceAt !== undefined) turn.voiced = true
        for (let i = state.lead.length; i < lead.stable; i++) {
          // With the translated voice being heard, a word keeps time with it: it resolves no sooner than its voice
          // reaches the ear (docs/live-engine.md §4h), and waits for its voice mark a short while (`voiceWaitMs`)
          // after it is known. Without voice marks (fixtures, a held voice) the cadence alone paces it.
          const voiceAt = chunk.leadVoiceAt?.[i]
          if (!reduced && turn.voiced && voiceAt === undefined) {
            const known = (state.knownAt[i] ??= now)
            if (now < known + C.voiceWaitMs) {
              wake = Math.min(wake, known + C.voiceWaitMs)
              waiting += lead.stable - i
              break
            }
          }
          const backlog = this.queued(now) + (lead.stable - i - 1) + waiting
          // The queue's least wait counts from when the word became final, not from when its voice mark came in.
          const known = state.knownAt[i] ?? now
          const at = reduced ? now : Math.max(now, this.cadence.next(known, Math.max(state.firstAt, voiceAt ?? Number.NEGATIVE_INFINITY), backlog))
          state.lead.push(at)
          state.leadTexts.push(lead.words[i]!)
          this.words.push({ chunk: chunk.id, index: i, text: lead.words[i]!.trim(), knownAt: now, at })
          changed = true
        }
        if (chunk.closed && state.closedAt === undefined) state.closedAt = now
        if (chunk.closed && state.said === undefined) {
          const leadEnd = state.lead.length > 0 ? state.lead[state.lead.length - 1]! + C.wordMs * 0.5 : state.firstAt
          state.said = { at: reduced ? now : Math.max(now, leadEnd) + C.saidBeatMs, step: this.saidStepMs }
          const log = this.chunkLog.get(chunk.id)
          if (log !== undefined) this.chunkLog.set(chunk.id, { ...log, closedAt: state.closedAt, saidAt: state.said.at })
          changed = true
        }
        if (changed) state.stage = { lead: state.lead.slice(), ...(state.said === undefined ? {} : { said: state.said }) }
        if (changed || state.source !== chunk) {
          state.out = { ...chunk, stage: state.stage }
          state.source = chunk
        }
        shown.push(state.out!)
        if (state.said === undefined) {
          gate = false
          complete = false
          continue
        }
        // The next chunk opens once this one's said line has resolved, so the column's step never starts while a line
        // is still coming into focus.
        const saidEnd = state.said.at + state.said.step * Math.max(0, saidCount(line, chunk) - 1) + C.saidMs * SAID_SETTLED
        freeAt = reduced ? now : saidEnd
      }
      if (shown.length === 0) {
        if (complete && chunks.length === 0) out.push(line)
        break
      }
      // Fully presented: everything shown and at rest. From now on the turn is simply there.
      const lastSaid = [...turn.chunks.values()].reduce((t, s) => Math.max(t, (s.said?.at ?? 0) + C.saidMs + 200), 0)
      if (complete && shown.length === chunks.length && now >= lastSaid) {
        turn.staged = false
        out.push(line)
        continue
      }
      if (complete && shown.length === chunks.length) wake = Math.min(wake, lastSaid)
      const sameChunks = turn.out !== undefined && turn.out.chunks !== undefined && turn.out.chunks.length === shown.length && turn.out.chunks.every((c, i) => c === shown[i])
      if (!sameChunks || turn.source !== line) {
        turn.out = {
          ...line,
          chunks: shown,
          speakerAt: turn.speakerAt ?? now,
        }
        turn.source = line
      }
      out.push(turn.out!)
    }
    if (wake < Number.POSITIVE_INFINITY) this.wakeAt(wake)
    for (const line of out) {
      if (this.presented.has(line.id)) continue
      this.presented.add(line.id)
      if (this.presented.size > 1000) this.presented.delete(this.presented.values().next().value!)
      this.onPresented?.(line.id)
    }
    const changed = out.length !== this.lines.length || out.some((l, i) => l !== this.lines[i])
    this.lines = out
    if (changed && !quiet) for (const listener of [...this.listeners]) listener()
  }

  /** Words released but not started yet. */
  private queued(now: number): number {
    let n = 0
    for (let i = this.words.length - 1; i >= 0 && n < 50; i--) {
      if (this.words[i]!.at > now) n++
      else break
    }
    return n
  }

  private wakeAt(at: number): void {
    if (at >= this.timerAt && this.cancelTimer !== undefined) return
    this.cancelTimer?.()
    this.timerAt = at
    this.cancelTimer = this.clock.later(() => {
      this.cancelTimer = undefined
      this.timerAt = Number.POSITIVE_INFINITY
      this.advance()
    }, at - this.clock.now())
  }
}
