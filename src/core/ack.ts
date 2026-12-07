/**
 * Acknowledgements (calm-transcript 11.11): a short reaction from the other
 * side while the speaker keeps the turn ("yeah", "no way", 对对对, 真的假的).
 * Recognised by behaviour first (signals S1–S5, on the device, from the
 * engine's timing), then confirmed or corrected by a background meaning check
 * (a fast Gemini text call), never from a list of words. The meaning check may
 * only turn an acknowledgement into a turn, never the reverse; one already
 * placed stays exactly where it is and the turn opens under it.
 */
import { requestJson, type GeminiOptions } from './gemini'
import type { LiveLine } from './live'
import type { Language } from './log'
import type { RecentSaid } from './readback'
import type { ReactionRun } from './reactions'
import type { KeyValueStorage } from './storage'

export const ACK_RULES = {
  /** S2: longest speech, ms. */
  maxSpeechMs: 1200,
  /** S2: most Han characters in Chinese. */
  maxZh: 4,
  /** S2: most words in English. */
  maxEn: 4,
  /** S3: starts at most this long after the turn-holder's last speech. */
  gapMs: 700,
  /** S4: the turn-holder resumes within this long after it ends. Also how long the decision may wait. */
  resumeMs: 1000,
  /** A reaction the meaning check confirmed this many times for a speaker (a language, today) is a habit… */
  habitAfter: 3,
  /** …and is accepted at up to this multiple of the S2 limits. */
  habitStretch: 1.5,
  /** What followed the reaction, sent to the meaning check: the turn-holder's text within this long after it began. */
  followMs: 2000,
  /** The meaning check turns an acknowledgement into a turn when it answers `content` with at least this confidence. */
  contentConfidence: 0.5,
} as const

/** S1 other side · S2 short · S3 inside the other's speech · S4 the turn-holder keeps the turn · S5 not an answer to a question. */
export type AckSignal = 'S1' | 'S2' | 'S3' | 'S4' | 'S5'

/**
 * One utterance as the detector takes it: the engine's transcript event for
 * the utterance (text, language) with its voice-activity span (change E5's
 * per-utterance segments; the 15 Hz level events can stand in until then).
 * All times on the engine's one monotonic clock.
 */
export interface AckUtterance {
  readonly id: string
  /** The script of what was said (the transcript event's `language`). */
  readonly language: Language
  /** A speaker id once speaker recognition exists; S1 then compares speakers instead of languages. */
  readonly speaker?: string
  /** What was said so far (the source transcript). */
  readonly text: string
  readonly final?: boolean
  /** Voice activity began (the transcript event's `speechStartMs`). */
  readonly speechStartMs: number
  /** Voice activity ended, once the engine has seen it. */
  readonly speechEndMs?: number
  /** When this update arrived. */
  readonly atMs: number
}

export type AckKind = 'turn' | 'pending' | 'ack'

export interface AckJudgement {
  readonly verdict: 'react' | 'content'
  readonly confidence: number
  /** Round trip of the meaning check. */
  readonly ms: number
}

export interface AckDecision {
  readonly id: string
  /** 'pending': hold it (do not draw it, hold its voice) until decided, at most `resumeMs` + 200 ms after it ends. */
  readonly kind: AckKind
  /** What behaviour alone decided (before the meaning check). */
  readonly behaviour: AckKind
  /** For a turn by behaviour: the first signal that failed; 'first' when nobody held the turn. null otherwise. */
  readonly failed: AckSignal | 'first' | null
  /** For an acknowledgement: the turn it fell in and that turn's chunk. */
  readonly holder?: string
  readonly chunk?: number
  /** It was shown as an acknowledgement line (its chunk closed) before any upgrade. */
  readonly placed: boolean
  /** Behaviour said acknowledgement; it is now a turn (it grew, or the meaning check said `content`). */
  readonly upgraded: boolean
  /** The meaning check's answer, once it came. */
  readonly judged?: AckJudgement
  /**
   * A run of the other language inside the turn-holder's own text (`reaction`), shown where it was said: a real turn
   * inside the utterance, or an embedded word (`embedded`: Costco, 酱油) that is part of the sentence. The screen opens
   * no turn for it.
   */
  readonly inline?: boolean
  readonly embedded?: boolean
}

