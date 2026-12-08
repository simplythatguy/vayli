// Runs Live's real pipeline (scripted engine events → LiveFeed on a learning core → the stager, src/app/stage.ts) on a
// fake clock, for the paragraph (calm transcript 12) and the quick back-and-forth, and reports the numbers the screen
// recordings cannot give exactly: how long each word waits behind its text and its voice, the cadence, and how long
// each said line waits behind the end of its chunk.
//
//   bun tools/reveal-check/simulate.ts [paragraph|back] [--no-voice]
//
// The voice: the demo engine's measured timeline has the translated voice heard about 0.6 s after its text arrives
// (docs/live-engine.md §6), so a word's voice is taken as its text arrival + 600 ms. The engine's voice marks are
// simulated the same way (each translation piece's mark arrives 220 ms after its text, the probe's median, and says it
// plays 600 ms after its text), so the stager paces the lead with the voice; `--no-voice` leaves them out.
import { LiveFeed } from '../../src/app/liveFeed'
import { StagedFeed, type StageClock } from '../../src/app/stage'
import { RevealTrace } from '../../src/app/revealTrace'
import { BACK, createFixtureCore, streamParagraph, streamTurns, type StreamClock } from '../../src/screens/live/fixtures'
import { transcript } from '../../src/theme/tokens'
import type { LiveEvent } from '../../src/live/types'

const VOICE_AFTER_TEXT_MS = 600

const which = Bun.argv[2] ?? 'paragraph'
const withVoice = !Bun.argv.includes('--no-voice')

let t = 0
type Timer = { at: number; fn: () => void; every?: number; dead?: boolean }
const timers: Timer[] = []
const clock: StreamClock & StageClock = {
  now: () => t,
  every(fn, ms) {
    const timer: Timer = { at: t + ms, fn, every: ms }
    timers.push(timer)
    return () => {
      timer.dead = true
    }
  },
  later(fn, ms) {
    const timer: Timer = { at: t + ms, fn }
    timers.push(timer)
    return () => {
      timer.dead = true
    }
  },
}
function run(until: number) {
  for (;;) {
    timers.sort((a, b) => a.at - b.at)
    const next = timers.find((x) => !x.dead)
    if (next === undefined || next.at > until) break
    t = next.at
    if (next.every !== undefined) next.at += next.every
    else next.dead = true
    next.fn()
  }
  t = until
}

const core = createFixtureCore('beginner')
const feed = new LiveFeed({ core, speakerName: () => 'Lin', now: () => t, stageNow: () => t })
// When each non-space character of each turn's translation first arrived.
const arrivals = new Map<string, number[]>()
const handle = feed.handle.bind(feed)
feed.handle = (event: LiveEvent) => {
  if (event.type === 'transcript' && event.event.role === 'translation') {
    const list = arrivals.get(event.event.utteranceId) ?? []
    const count = event.event.text.replace(/\s/g, '').length
    while (list.length < count) list.push(t)
    arrivals.set(event.event.utteranceId, list)
    if (withVoice && event.event.text !== '') {
      const e = event.event
      const playAt = t + VOICE_AFTER_TEXT_MS
      clock.later(() => handle({ type: 'voice', event: { utteranceId: e.utteranceId, language: e.session, textLength: e.text.length, playAtMs: playAt, endMs: playAt + 250, isEstimate: false } }), 220)
    }
  }
  handle(event)
}
const activity = { value: { silent: false, conversation: true }, get() { return this.value }, set(v: { silent: boolean; conversation: boolean }) { this.value = v } }
const staged = new StagedFeed({ getLines: () => feed.getLines(), subscribe: (fn) => feed.subscribe(() => fn()) }, { clock, stepMs: transcript.step.glideMs })
// When each word shows on screen (a said line as one piece is one start): never two in a frame.
const trace = new RevealTrace()
staged.subscribe(() => trace.observe(staged.getLines(), t))
// A chunk with no translation of its own sits as the continuation of the one above (`continues`): record whether it
// was known when its said line first showed, so that its place never changed after anything of it was on screen.
const continuesWhenShown = new Map<string, boolean>()
const lastContinues = new Map<string, boolean>()
staged.subscribe(() => {
  for (const line of staged.getLines()) {
    for (const chunk of line.chunks ?? []) {
      lastContinues.set(chunk.id, chunk.continues === true)
      const shown = chunk.stage === undefined ? true : chunk.stage.said !== undefined || chunk.stage.lead.length > 0
      if (shown && !continuesWhenShown.has(chunk.id)) continuesWhenShown.set(chunk.id, chunk.continues === true)
    }
  }
})
if (which === 'back') streamTurns(feed, BACK, activity, clock)
else streamParagraph(feed, activity, false, clock)
run(80_000)

