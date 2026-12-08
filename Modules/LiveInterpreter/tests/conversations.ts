// Writes tests/fixtures/conversations.tsv: constructed conversations, each with one odd event (a line the model never
// translates, a translation that comes late, a rotation), as timed tracker events and the translation each line must end
// with. The Swift tests (tests/swift/Conversations.swift) and the Kotlin check (tests/kotlin/TrackerLateCheck.kt) replay
// every one through their UtteranceTracker. Council round 5 (A-1): every line outside the event's touched lines (the
// event's line and the next on its side) must have exactly its own translation, and no line may show another line's.
//   bun Modules/LiveInterpreter/tests/conversations.ts
// Rows (tab-separated): `conversation <name> <touched lines> <skipped lines>` (0-based, comma-separated), then one
// `line <language> <translation>` per line, then `step <ms> <start|end|source|translation> <session> <language>
// <connection> <line> <text>`.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** A said line and its model translation, in pieces as the model sends them. */
type Line = { language: 'en' | 'zh'; text: string; translation: string[] }

/** Household lines with the translations the model gives for lines like them (probe runs), in its piece sizes. */
const english: [string, string[]][] = [
  ['I will wash the dishes after dinner tonight.', ['我今晚饭后', '洗碗。']],
  ['Then we can watch a movie together later.', ['然后我们晚点', '一起看电影。']],
  ['Lin said she will bring some fruit home.', ['林说她会', '带些水果回家。']],
  ['We should also clean the kitchen tomorrow.', ['我们明天也', '应该打扫厨房。']],
  ['Did you finish the groceries?', ['你买完', '菜了吗？']],
  ['The landlord still has not fixed the washing machine.', ['房东还是', '没有修好洗衣机。']],
  ['Can you open the door for him in the morning?', ['你早上能', '帮他开门吗？']],
  ['I bought milk and eggs this morning.', ['我今天早上', '买了牛奶和鸡蛋。']],
  ['My cousin is coming to visit this weekend.', ['我表弟', '这个周末要来。']],
  ['She is staying with us for two nights.', ['她要和我们', '住两个晚上。']],
  ['Her train gets in on Friday evening.', ['她的火车', '周五晚上到。']],
  ['Do you want noodles or rice tonight?', ['你今晚想吃', '面条还是米饭？']],
  ['The ticket was only twenty dollars.', ['票价', '只要二十美元。']],
  ['I have a meeting at work tomorrow morning, so I cannot wait at home.', ['我明天早上', '要开会，', '所以不能在家等。']],
  ['Please do not leave your shoes in the hallway.', ['请不要把鞋子', '放在走廊上。']],
  ['We are out of rice again.', ['我们的米', '又吃完了。']],
]
const short: [string, string[]][] = [
  ['Okay.', ['好的。']],
  ['Yes.', ['是的。']],
  ['Sure.', ['当然。']],
  ['Really?', ['真的吗？']],
]
const chinese: [string, string[]][] = [
  ['你明天上午在家吗？', [' Are you home', ' tomorrow morning?']],
  ['我觉得我们应该先给房东打个电话。', [' I think we should', ' call the landlord first.']],
  ['楼下新开了一家火锅店。', [' A new hot pot place', ' opened downstairs.']],
  ['我刚下班，太累了。', [' I just got off work,', ' so tired.']],
  ['房租下周一交。', [' The rent is due', ' next Monday.']],
  ['饭快好了。', [' Dinner is', ' almost ready.']],
]

const asLine = ([text, translation]: [string, string[]], language: 'en' | 'zh'): Line => ({ language, text, translation })

type Event = { kind: 'skip' } | { kind: 'stall'; atMs: number } | { kind: 'lag'; lagMs: number } | { kind: 'rotate'; stallMs?: number; skip?: boolean }

type Spec = {
  name: string
  lines: Line[]
  /** When each line starts (ms); its speech lasts `durationMs` unless the text is short. */
  spacingMs: number | number[]
  lagMs?: number
  /** Events by line index (0-based). */
  events: Record<number, Event>
  /** Lines (0-based) that may end without their translation or with a late one. Every other line must have exactly its own. */
  touched: number[]
  note?: string
  /** Per-line change to the lag (ms), for a connection whose lag varies line to line. */
  jitterMs?: number[]
}

