// How often a Chinese line on Live ends with one character alone on its last row (round 7, UI-3). The line's last two
// characters and its closing mark are kept together on a wrap (`lineJoins`, src/ui/transcript/layout.ts), but only when
// the first of the two is not on screen yet when the mark arrives; otherwise keeping it would move it. This runs Live's
// real pipeline (scripted engine events → LiveFeed → the stager) on a fake clock, decides every end pair the way
// TranscriptLine does, and lays each line out on the 350 pt column to see whether a pair left alone really wraps alone.
//
//   bun tools/reveal-check/line-end.ts [paragraph|back|owner-paragraph]
//
// `owner-paragraph`: the paragraph's sentences said by the owner (two at a time, in English), so its Chinese is the
// lead line that grows word by word; the other two are the recorded fixtures (the paragraph is Lin's: its Chinese is
// the said line, drawn complete once its chunk has closed).
import { LiveFeed } from '../../src/app/liveFeed'
import { StagedFeed, type StageClock } from '../../src/app/stage'
import { BACK, createFixtureCore, streamParagraph, streamTurns, type Line, type StreamClock } from '../../src/screens/live/fixtures'
import { chunkLine, transcript } from '../../src/theme/tokens'
import { charCells, endPair, glyphWidth, type PairCell } from '../../src/ui/transcript/layout'
import type { LineWord, TranscriptLineData } from '../../src/ui/transcript/types'

const which = Bun.argv[2] ?? 'paragraph'
const COLUMN = 350
const SHOWN_SLACK_MS = 34

const OWNER_PARAGRAPH: readonly Line[] = [
  { side: 'owner', zh: '跟你说，今天下午洗衣机又坏了。我洗到一半它就停了，衣服和水全在里面。', en: 'Listen, the washing machine broke again this afternoon. It stopped halfway through my wash, with the clothes and water still inside.' },
  { side: 'owner', zh: '我给房东打了三次电话，他一直没接。后来王先生发微信说明天上午十点找人来修。', en: 'I called the landlord three times, and he never picked up. Then Mr. Wang texted that someone will come at ten tomorrow morning to fix it.' },
  { side: 'owner', zh: '可是我明天上午要去公司开会，没办法在家等。你明天在家吗？', en: 'But I have a meeting at the office tomorrow morning, so I can’t wait at home. Will you be home tomorrow?' },
  { side: 'owner', zh: '如果你在的话，能不能帮我开一下门，让他进去看看？修好了你给我发个消息就行，我中午回来再洗。', en: 'If you are, could you open the door for me and let him in to take a look? Once it’s fixed, just send me a message, and I’ll come back at noon and wash again.' },
  { side: 'owner', zh: '对了，上次修的时候他收了我们两百块，这次应该不用钱，因为才过了一个月。要是他还要收钱，你就说等我回来跟他说。', en: 'Oh, last time he fixed it he charged us two hundred, but this time it should be free, it’s only been a month. If he still wants money, tell him to wait and I’ll talk to him.' },
]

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
const activity = { value: { silent: false, conversation: true }, get() { return this.value }, set(v: { silent: boolean; conversation: boolean }) { this.value = v } }
const staged = new StagedFeed({ getLines: () => feed.getLines(), subscribe: (fn) => feed.subscribe(() => fn()) }, { clock, stepMs: transcript.step.glideMs })

type Role = 'lead' | 'secondary'
interface Decision {
  readonly line: string
  readonly role: Role
  readonly kept: boolean
  /** Characters on screen when the mark arrived (the first of the pair among them when not kept). */
  readonly at: number
}
/** Each pair's decision, made the first time it is the end of its line (as `lineJoins` does). */
const decisions = new Map<string, Decision>()
/** Each line's words as last drawn, and its size: to lay it out at the end. */
const last = new Map<string, { words: readonly LineWord[]; size: number; role: Role }>()
/** A line that is not flowing: the character keys drawn in an earlier frame. */
const drawn = new Map<string, Set<string>>()

