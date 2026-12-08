// Replays every recorded connection rotation through the rotation repeat filter, before (the R3 rule: a matched
// piece is dropped at once and owns the voice its words take at 250 ms a word) and now (rotationRepeat.ts: a matched
// piece waits for what follows; audio is cut only between dropped pieces). Counts, in milliseconds of voice, the
// repeat heard and the new words' voice cut.
//   bun tools/live-probe/repeat-replay.ts
//
// What is a repeat (the truth the counts use): the leading output pieces of the replacement that say again what the old
// connection said, read by hand from each run and listed in RUNS. Voice belongs to the latest text piece that arrived
// before it (the model sends text before its voice: 264 of 277 voiced onsets in the probe runs), except that the last
// VOICE_AHEAD_MS of voice before the first new piece may be that piece's voice running ahead of its text (13 of 277
// onsets, up to 830 ms): it is counted apart as "either".
// Probe runs carry each audio chunk's voiced span. The two simulator runs recorded text only: their pieces get
// synthetic voice (each piece's words at the median pace measured on the probe runs, in 250 ms chunks after its text).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPEAT_BATCH_MS, RotationRepeat, repeatUnits, VOICE_AHEAD_MS, type ReplacementEvent } from './rotationRepeat'

const results = join(import.meta.dir, 'results')

type Item = { event: ReplacementEvent; at: number; index: number }
type Case = { name: string; policy: string; oldSaid: string[]; switchedAt: number; items: Item[]; repeats: number }

/** Leading replacement output pieces that repeat the old connection, by hand from each run's text. */
const RUNS: { file: string; target: string; repeats: number; note: string }[] = [
  { file: '2026-12-07T14-06-32-962Z-chunk40-rotate-cut', target: 'en', repeats: 1, note: '"After cleaning," again in other words (old: "After I finish cleaning,")' },
  { file: '2026-12-07T14-07-39-127Z-chunk40-rotate-drain', target: 'en', repeats: 2, note: '"After" "I finish cleaning," = the old connection\'s last words' },
  { file: '2026-12-07T14-11-18-600Z-chunk40-rotate-pause', target: 'en', repeats: 2, note: '"a bit dirty." "After cleaning," (old went on "we can walk")' },
  { file: '2026-12-07T14-12-25-095Z-chunk40-rotate-cut', target: 'en', repeats: 0, note: 'the old connection was cut before "After cleaning,"' },
  { file: '2026-12-07T14-13-31-796Z-chunk40-rotate-pause', target: 'en', repeats: 2, note: '"After" "I finish cleaning," (old went on "we can walk together")' },
  { file: '2026-12-07T14-14-38-184Z-chunk40-rotate-pause', target: 'en', repeats: 2, note: '"After" "I finish cleaning," (old went on "we can walk")' },
  { file: '2026-12-07T14-18-06-321Z-chunk40-rotate-idle', target: 'en', repeats: 0, note: 'idle rotation: nothing in flight' },
  { file: '2026-12-07T14-19-24-752Z-chunk40-rotate-idle', target: 'en', repeats: 0, note: 'idle rotation: nothing in flight' },
  { file: '2026-12-07T14-20-44-344Z-chunk40-rotate-idle', target: 'en', repeats: 2, note: '"the kitchen and" "living room," (deadline fallback)' },
  // The Chinese sessions of the same runs: read by hand, none repeats (their rotations fell in the English paragraph,
  // where the Chinese session translates, or at a quiet moment).
  ...['2026-12-07T14-06-32-962Z-chunk40-rotate-cut', '2026-12-07T14-07-39-127Z-chunk40-rotate-drain', '2026-12-07T14-11-18-600Z-chunk40-rotate-pause',
    '2026-12-07T14-12-25-095Z-chunk40-rotate-cut', '2026-12-07T14-13-31-796Z-chunk40-rotate-pause', '2026-12-07T14-14-38-184Z-chunk40-rotate-pause',
    '2026-12-07T14-18-06-321Z-chunk40-rotate-idle', '2026-12-07T14-19-24-752Z-chunk40-rotate-idle', '2026-12-07T14-20-44-344Z-chunk40-rotate-idle']
    .map((file) => ({ file, target: 'zh-Hans', repeats: 0, note: 'no repeat' })),
]

type ProbeEvent = { t: number; type: string; kind?: string; text?: string; voiced?: [number, number] | null; connection?: number; resumable?: boolean; handle?: string }