type Step =
  | { at: number; kind: 'start'; line: number }
  | { at: number; kind: 'end' }
  | { at: number; kind: 'source'; session: string; text: string; language: string; connection: number }
  | { at: number; kind: 'translation'; session: string; text: string; connection: number }

function build(spec: Spec) {
  const steps: Step[] = []
  const baseLag = spec.lagMs ?? 2400
  const starts: number[] = []
  let at = 0
  spec.lines.forEach((line, i) => {
    starts.push(at)
    at += Array.isArray(spec.spacingMs) ? spec.spacingMs[i] ?? 5000 : spec.spacingMs
  })
  // Per translating session: when its output is free again (it speaks in order), its connection, its current lag.
  const lane: Record<string, { freeAt: number; connection: number; lag: number }> = {
    'zh-Hans': { freeAt: 0, connection: 1, lag: baseLag },
    en: { freeAt: 0, connection: 1, lag: baseLag },
  }
  spec.lines.forEach((line, i) => {
    const start = starts[i]
    const words = line.text.split(' ').length
    const gap = (starts[i + 1] ?? Infinity) - start
    const said = line.language === 'en' ? 400 + words * 300 : 400 + [...line.text].length * 180
    // Voice activity ends a line before the next starts (a pause of at least 400 ms between speakers' lines).
    const duration = Math.min(3500, said, gap - 400)
    steps.push({ at: start, kind: 'start', line: i })
    // Both sessions transcribe the speech about 1 s after the words, in two pieces.
    const half = Math.ceil(line.text.length / 2)
    const pieces = line.language === 'en' && words > 2 ? [line.text.slice(0, line.text.indexOf(' ', half) + 1 || half), line.text.slice(line.text.indexOf(' ', half) + 1 || half)] : [line.text]
    pieces.forEach((piece, k) => {
      const time = start + 1000 + k * Math.max(300, duration - 900)
      for (const session of ['en', 'zh-Hans']) steps.push({ at: time, kind: 'source', session, text: piece, language: line.language === 'en' ? 'en' : 'zh-Hans', connection: lane[session].connection })
    })
    steps.push({ at: start + duration, kind: 'end' })
    const target = line.language === 'en' ? 'zh-Hans' : 'en'
    const output = lane[target]
    const event = spec.events[i]
    if (event?.kind === 'rotate') {
      output.connection += 1
      if (event.stallMs !== undefined) output.freeAt = Math.max(output.freeAt, start + event.stallMs)
      if (event.skip) return
    }
    if (event?.kind === 'lag') output.lag = event.lagMs
    if (event?.kind === 'skip') return
    // Never sooner than the earliest first translation measured (1.6 s after the speech began, probe runs).
    let first = start + Math.max(1600, output.lag + (spec.jitterMs?.[i] ?? 0))
    if (event?.kind === 'stall') first = start + event.atMs
    first = Math.max(first, output.freeAt)
    line.translation.forEach((piece, k) => steps.push({ at: first + k * 1000, kind: 'translation', session: target, text: piece, connection: output.connection }))
    output.freeAt = first + line.translation.length * 1000
  })
  steps.sort((a, b) => a.at - b.at)
  return {
    name: spec.name,
    note: spec.note ?? '',
    lines: spec.lines.map((line) => ({ text: line.text, language: line.language, translation: line.translation.join('') })),
    touched: spec.touched,
    // A skipped line has no translation to show: its line must stay empty.
    skipped: Object.entries(spec.events).filter(([, e]) => e.kind === 'skip' || (e.kind === 'rotate' && e.skip)).map(([k]) => Number(k)),
    steps,
  }
}

const en = (n: number, from = 0) => Array.from({ length: n }, (_, i) => asLine(english[(from + i) % english.length], 'en'))
/** The reviewer's probe lines (council round 5, run/council/r5-probes): one sentence each, no question marks. */
const probe = (n: number): Line[] => [
  asLine(['Okay so let me think about that for a second.', ['好的，让我', '想一想。']], 'en'),
  ...en(4),
  ...Array.from({ length: Math.max(0, n - 5) }, (_, i) => asLine([`Sentence number ${i + 6} is a fairly ordinary household line.`, [`第${i + 6}句是`, '普通的家常话。']], 'en')),
].slice(0, n)

