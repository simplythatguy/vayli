import { describe, expect, test } from 'bun:test'
import { CHUNK_RULES, chunkFinal, loadDictionary, type Chunk, type LearningCore } from '../index'
import { Analyzer } from '../analyzer'
import { PUNCTUATED, UNPUNCTUATED, type ChunkCase } from './fixtures/chunk-paragraphs'
import { createTestCore, report } from './helpers'

const analyzer = new Analyzer(loadDictionary())
const pieces = (text: string) => chunkFinal(text, analyzer.split(text)).map((range) => text.slice(range.start, range.end))
const words = (text: string) => text.split(/\s+/).filter((word) => word.length > 0)

describe('chunk rule', () => {
  test('sentence ends close a chunk once it has a few characters', () => {
    expect(pieces('嗯。好的，我知道了。你呢？')).toEqual(['嗯。好的，我知道了。', '你呢？'])
    expect(pieces('你吃了吗？好。我们走吧。')).toEqual(['你吃了吗？', '好。我们走吧。'])
    expect(pieces('冰箱坏了；你别用。')).toEqual(['冰箱坏了；', '你别用。'])
  })

  test(`a comma closes a chunk past ${CHUNK_RULES.commaAfter} characters`, () => {
    expect(pieces('我做了红烧肉，做多了，你要不要吃一点？')).toEqual(['我做了红烧肉，做多了，', '你要不要吃一点？'])
    expect(pieces('星期六早上我要打扫厨房和客厅，因为地板真的有点脏了。')).toEqual(['星期六早上我要打扫厨房和客厅，', '因为地板真的有点脏了。'])
  })

  test(`with no punctuation, a chunk closes at a word boundary past ${CHUNK_RULES.maxChars} characters`, () => {
    const text = '星期六早上我要打扫厨房和客厅因为地板真的有点脏了所以你能不能帮我一下'
    const out = pieces(text)
    expect(out.join('')).toBe(text)
    for (const piece of out.slice(0, -1)) expect(piece.length).toBeLessThanOrEqual(CHUNK_RULES.maxChars + 1)
    // Never inside a word.
    const boundaries = new Set(analyzer.split(text).map((token) => token.end))
    let at = 0
    for (const piece of out) expect(boundaries.has((at += piece.length))).toBe(true)
  })

  test('a pause closes the open chunk', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    line.update('我下班以后去超市')
    expect(line.getSnapshot().chunks.map((chunk) => chunk.closed)).toEqual([false])
    line.pause()
    line.update('我下班以后去超市买菜')
    expect(line.getSnapshot().chunks.map((chunk) => [chunk.closed, line.getSnapshot().text.slice(chunk.start, chunk.end)])).toEqual([
      [true, '我下班以后去超市'],
      [false, '买菜'],
    ])
  })
})

interface StreamResult {
  readonly chunks: readonly Chunk[]
  readonly violations: string[]
}

/**
 * Streams a turn the way the engine does: Chinese in batches of 3 characters,
 * the English lagging (or, for the owner, leading) in word batches.
 */
function stream(core: LearningCore, zh: string, en: string, englishFirst: boolean, id: string): StreamResult {
  const line = core.createLiveLine(id)
  const enWords = words(en)
  const steps = Math.ceil(zh.length / 3) + 3
  const closedRanges = new Map<number, string>()
  const shown = new Map<number, string>()
  const violations: string[] = []
  const check = () => {
    for (const chunk of line.getSnapshot().chunks) {
      if (!chunk.closed) continue
      const range = `${chunk.start}-${chunk.end}`
      const before = closedRanges.get(chunk.index)
      if (before !== undefined && before !== range) violations.push(`chunk ${chunk.index} re-broke ${before} → ${range}`)
      closedRanges.set(chunk.index, range)
      const text = `${chunk.english} ${chunk.englishPartial}`.trim()
      const was = shown.get(chunk.index) ?? ''
      if (!text.startsWith(was)) violations.push(`English under closed chunk ${chunk.index} moved: "${was}" → "${text}"`)
      shown.set(chunk.index, text)
    }
  }
  for (let k = 1; k <= steps; k++) {
    const zhEnd = Math.min(zh.length, 3 * k)
    const progress = englishFirst ? (k + 1.5) / (steps - 3) : (k - 1.5) / (steps - 3)
    const enCount = Math.max(0, Math.min(enWords.length, Math.round(enWords.length * progress)))
    line.update(zh.slice(0, zhEnd))
    check()
    line.updateEnglish(enWords.slice(0, enCount).join(' '))
    check()
  }
  line.update(zh, { final: true })
  check()
  line.updateEnglish(en, { final: true })
  check()
  return { chunks: line.getSnapshot().chunks, violations }
}

