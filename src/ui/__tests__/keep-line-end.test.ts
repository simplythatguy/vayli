// A wrapped Chinese line never ends with one character alone on its last row (round 6: 门， 月。 百块，), and keeping
// the end together never moves a character that is already on screen.
//
// `wrap` is flexbox's row wrap as the layout engine runs it on the line's boxes (a box goes on the current row if its
// outer width, margins included, still fits; the first box of a row always does), so the tests read rows the way the
// line draws them.

import { beforeEach, describe, expect, test } from 'bun:test'
import { charCells, glyphWidth, lineJoins, resetKeepDecisions, type CellJoin, type PairCell } from '../transcript/layout'
import type { LineWord } from '../transcript/types'

const SIZE = 20

function line(text: string, id = 'l'): LineWord[] {
  // One word per character, the punctuation riding on the character before it (as the app's words do).
  const words: LineWord[] = []
  for (const ch of text) {
    if (/[\u3000-\u303f\uff00-\uffef\u2018-\u201f\u2026]/u.test(ch) && words.length > 0) {
      const last = words[words.length - 1]!
      words[words.length - 1] = { ...last, trailing: (last.trailing ?? '') + ch }
      continue
    }
    words.push({ id: `${id}:${words.length}`, text: ch, state: null, isPartial: false } as LineWord)
  }
  return words
}

function rows(words: readonly LineWord[], width: number, joins: ReadonlyMap<number, readonly CellJoin[]>, hangLast = true): string[] {
  const out: string[][] = [[]]
  let used = 0
  words.forEach((word, wi) => {
    charCells(word).forEach((cell, ci) => {
      const hang = hangLast && wi === words.length - 1 && cell.last
      const box = glyphWidth(hang ? cell.glyph : cell.text, SIZE)
      const join = joins.get(wi)?.find((j) => j.index === ci)
      const outer = box + (join?.right ?? 0) - (join?.left ?? 0)
      if (used > 0 && used + outer > width + 0.001) {
        out.push([])
        used = 0
      }
      out[out.length - 1]!.push(cell.text)
      used += outer
    })
  })
  return out.map((r) => r.join(''))
}

const nothingShown = () => false
const allShown = () => true

beforeEach(resetKeepDecisions)

describe('the end of a wrapped line stays together', () => {
  test('门，: the last two characters move down together', () => {
    const words = line('如果你在的话，能不能帮我开一下门，')
    const width = 15 * SIZE
    expect(rows(words, width, new Map()).at(-1)).toBe('门，')
    const kept = rows(words, width, lineJoins(words, SIZE, nothingShown))
    expect(kept.at(-1)).toBe('下门，')
    expect(kept[0]).toBe('如果你在的话，能不能帮我开一')
  })

  const ends: [string, number][] = [
    ['下个月。', 3],
    ['一共三百块，', 5],
    ['你明天在家吗？', 6],
    ['好的……', 2],
    ['他说：“好。”', 3],
  ]
  for (const [text, chars] of ends) test(`${text} at a width one character short`, () => {
    const words = line(`我们${text}`)
    const width = (chars + 1) * SIZE
    const kept = rows(words, width, lineJoins(words, SIZE, nothingShown))
    expect(rows(words, width, new Map()).length).toBeGreaterThan(1)
    const last = kept.at(-1)!
    expect([...last.replace(/[\u3000-\u303f\uff00-\uffef\u2018-\u201f\u2026]/gu, '')].length).toBeGreaterThanOrEqual(2)
  })

  test('a line that fits is laid out exactly as before', () => {
    for (const text of ['你好。', '我吃了。', '如果你在的话，', '明天见！']) {
      const words = line(text)
      expect(rows(words, 20 * SIZE, lineJoins(words, SIZE, nothingShown))).toEqual(rows(words, 20 * SIZE, new Map()))
    }
  })

  test('every width: the last row never holds one character alone, and earlier rows only lose their last character', () => {
    const text = '如果你在的话，能不能帮我开一下门，'
    for (let chars = 3; chars <= 18; chars++) {
      resetKeepDecisions()
      const words = line(text)
      const before = rows(words, chars * SIZE, new Map())
      const after = rows(words, chars * SIZE, lineJoins(words, SIZE, nothingShown))
      const han = (s: string) => [...s.replace(/[\u3000-\u303f\uff00-\uffef\u2018-\u201f\u2026]/gu, '')].length
      if (after.length > 1) expect(han(after.at(-1)!)).toBeGreaterThanOrEqual(2)
      // Only the row before the end changes, by giving up its last character.
      for (let r = 0; r < before.length - 2; r++) expect(after[r]).toBe(before[r]!)
    }
  })
})