const specs: Spec[] = [
  { name: 'no event', lines: en(14), spacingMs: 5000, events: {}, touched: [] },
  { name: 'probe a: line 1 skipped, the next translations 7.4 s after the line before', lines: probe(5), spacingMs: 5000, events: { 0: { kind: 'skip' } }, touched: [0, 1] },
  { name: 'probe b: line 1 skipped, 14 lines', lines: probe(14), spacingMs: 5000, events: { 0: { kind: 'skip' } }, touched: [0, 1] },
  { name: 'probe c: line 1 skipped, line 2 starts 3 s after it (its translation within 7 s of line 1)', lines: probe(14), spacingMs: [3000, 7000, 5000], events: { 0: { kind: 'skip' } }, touched: [0, 1] },
  { name: 'probe d: line 1 translated 8.5 s late, then the backlog', lines: probe(5), spacingMs: 5000, events: { 0: { kind: 'stall', atMs: 8500 } }, touched: [0, 1] },
  { name: 'skip in the middle', lines: en(12), spacingMs: 5000, events: { 5: { kind: 'skip' } }, touched: [5, 6] },
  { name: 'skip twice in a row', lines: en(12), spacingMs: 5000, events: { 3: { kind: 'skip' }, 4: { kind: 'skip' } }, touched: [3, 4, 5] },
  { name: 'two skips apart', lines: en(14), spacingMs: 5000, events: { 2: { kind: 'skip' }, 8: { kind: 'skip' } }, touched: [2, 3, 8, 9] },
  { name: 'skip, lines 3.5 s apart', lines: en(14), spacingMs: 3500, events: { 4: { kind: 'skip' } }, touched: [4, 5] },
  { name: 'skip, lines 7 s apart', lines: en(10), spacingMs: 7000, events: { 4: { kind: 'skip' } }, touched: [4, 5] },
  { name: 'stall 6 s', lines: en(12), spacingMs: 5000, events: { 4: { kind: 'stall', atMs: 6000 } }, touched: [4, 5] },
  { name: 'stall 8.5 s', lines: en(12), spacingMs: 5000, events: { 4: { kind: 'stall', atMs: 8500 } }, touched: [4, 5] },
  { name: 'stall 8.5 s, lines 3.5 s apart', lines: en(14), spacingMs: 3500, events: { 4: { kind: 'stall', atMs: 8500 } }, touched: [4, 5] },
  { name: 'stall 25 s, then the backlog', lines: en(14), spacingMs: 5000, events: { 3: { kind: 'stall', atMs: 25000 } }, touched: [3, 4] },
  { name: 'rotation with no stall', lines: en(12), spacingMs: 5000, events: { 4: { kind: 'rotate' } }, touched: [] },
  { name: 'stall 6 s at a rotation', lines: en(12), spacingMs: 5000, events: { 4: { kind: 'rotate', stallMs: 6000 } }, touched: [4, 5] },
  { name: 'stall 25 s at a rotation, lag stays (run 1)', lines: en(10), spacingMs: 12000, events: { 3: { kind: 'rotate' }, 4: { kind: 'lag', lagMs: 24300 } }, touched: [4, 5] },
  { name: 'skip right after a rotation (no known lag)', lines: en(12), spacingMs: 5000, events: { 4: { kind: 'rotate', skip: true } }, touched: [4, 5] },
  { name: 'skip before a question', lines: en(12, 3), spacingMs: 5000, events: { 3: { kind: 'skip' } }, touched: [3, 4] },
  { name: 'short lines: a short line skipped', lines: [en(1)[0], asLine(short[0], 'en'), ...en(3, 1), asLine(short[1], 'en'), ...en(3, 4), asLine(short[2], 'en'), ...en(2, 7)], spacingMs: [5000, 2500, 5000, 5000, 5000, 2500, 5000, 5000, 5000, 2500, 5000, 5000], events: { 1: { kind: 'skip' } }, touched: [1, 2] },
  { name: 'short lines: a long line skipped before a short reply', lines: [...en(3), asLine(short[3], 'en'), ...en(6, 3)], spacingMs: [5000, 5000, 4000, 2500, 5000], events: { 2: { kind: 'skip' } }, touched: [2, 3] },
  { name: 'two languages: a Chinese line skipped while English lines go on', lines: [asLine(chinese[0], 'zh'), ...en(2), asLine(chinese[1], 'zh'), ...en(2, 2), asLine(chinese[2], 'zh'), asLine(chinese[3], 'zh'), ...en(2, 4), asLine(chinese[4], 'zh'), asLine(chinese[5], 'zh')], spacingMs: 5000, events: { 3: { kind: 'skip' } }, touched: [3, 6] },
  { name: 'two languages: an English line stalled 8.5 s', lines: [asLine(chinese[0], 'zh'), ...en(2), asLine(chinese[1], 'zh'), ...en(3, 2), asLine(chinese[2], 'zh'), ...en(2, 5), asLine(chinese[3], 'zh')], spacingMs: 5000, events: { 4: { kind: 'stall', atMs: 8500 } }, touched: [4, 5] },
]

