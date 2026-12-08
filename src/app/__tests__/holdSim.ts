// Plays lines through the feed the way they really arrive (calm transcript 11.11, "Measured"): transcript pieces at
// their arrival times, the engine's meter readings for each voice, the engine's reaction events on the arrival clock,
// and, when there is one, the meaning check answering after a fixed latency. Used by holdMeasure.test.ts.
//
// The engine model (FloorTracker, docs/live-engine.md §4i, on what the engine knows): a short line from the side not
// holding the floor is reported `pending` at its first piece, or `turn` at once when its form asks or tells; `turn`
// when its text grows past the S2 limits; `reaction` when the holder's next words arrive within 1.5 s of its last piece
// (S4); otherwise `turn` 700 ms after its voice ends (`ReactionSettings.silenceMs`).
//
// Meter readings: voice from 40 ms after an onset, every 33 ms, until 250 ms after the voice ends (the meter's
// hangover); then one reading without voice. Overlapping readings of two voices are joined. While the phone itself
// speaks (`Scenario.phone`, the default mode's loudspeaker), every reading says so and carries no voice, as the engine's
// muted meter does (`MeterEvent.isPhoneSpeaking`).
import { ackSize, ACK_RULES, createLearningCore, createMemoryStorage, lineForm, resetGeminiAvailability, type Dictionary, type FetchLike } from '../../core'
import type { LiveFeed, LiveFeedOptions } from '../liveFeed'
import type { LiveEvent, TranscriptEvent } from '../../live/types'

export type Kind = 'reaction' | 'turn'

/** One utterance as the engine published it: its pieces (source and translation events) and its voice. */
export interface Utterance {
  readonly id: string
  readonly language: 'en' | 'zh'
  /** Engine clock. */
  readonly speechStartMs: number
  /** When its voice ended (undefined: unknown, no meter readings for it). */
  readonly speechEndMs: number | undefined
  readonly events: readonly TranscriptEvent[]
}

export interface Scenario {
  readonly utterances: readonly Utterance[]
  /** The lines measured, with what each really is. */
  readonly measured: ReadonlyMap<string, Kind>
  /** When the phone speaks from its loudspeaker (engine clock): the meter is muted then. */
  readonly phone?: readonly (readonly [number, number])[]
}

export interface Outcome {
  readonly id: string
  readonly expected: Kind
  readonly as: Kind | undefined
  /** From its first piece's arrival to its placement. */
  readonly waitMs: number
  /** The feed's answers to the engine about its voice, with their time after its first piece. */
  readonly answers: readonly { readonly outcome: 'reaction' | 'turn'; readonly afterMs: number }[]
}

type FeedClass = new (options: LiveFeedOptions) => LiveFeed

const sourceOf = (u: Utterance) => u.events.filter((e) => e.role === 'source')
const firstAt = (u: Utterance) => Math.min(...sourceOf(u).map((e) => e.timestampMs))
const lastAt = (u: Utterance) => Math.max(...sourceOf(u).map((e) => e.timestampMs))

/** The engine's reaction events for a line said after `holder` (see the header). */
function engineEvents(line: Utterance, holder: Utterance | undefined, next: Utterance | undefined): { at: number; event: LiveEvent }[] {
  const all = sourceOf(line).sort((a, b) => a.timestampMs - b.timestampMs)
  // What the engine has while the line is spoken: its pieces before the final one (the final repeats the text 1.5 s on).
  const pieces = all.some((e) => !e.isFinal) ? all.filter((e) => !e.isFinal) : all
  if (pieces.length === 0 || holder === undefined || holder.language === line.language) return []
  const first = pieces[0]!
  if (first.timestampMs - lastAt(holder) > 2500) return []
  const limit = line.language === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn
  const short = (text: string) => ackSize(text, line.language) <= limit
  if (!short(first.text)) return []
  const make = (decision: 'pending' | 'reaction' | 'turn', at: number, text: string): { at: number; event: LiveEvent } => ({
    at,
    event: {
      type: 'reaction',
      event: {
        reactionId: `r-${line.id}`, utteranceId: line.id, language: line.language, text, holderLanguage: holder.language, startMs: line.speechStartMs,
        endMs: line.speechEndMs ?? first.timestampMs, speechMs: (line.speechEndMs ?? first.timestampMs) - line.speechStartMs, units: ackSize(text, line.language),
        isShort: true, overlapsHolder: true, holderResumed: decision === 'reaction', afterQuestion: false, decision, voice: 'none', heldMs: 0, timestampMs: at,
      },
    },
  })
  if (lineForm(first.text, line.language).turn) return [make('turn', first.timestampMs, first.text)]
  const out = [make('pending', first.timestampMs, first.text)]
  const grown = pieces.find((p) => !short(p.text) || lineForm(p.text, line.language).turn)
  if (grown !== undefined) return [...out, make('turn', grown.timestampMs, grown.text)]
  const last = pieces[pieces.length - 1]!
  const resumed = next !== undefined && next.language === holder.language && sourceOf(next).length > 0 && firstAt(next) - lastAt(line) <= 1500
  if (resumed) return [...out, make('reaction', Math.max(firstAt(next!), last.timestampMs), last.text)]
  return [...out, make('turn', Math.max(last.timestampMs, (line.speechEndMs ?? last.timestampMs) + 700), last.text)]
}

