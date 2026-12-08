import { describe, expect, test } from 'bun:test'
import { lineForm } from '../index'
import { ACK_CASES } from './fixtures/ack-lines'

/**
 * `fixtures/line-form.json` is what `lineForm` says about every test line. The live engine's own port of the rule
 * (FloorTracker.swift `LineForm`, Modules/LiveInterpreter/tests/swift) reads the same file, so the engine and the core
 * decide short lines the same way. Rewrite it after a deliberate rule change: `UPDATE_LINE_FORM=1 bun test line-form`.
 */
const FILE = `${import.meta.dir}/fixtures/line-form.json`
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}

/** Lines the engine sees as runs inside an utterance: questions without a mark, and what the Swift tests use. */
const RUNS: readonly [string, 'en' | 'zh'][] = [
  ['What time?', 'en'], ['Really?', 'en'], ['How much?', 'en'], ['No way.', 'en'], ['Yeah,', 'en'], ['Okay, sure.', 'en'], ['Costco?', 'en'],
  ['how much is it', 'en'], ['what time', 'en'], ['the blue one', 'en'], ['Seriously?', 'en'], ['Is it?', 'en'],
  ['多少钱？', 'zh'], ['谁啊？', 'zh'], ['几点来？', 'zh'], ['是吗', 'zh'], ['真的吗？', 'zh'], ['对对对', 'zh'], ['没错。', 'zh'], ['多少钱', 'zh'],
  ['几点', 'zh'], ['在冰箱里', 'zh'], ['这个', 'zh'], ['不会吧', 'zh'], ['是不是？', 'zh'],
]

function current(): { text: string; language: 'en' | 'zh'; asks: boolean; tells: boolean; echo: boolean; turn: boolean }[] {
  const seen = new Set<string>()
  const rows: { text: string; language: 'en' | 'zh'; asks: boolean; tells: boolean; echo: boolean; turn: boolean }[] = []
  for (const [text, language] of [...ACK_CASES.map((c) => [c.text, c.language] as const), ...RUNS]) {
    const key = `${language}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    const form = lineForm(text, language)
    rows.push({ text, language, asks: form.asks, tells: form.tells, echo: form.echo, turn: form.turn })
  }
  return rows
}

declare const Bun: { write(path: string, text: string): Promise<number>; file(path: string): { json(): Promise<unknown> } }

describe('line form shared with the engine', () => {
  test('fixtures/line-form.json is what lineForm says', async () => {
    const rows = current()
    if (env.UPDATE_LINE_FORM === '1') await Bun.write(FILE, `${JSON.stringify(rows, null, 1)}\n`)
    const stored = (await Bun.file(FILE).json()) as unknown
    expect(stored).toEqual(rows)
  })
})