describe('nothing shown moves', () => {
  test('the first character is already on screen: not kept, and the decision is final', () => {
    const words = line('如果你在的话，能不能帮我开一下门，')
    const first: PairCell[] = []
    expect(lineJoins(words, SIZE, (cell) => (first.push(cell), true)).size).toBe(0)
    expect(first[0]!.key).toBe('l:13:0:下')
    // A later render where it would not count as shown (a re-created row) decides the same.
    expect(lineJoins(words, SIZE, nothingShown).size).toBe(0)
  })

  test('kept once, kept for good: a re-render that sees it shown keeps the join', () => {
    const words = line('我们下个月。')
    expect(lineJoins(words, SIZE, nothingShown).size).toBe(2)
    expect(lineJoins(words, SIZE, allShown).size).toBe(2)
  })

  test('the line grows after a kept end: the kept pair keeps its join where it now sits, rows before it do not change', () => {
    const start = line('如果你在的话，')
    const width = 7 * SIZE
    const joinsStart = lineJoins(start, SIZE, nothingShown)
    const rowsStart = rows(start, width, joinsStart)
    const grown = line('如果你在的话，能不能帮我开一下门，')
    const joinsGrown = lineJoins(grown, SIZE, allShown)
    const rowsGrown = rows(grown, width, joinsGrown)
    // What was on screen before the line grew is where it was.
    for (let r = 0; r < rowsStart.length; r++) expect(rowsGrown[r]!.startsWith(rowsStart[r]!.replace(/，$/u, ''))).toBe(true)
    // The old end keeps its join; the new end was already on screen when its mark arrived (allShown): not kept.
    expect([...joinsGrown.keys()]).toEqual([4, 5])
  })

  test('a revised character is a new pair: the old decision does not carry over to different text', () => {
    const a = line('我们下个月。')
    lineJoins(a, SIZE, allShown)
    const b = line('我们下个周。')
    expect(lineJoins(b, SIZE, nothingShown).size).toBe(2)
  })
})

describe('where the rule does not apply', () => {
  test('no closing mark yet: the line can still grow in its clause', () => {
    expect(lineJoins(line('如果你在的话'), SIZE, nothingShown).size).toBe(0)
  })

  test('a partial word, or a Latin box at the end', () => {
    const partial = line('我们下个月。')
    const last = partial[partial.length - 1]!
    partial[partial.length - 1] = { ...last, isPartial: true }
    expect(lineJoins(partial, SIZE, nothingShown).size).toBe(0)
    const latin: LineWord[] = [...line('我去'), { id: 'l:9', text: 'Costco', trailing: '。', state: null, isPartial: false } as LineWord]
    expect(lineJoins(latin, SIZE, nothingShown).size).toBe(0)
  })

  test('a pair across two words keeps both boxes, each in its own word', () => {
    const words: LineWord[] = [
      { id: 'w:0', text: '开一下', state: null, isPartial: false } as LineWord,
      { id: 'w:3', text: '门', trailing: '，', state: null, isPartial: false } as LineWord,
    ]
    const joins = lineJoins(words, SIZE, nothingShown)
    expect(joins.get(0)).toEqual([{ index: 2, right: SIZE, left: 0 }])
    expect(joins.get(1)).toEqual([{ index: 0, right: 0, left: SIZE }])
  })
})
