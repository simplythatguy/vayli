// How long a short line's text waits off the feed before it is placed, and how many are placed wrongly (round 3,
// calm-transcript.md 11.11, "Placed once"). Plays the blind sets of `fixtures/ack-lines.ts` (written after the rules,
// never tuned against) through the feed the way the live session feeds it, with an engine model on the arrival clock:
//
// - the turn-holder's statement arrives final; the short line arrives 1 s later, in one batch, final;
// - the engine reports it `pending` at once, then, the holder having gone on 0.4 s after the line ended, `reaction`
//   when the holder's next words arrive (0.4 s after the line's), or `turn` at once when its form asks or tells;
// - with a meaning check, the check is sent at the engine's `reaction` and answers what the case expects after a fixed
//   latency: 624 ms (the measured p50) or 819 ms (the measured p90; docs/learning-core.md, "With the meaning check").
//   The check's own accuracy is not measured here (no key this round): it is assumed right, so every wrong placement
//   with a check below comes from the cap.
//
// Wait: from the line's text arriving to it being placed (as a turn on the feed, or as an acknowledgement). Lines whose
// form makes them turns are never held (wait 0).
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, lineForm, loadDictionary, resetGeminiAvailability, type FetchLike } from '../../core'
import { ACK_CASES, HOLDER, type AckCase } from '../../core/__tests__/fixtures/ack-lines'
import { LiveFeed, REACTION_HOLD_MS } from '../liveFeed'
import type { LiveEvent } from '../../live/types'

const dictionary = loadDictionary()
const BLIND = ACK_CASES.filter((c) => c.set.startsWith('blind') || c.set.startsWith('round3'))

type Placed = { readonly as: 'turn' | 'ack'; readonly waitMs: number }

async function play(testCase: AckCase, n: number, checkMs: number | undefined): Promise<Placed> {
  let t = 0
  const timers: { at: number; run: () => void; dead: boolean }[] = []
  const schedule = (run: () => void, ms: number) => {
    const timer = { at: t + ms, run, dead: false }
    timers.push(timer)
    return () => void (timer.dead = true)
  }
  const verdict = testCase.expected === 'ack' ? 'react' : 'content'
  const fetch: FetchLike = (_url, init) =>
    new Promise((resolve) => {
      if (!init.body.includes('person B says') || checkMs === undefined) return
      schedule(() => resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `{"verdict":"${verdict}","confidence":0.9}` }] } }] }) }), checkMs)
    })
  resetGeminiAvailability()
  const core = createLearningCore({
    dictionary,
    storage: createMemoryStorage(),
    writeScheduler: { schedule: () => {} },
    ...(checkMs === undefined ? {} : { gemini: { apiKey: () => 'test-key', fetch } }),
  })
  const feed = new LiveFeed({ core, speakerName: () => 'Lin', schedule, now: () => 1_800_000_000_000 + t })
  const holder = testCase.language === 'en' ? 'zh' : 'en'
  const statement = HOLDER[holder][n % 3]!
  const arrive = 3000
  let placed: Placed | undefined
  feed.subscribe((changes) => {
    for (const change of changes) {
      if (placed !== undefined) return
      if (change.kind === 'insert' && change.line.id === 'line') placed = { as: 'turn', waitMs: t - arrive }
      if (change.kind === 'update' && change.line.chunks?.some((chunk) => chunk.acks !== undefined)) placed = { as: 'ack', waitMs: t - arrive }
    }
  })
  const said = (id: string, language: 'zh' | 'en', text: string): LiveEvent => ({
    type: 'transcript',
    event: { utteranceId: id, role: 'source', session: language === 'zh' ? 'en' : 'zh-Hans', language: language === 'zh' ? 'zh-Hans' : 'en', text, isFinal: true, timestampMs: t, speechStartMs: t - 900 },
  })
  const run = (decision: 'pending' | 'reaction' | 'turn'): LiveEvent => ({
    type: 'reaction',
    event: {
      reactionId: 'run', utteranceId: 'line', language: testCase.language, text: testCase.text, holderLanguage: holder, startMs: arrive, endMs: arrive, speechMs: 600, units: 2,
      isShort: true, overlapsHolder: true, holderResumed: decision === 'reaction', afterQuestion: false, decision, voice: 'none', heldMs: 0, timestampMs: t,
    },
  })
  t = 2000
  feed.handle(said('holder', holder, statement.said))
  t = arrive
  feed.handle(said('line', testCase.language, testCase.text))
  const turnByForm = lineForm(testCase.text, testCase.language).turn
  feed.handle(run(turnByForm ? 'turn' : 'pending'))
  schedule(() => {
    feed.handle(said('next', holder, statement.followed))
    if (!turnByForm) feed.handle(run('reaction'))
  }, 400)
  const end = arrive + 4000
  for (;;) {
    const next = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0]
    if (next === undefined) break
    t = next.at
    next.dead = true
    next.run()
    // A check's answer reaches the core a few promise turns after its fetch resolves.
    for (let i = 0; i < 6; i++) await Promise.resolve()
  }
  feed.dispose()
  return placed ?? { as: 'turn', waitMs: Number.NaN }
}

const quantile = (values: readonly number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
}

describe('a short line is placed once: wait and wrong placements on the blind sets', () => {
  for (const [label, checkMs] of [
    ['no meaning check', undefined],
    ['meaning check at its measured p50 (624 ms)', 624],
    ['meaning check at its measured p90 (819 ms)', 819],
  ] as const) {
    test(label, async () => {
      const rows: (Placed & { readonly testCase: AckCase })[] = []
      for (const [n, testCase] of BLIND.entries()) rows.push({ ...(await play(testCase, n, checkMs)), testCase })
      const held = rows.filter((r) => r.waitMs > 0)
      const waits = held.map((r) => r.waitMs)
      const reactions = rows.filter((r) => r.testCase.expected === 'ack')
      const turns = rows.filter((r) => r.testCase.expected === 'turn')
      const asTurn = reactions.filter((r) => r.as === 'turn')
      const asAck = turns.filter((r) => r.as === 'ack')
      console.log(
        [
          `${label}: ${rows.length} lines (${turns.length} short real turns, ${reactions.length} reactions); ${held.length} held`,
          `  wait of held lines: median ${quantile(waits, 0.5)} ms, worst ${Math.max(0, ...waits)} ms (cap ${REACTION_HOLD_MS} ms)`,
          `  reactions placed as turns: ${asTurn.length} of ${reactions.length} (${asTurn.map((r) => r.testCase.text).join(', ')})`,
          `  real turns placed as reactions: ${asAck.length} of ${turns.length}${asAck.length > 0 ? ` (${asAck.map((r) => r.testCase.text).join(', ')})` : ''}`,
        ].join('\n'),
      )
      // Placed once, within the cap, and never a real turn swallowed without a check.
      expect(rows.every((r) => Number.isFinite(r.waitMs) && r.waitMs <= REACTION_HOLD_MS)).toBe(true)
      if (checkMs === undefined) expect(asAck).toEqual([])
    }, 60_000)
  }
})
