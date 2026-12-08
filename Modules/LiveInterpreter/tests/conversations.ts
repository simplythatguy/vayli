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

/** A question and an answer that reuses its words, in the other language (council round 6, UX-1 and Sol 2): the
 * answer's translation shares words with the question, so it looks like the question said back. */
const echoes: { question: [string, string[]]; answer: [string, string[]]; asks: 'zh' | 'en' }[] = [
  { asks: 'zh', question: ['你吃饭了吗？', [' Have you eaten?']], answer: ['I ate.', ['我吃了。']] },
  { asks: 'zh', question: ['你明天在家吗？', [' Are you home', ' tomorrow?']], answer: ["I'm home tomorrow.", ['我明天在家。']] },
  { asks: 'zh', question: ['你买牛奶了吗？', [' Did you buy milk?']], answer: ['Yes, I bought milk.', ['对，我买了牛奶。']] },
  { asks: 'zh', question: ['房租是三千块吗？', [' Is the rent', ' three thousand?']], answer: ['Yes, three thousand.', ['对，三千。']] },
  { asks: 'zh', question: ['这个周末你回家吗？', [' Are you going home', ' this weekend?']], answer: ['I am going home this weekend.', ['我这个周末', '回家。']] },
  { asks: 'zh', question: ['你几点下班？', [' What time do you', ' get off work?']], answer: ['I get off work at six.', ['我六点下班。']] },
  { asks: 'zh', question: ['你去超市了吗？', [' Did you go', ' to the supermarket?']], answer: ['I went to the supermarket.', ['我去了超市。']] },
  { asks: 'en', question: ['Are you going to the store?', ['你要去商店吗？']], answer: ['对，去商店。', [' Yes, going to the store.']] },
  { asks: 'en', question: ['I bought milk.', ['我买了牛奶。']], answer: ['我买了鸡蛋。', [' I bought eggs.']] },
  { asks: 'en', question: ['Did you clean the kitchen?', ['你打扫', '厨房了吗？']], answer: ['我打扫了厨房。', [' I cleaned the kitchen.']] },
  { asks: 'en', question: ['Is the rent three thousand?', ['房租是', '三千吗？']], answer: ['是三千。', [' Yes, it is three thousand.']] },
  { asks: 'en', question: ['Do you want some tea?', ['你要喝点茶吗？']], answer: ['我要喝茶。', [' I want some tea.']] },
  { asks: 'en', question: ['Can you open the door for him in the morning?', ['你早上能', '帮他开门吗？']], answer: ['可以，我早上帮他开门。', [' Yes, I can open the door', ' for him in the morning.']] },
  { asks: 'en', question: ['Did you buy twenty eggs?', ['你买了', '二十个鸡蛋吗？']], answer: ['买了二十个。', [' I bought twenty.']] },
  // More neighbours: 了 and 吗 reused, the same verb, "Yes, …", numbers said back, an answer that is a part of the question.
  { asks: 'zh', question: ['你洗碗了吗？', [' Did you wash', ' the dishes?']], answer: ['I washed the dishes.', ['我洗了碗。']] },
  { asks: 'zh', question: ['你要喝茶吗？', [' Do you want tea?']], answer: ['Yes, tea please.', ['好，请给我茶。']] },
  { asks: 'zh', question: ['你买了几个鸡蛋？', [' How many eggs', ' did you buy?']], answer: ['I bought twelve eggs.', ['我买了十二个鸡蛋。']] },
  { asks: 'zh', question: ['你是不是明天走？', [' Are you leaving tomorrow?']], answer: ["Yes, I'm leaving tomorrow.", ['是的，我明天走。']] },
  { asks: 'zh', question: ['房租是三千五百块吗？', [' Is the rent', ' three thousand five hundred?']], answer: ['Three thousand five hundred.', ['三千五百块。']] },
  { asks: 'zh', question: ['明天上午你在家吗？', [' Are you home', ' tomorrow morning?']], answer: ['Tomorrow morning I am out.', ['明天上午', '我不在。']] },
  { asks: 'en', question: ['Is the rent three thousand five hundred?', ['房租是', '三千五百吗？']], answer: ['三千五百。', [' Three thousand', ' five hundred.']] },
  { asks: 'en', question: ['Can you open the door for him?', ['你能', '帮他开门吗？']], answer: ['帮他开门。', [' Open the door for him.']] },
  { asks: 'en', question: ['Did you eat?', ['你吃了吗？']], answer: ['吃了。', [' I ate.']] },
  { asks: 'en', question: ['Do you want rice or noodles?', ['你想要', '米饭还是面条？']], answer: ['面条。', [' Noodles.']] },
  { asks: 'en', question: ['Are you tired?', ['你累了吗？']], answer: ['是的，我很累。', [' Yes, I am tired.']] },
  { asks: 'en', question: ['Really?', ['真的吗？']], answer: ['真的。', [' Really.']] },
]
const echoPair = (k: number): Line[] => {
  const pair = echoes[k % echoes.length]
  const other = pair.asks === 'zh' ? 'en' : 'zh'
  return [asLine(pair.question, pair.asks), asLine(pair.answer, other)]
}
/** Reciprocal exchanges (council round 7, UX-1): one person says a line, the other answers in the same words in the other
 * language, so the answer's translation is the whole of the first line. [English, Chinese]; either may come first. */
