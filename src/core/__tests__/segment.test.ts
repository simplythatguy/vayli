import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Segmenter, loadDictionary, type Token } from '../index'
import { DEV, TEST } from './fixtures/household-sentences'
import { createTestCore, report } from './helpers'

const segmenter = new Segmenter(loadDictionary())
const words = (text: string) => segmenter.segment(text).map((token) => token.text)

function score(sentences: readonly string[]) {
  let exact = 0
  let correct = 0
  let predicted = 0
  let gold = 0
  const misses: string[] = []
  const spans = (pieces: readonly string[]) => {
    const out = new Set<string>()
    let position = 0
    for (const piece of pieces) {
      out.add(`${position}:${position + piece.length}`)
      position += piece.length
    }
    return out
  }
  for (const line of sentences) {
    const expected = line.split(' ')
    const actual = words(expected.join(''))
    const g = spans(expected)
    const p = spans(actual)
    for (const span of p) if (g.has(span)) correct++
    predicted += p.size
    gold += g.size
    if (actual.join(' ') === line) exact++
    else misses.push(`want ${line} | got ${actual.join(' ')}`)
  }
  const precision = correct / predicted
  const recall = correct / gold
  return { sentences: sentences.length, exact, exactRate: exact / sentences.length, precision, recall, f1: (2 * precision * recall) / (precision + recall), misses }
}

describe('word splitting', () => {
  test('covers the text with no gaps and correct offsets', () => {
    const text = '你好，WiFi密码是12345678吗？我们晚上7:30一起做饭吧……😀'
    const tokens = segmenter.segment(text)
    let position = 0
    for (const token of tokens) {
      expect(token.start).toBe(position)
      expect(text.slice(token.start, token.end)).toBe(token.text)
      position = token.end
    }
    expect(position).toBe(text.length)
  })

  test('keeps numbers, Latin words and punctuation as their own tokens', () => {
    const tokens = segmenter.segment('房租3500块，WiFi又断了。50%的人说OK!')
    const kinds = tokens.map((token: Token) => `${token.text}/${token.kind}`)
    expect(kinds).toContain('3500/number')
    expect(kinds).toContain('WiFi/latin')
    expect(kinds).toContain('，/punct')
    expect(kinds).toContain('50%/number')
    expect(kinds).toContain('OK/latin')
    expect(kinds).toContain('!/punct')
    expect(words('7:30起床')).toEqual(['7:30', '起床'])
    expect(words('3.5公斤')).toEqual(['3.5', '公斤'])
    expect(words('ｉＰｈｏｎｅ１４')).toEqual(['ｉＰｈｏｎｅ１４'])
  })

  test('joins Chinese numerals that read as one number', () => {
    expect(words('一共三百五十块')).toEqual(['一共', '三百五十', '块'])
    expect(segmenter.segment('三百五十').map((token) => token.kind)).toEqual(['number'])
    expect(words('一个人')).toEqual(['一个人'])
    expect(words('我们三个人')).toEqual(['我们', '三', '个', '人'])
  })

  test('keeps unknown characters and supplementary-plane characters whole', () => {
    const tokens = segmenter.segment('𠮷野家')
    expect(tokens[0]!.text).toBe('𠮷')
    expect(tokens.map((token) => token.text).join('')).toBe('𠮷野家')
    const unknown = segmenter.segment('㐀㐁')
    expect(unknown.every((token) => token.kind === 'unknown' || token.kind === 'word')).toBe(true)
  })

  test('uses word frequency, not longest match', () => {
    // Longest match would take 研究生 ("graduate student") and leave 命.
    expect(words('研究生命起源')).toEqual(['研究', '生命', '起源'])
    // ...and 和尚 ("monk") in 他和尚未来的人.
    expect(words('我和尚未结婚的朋友')).toEqual(['我', '和', '尚未', '结婚', '的', '朋友'])
  })

  test('splits the household sentence set accurately', () => {
    const dev = score(DEV)
    const held = score(TEST)
    report(
      `segmenter DEV  ${dev.exact}/${dev.sentences} exact (${(dev.exactRate * 100).toFixed(1)}%), word P ${(dev.precision * 100).toFixed(1)} R ${(dev.recall * 100).toFixed(1)} F1 ${(dev.f1 * 100).toFixed(1)}`,
    )
    report(
      `segmenter TEST ${held.exact}/${held.sentences} exact (${(held.exactRate * 100).toFixed(1)}%), word P ${(held.precision * 100).toFixed(1)} R ${(held.recall * 100).toFixed(1)} F1 ${(held.f1 * 100).toFixed(1)}`,
    )
    for (const miss of [...dev.misses, ...held.misses]) report(`  ${miss}`)
    expect(DEV.length + TEST.length).toBeGreaterThanOrEqual(200)
    expect(dev.exactRate).toBeGreaterThanOrEqual(0.95)
    expect(held.exactRate).toBeGreaterThanOrEqual(0.95)
    expect(held.f1).toBeGreaterThanOrEqual(0.98)
  })
})