/** The behaviour signals for one short utterance, as measured. `resumed`: undefined until S4 can be told. */
export interface AckFacts {
  readonly otherSide: boolean
  readonly language: Language
  readonly text: string
  readonly durationMs: number
  /** Still speaking: S2 can still fail, S4 cannot be told yet. */
  readonly speaking: boolean
  readonly startsInside: boolean
  readonly holderAsked: boolean
  readonly resumed: boolean | undefined
  /** S2 multiple for a household habit (1, or `habitStretch`). */
  readonly stretch?: number
}

/** Han characters in Chinese, words in English: S2's measure of length. */
export function ackSize(text: string, language: Language): number {
  if (language === 'zh') {
    let n = 0
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code >= 0x3400 && code <= 0x9fff) n++
    }
    return n
  }
  return text.split(/[\s,.;:!?…—–-]+/).filter((word) => /[A-Za-z0-9㐀-鿿]/.test(word)).length
}

/** True when a turn's last sentence asks something: ends in ？ or ?, or (Chinese) in a final 吗 or 呢. */
export function endsWithQuestion(text: string): boolean {
  const trimmed = text.replace(/[\s」』”"’）)]+$/u, '')
  if (/[？?]$/.test(trimmed)) return true
  return /[吗呢]$/.test(trimmed.replace(/[。！!…]+$/, ''))
}

/** Behaviour alone (11.11): an acknowledgement when S1–S5 all hold; decided once S4 is known. */
export function decideByBehaviour(facts: AckFacts): { readonly kind: AckKind; readonly failed: AckSignal | null } {
  if (!facts.otherSide) return { kind: 'turn', failed: 'S1' }
  const stretch = facts.stretch ?? 1
  const limit = (facts.language === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn) * stretch
  if (ackSize(facts.text, facts.language) > limit || facts.durationMs > ACK_RULES.maxSpeechMs * stretch) return { kind: 'turn', failed: 'S2' }
  if (!facts.startsInside) return { kind: 'turn', failed: 'S3' }
  if (facts.holderAsked) return { kind: 'turn', failed: 'S5' }
  if (facts.speaking || facts.resumed === undefined) return { kind: 'pending', failed: null }
  return facts.resumed ? { kind: 'ack', failed: null } : { kind: 'turn', failed: 'S4' }
}

/** Normalised text a habit is counted by. */
export const habitKey = (text: string) => text.toLowerCase().replace(/[\s\p{P}]+/gu, '')

interface Holder {
  readonly key: string
  readonly language: Language
  id: string
  /** Latest voice span of the turn-holder: start, and end once seen. */
  startMs: number
  endMs: number | undefined
  /** Speech spans of the turn-holder's utterances, for S4 and for what followed. */
  readonly spans: { id: string; startMs: number; endMs: number | undefined; text: string }[]
  line: LiveLine | undefined
  text: string
}

interface Candidate {
  readonly id: string
  readonly key: string
  readonly language: Language
  text: string
  readonly startMs: number
  endMs: number | undefined
  final: boolean
  readonly holder: Holder
  /** The turn-holder's last chunk (both lines) and whether it asked something, as of the reaction's start. */
  readonly holderChunk: { readonly said: string; readonly translation: string }
  readonly holderAsked: boolean
  readonly startsInside: boolean
  readonly chunk: number
  resumed: boolean | undefined
  decision: AckDecision
  /** The meaning check was asked (once per reaction), and is still in flight. */
  asked: boolean
  judging: boolean
}

export interface AckDetectorOptions {
  /** Gemini settings, read at each meaning check (no key: behaviour alone). */
  readonly gemini?: () => GeminiOptions
  /** Household habits are kept here (`a/h/<speaker or language>/<text>`). */
  readonly storage?: KeyValueStorage
  /** Turn the meaning check off (tests of behaviour alone). */
  readonly meaning?: boolean
  /** Every utterance's text is noted here, so a translation that reads it back can be found (read-back). */
  readonly heard?: RecentSaid
  /** Set by the first `reaction` call: the engine sends reaction events, so lines wait for their decisions. */
  readonly runs?: { seen: boolean }
}

const HABIT = 'a/h/'
/** A decided reaction is kept this long after it ends (it can still grow, and the meaning check can still answer). */
const KEEP_MS = 30_000

/**
 * Decides, per short utterance from the side not holding the turn, whether it
 * is an acknowledgement. Feed it every utterance update in time order
 * (`update`), the live line of each turn (`update(…, line)`), and the clock
 * (`tick`) so a decision that waits on S4 is made when `resumeMs` has passed.
 */
export class AckDetector {
  private holder: Holder | undefined
  private readonly candidates = new Map<string, Candidate>()
  private readonly decisions = new Map<string, AckDecision>()
  private readonly listeners = new Set<(decision: AckDecision) => void>()
  private readonly inFlight = new Set<Promise<void>>()
  private readonly options: AckDetectorOptions
  private readonly habitCache = new Map<string, number>()

  constructor(options: AckDetectorOptions = {}) {
    this.options = options
  }

  /** Called with each decision that changes (a pending one decided, an acknowledgement upgraded, a judgement arriving). */
  subscribe(listener: (decision: AckDecision) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The current decision for an utterance. */
  decision(id: string): AckDecision | undefined {
    return this.decisions.get(id)
  }

  /**
   * One utterance update. `line`: the live line showing it, once the screen
   * has made one (a turn); acknowledgements are placed in the turn-holder's.
   */
  update(utterance: AckUtterance, line?: LiveLine): AckDecision {
    this.options.heard?.noteText(`utterance:${utterance.id}`, utterance.text, utterance.atMs)
    const key = utterance.speaker ?? utterance.language
    const candidate = this.candidates.get(utterance.id)
    if (candidate !== undefined) return this.updateCandidate(candidate, utterance)
    const known = this.decisions.get(utterance.id)
    const holder = this.holder
    if (known !== undefined || holder === undefined || holder.key === key) {
      // The turn-holder (or a decided turn) going on.
      this.hold(utterance, key, line)
      return this.set(known ?? turn(utterance.id, holder === undefined ? 'first' : 'S1'))
    }
    return this.startCandidate(utterance, key, holder)
  }

  /**
   * The engine's decision about a short run of the other language said inside the turn-holder's utterance
   * (`ReactionEvent`, sent when the run appears and each time it changes). `line`: the turn-holder's live line, which
   * takes a reaction out of what was said and places it after the chunk it fell in. The engine's decision is the
   * behaviour; a `reaction` then goes to the meaning check, which may only turn it into a turn (before it is placed it
   * is never drawn; after, its line stays and the decision says `upgraded`).
   */
  reaction(run: ReactionRun, line?: LiveLine): AckDecision {
    if (this.options.runs !== undefined) this.options.runs.seen = true
    this.options.heard?.noteText(`reaction:${run.reactionId}`, run.text, run.endMs)
    const id = run.reactionId
    const before = this.decisions.get(id)
    // A reaction the meaning check made a turn stays a turn.
    if (before !== undefined && before.upgraded) return before
    line?.reaction(run)
    const base = { id, placed: false, upgraded: false, ...(before?.judged === undefined ? {} : { judged: before.judged }) }
    let decision: AckDecision
    if (run.decision === 'pending') decision = { ...base, kind: 'pending', behaviour: 'pending', failed: null }
    else if (run.decision === 'reaction') {
      const chunks = line?.getSnapshot().chunks ?? []
      const chunk = chunks.findIndex((item) => item.ack?.parts.some((part) => part.id === id))
      decision = { ...base, kind: 'ack', behaviour: 'ack', failed: null, ...(line?.id === undefined ? {} : { holder: line.id }), ...(chunk < 0 ? {} : { chunk, placed: true }) }
      if (before?.kind !== 'ack') this.judgeRun(run, line)
    } else decision = { ...base, kind: 'turn', behaviour: 'turn', failed: null, inline: true, ...(run.decision === 'embedded' ? { embedded: true } : {}) }
    return this.set(decision)
  }

  /** The meaning check for a reaction inside the holder's utterance: the holder's last chunk, the reaction, and what the holder said after it. */
  private judgeRun(run: ReactionRun, line: LiveLine | undefined): void {
    if (this.options.meaning === false || this.options.gemini === undefined) return
    const gemini = this.options.gemini()
    if (gemini.apiKey === undefined || gemini.apiKey.trim().length === 0) return
    const chunks = line?.getSnapshot().chunks ?? []
    const at = chunks.findIndex((chunk) => chunk.ack?.parts.some((part) => part.id === run.reactionId))
    const held = line?.heldAck(run.reactionId)
    const index = at >= 0 ? at : (held ?? chunks.length - 1)
    const chunk = chunks[index]
    const said = chunk === undefined ? '' : lineText(chunk.lead.said ? chunk.lead : chunk.secondary)
    const translation = chunk === undefined ? '' : lineText(chunk.lead.said ? chunk.secondary : chunk.lead)
    const followed = chunks
      .slice(index + 1)
      .map((item) => lineText(item.lead.said ? item.lead : item.secondary))
      .join(' ')
    const started = Date.now()
    const task = requestJson({ task: 'ack', prompt: ackPrompt({ holderSaid: said, holderTranslation: translation, line: run.text, followed }), schema: ACK_SCHEMA, parse: parseJudgement }, gemini).then((result) => {
      if (!result.ok) return
      const judged: AckJudgement = { ...result.value, ms: Date.now() - started }
      const current = this.decisions.get(run.reactionId)
      if (current === undefined) return
      if (judged.verdict === 'react') {
        const key = `${HABIT}${run.language}/${habitKey(run.text)}`
        const count = this.habitCount(run.language, run.text) + 1
        this.habitCache.set(key, count)
        this.options.storage?.set(key, String(count))
      }
      if (current.kind === 'ack' && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
        const placed = line?.upgradeAck(run.reactionId) ?? false
        this.set({ ...current, kind: 'turn', upgraded: true, placed: current.placed || placed, judged })
        return
      }
      this.set({ ...current, judged })
    })
    const tracked = task.finally(() => this.inFlight.delete(tracked))
    this.inFlight.add(tracked)
  }

  /** Decides what has waited `resumeMs` after it ended. Call it on a timer (every 100–250 ms) or with the level events. */
  tick(nowMs: number): AckDecision[] {
    const changed: AckDecision[] = []
    for (const candidate of this.candidates.values()) {
      if (candidate.decision.kind !== 'pending' || candidate.endMs === undefined) continue
      if (nowMs - candidate.endMs < ACK_RULES.resumeMs) continue
      // The turn-holder did not resume (S4 failed): a turn.
      candidate.resumed = false
      changed.push(this.decide(candidate))
    }
    return changed
  }

  /** Waits for the meaning checks in flight (tests, and before logging a conversation). */
  async settle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight])
  }

  /** A reaction the meaning check confirmed, counted towards the household's habits. */
  habitCount(key: string, text: string): number {
    const id = `${HABIT}${key}/${habitKey(text)}`
    const cached = this.habitCache.get(id)
    if (cached !== undefined) return cached
    const stored = Number(this.options.storage?.getString(id) ?? '0')
    const count = Number.isFinite(stored) ? stored : 0
    this.habitCache.set(id, count)
    return count
  }

  private hold(utterance: AckUtterance, key: string, line: LiveLine | undefined): void {
    let holder = this.holder
    if (holder === undefined || holder.key !== key) {
      holder = { key, language: utterance.language, id: utterance.id, startMs: utterance.speechStartMs, endMs: utterance.speechEndMs, spans: [], line, text: utterance.text }
      this.holder = holder
    }
    holder.id = utterance.id
    holder.text = utterance.text
    if (line !== undefined) holder.line = line
    const span = holder.spans.find((item) => item.id === utterance.id)
    if (span === undefined) holder.spans.push({ id: utterance.id, startMs: utterance.speechStartMs, endMs: utterance.speechEndMs, text: utterance.text })
    else {
      span.endMs = utterance.speechEndMs
      span.text = utterance.text
    }
    if (holder.spans.length > 8) holder.spans.shift()
    holder.startMs = utterance.speechStartMs
    holder.endMs = utterance.speechEndMs
    // S4: the turn-holder resumed after a pending reaction, or never stopped.
    for (const candidate of this.candidates.values()) {
      // Long decided (growth and the meaning check are long over): forget it.
      if (candidate.decision.kind !== 'pending' && candidate.endMs !== undefined && candidate.endMs < utterance.speechStartMs - KEEP_MS && !candidate.judging) {
        this.candidates.delete(candidate.id)
        continue
      }
      if (candidate.holder !== holder || candidate.decision.kind !== 'pending') continue
      const resumedInTime = utterance.speechStartMs > candidate.startMs && (candidate.endMs === undefined || utterance.speechStartMs <= candidate.endMs + ACK_RULES.resumeMs)
      if (resumedInTime) {
        candidate.resumed = true
        if (candidate.endMs !== undefined) this.decide(candidate)
      }
    }
  }

  private startCandidate(utterance: AckUtterance, key: string, holder: Holder): AckDecision {
    const holderSpeaking = holder.endMs === undefined || holder.endMs >= utterance.speechStartMs
    const startsInside = holderSpeaking || utterance.speechStartMs - holder.endMs! <= ACK_RULES.gapMs
    const chunks = holder.line?.getSnapshot().chunks
    const last = chunks === undefined ? undefined : chunks[chunks.length - 1]
    const holderChunk = last === undefined ? { said: lastSentence(holder.text), translation: '' } : { said: lineText(last.lead.said ? last.lead : last.secondary), translation: lineText(last.lead.said ? last.secondary : last.lead) }
    const candidate: Candidate = {
      id: utterance.id,
      key,
      language: utterance.language,
      text: utterance.text,
      startMs: utterance.speechStartMs,
      endMs: utterance.speechEndMs,
      final: utterance.final === true,
      holder,
      holderChunk,
      holderAsked: endsWithQuestion(holderChunk.said.length > 0 ? holderChunk.said : holder.text),
      startsInside,
      chunk: holder.line?.currentChunk() ?? -1,
      // The turn-holder never stopped: they are still speaking past the reaction.
      resumed: holderSpeaking && holder.startMs < utterance.speechStartMs && utterance.speechEndMs !== undefined && holder.endMs === undefined ? true : undefined,
      decision: { id: utterance.id, kind: 'pending', behaviour: 'pending', failed: null, placed: false, upgraded: false },
      asked: false,
      judging: false,
    }
    this.candidates.set(utterance.id, candidate)
    return this.decide(candidate)
  }

  private updateCandidate(candidate: Candidate, utterance: AckUtterance): AckDecision {
    candidate.text = utterance.text
    candidate.endMs = utterance.speechEndMs
    candidate.final = utterance.final === true
    if (candidate.holder.endMs === undefined && candidate.holder.startMs < candidate.startMs && candidate.endMs !== undefined) candidate.resumed ??= true
    return this.decide(candidate)
  }

  /** Re-evaluates a candidate. A turn stays a turn; an acknowledgement can only grow into a turn. */
  private decide(candidate: Candidate): AckDecision {
    const before = candidate.decision
    if (before.kind === 'turn') return before
    const habit = this.habitCount(candidate.key, candidate.text) >= ACK_RULES.habitAfter ? ACK_RULES.habitStretch : 1
    const facts: AckFacts = {
      otherSide: true,
      language: candidate.language,
      text: candidate.text,
      durationMs: (candidate.endMs ?? Number.NEGATIVE_INFINITY) - candidate.startMs,
      speaking: candidate.endMs === undefined,
      startsInside: candidate.startsInside,
      holderAsked: candidate.holderAsked,
      resumed: candidate.resumed,
      stretch: habit,
    }
    const behaviour = decideByBehaviour(facts)
    if (before.kind === 'ack') {
      // Placed (or about to be): only growth past the limits changes it.
      if (behaviour.kind === 'turn' && behaviour.failed === 'S2') return this.upgrade(candidate)
      return before
    }
    if (behaviour.kind === 'pending') {
      if (candidate.endMs !== undefined) this.judge(candidate)
      return before
    }
    if (behaviour.kind === 'turn') {
      const decision: AckDecision = { ...before, kind: 'turn', behaviour: 'turn', failed: behaviour.failed }
      candidate.decision = decision
      this.candidates.delete(candidate.id)
      // A turn of the other side: it now holds the turn.
      this.holder = undefined
      this.hold({ id: candidate.id, language: candidate.language, text: candidate.text, speechStartMs: candidate.startMs, ...(candidate.endMs === undefined ? {} : { speechEndMs: candidate.endMs }), atMs: candidate.startMs }, candidate.key, undefined)
      return this.set(decision)
    }
    // An acknowledgement. The meaning check, if it already answered `content`, makes it a turn before it is ever drawn.
    const judged = before.judged
    if (judged !== undefined && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
      const decision: AckDecision = { ...before, kind: 'turn', behaviour: 'ack', failed: null, upgraded: true }
      candidate.decision = decision
      return this.set(decision)
    }
    const decision: AckDecision = { ...before, kind: 'ack', behaviour: 'ack', failed: null, holder: candidate.holder.id, chunk: candidate.chunk }
    candidate.decision = decision
    candidate.holder.line?.addAck({ id: candidate.id, text: candidate.text, language: candidate.language, chunk: Math.max(0, candidate.chunk) })
    this.judge(candidate)
    return this.set(decision)
  }

  private upgrade(candidate: Candidate): AckDecision {
    const placed = candidate.holder.line?.upgradeAck(candidate.id) ?? false
    const decision: AckDecision = { ...candidate.decision, kind: 'turn', upgraded: true, placed: candidate.decision.placed || placed }
    candidate.decision = decision
    return this.set(decision)
  }

  /** The background meaning check. Never delays anything; may only upgrade. */
  private judge(candidate: Candidate): void {
    if (candidate.asked || this.options.meaning === false || this.options.gemini === undefined) return
    const gemini = this.options.gemini()
    if (gemini.apiKey === undefined || gemini.apiKey.trim().length === 0) return
    candidate.asked = true
    candidate.judging = true
    const followed = candidate.holder.spans
      .filter((span) => span.startMs > candidate.startMs && span.startMs <= candidate.startMs + ACK_RULES.followMs)
      .map((span) => span.text)
      .join(' ')
    const started = Date.now()
    const task = requestJson(
      {
        task: 'ack',
        prompt: ackPrompt({ holderSaid: candidate.holderChunk.said, holderTranslation: candidate.holderChunk.translation, line: candidate.text, followed }),
        schema: ACK_SCHEMA,
        parse: parseJudgement,
      },
      gemini,
    ).then((result) => {
      candidate.judging = false
      if (!result.ok) return
      const judged: AckJudgement = { ...result.value, ms: Date.now() - started }
      this.applyJudgement(candidate, judged)
    })
    const tracked = task.finally(() => this.inFlight.delete(tracked))
    this.inFlight.add(tracked)
  }

  private applyJudgement(candidate: Candidate, judged: AckJudgement): void {
    const current = candidate.decision
    if (judged.verdict === 'react') {
      const id = `${HABIT}${candidate.key}/${habitKey(candidate.text)}`
      const count = this.habitCount(candidate.key, candidate.text) + 1
      this.habitCache.set(id, count)
      this.options.storage?.set(id, String(count))
    }
    if (current.kind === 'ack' && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
      candidate.decision = { ...current, judged }
      this.upgrade(candidate)
      return
    }
    candidate.decision = { ...current, judged }
    this.set(candidate.decision)
  }

  private set(decision: AckDecision): AckDecision {
    const before = this.decisions.get(decision.id)
    this.decisions.set(decision.id, decision)
    if (this.decisions.size > 256) this.decisions.delete(this.decisions.keys().next().value as string)
    if (before !== decision) for (const listener of this.listeners) listener(decision)
    return decision
  }
}

