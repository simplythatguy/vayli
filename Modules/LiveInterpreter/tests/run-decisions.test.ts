import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { decideByBehaviour, lineForm } from '../../../src/core/index'

/**
 * `fixtures/run-decisions.jsonl` (one JSON object per line): for every line of the core's line-form fixture, what the core decides about it as a
 * short line said inside the turn-holder's speech, not after a question, by behaviour alone, once the holder went on
 * (`resumed`) and once they stopped: with no meaning check (`offline`) and with one coming (`checked`, before it
 * answers). The engine's FloorTracker (Swift and Kotlin, tests/swift/main.swift and tests/kotlin/RunDecisionCheck.kt)
 * decides the same rows and must agree: a `reaction` only where the core offline says `ack`, a `candidate` (reported to
 * the core, its voice played) where only a meaning check could make it one, otherwise a `turn`.
 * The council's two examples of short lines with content of their own are among the core's lines.
 * Rewrite after a deliberate rule change in the core: `UPDATE_RUN_DECISIONS=1 bun test run-decisions`.
 */
const FILE = `${import.meta.dir}/fixtures/run-decisions.jsonl`
const LINES = `${import.meta.dir}/../../../src/core/__tests__/fixtures/line-form.json`
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
declare const Bun: { write(path: string, text: string): Promise<number>; file(path: string): { json(): Promise<unknown> } }

interface Row {
  readonly text: string
  readonly language: 'en' | 'zh'
  readonly reacts: boolean
  readonly echo: boolean
  readonly turn: boolean
  readonly resumed: boolean
  readonly offline: 'ack' | 'turn' | 'pending'
  readonly checked: 'ack' | 'turn' | 'pending'
}

/** Short lines with content of their own that are no reaction by form (council round 3, Sol 2). */
const EXAMPLES: readonly { text: string; language: 'en' | 'zh' }[] = [{ text: 'her phone died', language: 'en' }, { text: '外卖到了', language: 'zh' }]

async function current(): Promise<Row[]> {
  const lines = (await Bun.file(LINES).json()) as { text: string; language: 'en' | 'zh' }[]
  return lines.flatMap(({ text, language }) => {
    const form = lineForm(text, language)
    return [true, false].map((resumed) => {
      const facts = { otherSide: true, language, text, durationMs: 0, speaking: false, startsInside: true, holderAsked: false, resumed }
      return {
        text, language, reacts: form.reacts, echo: form.echo, turn: form.turn, resumed,
        offline: decideByBehaviour({ ...facts, checked: false }).kind,
        checked: decideByBehaviour({ ...facts, checked: true }).kind,
      }
    })
  })
}

describe('run decisions shared with the engine', () => {
  test('fixtures/run-decisions.jsonl is what the core decides', async () => {
    const rows = await current()
    if (env.UPDATE_RUN_DECISIONS === '1') await Bun.write(FILE, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`)
    expect(readFileSync(FILE, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Row)).toEqual(rows)
  })
  test('the rows cover all three engine outcomes', async () => {
    const rows = await current()
    expect(rows.some((row) => row.resumed && row.offline === 'ack')).toBe(true)
    expect(rows.some((row) => row.resumed && row.offline === 'turn' && row.checked === 'ack')).toBe(true)
    expect(rows.some((row) => row.offline === 'turn' && row.checked === 'turn')).toBe(true)
    expect(rows.filter((row) => EXAMPLES.some((line) => line.text === row.text) && row.resumed).map((row) => [row.offline, row.checked])).toEqual([['turn', 'ack'], ['turn', 'ack']])
  })
})