const reciprocal: [string, string][] = [
  ['Good night.', '晚安。'],
  ['Thank you.', '谢谢。'],
  ['Okay.', '好的。'],
  ['See you tomorrow.', '明天见。'],
  ['Good morning.', '早上好。'],
  ['No problem.', '没问题。'],
  ['Hello.', '你好。'],
  ['Happy birthday!', '生日快乐！'],
  ['Happy New Year!', '新年快乐！'],
  ['How are you?', '你好吗？'],
  ['Have a good weekend.', '周末愉快。'],
  ['Thank you for dinner.', '谢谢你的晚饭。'],
  ['Thanks for your hard work.', '辛苦了。'],
]
/** The exchange: the first line and the answer in the same words, `first` the language of the first line. */
const reciprocalPair = (k: number, first: 'en' | 'zh'): Line[] => {
  const [en, zh] = reciprocal[k % reciprocal.length]
  const english = asLine([en, [zh]], 'en')
  const chinese = asLine([zh, [` ${en}`]], 'zh')
  return first === 'en' ? [english, chinese] : [chinese, english]
}
/** Ordinary lines after an exchange (three, or `count`): the answerer's language, the other, the answerer's again, … */
const after = (answer: 'en' | 'zh', from: number, count = 3): Line[] => {
  const a = (i: number) => (answer === 'zh' ? asLine(chinese[(from + i) % chinese.length], 'zh') : asLine(english[(from + i) % english.length], 'en'))
  const b = (i: number) => (answer === 'zh' ? asLine(english[(from + i) % english.length], 'en') : asLine(chinese[(from + i) % chinese.length], 'zh'))
  return Array.from({ length: count }, (_, i) => (i % 2 === 0 ? a(i / 2) : b((i - 1) / 2)))
}
/** Longer answers that begin with the first line's words and go on (晚安，明天见。 after "Good night."), in both directions:
 * the first line and the answer, each with its translation in pieces. */
const longerAnswers: [Line, Line][] = [
  [asLine(['Good night.', ['晚安。']], 'en'), asLine(['晚安，明天见。', [' Good night,', ' see you tomorrow.']], 'zh')],
  [asLine(['Thank you.', ['谢谢。']], 'en'), asLine(['谢谢，你太好了。', [' Thank you,', " you're so kind."]], 'zh')],
  [asLine(['Okay.', ['好的。']], 'en'), asLine(['好的，我知道了。', [' Okay,', ' I got it.']], 'zh')],
  [asLine(['Good morning.', ['早上好。']], 'en'), asLine(['早上好，睡得好吗？', [' Good morning,', ' did you sleep well?']], 'zh')],
  [asLine(['晚安。', [' Good night.']], 'zh'), asLine(['Good night, see you tomorrow.', ['晚安，', '明天见。']], 'en')],
  [asLine(['谢谢。', [' Thank you.']], 'zh'), asLine(["Thank you, you're so kind.", ['谢谢，', '你太好了。']], 'en')],
  [asLine(['好的。', [' Okay.']], 'zh'), asLine(['Okay, I got it.', ['好的，', '我知道了。']], 'en')],
  [asLine(['早上好。', [' Good morning.']], 'zh'), asLine(['Good morning, did you sleep well?', ['早上好，', '睡得好吗？']], 'en')],
]