function probeCase(run: (typeof RUNS)[number]): Case {
  const data = JSON.parse(readFileSync(join(results, `${run.file}.json`), 'utf8')) as { events: { target: string; events: ProbeEvent[] }[] }
  const text = readFileSync(join(results, `${run.file}.txt`), 'utf8')
  // `cut` and `drain` switch when the replacement is ready; `pause` and `idle` name the switch time.
  const rotation = new RegExp(`rotation \\w+, target ${run.target}: requested at (\\d+) ms, replacement ready after (\\d+) ms(?:.*?\\(at (\\d+) ms\\))?`).exec(text)
  const session = data.events.find((s) => s.target === run.target)
  if (rotation === null || session === undefined) throw new Error(`${run.file}: no rotation line for ${run.target}`)
  const requestedAt = Number(rotation[1])
  const switchedAt = rotation[3] === undefined ? requestedAt + Number(rotation[2]) : Number(rotation[3])
  const old = session.events.filter((event) => (event.connection ?? 0) === 0)
  const handleAt = old.filter((event) => event.type === 'resumption' && event.resumable && event.t <= requestedAt).at(-1)?.t ?? -Infinity
  const oldSaid = old.filter((event) => event.type === 'transcript' && event.kind === 'output' && event.t >= handleAt - REPEAT_BATCH_MS).map((event) => event.text!)
  const items: Item[] = []
  for (const event of session.events.filter((event) => event.connection === 1)) {
    if (event.type === 'audio') {
      const voiced = event.voiced == null ? 0 : ((event.voiced[1] - event.voiced[0]) / 24_000) * 1000
      items.push({ event: { kind: 'audio', voicedMs: voiced }, at: event.t, index: items.length })
    } else if (event.type === 'transcript' && event.kind === 'output') {
      items.push({ event: { kind: 'output', text: event.text! }, at: event.t, index: items.length })
    } else if (event.type === 'transcript') {
      items.push({ event: { kind: 'other' }, at: event.t, index: items.length })
    }
  }
  return { name: `${run.file.slice(11, 19)} ${run.target === 'en' ? 'en' : 'zh'}`, policy: run.file.split('rotate-')[1]!, oldSaid, switchedAt, items, repeats: run.repeats }
}

/** Median voice per English word over the probe runs' English translations. */
function medianMsPerWord(): number {
  const paces: number[] = []
  for (const run of RUNS) {
    const data = JSON.parse(readFileSync(join(results, `${run.file}.json`), 'utf8')) as { events: { target: string; events: ProbeEvent[] }[] }
    const session = data.events.find((s) => s.target === 'en')!
    const words = session.events.filter((e) => e.type === 'transcript' && e.kind === 'output').reduce((sum, e) => sum + repeatUnits(e.text!).length, 0)
    const voiced = session.events.filter((e) => e.type === 'audio' && e.voiced != null).reduce((sum, e) => sum + ((e.voiced![1] - e.voiced![0]) / 24_000) * 1000, 0)
    if (words > 0) paces.push(voiced / words)
  }
  paces.sort((a, b) => a - b)
  return paces[Math.floor(paces.length / 2)]!
}

/** Text pieces as they arrived (simulator run of 2026-12-07T15-10-51, English session), each followed by synthetic voice. */
function simulatorCase(name: string, oldSaid: string[], pieces: [number, string][], repeats: number, msPerWord: number): Case {
  const items: Item[] = []
  for (const [at, piece] of pieces) {
    items.push({ event: { kind: 'output', text: piece }, at, index: items.length })
    let voice = repeatUnits(piece).length * msPerWord
    while (voice > 0) {
      items.push({ event: { kind: 'audio', voicedMs: Math.min(250, voice) }, at, index: items.length })
      voice -= 250
    }
  }
  return { name, policy: 'idle (simulator, text only)', oldSaid, switchedAt: pieces[0]![0] - 5000, items, repeats }
}

type Label = 'repeat' | 'fresh' | 'either'

/** Truth per item: repeat before the first new piece's text, new from it; the last VOICE_AHEAD_MS of voice before it is either. */
function labels(c: Case): Label[] {
  const texts = c.items.filter((item) => item.event.kind === 'output')
  const firstFresh = texts[c.repeats]?.index ?? Infinity
  const out: Label[] = c.items.map((item) => (item.index >= firstFresh ? 'fresh' : 'repeat'))
  if (c.repeats === 0) return out.map(() => 'fresh')
  let ahead = 0
  for (let index = Math.min(firstFresh, c.items.length) - 1; index >= 0; index--) {
    const event = c.items[index]!.event
    if (event.kind === 'output') break
    if (event.kind === 'other') continue
    if (ahead + event.voicedMs > VOICE_AHEAD_MS) break
    ahead += event.voicedMs
    out[index] = 'either'
  }
  return out
}