function observe(lines: readonly TranscriptLineData[]): void {
  for (const line of lines) {
    for (const chunk of line.chunks ?? []) {
      if (chunk.words.length === 0) continue
      const lead = chunk.lead ?? (line.source === 'owner' ? 'zh' : 'en')
      const role: Role = lead === 'zh' ? 'lead' : 'secondary'
      const stage = chunk.stage
      // Drawn at all: a lead line from its first word's time on, a said line once its chunk's said line is staged.
      const reveal = stage === undefined ? undefined : role === 'lead' ? stage.lead : undefined
      if (stage !== undefined && role === 'lead' && stage.lead.length === 0) continue
      if (stage !== undefined && role === 'secondary' && stage.said === undefined) continue
      const key = `${chunk.id}:${role}`
      const keys = drawn.get(key) ?? new Set<string>()
      const shown = (cell: PairCell): boolean => {
        if (reveal === undefined) return keys.has(cell.key)
        const at = reveal[cell.wordIndex]
        return at !== undefined && at <= t + SHOWN_SLACK_MS
      }
      const end = endPair(chunk.words)
      if (end !== undefined && !decisions.has(end.key)) decisions.set(end.key, { line: key, role, kept: !shown(end.first), at: t })
      for (const word of chunk.words) charCells(word).forEach((cell, i) => keys.add(`${word.id}:${i}:${cell.glyph}`))
      drawn.set(key, keys)
      last.set(key, { words: chunk.words, size: chunkLine[role].zh.size, role })
    }
  }
}
staged.subscribe(() => observe(staged.getLines()))

if (which === 'back') streamTurns(feed, BACK, activity, clock)
else if (which === 'owner-paragraph') streamTurns(feed, OWNER_PARAGRAPH, activity, clock)
else streamParagraph(feed, activity, false, clock)
run(120_000)

/** Rows of a line laid out box by box on the column, with the kept pairs joined: the number of boxes on its last row. */
function lastRow(words: readonly LineWord[], size: number, keep: (pairKey: string) => boolean): { rows: number; lastRowBoxes: number } {
  const boxes: { width: number; key: string }[] = []
  for (const word of words) charCells(word).forEach((cell, i) => boxes.push({ width: glyphWidth(cell.glyph, size), key: `${word.id}:${i}:${cell.glyph}` }))
  let x = 0
  let rows = 1
  let onRow = 0
  for (let i = 0; i < boxes.length; i++) {
    // A kept pair moves as one: the first box reserves the second's width.
    const joined = i + 1 < boxes.length && keep(`${boxes[i]!.key}|${boxes[i + 1]!.key}`)
    const need = boxes[i]!.width + (joined ? boxes[i + 1]!.width : 0)
    if (x > 0 && x + need > COLUMN + 0.5) {
      rows++
      x = 0
      onRow = 0
    }
    x += boxes[i]!.width
    onRow++
  }
  return { rows, lastRowBoxes: onRow }
}

let ends = 0
let kept = 0
let notKept = 0
let alone = 0
let aloneIfNotKept = 0
const examples: string[] = []
for (const [key, decision] of decisions) {
  const line = last.get(decision.line)
  if (line === undefined) continue
  // Only the decision for the line's final end counts (a pair that ended the line once and was then followed is not).
  const end = endPair(line.words)
  if (end === undefined || end.key !== key) continue
  ends++
  const keepAll = (pair: string) => decisions.get(pair)?.kept === true
  const actual = lastRow(line.words, line.size, keepAll)
  const without = lastRow(line.words, line.size, (pair) => pair !== key && keepAll(pair))
  if (without.rows > 1 && without.lastRowBoxes === 1) aloneIfNotKept++
  if (decision.kept) kept++
  else {
    notKept++
    if (actual.rows > 1 && actual.lastRowBoxes === 1) {
      alone++
      examples.push(`${decision.role} ${line.words.map((w) => w.text + (w.trailing ?? '')).join('')}`)
    }
  }
}
console.log(`${which}: ${ends} Chinese lines ending on a closing mark; pair kept ${kept}, left (its first character already on screen) ${notKept}`)
console.log(`  lines that would end on one character alone if nothing were kept: ${aloneIfNotKept}; that do end on one alone: ${alone}${examples.length > 0 ? ` (${examples.join(' / ')})` : ''}`)