describe('words written with Latin letters (round 6B)', () => {
  const CASES = ['我买了一件T恤。', '我的T恤脏了，你的t恤呢？', 'U盘在哪？', 'A4纸用完了，再买一包A4纸。', '我们去K歌吧。', '周末去唱K好不好？', '他们去卡拉OK了。', '他们去卡拉ok了。', '用OK绷贴一下。', 'WiFi密码是多少？', '我们唱KTV去吧。']

  test('one word, not a letter and a character, in either order; letters that make no word stay Latin', () => {
    expect(words('我买了一件T恤。')).toEqual(['我', '买', '了', '一', '件', 'T恤', '。'])
    expect(words('我的t恤脏了')).toContain('t恤')
    expect(words('A4纸用完了')).toEqual(['A4纸', '用完', '了'])
    expect(words('我们去K歌吧')).toEqual(['我们', '去', 'K歌', '吧'])
    expect(words('他们去卡拉OK了')).toEqual(['他们', '去', '卡拉OK', '了'])
    expect(words('WiFi密码')).toEqual(['WiFi', '密码'])
    expect(words('唱KTV')).toEqual(['唱', 'KTV'])
  })

  test('streamed a character at a time, on either side of the line, the words are the whole text\'s', () => {
    const { core } = createTestCore()
    const prefixes = (text: string) => Array.from({ length: text.length }, (_, i) => text.slice(0, i + 1))
    let n = 0
    for (const text of CASES) {
      for (const said of ['en', 'zh'] as const) {
        const line = core.createLiveLine(`latin-${n++}`, { said })
        if (said === 'en') line.updateEnglish('Something said in English.', { at: 0 })
        prefixes(text).forEach((prefix, i) => line.update(prefix, { at: (i + 1) * 100 }))
        expect([text, said, line.getSnapshot().words.map((w) => w.text).join('|')]).toEqual([text, said, words(text).join('|')])
      }
    }
  })
})

/**
 * The live line keeps a word once nothing still to come can change it (live.ts, `certainEnd`, and `STABLE_LOOKBACK`
 * capped by `Segmenter.clauseOpenFrom`), so a text streamed in pieces must end with exactly the words the segmenter gives
 * the whole text: shown words never change. Every Chinese string in the fixtures, and runs of two and three fixture
 * clauses with nothing between them (what found 你好吗 + 洗发水, round 6B), with words that only a whole clause decides put
 * at the joins (你好, 好的, 有了, 最好, 得了, 妈的, 长得, 把 …), streamed 1, 2, 3 and 5 characters at a time and with a wrong
 * last character revised at every step, on both sides of the conversation.
 */