/** Lines alternating between the two languages, from `from` on in each list. */
const alternating = (n: number, from = 0): Line[] => Array.from({ length: n }, (_, i) => (i % 2 === 0 ? asLine(english[(from + i / 2) % english.length], 'en') : asLine(chinese[(from + (i - 1) / 2) % chinese.length], 'zh')))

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
  /** Lines (0-based) the session in the line's own language says back, in these pieces, in order with its output (the
   * probe runs show read-backs of short lines and questions: "No." after "No.", 几点？ after 几点？). They belong to no line. */
  readBacks?: Record<number, string[]>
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
    const readBack = spec.readBacks?.[i]
    if (readBack) {
      const own = lane[line.language === 'en' ? 'en' : 'zh-Hans']
      const first = Math.max(start + Math.max(1600, own.lag + (spec.jitterMs?.[i] ?? 0)), own.freeAt)
      readBack.forEach((piece, k) => steps.push({ at: first + k * 1000, kind: 'translation', session: line.language === 'en' ? 'en' : 'zh-Hans', text: piece, connection: own.connection }))
      own.freeAt = first + readBack.length * 1000
    }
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
  // Council round 6 (Sol 1): one session's recovery must not retire a line the other session owes. Alternating lines,
  // an event on each side at once, and the lines after.
  { name: 'both sides: an English line skipped, the Chinese line before the next English line 16 s late (Sol 1)', lines: alternating(14), spacingMs: 4000, events: { 2: { kind: 'skip' }, 3: { kind: 'stall', atMs: 16000 } }, touched: [2, 4, 3, 5] },
  { name: 'both sides: a Chinese line skipped, the English line before the next Chinese line 9 s late', lines: alternating(14), spacingMs: 4000, events: { 1: { kind: 'skip' }, 2: { kind: 'stall', atMs: 9000 } }, touched: [1, 3, 2, 4] },
  { name: 'both sides: lines 5 s apart, an English line skipped after a Chinese line 20 s late', lines: alternating(14), spacingMs: 5000, events: { 4: { kind: 'skip' }, 3: { kind: 'stall', atMs: 20000 } }, touched: [4, 6, 3, 5, 7] },
  { name: 'both sides: a skip at a rotation, the Chinese line before the next English line 16 s late', lines: alternating(14), spacingMs: 4000, events: { 2: { kind: 'rotate', skip: true }, 3: { kind: 'stall', atMs: 16000 } }, touched: [2, 4, 3, 5] },
  { name: 'both sides skip at once', lines: alternating(14), spacingMs: 4000, events: { 4: { kind: 'skip' }, 5: { kind: 'skip' } }, touched: [4, 6, 5, 7] },
  { name: 'both sides stall at once', lines: alternating(14), spacingMs: 4000, events: { 4: { kind: 'stall', atMs: 8000 }, 5: { kind: 'stall', atMs: 7000 } }, touched: [4, 6, 5, 7] },
  // Council round 6 (UX-1, Sol 2): an answer whose translation reuses the question's words is not a read-back. Each pair
  // is said 2.5 s apart, the next pair 4 s later; then ordinary lines in both languages.
  { name: 'echoing answers: roommate asks, owner answers', lines: [...[0, 1, 2, 3, 4, 5, 6].flatMap(echoPair), ...alternating(4)], spacingMs: [2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 4000, 4000, 4000, 4000], events: {}, touched: [] },
  { name: 'echoing answers: owner asks, roommate answers', lines: [...[7, 8, 9, 10, 11, 12, 13].flatMap(echoPair), ...alternating(4, 2)], spacingMs: [2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 2500, 4000, 4000, 4000, 4000, 4000], events: {}, touched: [] },
  { name: 'echoing answers said 1.8 s after the question', lines: [...[0, 7, 1, 8, 2, 9, 3, 10].flatMap(echoPair), ...alternating(4, 1)], spacingMs: [1800, 4000, 1800, 4000, 1800, 4000, 1800, 4000, 1800, 4000, 1800, 4000, 1800, 4000, 1800, 4000], events: {}, touched: [] },
  { name: 'echoing answers: 了, 吗, the same verb, "Yes, …", numbers said back, an answer that opens like its question', lines: [...[14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].flatMap(echoPair), ...alternating(4, 3)], spacingMs: [...Array.from({ length: 12 }, () => [1800, 4000]).flat(), 4000, 4000, 4000, 4000], lagMs: 2800, events: {}, touched: [] },
  { name: 'a question said back in two pieces while its answer is owed (你吃饭了 + 吗？), then the answer', lines: [asLine(english[0], 'en'), ...echoPair(0), ...echoPair(1), ...alternating(4, 2)], spacingMs: [4000, 1300, 4000, 1300, 4000, 4000, 4000, 4000], lagMs: 3000, events: {}, touched: [], readBacks: { 1: ['你吃饭了', '吗？'], 3: ['你明天', '在家吗？'] } },
  // The recorded read-backs (probe runs: a session saying back a short line or a question in its own language) are still
  // caught, also while a line in the other language is owed and on time.
  { name: 'read-backs of short lines and questions while the other side is owed', lines: [asLine(chinese[0], 'zh'), asLine(['No.', ['不。']], 'en'), asLine(chinese[1], 'zh'), asLine(['How much?', ['多少钱？']], 'en'), asLine(chinese[2], 'zh'), asLine(['几点？', [' What time?']], 'zh'), asLine(['Really?', ['真的吗？']], 'en'), ...alternating(4, 3)], spacingMs: [3000, 1300, 3500, 1300, 3500, 1500, 4000, 4000, 4000, 4000, 4000], events: {}, touched: [], readBacks: { 1: [' No.'], 3: [' How much?'], 5: ['几点？'], 6: [' Really?'] } },
  { name: 'read-back of a long line in its own language, then the lines after', lines: [asLine(english[7], 'en'), asLine(chinese[3], 'zh'), ...alternating(6, 2)], spacingMs: [2000, 4000, 4000, 4000, 4000, 4000, 4000], events: {}, touched: [], readBacks: { 0: [' I bought milk', ' and eggs this morning.'] } },
  // Council round 7 (UX-1): an answer in the same words as the line before it is that answer's translation, and the lines
  // after keep theirs. The reviewer's probes (run/council/r7-probes/p2), then every exchange in both directions with the
  // next three lines, the answer 1.6 s after the first line and the next line 3 s after the answer.
  { name: 'reciprocal (probe p2 a): Good night / 晚安, then thanks, No problem / 没问题！, See you tomorrow / 明天见', lines: [...reciprocalPair(0, 'en'), asLine(['谢谢你帮我拿快递。', [' Thanks for picking up my package.']], 'zh'), asLine(['No problem.', ['没问题。']], 'en'), asLine(['没问题！', [' No problem!']], 'zh'), ...reciprocalPair(3, 'en')], spacingMs: [1600, 4400, 2200, 2600, 3200, 1800], lagMs: 1900, events: {}, touched: [] },
  { name: 'reciprocal (probe p2 b): 谢谢 / Thank you, Okay / 好的, then a question and its answer', lines: [...reciprocalPair(1, 'zh'), ...reciprocalPair(2, 'en'), asLine(['Is the rent due on Monday?', ['房租是周一交吗？']], 'en'), asLine(['房租是周一交。', [' The rent is due on Monday.']], 'zh')], spacingMs: [1500, 3500, 1300, 3700, 2200], lagMs: 1900, events: {}, touched: [] },
  ...reciprocal.flatMap((_, k) => (['en', 'zh'] as const).map((first): Spec => ({
    name: `reciprocal ${k} (${first} first) and the next three lines`,
    lines: [...reciprocalPair(k, first), ...after(first === 'en' ? 'zh' : 'en', k)],
    spacingMs: [1600, 3000, 4000, 4000], events: {}, touched: [],
  }))),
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