/** The R3 rule, as shipped before this change (git show b809d0d:tools/live-probe/rotationRepeat.ts). */
class R3Filter {
  state: 'undecided' | 'repeating' | 'done' = 'undecided'
  private tail: string[] = []
  private runEnds: number[] = []
  private runUnits: string[] = []
  private budget = 0
  private played = 0
  constructor(readonly switchedAt: number, oldSaid: string[]) {
    for (const text of oldSaid) this.tail.push(...repeatUnits(text))
  }
  deliver(event: ReplacementEvent, at: number): boolean {
    if (this.state !== 'done' && at - this.switchedAt > 10_000) this.state = 'done'
    if (this.state === 'done') return true
    if (event.kind === 'audio') {
      if (event.voicedMs === 0) return true
      if (event.voicedMs <= this.budget) {
        this.budget -= event.voicedMs
        return false
      }
      this.budget = 0
      this.played += event.voicedMs
      return true
    }
    if (event.kind !== 'output') return true
    const units = repeatUnits(event.text)
    if (units.length === 0) return this.state !== 'repeating'
    const played = this.played
    this.played = 0
    const at0 = (index: number) => units.every((unit, offset) => this.tail[index + offset] === unit)
    const continued = this.runEnds.filter((end) => at0(end))
    if (continued.length > 0) {
      this.runEnds = continued.map((end) => end + units.length)
      this.runUnits.push(...units)
    } else {
      const starts = this.tail.map((_, index) => index).filter((index) => index + units.length <= this.tail.length && at0(index))
      if (starts.length === 0) {
        this.state = 'done'
        return true
      }
      this.runEnds = starts.map((start) => start + units.length)
      this.runUnits = [...units]
    }
    const han = this.runUnits.filter((unit) => /^[㐀-䶿一-鿿豈-﫿]$/.test(unit)).length
    if ((this.runUnits.length - han) / 3 + han / 4 < 1) {
      this.budget = 0
      return true
    }
    this.state = 'repeating'
    const hanHere = units.filter((unit) => /^[㐀-䶿一-鿿豈-﫿]$/.test(unit)).length
    this.budget = Math.max(0, (units.length - hanHere) * 250 + hanHere * 150 - played)
    return false
  }
}

type Count = { repeatHeard: number; freshCut: number; eitherHeard: number; eitherCut: number; repeatText: string[]; freshTextCut: string[] }

function count(c: Case, delivered: Set<number>): Count {
  const truth = labels(c)
  const result: Count = { repeatHeard: 0, freshCut: 0, eitherHeard: 0, eitherCut: 0, repeatText: [], freshTextCut: [] }
  for (const item of c.items) {
    const kept = delivered.has(item.index)
    const label = truth[item.index]!
    if (item.event.kind === 'audio') {
      const ms = item.event.voicedMs
      if (label === 'repeat' && kept) result.repeatHeard += ms
      if (label === 'fresh' && !kept) result.freshCut += ms
      if (label === 'either') {
        if (kept) result.eitherHeard += ms
        else result.eitherCut += ms
      }
    } else if (item.event.kind === 'output') {
      if (label === 'repeat' && kept) result.repeatText.push(item.event.text)
      if (label === 'fresh' && !kept) result.freshTextCut.push(item.event.text)
    }
  }
  return result
}

function runR3(c: Case): Set<number> {
  const filter = new R3Filter(c.switchedAt, c.oldSaid)
  return new Set(c.items.filter((item) => filter.deliver(item.event, item.at)).map((item) => item.index))
}

/** When each delivered item was delivered (the filter releases held items at its deadline, in time order). */
const deliveredAt = new Map<string, Map<number, number>>()

function runNow(c: Case): Set<number> {
  const filter = new RotationRepeat<Item>(c.switchedAt, c.oldSaid)
  const kept: Item[] = []
  const when = new Map<number, number>()
  const take = (items: Item[], at: number) => {
    for (const item of items) when.set(item.index, at)
    kept.push(...items)
  }
  for (const item of c.items) {
    while (filter.deadline <= item.at) {
      const at = filter.deadline
      take(filter.flush(at), at)
    }
    take(filter.deliver(item.event, item, item.at), item.at)
  }
  while (Number.isFinite(filter.deadline)) {
    const at = filter.deadline
    take(filter.flush(at), at)
  }
  deliveredAt.set(c.name, when)
  const all = kept.map((item) => item.index)
  // Input transcripts and other events pass at once; output text and audio keep their order.
  const order = kept.filter((item) => item.event.kind !== 'other').map((item) => item.index)
  if (order.some((index, position) => position > 0 && index < order[position - 1]!)) throw new Error(`${c.name}: delivered out of order`)
  return new Set(all)
}

