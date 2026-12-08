import { describe, expect, test } from 'bun:test'
import { CHUNK_RULES, chunkFinal, loadDictionary, type Chunk, type LearningCore } from '../index'
import { Analyzer } from '../analyzer'
import { PUNCTUATED, UNPUNCTUATED, type ChunkCase } from './fixtures/chunk-paragraphs'
import { createTestCore, report } from './helpers'
import { judgeChunks } from './chunk-judge'
import { DESIGN, judge as judgeClauses, SETS, stream as streamTimed, variations, type Timing } from '../../../tools/reveal-check/alignment'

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

function judge(testCase: ChunkCase, chunks: readonly Chunk[]): { groups: number; right: number } {
  return judgeChunks(testCase, chunks.map((chunk) => ({ ...chunk, english: `${chunk.english} ${chunk.englishPartial}`.trim() })))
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

describe('a translation breaks only where its own clauses end', () => {
  const lin = SETS.paragraph![0]!
  const run = (core: LearningCore, timing: Timing, id: string, base: number) => judgeClauses(lin, streamTimed(core, lin, timing, id, base)).chunks.map((c) => (c.joined ? '' : c.translation))

  test("the paragraph's two recorded runs (frames 31–39 s of after6-voices-para light and dark) split the same, by clause", () => {
    const { core } = createTestCore()
    // The old rule, on the fixture's timing model with 60 ms of jitter, gave exactly the two recordings: light (seed 6)
    // "…let him in to take" / "a look? Once it's fixed," / "just send me a message, and"; dark (seed 1) "…let him in
    // to" / "take a look?" / "Once it's fixed, just send me a message,".
    const expected = ['If you are, could you open the door for me and let him in to take a look?', '', 'Once it’s fixed, just send me a message,', 'and I’ll come back at noon and wash again.']
    for (const [name, seed] of [['light', 6], ['dark', 1]] as const) {
      expect(run(core, { ...DESIGN, label: name, seed, jitter: 0.06 }, `recorded-${name}`, seed * 600_000).slice(9, 13)).toEqual(expected)
    }
  })

  test('every hand-checked set, on the design timing and 20 variations of it: each chunk starts and ends on a clause, nothing shown moves', () => {
    const { core } = createTestCore()
    const lines: string[] = []
    let serial = 0
    for (const [name, cases] of Object.entries(SETS)) {
      let chunks = 0
      let misaligned = 0
      let groups = 0
      let right = 0
      let moved = 0
      for (const timing of [DESIGN, ...variations(20, 1)]) {
        for (const testCase of cases) {
          const result = streamTimed(core, testCase, timing, `clauses-${serial}`, serial++ * 600_000)
          const verdict = judgeClauses(testCase, result)
          moved += result.moves.length
          chunks += verdict.chunks.length
          misaligned += verdict.chunks.filter((c) => !c.start || !c.end).length
          groups += verdict.groups
          right += verdict.groupsRight ?? 0
        }
      }
      lines.push(`${name}: ${right}/${groups} groups with exactly their pieces, ${misaligned}/${chunks} chunks off a clause, ${moved} moved`)
      expect(right).toBe(groups)
      expect(misaligned).toBe(0)
      expect(moved).toBe(0)
    }
    report(`Translation breaks (21 timings each):\n  ${lines.join('\n  ')}`)
  })

  test('one long turn (the 12 paragraphs back to back), both directions, 21 timings: every chunk after any hard place keeps its pair', () => {
    const { core } = createTestCore()
    let serial = 0
    for (const set of ['punctuated', 'owner'] as const) {
      const long = { name: `all ${set}`, said: SETS[set]![0]!.said, pieces: SETS[set]!.flatMap((c) => c.pieces), known: true }
      for (const timing of [DESIGN, ...variations(20, 1)]) {
        const result = streamTimed(core, long, timing, `long-${serial}`, serial++ * 3_600_000)
        const verdict = judgeClauses(long, result)
        expect({ set, timing: timing.label, wrong: verdict.chunks.filter((c) => c.right === false).map((c) => c.index + 1), moved: result.moves.length }).toEqual({ set, timing: timing.label, wrong: [], moved: 0 })
      }
    }
  })

  // Each slipped by a clause before round 5B, and every chunk after it took the next one's translation.
  for (const [set, name, count, seed, label] of [
    // The 900 ms wait ran out with "我做了红烧肉，做" arrived: the best break so far (红烧肉，) was taken although a clause
    // still to come fitted far better.
    ['owner', 'dinner offer (owner)', 20, 1, 'v10'],
    // A length cut left "next week." at the start of the next English chunk; its Chinese ended the piece before.
    ['owner', 'sister visit (owner)', 20, 1, 'v1'],
    // "three hundred twenty" is 三百二: number words looked three times as long as their Chinese.
    ['owner', 'bills (owner)', 20, 1, 'v2'],
    // "…room and " with "I'll" not arrived yet was not a possible cue break, so the words after it settled.
    ['conversations', 'conversation 3 21', 20, 1, 'v1'],
    // Held-out timing: 大概七点到家。 was joined to the piece before while its own break ("…around seven.") had arrived
    // and waited only for the next chunk to be said.
    ['punctuated', 'split sentence', 100, 3, 'v76'],
  ] as const) {
    test(`${set} / ${name} keeps every pair (variations(${count}, ${seed}) ${label})`, () => {
      const { core } = createTestCore()
      const testCase = SETS[set]!.find((c) => c.name === name)!
      const timing = variations(count, seed).find((t) => t.label === label)!
      const result = streamTimed(core, testCase, timing, `slip-${name}`, 0)
      const verdict = judgeClauses(testCase, result)
      expect(verdict.chunks.filter((c) => c.right === false).map((c) => `${c.said} → ${c.translation}`)).toEqual([])
      expect(result.moves).toEqual([])
    })
  }
})

// Round 6: ZH's Chinese for the owner's English keeps a word as soon as no text still to come can re-split it, not four
// characters later (live.ts, `certainEnd`). Its words must still come out exactly as the whole text splits.
describe("ZH's Chinese settles its words as soon as they are final", () => {
  const segmenter = analyzer.segmenter
  const whole = (text: string) => segmenter.segment(text).map((t) => t.text).join('|')
  const streamed = (core: LearningCore, id: string, steps: readonly string[]) => {
    const line = core.createLiveLine(id, { said: 'en' })
    line.updateEnglish('Could you turn the TV down a bit?', { at: 0 })
    steps.forEach((text, i) => line.update(text, { at: (i + 1) * 100 }))
    return line
  }
  const prefixes = (text: string, step: number) => Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(0, Math.min(text.length, (i + 1) * step)))
  const CASES = [
    // 把 + object + verb: the rule after the best split reads the clause for a verb (电视 stays whole once 调 comes).
    '你把电视声音调小一点。',
    // A word that is a clause of its own after a particle (是的 "yes" is 是 的 inside a clause with other words).
    '是这个吗是的',
    '我们都吃完了对了',
    // Longer words arriving a character at a time (下个星期, 洗衣机), a number and a measure word.
    '他说下个星期派人来修洗衣机。',
    '我给房东打了三次电话，他一直没接。',
    // Latin and digits inside the Chinese.
    'Amy说她12月3号早上7点45的航班，从JFK起飞。',
  ]

  test('streamed one, two, three or five characters at a time, and with a wrong last character revised each time, the words are the whole text\'s', () => {
    const { core } = createTestCore()
    let n = 0
    for (const text of CASES) {
      for (const step of [1, 2, 3, 5]) expect([text, step, streamed(core, `c${n++}`, prefixes(text, step)).getSnapshot().words.map((w) => w.text).join('|')]).toEqual([text, step, whole(text)])
      const revised = prefixes(text, 1).flatMap((prefix) => [`${prefix.slice(0, -1)}的`, prefix])
      expect([text, 'revised', streamed(core, `c${n++}`, revised).getSnapshot().words.map((w) => w.text).join('|')]).toEqual([text, 'revised', whole(text)])
    }
  })

  test('a word is final once nothing still to come can re-split it, and never before', () => {
    const { core } = createTestCore()
    // 下个 may still become 下个星期 or 下个月: the words before it are final, it is not.
    const line = streamed(core, 'final', ['他说下个'])
    const { stableEnd, words } = line.getSnapshot()
    expect(words.filter((w) => w.end <= stableEnd).map((w) => w.text)).toEqual(['他', '说'])
    // A mark ends every word before it.
    expect(streamed(core, 'mark', ['我已经发微信给房东了，']).getSnapshot().stableEnd).toBe('我已经发微信给房东了，'.length)
  })

  test('owner direction: half of the Chinese settles within 0.5 s of arriving, on the design timing and 20 variations (it was 0.97 s)', () => {
    const { core } = createTestCore()
    const waits: number[] = []
    let serial = 0
    for (const timing of [DESIGN, ...variations(20, 1)]) for (const testCase of SETS.owner!) waits.push(...streamTimed(core, testCase, timing, `settle-${serial}`, serial++ * 600_000).waits)
    waits.sort((a, b) => a - b)
    const median = waits[Math.floor(waits.length / 2)]!
    report(`Owner direction settle wait: median ${Math.round(median)} ms over ${waits.length} characters`)
    expect(median).toBeLessThan(500)
  })
})