// Each lead word: its text arrival (the last character of the word), and when it began to resolve.
const perTurn = new Map<string, number>()
const waits: number[] = []
const gate: number[] = []
const queue: number[] = []
const behindVoice: number[] = []
const gaps: number[] = []
let previous: { chunk: string; at: number } | undefined
for (const word of staged.words) {
  const turn = word.chunk.slice(0, word.chunk.indexOf('#'))
  const chars = (perTurn.get(turn) ?? 0) + word.text.replace(/\s/g, '').length
  perTurn.set(turn, chars)
  const arrived = arrivals.get(turn)?.[chars - 1]
  if (arrived !== undefined) {
    waits.push(word.at - arrived)
    gate.push(word.knownAt - arrived)
    queue.push(word.at - word.knownAt)
    behindVoice.push(word.at - (arrived + VOICE_AFTER_TEXT_MS))
  }
  if (previous !== undefined && previous.chunk === word.chunk) gaps.push(word.at - previous.at)
  previous = { chunk: word.chunk, at: word.at }
}
const said: number[] = []
const saidBehindClose: number[] = []
for (const log of staged.chunkLog.values()) {
  if (log.saidAt !== undefined && log.closedAt !== undefined) saidBehindClose.push(log.saidAt - log.closedAt)
}
// The said line behind the end of its chunk's speech on screen: the chunk's last said character's arrival is not
// tracked per chunk here; `closedAt` is when the feed reported the chunk closed (its lead complete, its text final).
function q(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b)
  const at = (p: number) => Math.round(s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] ?? NaN)
  const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, s.length))
  return `n ${s.length}, p10 ${at(0.1)}, p50 ${at(0.5)}, p95 ${at(0.95)}, max ${at(1)}, mean ${Math.round(mean)}, sd ${Math.round(sd)}`
}
void said
console.log(`${which}${withVoice ? ' (voice marks)' : ' (no voice marks)'}: ${staged.words.length} lead words in ${staged.chunkLog.size} chunks; revised after release: ${staged.revisions}`)
console.log(`lead word behind its text (ms): ${q(waits)}`)
console.log(`  of which: settling (text that could still move to the next chunk) ${q(gate)}`)
console.log(`  of which: the queue ${q(queue)}`)
console.log(`lead word behind its voice (text + ${VOICE_AFTER_TEXT_MS} ms) (ms): ${q(behindVoice)}`)
console.log(`gap between word starts within a chunk (ms): ${q(gaps)}`)
console.log(`said line behind its chunk closing (ms): ${q(saidBehindClose)}`)
const continuations = [...lastContinues].filter(([, value]) => value).map(([id]) => id)
const changedAfterShown = [...continuesWhenShown].filter(([id, value]) => lastContinues.get(id) !== value).map(([id]) => id)
console.log(`chunks shown as a continuation of the one above: ${continuations.length} (${continuations.join(', ')}); continuation changed after the chunk showed: ${changedAfterShown.length}${changedAfterShown.length > 0 ? ` (${changedAfterShown.join(', ')})` : ''}`)
const frame = trace.most(1000 / 60)
const window100 = trace.most(100)
console.log(`most starts in one frame (1/60 s): ${frame.count}${frame.count > 1 ? ` at ${(frame.at / 1000).toFixed(2)} s: ${frame.words.join(' ')}` : ''}; in any 100 ms: ${window100.count}`)
