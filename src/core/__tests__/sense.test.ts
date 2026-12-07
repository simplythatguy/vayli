import { describe, expect, test } from 'bun:test'
import { loadDictionary, MAX_MEANING_LENGTH, meaningInSentence } from '../index'
import { Analyzer } from '../analyzer'
import { BLIND, BLIND2, DEV, GRAMMAR, TEST, type MeaningCase } from './fixtures/meanings'
import { report } from './helpers'

const dictionary = loadDictionary()
const analyzer = new Analyzer(dictionary)

function indexOf(testCase: MeaningCase): { tokens: ReturnType<Analyzer['split']>; index: number | undefined } {
  const tokens = analyzer.split(testCase.zh)
  const hits = tokens.flatMap((token, index) => (token.text === testCase.word ? [index] : []))
  return { tokens, index: hits[testCase.nth ?? 0] }
}

function score(set: readonly MeaningCase[], withTranslation: boolean): { right: number; misses: string[] } {
  let right = 0
  const misses: string[] = []
  for (const testCase of set) {
    const { tokens, index } = indexOf(testCase)
    if (index === undefined) {
      misses.push(`${testCase.zh} ${testCase.word} → split as ${tokens.map((token) => token.text).join(' ')}`)
      continue
    }
    const { meaning } = meaningInSentence(dictionary, tokens, index, withTranslation ? testCase.en : '')
    expect(meaning.length).toBeLessThanOrEqual(MAX_MEANING_LENGTH)
    if (testCase.ok.test(meaning)) right++
    else misses.push(`${testCase.zh} ${testCase.word} → ${meaning}`)
  }
  return { right, misses }
}

describe('meaning in this sentence', () => {
  test('hand-checked word-in-sentence set', () => {
    const lines: string[] = []
    for (const [name, set, floor] of [
      ['dev (rules written against it)', DEV, 0.95],
      ['test (written before the rules)', TEST, 0.95],
      ['blind (written after, untuned)', BLIND, 0.9],
      ['round-1 cases and grammar uses (rules written against it)', GRAMMAR, 0.97],
      ['round-1 blind (written after the round-1 rules, untuned; measured 116/132 and 114/132 without, 2026-12-07)', BLIND2, 0.85],
    ] as const) {
      const offline = score(set, true)
      const bare = score(set, false)
      let firstGloss = 0
      for (const testCase of set) {
        const { tokens, index } = indexOf(testCase)
        if (index !== undefined && testCase.ok.test(tokens[index]!.gloss)) firstGloss++
      }
      lines.push(`${name}: ${offline.right}/${set.length} with the translation, ${bare.right}/${set.length} without, dictionary first gloss ${firstGloss}/${set.length}${offline.misses.length > 0 ? ` (misses: ${offline.misses.join('; ')})` : ''}${bare.misses.length > 0 ? ` (without the translation, misses: ${bare.misses.join('; ')})` : ''}`)
      expect(offline.right / set.length).toBeGreaterThanOrEqual(floor)
    }
    report(`meaning in sentence, offline:\n  ${lines.join('\n  ')}`)
  })

  test('他 is "he", 要 follows the translation, 了 by where it sits', () => {
    const at = (zh: string, word: string, en = '') => {
      const tokens = analyzer.split(zh)
      return meaningInSentence(dictionary, tokens, tokens.findIndex((token) => token.text === word), en).meaning
    }
    expect(at('他不在家。', '他')).toMatch(/^he\b/)
    expect(at('他不在家。', '他', "He's not home.")).toBe('he')
    expect(at('我要喝水。', '要', 'I want to drink water.')).toBe('to want')
    expect(at('明天要下雨了。', '要', "It's going to rain tomorrow.")).toBe('will; going to')
    expect(at('我做了红烧肉。', '了')).toBe('(completed action)')
    expect(at('下雨了。', '了')).toBe('(change: now)')
  })

  // The same 163 cases through Gemini (`refineLines`) run in gemini-live.test.ts, with the real key.
})
