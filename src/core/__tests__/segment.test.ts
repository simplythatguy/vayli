import { describe, expect, test } from 'bun:test'
import { Segmenter, loadDictionary, type Token } from '../index'
import { DEV, TEST } from './fixtures/household-sentences'
import { report } from './helpers'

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