/** `--random-both <n> <seed>`: n random conversations in both languages (each line Chinese or English at even odds, 2.5-7 s
 * apart), with an event on each side at once: one on an English line and one on the nearest Chinese line, each a skip, a
 * stall of 6-20 s, a stall of 5-11 s at a rotation or a skip at a rotation; and, at random, echoing question-and-answer
 * pairs and read-backs of short lines (council round 6, Sol 1 and UX-1). */
function randomBothSpecs(count: number, seed: number): Spec[] {
  let state = seed >>> 0
  const next = () => {
    state ^= state << 13; state >>>= 0
    state ^= state >>> 17
    state ^= state << 5; state >>>= 0
    return state / 4294967296
  }
  const pick = <T,>(items: T[]) => items[Math.floor(next() * items.length)]
  return Array.from({ length: count }, (_, n) => {
    const lines: Line[] = []
    const readBacks: Record<number, string[]> = {}
    const size = 12 + Math.floor(next() * 8)
    while (lines.length < size) {
      const roll = next()
      if (roll < 0.15) lines.push(...echoPair(Math.floor(next() * echoes.length)))
      else if (roll < 0.25) {
        const [text, translation] = pick(short)
        if (next() < 0.5) readBacks[lines.length] = [` ${text}`]
        lines.push(asLine([text, translation], 'en'))
      } else lines.push(next() < 0.5 ? asLine(pick(chinese), 'zh') : asLine(pick(english), 'en'))
    }
    const spacingMs = lines.map(() => 2500 + Math.round(next() * 4500))
    const lane = (i: number) => lines[i].language
    const after = (i: number) => { for (let k = i + 1; k < lines.length; k++) if (lane(k) === lane(i)) return k; return i }
    const events: Record<number, Event> = {}
    const touched: number[] = []
    const event = (at: number) => {
      const kind = pick(['skip', 'stall', 'rotate-stall', 'rotate-skip'])
      touched.push(at, after(at))
      if (kind === 'skip') events[at] = { kind: 'skip' }
      if (kind === 'rotate-skip') events[at] = { kind: 'rotate', skip: true }
      if (kind === 'rotate-stall') events[at] = { kind: 'rotate', stallMs: 5000 + Math.round(next() * 6000) }
      if (kind === 'stall') {
        const atMs = 6000 + Math.round(next() * 14000)
        events[at] = { kind: 'stall', atMs }
        for (let k = at; k < lines.length && spacingMs.slice(at, k).reduce((a, b) => a + b, 0) < atMs; k++) if (lane(k) === lane(at)) touched.push(k)
      }
    }
    const first = 2 + Math.floor(next() * (lines.length - 8))
    event(first)
    let other = -1
    for (let d = 1; d < lines.length && other < 0; d++) {
      for (const k of [first + d, first - d]) if (other < 0 && k >= 1 && k < lines.length - 2 && lane(k) !== lane(first)) other = k
    }
    if (other >= 0) event(other)
    // A line read back is never the line an event is on (the event's session is the other one, but keep them apart).
    for (const k of Object.keys(events)) delete readBacks[Number(k)]
    return { name: `random both ${n}: ${Object.entries(events).map(([k, e]) => `${e.kind}${'atMs' in e ? ` ${e.atMs}` : ''}${'stallMs' in e && e.stallMs !== undefined ? ` ${e.stallMs}` : ''}${'skip' in e && e.skip ? ' skip' : ''} at line ${Number(k) + 1}`).join(', ')}`, lines, spacingMs, lagMs: 1600 + Math.round(next() * 1100), jitterMs: lines.map(() => Math.round((next() - 0.5) * 1000)), events, touched: [...new Set(touched)], readBacks }
  })
}

