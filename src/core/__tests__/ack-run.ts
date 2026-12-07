import type { AckDecision, AckDetector, LearningCore } from '../index'
import { HOLDER, type AckCase } from './fixtures/ack-lines'

/** How long a line takes to say: about 5.5 English syllables or 4.8 Chinese characters a second. */
export function speechMs(text: string, language: 'en' | 'zh'): number {
  if (language === 'zh') return [...text].filter((ch) => /[㐀-鿿]/.test(ch)).length * 210 + 100
  const syllables = text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 0)
    .reduce((sum, word) => sum + Math.max(1, (word.replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length), 0)
  return syllables * 180 + 100
}

/**
 * Plays one case through a detector on the engine's clock: the turn-holder's
 * statement (or question) 0–3 s, the line from 3.3 s (3.5 s after a
 * question), then the turn-holder carrying on, answering, stopping or
 * waiting, as the case's context says.
 */
export function playCase(core: LearningCore, detector: AckDetector, testCase: AckCase, n: number): AckDecision {
  const holderLanguage = testCase.language === 'en' ? 'zh' : 'en'
  const statement = HOLDER[holderLanguage][n % 3]!
  const said = testCase.context === 'Q' ? testCase.question ?? (holderLanguage === 'zh' ? '你明天上午在家吗？' : 'Are you home tomorrow morning?') : statement.said
  const holderId = `h${n}`
  const line = core.createLiveLine(holderId, holderLanguage === 'en' ? { said: 'en' } : undefined)
  line.updateSaid(said, { final: true, at: 3000 })
  if (testCase.context !== 'Q') line.updateTranslation(holderLanguage === 'zh' ? 'en' : 'zh', statement.translation, { final: true, at: 3000 })
  detector.update({ id: holderId, language: holderLanguage, text: said, final: true, speechStartMs: 0, speechEndMs: 3000, atMs: 3000 }, line)
  const id = `c${n}`
  const start = testCase.context === 'Q' ? 3500 : 3300
  const end = start + speechMs(testCase.text, testCase.language)
  if (testCase.context === 'grows') {
    const first = testCase.language === 'en' ? testCase.text.split(/\s+/).slice(0, 2).join(' ') : testCase.text.slice(0, 2)
    detector.update({ id, language: testCase.language, text: first, speechStartMs: start, atMs: start + 700 })
  }
  let decision = detector.update({ id, language: testCase.language, text: testCase.text, final: true, speechStartMs: start, speechEndMs: end, atMs: end + 200 })
  const resume = (at: number, text: string) => {
    detector.update({ id: `${holderId}b`, language: holderLanguage, text, speechStartMs: at, atMs: at + 900 })
  }
  if (testCase.context === 'D') resume(end + 400, statement.followed)
  else if (testCase.context === 'answered') resume(end + 400, testCase.followed ?? '')
  else {
    detector.tick(end + 1000)
    if (testCase.context === 'stops') resume(end + 1500, statement.followed)
  }
  decision = detector.decision(id) ?? decision
  return decision
}

export interface Scores {
  readonly precision: number
  readonly recall: number
  /** Expected turns kept as turns. */
  readonly turnsKept: number
  readonly tp: number
  readonly fp: number
  readonly fn: number
  readonly turns: number
}

/** Precision and recall of "acknowledgement", and the share of real turns kept as turns. */
export function score(results: readonly { readonly expected: 'ack' | 'turn'; readonly got: 'ack' | 'turn' | 'pending' }[]): Scores {
  let tp = 0
  let fp = 0
  let fn = 0
  let turns = 0
  let kept = 0
  for (const { expected, got } of results) {
    if (expected === 'ack' && got === 'ack') tp++
    if (expected === 'turn' && got === 'ack') fp++
    if (expected === 'ack' && got !== 'ack') fn++
    if (expected === 'turn') {
      turns++
      if (got === 'turn') kept++
    }
  }
  return { precision: tp + fp === 0 ? 1 : tp / (tp + fp), recall: tp + fn === 0 ? 1 : tp / (tp + fn), turnsKept: turns === 0 ? 1 : kept / turns, tp, fp, fn, turns }
}

export const pct = (value: number) => `${(value * 100).toFixed(1)}%`
