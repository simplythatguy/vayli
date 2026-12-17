import { describe, expect, test } from 'bun:test'
import type { LearningCore, WordView } from '../../../core'
import { wordSheetModel } from '../../live/wordSheetModel'
import { createConversationMarks, type MarksCore } from '../calmMarks'
import { toTurn } from '../transcript'
import { at, createHistoryFixture } from './helpers'

const day = '2026-12-07'

/** The marks the screen draws, compared with a fresh read of the core. */
const marksOf = (w: WordView) => ({ text: w.text, start: w.start, state: w.state, spotlight: w.spotlight, dots: w.dots })

/** Counts the core calls History makes. */
function counted(core: LearningCore) {
  const calls = { viewConversation: 0, wordInLine: 0, turnGloss: 0 }
  const wrapped: MarksCore = {
    viewConversation: (lines) => (calls.viewConversation++, core.viewConversation(lines)),
    wordInLine: (ref, start) => (calls.wordInLine++, core.wordInLine(ref, start)),
    turnGloss: (id) => (calls.turnGloss++, core.turnGloss(id)),
  }
  return { calls, core: wrapped }
}

describe('History marks come from the core', () => {
  // Round 9 A2: each of these drew the dictionary's first sense in History ("inn", "to want", "a bit",
  // "to substitute shoddy goods") while the core knew the meaning in the sentence.
  const LINES: [string, string, string, string][] = [
    ['我去店里买点东西。', "I'm going to the shop to buy some things.", '店', 'inn'],
    ['这家店的菜很好吃。', "This restaurant's food is delicious.", '店', 'inn'],
    ['我明天要去上班。', "I'm going to work tomorrow.", '要', 'to want'],
    ['明天要下雨。', "It's going to rain tomorrow.", '要', 'to want'],
    ['他点了点头。', 'He nodded.', '点', 'a bit'],
    ['充好了吗？', 'Is it charged?', '充好', 'to substitute shoddy goods'],
    ['手机充好电了。', 'The phone is charged.', '充好', 'to substitute shoddy goods'],
  ]

  test('each word means what the word sheet says it means in that sentence; the gloss is the core’s', () => {
    const f = createHistoryFixture()
    LINES.forEach(([zh, en], i) => f.log(String(i), at(0, 21, 40 + i), 'S1', zh, en))
    const lines = f.core.log.byDay(day)
    const marks = createConversationMarks(f.core, lines)
    lines.forEach((u, i) => {
      const turn = toTurn(u, marks.line(u.id)!, {}, 'beginner')
      for (const word of turn.words) {
        const start = Number(word.id.split(':')[1])
        const inLine = f.core.wordInLine({ id: u.id, text: u.text }, start)!.meaning
        expect(word.meaning ?? '').toBe(inLine)
        expect(wordSheetModel(f.core, { text: word.text, word, source: { line: turn, speaker: 'S1' } }).meaning).toBe(inLine)
      }
      const [, , target, contextFree] = LINES[i]!
      expect(turn.words.find((w) => w.text === target)?.meaning).not.toBe(contextFree)
      // The spotlight is the one the core logged with the line, and its gloss the core's.
      const logged = u.spotlight ?? null
      const spot = turn.words.find((w) => w.spotlight === true)
      expect(spot === undefined ? null : spot.id).toBe(logged === null ? null : `${u.id}:${logged.start}`)
      const gloss = f.core.turnGloss(u.id)
      expect(turn.gloss?.meaning ?? null).toBe(gloss === null || gloss.meaning === '' ? null : gloss.meaning)
    })
  })

  test('the owner’s lines never carry a spotlight, and words read the owner’s English', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 21, 40), 'owner', '我去店里买点东西。', "I'm going to the shop to buy some things.")
    const u = f.core.log.byDay(day)[0]!
    const turn = toTurn(u, createConversationMarks(f.core, [u]).line('1')!, {}, 'beginner')
    expect(turn.source).toBe('owner')
    expect(turn.gloss).toBeUndefined()
    expect(turn.words.some((w) => w.spotlight === true)).toBeFalse()
    expect(turn.words.find((w) => w.text === '店')?.meaning).toBe(f.core.wordInLine({ id: '1', text: u.translation }, 2)!.meaning)
  })

  test('names: a roommate’s first turn, then every change once two have spoken; never the owner', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 21, 40), 'S1', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    f.log('2', at(0, 21, 41), 'owner', '对，我在家。', 'Yes, I am.')
    f.log('3', at(0, 21, 42), 'S1', '晚上在家吗？', 'Home tonight?')
    f.log('4', at(0, 21, 43), 'S2', '冰箱里的牛奶是谁的？', 'Whose milk is in the fridge?')
    f.log('5', at(0, 21, 44), 'S1', '我的。', 'Mine.')
    const marks = createConversationMarks(f.core, f.core.log.byDay(day))
    expect([1, 2, 3, 4, 5].map((n) => marks.line(String(n))!.showName)).toEqual([true, false, false, true, true])
  })

  test('a practising word is dotted on its first appearance only', () => {
    const f = createHistoryFixture()
    f.core.practise('牛奶')
    f.log('1', at(0, 9, 0), 'S1', '牛奶呢？', 'The milk?')
    f.log('2', at(0, 9, 1), 'S1', '牛奶在冰箱里。', 'The milk is in the fridge.')
    const marks = createConversationMarks(f.core, f.core.log.byDay(day))
    expect(marks.line('1')!.words.filter((w) => w.dots).map((w) => w.text)).toEqual(['牛奶'])
    expect(marks.line('2')!.words.some((w) => w.dots)).toBeFalse()
  })
})