const turn = (id: string, failed: AckSignal | 'first'): AckDecision => ({ id, kind: 'turn', behaviour: 'turn', failed, placed: false, upgraded: false })
const lineText = (line: { readonly text: string; readonly partial: string }) => `${line.text}${line.partial}`.trim()

/** The last sentence or clause of a text (when there is no live line to read the last chunk from). */
function lastSentence(text: string): string {
  const trimmed = text.trim()
  const cut = Math.max(trimmed.slice(0, -1).search(/[。？！?!.][^。？！?!.]*$/), -1)
  return cut < 0 ? trimmed : trimmed.slice(cut + 1).trim()
}

const ACK_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['react', 'content'] },
    confidence: { type: 'number' },
  },
  required: ['verdict', 'confidence'],
}

function parseJudgement(value: unknown): { verdict: 'react' | 'content'; confidence: number } | undefined {
  const raw = value as { verdict?: unknown; confidence?: unknown } | undefined
  if (raw?.verdict !== 'react' && raw?.verdict !== 'content') return undefined
  const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? Math.min(1, Math.max(0, raw.confidence)) : 0.5
  return { verdict: raw.verdict, confidence }
}

/** The meaning check's question. Sent: the turn-holder's last chunk in both languages, the short line, and what followed. No names, ids or times. */
export function ackPrompt(input: { readonly holderSaid: string; readonly holderTranslation: string; readonly line: string; readonly followed: string }): string {
  return [
    'Two housemates are talking, in English and Mandarin. Person A has the floor.',
    `A is saying: "${input.holderSaid}"${input.holderTranslation.length > 0 ? ` (translation: "${input.holderTranslation}")` : ''}`,
    `While A has the floor, person B says: "${input.line}"`,
    input.followed.length > 0 ? `Then A goes on: "${input.followed}"` : 'A has not gone on yet.',
    '',
    'Does B\'s line only react to what A is saying (agreeing, showing surprise, sympathy, amusement, or that B is listening), so that A simply carries on?',
    'Or does it add something new that A would answer or take into account (an answer, a real question, new information, a correction, a request, a disagreement with a reason)?',
    'Answer "react" or "content", and your confidence from 0 to 1.',
  ].join('\n')
}