/** Meter readings for every voice in the scenario (joined where they overlap), muted while the phone speaks. */
function readings(utterances: readonly Utterance[], phone: readonly (readonly [number, number])[] = []): { at: number; voice: boolean; phone: boolean }[] {
  const spans = utterances
    .filter((u) => u.speechEndMs !== undefined)
    .map((u) => [u.speechStartMs + 40, u.speechEndMs! + 250] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const joined: [number, number][] = []
  for (const span of spans) {
    const last = joined[joined.length - 1]
    if (last !== undefined && span[0] <= last[1]) last[1] = Math.max(last[1], span[1])
    else joined.push([...span])
  }
  const out: { at: number; voice: boolean; phone: boolean }[] = []
  const speaking = (at: number) => phone.some(([from, to]) => at >= from && at < to)
  for (const [from, to] of joined) {
    for (let at = from; at < to; at += 33) out.push({ at, voice: true, phone: false })
    out.push({ at: to, voice: false, phone: false })
  }
  for (const [from, to] of phone) {
    for (let at = from; at < to; at += 33) out.push({ at, voice: false, phone: true })
    out.push({ at: to, voice: false, phone: false })
  }
  // A reading inside the phone's speech is muted; one just after it hears whatever voice is there.
  return out
    .map((r) => (speaking(r.at) ? { at: r.at, voice: false, phone: true } : r))
    .sort((a, b) => a.at - b.at)
    .map((r) => (r.phone || r.voice ? r : { ...r, voice: joined.some(([from, to]) => r.at >= from && r.at < to) }))
}

/**
 * Plays a scenario. `checkMs`: the meaning check answers what each measured line really is after this long (none: no
 * key). Lines that are not measured are answered `content`.
 */
export async function play(Feed: FeedClass, dictionary: Dictionary, scenario: Scenario, checkMs: number | undefined): Promise<Outcome[]> {
  let t = Number.NEGATIVE_INFINITY
  const timers: { at: number; run: () => void; dead: boolean; order: number }[] = []
  let order = 0
  const schedule = (run: () => void, ms: number) => {
    const timer = { at: t + ms, run, dead: false, order: order++ }
    timers.push(timer)
    return () => void (timer.dead = true)
  }
  const fetch: FetchLike = (_url, init) =>
    new Promise((resolve) => {
      if (!init.body.includes('person B says') || checkMs === undefined) return
      // The line is the one most recently reported whose text is in the prompt.
      const line = [...scenario.measured.keys()].reverse().find((id) => reported.has(id) && init.body.includes(reported.get(id)!))
      const verdict = line !== undefined && scenario.measured.get(line) === 'reaction' ? 'react' : 'content'
      schedule(() => resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `{"verdict":"${verdict}","confidence":0.9}` }] } }] }) }), checkMs)
    })
  const reported = new Map<string, string>()
  resetGeminiAvailability()
  const core = createLearningCore({
    dictionary,
    storage: createMemoryStorage(),
    writeScheduler: { schedule: () => {} },
    ...(checkMs === undefined ? {} : { gemini: { apiKey: () => 'test-key', fetch } }),
  })
  const answers = new Map<string, { outcome: 'reaction' | 'turn'; at: number }[]>()
  const feed = new Feed({
    core,
    speakerName: () => 'Lin',
    schedule,
    now: () => 1_800_000_000_000 + t,
    stageNow: () => t,
    onReactionDecided: (id, outcome) => {
      const list = answers.get(id.slice(2)) ?? []
      list.push({ outcome, at: t })
      answers.set(id.slice(2), list)
    },
  })
  const placed = new Map<string, { as: Kind; at: number }>()
  const ackTexts = new Set<string>()
  const textOf = (id: string) => sourceOf(scenario.utterances.find((u) => u.id === id)!).map((e) => e.text.trim().replace(/[,，、;；:：.。]+$/u, ''))
  feed.subscribe((changes) => {
    for (const change of changes) {
      if (change.kind === 'insert' && scenario.measured.has(change.line.id) && !placed.has(change.line.id)) placed.set(change.line.id, { as: 'turn', at: t })
      // A measured line placed as a turn is on screen at once (the stager's earliest): from then on it stays a turn, and
      // so does its voice. (Other turns are left unpresented, so an acknowledgement goes after the holder's own chunk.)
      if (change.kind === 'insert' && scenario.measured.has(change.line.id)) {
        const id = change.line.id
        schedule(() => feed.markPresented(id), 0)
      }
      if (change.kind !== 'update') continue
      for (const ack of change.line.chunks?.flatMap((chunk) => chunk.acks ?? []) ?? []) {
        if (ackTexts.has(ack.text)) continue
        ackTexts.add(ack.text)
        const id = [...scenario.measured.keys()].find((key) => !placed.has(key) && textOf(key).includes(ack.text))
        if (id !== undefined) placed.set(id, { as: 'reaction', at: t })
      }
    }
  })

  const actions: { at: number; run: () => void; order: number }[] = []
  const sorted = [...scenario.utterances].sort((a, b) => a.speechStartMs - b.speechStartMs)
  for (const event of sorted.flatMap((u) => u.events)) {
    actions.push({ at: event.timestampMs, order: order++, run: () => feed.handle({ type: 'transcript', event }) })
  }
  sorted.forEach((u, i) => {
    for (const { at, event } of engineEvents(u, sorted[i - 1], sorted[i + 1])) {
      actions.push({
        at,
        order: order++,
        run: () => {
          if (event.type === 'reaction') reported.set(u.id, event.event.text.replace(/[,，、;；:：.。!?？！]+$/u, ''))
          feed.handle(event)
        },
      })
    }
  })
  const hear = (feed as { hear?: (voice: boolean, atMs: number, hangoverMs: number, gated?: boolean) => void }).hear
  for (const r of readings(sorted, scenario.phone)) actions.push({ at: r.at, order: order++, run: () => hear?.call(feed, r.voice, r.at, 250, r.phone) })
  actions.sort((a, b) => a.at - b.at || a.order - b.order)

  const end = Math.max(...actions.map((a) => a.at)) + 6000
  let next = 0
  for (;;) {
    const timer = timers.filter((x) => !x.dead).sort((a, b) => a.at - b.at || a.order - b.order)[0]
    const action = actions[next]
    const takeTimer = timer !== undefined && (action === undefined || timer.at < action.at)
    if (!takeTimer && action === undefined) break
    if (takeTimer) {
      if (timer!.at > end) break
      t = timer!.at
      timer!.dead = true
      timer!.run()
    } else {
      t = action!.at
      next++
      action!.run()
    }
    // A check's answer reaches the core a few promise turns after its fetch resolves.
    for (let i = 0; i < 6; i++) await Promise.resolve()
  }
  feed.dispose()
  return [...scenario.measured].map(([id, expected]) => {
    const u = scenario.utterances.find((x) => x.id === id)!
    const start = firstAt(u)
    const p = placed.get(id)
    return {
      id,
      expected,
      as: p?.as,
      waitMs: p === undefined ? Number.NaN : Math.max(0, p.at - start),
      answers: (answers.get(id) ?? []).map((a) => ({ outcome: a.outcome, afterMs: a.at - start })),
    }
  })
}

/** A source event of an utterance. */
export function piece(u: { id: string; language: 'en' | 'zh'; speechStartMs: number }, text: string, at: number, isFinal = false): TranscriptEvent {
  return {
    utteranceId: u.id,
    role: 'source',
    session: u.language === 'zh' ? 'en' : 'zh-Hans',
    language: u.language === 'zh' ? 'zh-Hans' : 'en',
    text,
    isFinal,
    timestampMs: at,
    speechStartMs: u.speechStartMs,
  }
}

/**
 * Rough speaking time of a short line, fitted on the macOS voices of tools/live-probe/clips (yeah 435 ms, no way 597,
 * definitely 659, hundred percent 972; 嗯 239, 没错 469, 真的吗 516, 真的假的 729): English 250 ms + 130 ms a syllable,
 * Chinese 100 ms + 160 ms a character.
 */
export function speakingMs(text: string, language: 'en' | 'zh'): number {
  if (language === 'zh') return 100 + 160 * ackSize(text, 'zh')
  const syllables = text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((w) => w !== '')
    .reduce((n, w) => n + Math.max(1, (w.replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length), 0)
  return 250 + 130 * syllables
}

export const quantile = (values: readonly number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
}