// Round 9 P1: a word-state change rebuilt every row and re-split every line (300 rows: 300 `core.view` calls).
describe('a word-state change redraws only the rows it changes', () => {
  const POOL: [string, string, string][] = [
    ['S1', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?'],
    ['owner', '在家，谢谢。', "Yes, I'll be home. Thanks."],
    ['S2', '冰箱里的牛奶是谁的？', 'Whose milk is in the fridge?'],
    ['S1', '我去店里买点东西。', "I'm going to the shop to buy some things."],
    ['S2', '明天要下雨，记得带伞。', "It's going to rain tomorrow, remember an umbrella."],
    ['owner', '好的，我知道了。', 'OK, got it.'],
    ['S1', '快递到了，在门口。', 'The delivery is here, at the door.'],
    ['S2', '你要不先洗澡？', 'How about you shower first?'],
    ['S1', '这家店的菜很好吃。', "This restaurant's food is delicious."],
    ['S2', '垃圾我已经倒了。', 'I already took out the trash.'],
  ]
  const conversation = (rows: number) => {
    const f = createHistoryFixture()
    const base = at(0, 12, 0)
    for (let i = 0; i < rows; i++) {
      const [speaker, zh, en] = POOL[i % POOL.length]!
      f.log(`r${i}`, base + i * 2000, speaker, zh, en)
    }
    return { f, lines: f.core.log.byDay(day) }
  }
  /** The rows whose marks a fresh read of the core draws differently from `marks`. */
  const stale = (core: LearningCore, lines: ReturnType<typeof conversation>['lines'], marks: ReturnType<typeof createConversationMarks>) => {
    const fresh = core.viewConversation(lines)
    return lines.filter((u, i) => JSON.stringify(fresh[i]!.words.map(marksOf)) !== JSON.stringify(marks.line(u.id)!.words.map(marksOf))).map((u) => u.id)
  }

  test('300 rows: an unrelated change touches nothing; a related one only the rows showing the word, with no core calls', () => {
    const { f, lines } = conversation(300)
    const { calls, core } = counted(f.core)
    const marks = createConversationMarks(core, lines)
    // The List binds about a screenful; those rows read their meanings and gloss once.
    const bound = new Set(lines.slice(0, 8).map((u) => u.id))
    for (const id of bound) marks.line(id)
    const opened = { ...calls }
    const report: string[] = [`open: viewConversation ${opened.viewConversation}, wordInLine ${opened.wordInLine}, turnGloss ${opened.turnGloss} (8 rows bound)`]
    for (const [name, word, expected] of [
      ['unrelated', '飞机', 0],
      ['related', '牛奶', 30],
      ['related, many rows', '你', 60],
    ] as const) {
      const before = { ...calls }
      let changed: string[] = []
      const stop = f.core.onWordStateChange((changes) => {
        changed = marks.apply(changes)
      })
      f.core.practise(word)
      stop()
      // A changed row that is bound draws again, from its cached meanings; the others draw when they are bound.
      for (const id of changed) if (bound.has(id)) marks.line(id)
      const used = calls.viewConversation - before.viewConversation + calls.wordInLine - before.wordInLine + calls.turnGloss - before.turnGloss
      report.push(`${name} (${word}): rows rebuilt ${changed.length}, core calls ${used}`)
      expect(changed.length).toBe(expected)
      expect(changed).toEqual(lines.filter((u) => marks.line(u.id)!.words.some((w) => w.text === word)).map((u) => u.id))
      expect(used).toBe(0)
      expect(stale(f.core, lines, marks)).toEqual([])
    }
    console.log(report.join('\n'))
  })

  test('marks stay equal to a fresh read through every kind of change', () => {
    const { f, lines } = conversation(40)
    const marks = createConversationMarks(f.core, lines)
    const stop = f.core.onWordStateChange((changes) => void marks.apply(changes))
    const steps: [string, () => void][] = [
      ['practise 牛奶', () => f.core.practise('牛奶')],
      ['practise 冰箱', () => f.core.practise('冰箱')],
      ['known 牛奶', () => f.core.markKnown('牛奶')],
      ['stop 冰箱', () => f.core.stopPractising('冰箱')],
      ['practise 下雨', () => f.core.practise('下雨')],
      ['practise 店', () => f.core.practise('店')],
    ]
    for (const [name, step] of steps) {
      step()
      expect([name, stale(f.core, lines, marks)]).toEqual([name, []])
    }
    stop()
  })
})