/** `--echoes`: every echo pair with the answer 1.3-3.5 s after the question, at three lags, with the answer's translation
 * as the model's pieces, as one piece and split after each unit; with and without the question said back by the session
 * in its own language (whole, or its opening and then the rest); then four ordinary lines. Every line must end with
 * exactly its own translation. */
function echoSpecs(): Spec[] {
  const specs: Spec[] = []
  const splits = (pieces: string[]): string[][] => {
    const whole = pieces.join('')
    const units = whole.match(/[\u4e00-\u9fff]|[^\u4e00-\u9fff\s]+\s*|\s+[^\u4e00-\u9fff\s]+\s*/g) ?? [whole]
    const cuts = Array.from({ length: units.length - 1 }, (_, k) => [units.slice(0, k + 1).join(''), units.slice(k + 1).join('')])
    return [pieces, [whole], ...cuts]
  }
  echoes.forEach((pair, k) => {
    const other = pair.asks === 'zh' ? 'en' : 'zh'
    const question = pair.question[0]
    const readBacks = [undefined, [` ${question}`.replace(/^ (?=[\u4e00-\u9fff])/, '')], (() => {
      const text = ` ${question}`.replace(/^ (?=[\u4e00-\u9fff])/, '')
      const cut = pair.asks === 'zh' ? 4 : text.split(' ', 5).join(' ').length
      return [text.slice(0, cut), text.slice(cut)]
    })()]
    for (const gap of [1300, 1800, 2500, 3500]) {
      for (const lagMs of [1600, 2400, 3000]) {
        splits(pair.answer[1]).forEach((answerPieces, s) => {
          readBacks.forEach((readBack, r) => {
            const lines = [asLine(english[k % english.length], 'en'), asLine(pair.question, pair.asks), asLine([pair.answer[0], answerPieces], other), ...alternating(4, k)]
            specs.push({ name: `echo ${k} gap ${gap} lag ${lagMs} split ${s} read-back ${r}`, lines, spacingMs: [4000, gap, 4000, 4000, 4000, 4000], lagMs, events: {}, touched: [], readBacks: readBack ? { 1: readBack } : undefined })
          })
        })
      }
    }
  })
  return specs
}