/** Every chunk group's English holds the English of the pieces inside it and none of the pieces outside it. */
function judge(testCase: ChunkCase, chunks: readonly Chunk[]): { groups: number; right: number } {
  const zh = testCase.pieces.map(([z]) => z).join('')
  const pieceSpans: { start: number; end: number; first: number; last: number }[] = []
  let at = 0
  let word = 0
  for (const [z, e] of testCase.pieces) {
    const count = words(e).length
    pieceSpans.push({ start: at, end: at + z.length, first: word, last: word + count })
    at += z.length
    word += count
  }
  const groups: { start: number; end: number; english: string }[] = []
  for (const chunk of chunks) {
    const english = `${chunk.english} ${chunk.englishPartial}`.trim()
    if (chunk.joined && groups.length > 0) {
      const last = groups[groups.length - 1]!
      groups[groups.length - 1] = { ...last, end: chunk.end, english: `${last.english} ${english}`.trim() }
    } else groups.push({ start: chunk.start, end: chunk.end, english })
  }
  let first = 0
  let right = 0
  for (const group of groups) {
    const span = { first, last: first + words(group.english).length }
    first = span.last
    let ok = true
    for (const piece of pieceSpans) {
      if (piece.last === piece.first) continue
      const inside = piece.start >= group.start && piece.end <= group.end
      const outside = piece.end <= group.start || piece.start >= group.end
      if (inside && !(piece.first >= span.first && piece.last <= span.last)) ok = false
      if (outside && piece.first < span.last && piece.last > span.first) ok = false
    }
    if (ok) right++
  }
  expect(zh.length).toBe(chunks[chunks.length - 1]!.end)
  return { groups: groups.length, right }
}

describe('English under chunks', () => {
  test('streams without re-breaking or moving English, and aligns on the hand-checked set', () => {
    const { core } = createTestCore()
    const lines: string[] = []
    for (const [label, set] of [
      ['punctuated', PUNCTUATED],
      ['unpunctuated', UNPUNCTUATED],
    ] as const) {
      for (const englishFirst of [false, true]) {
        let groups = 0
        let right = 0
        let cases = 0
        let casesRight = 0
        let violations = 0
        for (const testCase of set) {
          const zh = testCase.pieces.map(([z]) => z).join('')
          const en = testCase.pieces.map(([, e]) => e).filter((e) => e.length > 0).join(' ')
          const result = stream(core, zh, en, englishFirst, `${testCase.name}-${englishFirst}`)
          violations += result.violations.length
          if (result.violations.length > 0) report(`  ${testCase.name}: ${result.violations.join('; ')}`)
          // Every English word is placed exactly once, in order.
          expect(result.chunks.map((chunk) => `${chunk.english} ${chunk.englishPartial}`.trim()).filter((e) => e.length > 0).join(' ')).toBe(words(en).join(' '))
          const verdict = judge(testCase, result.chunks)
          groups += verdict.groups
          right += verdict.right
          cases++
          if (verdict.right === verdict.groups) casesRight++
        }
        lines.push(`${label}, English ${englishFirst ? 'leading (owner)' : 'lagging (roommate)'}: ${right}/${groups} chunk groups right, ${casesRight}/${cases} turns fully right, ${violations} moves`)
        expect(violations).toBe(0)
      }
    }
    report(`English alignment:\n  ${lines.join('\n  ')}`)
  })
})