const msPerWord = medianMsPerWord()
const cases: Case[] = [
  ...RUNS.map(probeCase),
  simulatorCase('15-10-51 en (sim run 2)', [' In the afternoon, my colleague is coming over. So,', " please don't leave your shoes in the hallway.", ' On Sunday,', " I'll probably sleep", ' in, and then', ' maybe we can watch a movie', ' together in the evening.'],
    [[51_400, 'colleague...'], [51_400, ' on Sunday,'], [51_400, " I'll probably sleep"], [51_400, ' in, and'], [51_400, ' in the evening, maybe'], [52_200, ' we can watch a'], [53_300, ' movie together.'], [61_300, 'Hello,']], 7, msPerWord),
  simulatorCase('15-07-45 en (sim run 1)', [' so please', " don't leave your shoes", ' in the hallway.', ' On Sunday,', " I'll probably sleep", ' in, and then', ' maybe we can watch', ' a movie together', ' in the evening.'],
    [[60_900, 'Hello,'], [61_700, ' tonight'], [62_900, " we're"], [63_900, ' going to cook dinner']], 0, msPerWord),
]

const fmt = (n: number) => n.toFixed(0).padStart(5)
console.log(`median voice per English word on the probe runs: ${msPerWord.toFixed(0)} ms (synthetic voice of the simulator runs)\n`)
console.log('run                       policy                       | before: repeat heard  new cut  either heard/cut | now: repeat heard  new cut  either heard/cut')
const totals = { before: { repeat: 0, fresh: 0, either: 0, eitherCut: 0 }, now: { repeat: 0, fresh: 0, either: 0, eitherCut: 0 } }
for (const c of cases) {
  const before = count(c, runR3(c))
  const now = count(c, runNow(c))
  for (const [key, value] of [['before', before], ['now', now]] as const) {
    totals[key].repeat += value.repeatHeard
    totals[key].fresh += value.freshCut
    totals[key].either += value.eitherHeard
    totals[key].eitherCut += value.eitherCut
  }
  console.log(`${c.name.padEnd(25)} ${c.policy.padEnd(28)} |        ${fmt(before.repeatHeard)}      ${fmt(before.freshCut)}     ${fmt(before.eitherHeard)}/${fmt(before.eitherCut).trim()}       |     ${fmt(now.repeatHeard)}      ${fmt(now.freshCut)}     ${fmt(now.eitherHeard)}/${fmt(now.eitherCut).trim()}`)
  const text = (value: Count) => `repeat text heard ${JSON.stringify(value.repeatText.join(''))}${value.freshTextCut.length > 0 ? `, NEW TEXT CUT ${JSON.stringify(value.freshTextCut.join(''))}` : ''}`
  console.log(`${''.padEnd(25)}   before: ${text(before)}\n${''.padEnd(25)}   now:    ${text(now)}`)
}
// Fresh speech held: new pieces (text and voice) the filter delivered later than they arrived, and for how long.
let heldFresh = 0
let heldFreshText = 0
let longestWait = 0
let longestFreshWait = 0
for (const c of cases) {
  const truth = labels(c)
  const when = deliveredAt.get(c.name)!
  for (const item of c.items) {
    const at = when.get(item.index)
    if (at === undefined) continue
    const wait = at - item.at
    longestWait = Math.max(longestWait, wait)
    if (truth[item.index] === 'fresh' && wait > 0 && item.event.kind !== 'other') {
      heldFresh += 1
      if (item.event.kind === 'output') heldFreshText += 1
      longestFreshWait = Math.max(longestFreshWait, wait)
    }
  }
}
const freshTotal = cases.reduce((n, c) => n + labels(c).filter((label, index) => label === 'fresh' && c.items[index]!.event.kind === 'output').length, 0)
console.log(`\nnow: fresh text pieces held ${heldFreshText} of ${freshTotal} (with their audio, ${heldFresh} items), longest a fresh item waited ${longestFreshWait.toFixed(0)} ms; longest any item waited ${longestWait.toFixed(0)} ms`)
console.log(`\ntotal ms: before repeat heard ${totals.before.repeat.toFixed(0)}, new voice cut ${totals.before.fresh.toFixed(0)}, either heard ${totals.before.either.toFixed(0)} cut ${totals.before.eitherCut.toFixed(0)}`)
console.log(`          now    repeat heard ${totals.now.repeat.toFixed(0)}, new voice cut ${totals.now.fresh.toFixed(0)}, either heard ${totals.now.either.toFixed(0)} cut ${totals.now.eitherCut.toFixed(0)}`)