/** `--reciprocal`: every reciprocal exchange in both directions, the answer 1.3-3.5 s after the first line, the next line
 * 1.5, 3 or 6 s after the answer, at lags of 1.6-4 s, the answer's translation as one piece and split after each unit, with
 * and without the first line said back by its own session before the answer's translation (the same words twice); then
 * the next five lines. Every line must end with exactly its own translation. `--reciprocal <file> --longer`: the same
 * with answers that begin with the first line's words and go on (`longerAnswers`). */
function reciprocalSpecs(): Spec[] {
  const specs: Spec[] = []
  const longer = process.argv.includes('--longer')
  const pairs = longer ? longerAnswers : reciprocal.flatMap((_, k) => (['en', 'zh'] as const).map((first) => reciprocalPair(k, first)))
  pairs.forEach(([a, b], n) => {
    const k = Math.floor(n / 2)
    {
      const first = a.language
      const units = b.translation.join('').match(/[\u4e00-\u9fff]|[^\u4e00-\u9fff\s]+\s*|\s+[^\u4e00-\u9fff\s]+\s*/g) ?? []
      const splits = [b.translation, ...Array.from({ length: units.length - 1 }, (_, c) => [units.slice(0, c + 1).join(''), units.slice(c + 1).join('')])]
      const readBack = [first === 'en' ? ` ${a.text}` : a.text]
      for (const gap of [1300, 1800, 2500, 3500]) {
        for (const nextGap of [1500, 3000, 6000]) {
          for (const lagMs of [1600, 2400, 3000, 4000]) {
            splits.forEach((pieces, s) => {
              for (const said of [false, true]) {
                specs.push({
                  name: `reciprocal ${k} ${first} first gap ${gap} next ${nextGap} lag ${lagMs} split ${s}${said ? ' said back' : ''}`,
                  lines: [a, { ...b, translation: pieces }, ...after(b.language, k, 5)],
                  spacingMs: [gap, nextGap, 4000, 4000, 4000, 4000], lagMs, events: {}, touched: [], readBacks: said ? { 0: readBack } : undefined,
                })
              }
            })
          }
        }
      }
    }
  })
  return specs
}

const reciprocalAt = process.argv.indexOf('--reciprocal')
const echoesAt = process.argv.indexOf('--echoes')
const randomAt = process.argv.indexOf('--random')
const bothAt = process.argv.indexOf('--random-both')
const random = randomAt > 0 || bothAt > 0 || echoesAt > 0 || reciprocalAt > 0
const fixture = (reciprocalAt > 0 ? reciprocalSpecs() : echoesAt > 0 ? echoSpecs() : bothAt > 0 ? randomBothSpecs(Number(process.argv[bothAt + 1]), Number(process.argv[bothAt + 2])) : randomAt > 0 ? randomSpecs(Number(process.argv[randomAt + 1]), Number(process.argv[randomAt + 2])) : specs).map(build)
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
const path = reciprocalAt > 0 ? process.argv[reciprocalAt + 1] : echoesAt > 0 ? process.argv[echoesAt + 1] : random ? process.argv[(bothAt > 0 ? bothAt : randomAt) + 3] : join(import.meta.dir, 'fixtures', 'conversations.tsv')
writeFileSync(path, `${rows.join('\n')}\n`)
console.log(`${fixture.length} conversations, ${fixture.reduce((n, c) => n + c.lines.length, 0)} lines -> ${path}`)