/** `--random <n> <seed>`: n random conversations (spacing 3-8 s, lag 1.6-2.7 s with ±0.5 s per line, one event). */
function randomSpecs(count: number, seed: number): Spec[] {
  let state = seed >>> 0
  // xorshift32: a long period, so the conversations do not repeat.
  const next = () => {
    state ^= state << 13; state >>>= 0
    state ^= state >>> 17
    state ^= state << 5; state >>>= 0
    return state / 4294967296
  }
  const pick = <T,>(items: T[]) => items[Math.floor(next() * items.length)]
  return Array.from({ length: count }, (_, n) => {
    const size = 10 + Math.floor(next() * 10)
    const lines = Array.from({ length: size }, () => (next() < 0.15 ? asLine(pick(short), 'en') : next() < 0.25 ? asLine(pick(chinese), 'zh') : asLine(pick(english), 'en')))
    const spacingMs = lines.map(() => 3000 + Math.round(next() * 5000))
    const at = 2 + Math.floor(next() * (size - 6))
    const kind = pick(['skip', 'skip2', 'stall', 'rotate-stall', 'rotate-skip'])
    const lane = (i: number) => lines[i].language
    const after = (i: number) => { for (let k = i + 1; k < size; k++) if (lane(k) === lane(i)) return k; return i }
    const events: Record<number, Event> = {}
    const touched = [at, after(at)]
    if (kind === 'skip') events[at] = { kind: 'skip' }
    if (kind === 'skip2') { events[at] = { kind: 'skip' }; events[after(at)] = { kind: 'skip' }; touched.push(after(after(at))) }
    if (kind === 'stall') events[at] = { kind: 'stall', atMs: 6000 + Math.round(next() * 20000) }
    if (kind === 'rotate-stall') events[at] = { kind: 'rotate', stallMs: 5000 + Math.round(next() * 6000) }
    if (kind === 'rotate-skip') events[at] = { kind: 'rotate', skip: true }
    // A long stall's backlog reaches further: every line spoken before the late translation arrived may be touched.
    if (kind === 'stall') for (let k = at; k < size && spacingMs.slice(at, k).reduce((a, b) => a + b, 0) < (events[at] as { atMs: number }).atMs; k++) if (lane(k) === lane(at)) touched.push(k)
    return { name: `random ${n}: ${kind} at line ${at + 1}`, lines, spacingMs, lagMs: 1600 + Math.round(next() * 1100), jitterMs: lines.map(() => Math.round((next() - 0.5) * 1000)), events, touched: [...new Set(touched)] }
  })
}

const randomAt = process.argv.indexOf('--random')
const random = randomAt > 0
const fixture = (random ? randomSpecs(Number(process.argv[randomAt + 1]), Number(process.argv[randomAt + 2])) : specs).map(build)
const rows: string[] = []
for (const conversation of fixture) {
  rows.push(['conversation', conversation.name, conversation.touched.join(','), conversation.skipped.join(',')].join('\t'))
  for (const line of conversation.lines) rows.push(['line', line.language, line.translation].join('\t'))
  for (const step of conversation.steps) {
    const session = 'session' in step ? step.session : ''
    const language = step.kind === 'source' ? step.language : ''
    const connection = 'connection' in step ? step.connection : 0
    const line = step.kind === 'start' ? step.line : -1
    const text = 'text' in step ? step.text : ''
    rows.push(['step', step.at, step.kind, session, language, connection, line, text].join('\t'))
  }
}
const path = random ? process.argv[randomAt + 3] : join(import.meta.dir, 'fixtures', 'conversations.tsv')
writeFileSync(path, `${rows.join('\n')}\n`)
console.log(`${fixture.length} conversations, ${fixture.reduce((n, c) => n + c.lines.length, 0)} lines -> ${path}`)