describe('a streamed text ends with the words of the whole text', () => {
  const fixtures = join(import.meta.dir, 'fixtures')
  const texts = new Set<string>()
  for (const file of readdirSync(fixtures, { withFileTypes: true })) {
    if (file.isDirectory()) continue
    for (const match of readFileSync(join(fixtures, file.name), 'utf8').matchAll(/['"`]([^'"`\n]*[\u4e00-\u9fff][^'"`\n]*)['"`]/g)) texts.add(match[1]!)
  }
  const base = [...texts]
  const clauses = [...new Set(base.flatMap((text) => text.split(/[^\u4e00-\u9fff]+/)).filter((clause) => clause.length >= 2))]
  const n = clauses.length
  const pairs = clauses.map((clause, i) => clause + clauses[(i * 7 + 3) % n]!)
  const triples = clauses.map((clause, i) => clause + clauses[(i * 13 + 5) % n]! + clauses[(i * 31 + 11) % n]!)
  const RULE_WORDS = ['你好', '好的', '知道了', '对了', '有了', '那是', '是的', '最好', '这个最好吃', '得了', '你得了几分', '十分', '妈的', '长得', '他把门', '你把电视', '小王', '下周', '大一']
  const joins = clauses.slice(0, 600).map((clause, i) => RULE_WORDS[i % RULE_WORDS.length]! + clause + RULE_WORDS[(i * 5 + 2) % RULE_WORDS.length]! + clauses[(i * 17 + 1) % n]!)
  const all = [...base, ...pairs, ...triples, ...joins]
  const whole = (text: string) => words(text).join('|')
  const plans = (text: string): string[][] => [
    ...[1, 2, 3, 5].map((step) => Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(0, Math.min(text.length, (i + 1) * step)))),
    Array.from({ length: text.length }, (_, i) => [text.slice(0, i) + '的', text.slice(0, i + 1)]).flat(),
  ]

  for (const said of ['en', 'zh'] as const) {
    test(`${said === 'en' ? "the owner's English, its Chinese settling as soon as it is final" : 'Chinese said, settling STABLE_LOOKBACK behind'}: ${base.length} fixture strings, ${pairs.length} pairs, ${triples.length} triples, ${joins.length} joins`, () => {
      const { core } = createTestCore()
      const differing: string[] = []
      let runs = 0
      let id = 0
      for (const text of all) {
        for (const steps of plans(text)) {
          const line = core.createLiveLine(`whole-${said}-${id++}`, { said })
          if (said === 'en') line.updateEnglish('Something said in English.', { at: 0 })
          steps.forEach((prefix, i) => line.update(prefix, { at: (i + 1) * 100 }))
          runs++
          const got = line.getSnapshot().words.map((w) => w.text).join('|')
          if (got !== whole(text)) differing.push(`${text}: ${got} ≠ ${whole(text)}`)
        }
      }
      report(`streamed ${said}: ${runs} runs, ${differing.length} differing from the whole text`)
      expect(differing.slice(0, 10)).toEqual([])
    }, 60_000)
  }

  /**
   * The chunks too (round 7, P-1): a chunk closed while the text streams is shown and never changes, so it must never
   * change, must end where a word it shows ends, and must be the chunk the whole text gives. The same texts and plans,
   * Chinese said, ended with the final text; and runs past the length cap (the fixtures cut few chunks for length, and
   * none at such a word) with a word that only its clause decides put across the cap: 把门锁上了 streamed is 把 门 锁上
   * until 了 arrives, 下周五 is 下周 五 until 五 does. Those are streamed 1 and 3 characters at a time.
   *
   * A text whose streamed words end differently from the whole text's (a number rule that reads back further than the
   * lookback: 三千五一个月 streamed keeps 一 | 个) is counted and listed, not compared chunk for chunk: its chunks are
   * checked against the words it shows.
   */
  const capRuns = clauses.slice(0, 40).flatMap((_, i) => {
    let run = ''
    for (let j = i; run.length < 30; j = (j * 7 + 3) % n) run += clauses[(j * 7 + 3) % n]!
    return [...RULE_WORDS, '把门锁上了', '下周五'].flatMap((word) => [14, 15, 16, 17, 18, 19, 20, 21].map((at) => run.slice(0, at) + word + run.slice(at)))
  })
  const capPlans = (text: string) => [1, 3].map((step) => Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(0, Math.min(text.length, (i + 1) * step))))
  test(`Chinese said, its chunks: ${base.length} fixture strings, ${pairs.length} pairs, ${triples.length} triples, ${joins.length} joins, ${capRuns.length} runs held at the cap`, () => {
    const { core } = createTestCore()
    const differing: string[] = []
    const moved: string[] = []
    const inside: string[] = []
    const wordGap = new Set<string>()
    let runs = 0
    let lengthCuts = 0
    let id = 0
    const ranges = (chunks: readonly { start: number; end: number; closed: boolean }[]) => chunks.filter((chunk) => chunk.closed).map((chunk) => `${chunk.start}-${chunk.end}`)
    const endsOf = (pieces: readonly string[]) => {
      const ends = new Set<number>([0])
      let position = 0
      for (const piece of pieces) ends.add((position += piece.length))
      return ends
    }
    const cases = [...all.map((text) => ({ text, plans: plans(text) })), ...capRuns.map((text) => ({ text, plans: capPlans(text) }))]
    for (const { text, plans: textPlans } of cases) {
      const wholeLine = core.createLiveLine(`chunks-whole-${id++}`)
      wholeLine.update(text, { at: 100, final: true })
      const expected = ranges(wholeLine.getSnapshot().chunks)
      lengthCuts += wholeLine.getSnapshot().chunks.filter((chunk) => chunk.endsWith === 'length').length
      wholeLine.dispose()
      for (const steps of textPlans) {
        const line = core.createLiveLine(`chunks-${id++}`)
        let shown: string[] = []
        const closedAt: string[] = []
        steps.forEach((prefix, i) => {
          line.update(prefix, { at: (i + 1) * 100 })
          const now = ranges(line.getSnapshot().chunks)
          if (shown.some((range, k) => now[k] !== range)) moved.push(`${text} at ${prefix}: ${shown.join(' ')} → ${now.join(' ')}`)
          for (const range of now.slice(shown.length)) closedAt.push(`${range} at ${prefix}`)
          shown = now
        })
        line.update(text, { at: (steps.length + 1) * 100, final: true })
        runs++
        const snapshot = line.getSnapshot()
        const got = ranges(snapshot.chunks)
        const shownWords = snapshot.words.map((word) => word.text)
        line.dispose()
        const ends = endsOf(shownWords)
        for (const closed of closedAt) if (!ends.has(Number(closed.split(/[- ]/)[1]))) inside.push(`${text}: ${closed} ends inside a word (${shownWords.join('|')})`)
        if (shownWords.join('|') !== whole(text)) wordGap.add(`${shownWords.join('|')} ≠ ${whole(text)}`)
        else if (got.join(' ') !== expected.join(' ')) differing.push(`${text}: ${got.join(' ')} ≠ ${expected.join(' ')}`)
      }
    }
    report(`streamed zh chunks: ${runs} runs over texts with ${lengthCuts} length cuts; ${differing.length} differing from the whole text, ${moved.length} closed chunks changed, ${inside.length} closed inside a shown word; ${wordGap.size} texts whose streamed words differ from the whole text's`)
    for (const gap of [...wordGap].slice(0, 5)) report(`  words: ${gap}`)
    expect(inside.slice(0, 10)).toEqual([])
    expect(moved.slice(0, 10)).toEqual([])
    expect(differing.slice(0, 10)).toEqual([])
  }, 120_000)
})
