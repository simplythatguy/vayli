// Round 3: a short line is placed once. The meaning check is asked at the engine's first report of a run (`pending`),
// so its answer is usually in before the run is placed; a line of its own waits for it (`checking`).
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, resetGeminiAvailability, type FetchLike } from '../index'

const dictionary = loadDictionary()

function setup(answer: 'react' | 'content' | 'fail') {
  resetGeminiAvailability()
  let calls = 0
  const fetch: FetchLike = async () => {
    calls++
    if (answer === 'fail') return { ok: false, status: 400, json: async () => ({ error: { message: 'bad request' } }) }
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `{"verdict":"${answer}","confidence":0.9}` }] } }] }) }
  }
  const core = createLearningCore({ dictionary, storage: createMemoryStorage(), writeScheduler: { schedule: () => {} }, gemini: { apiKey: () => 'k', fetch } })
  return { core, calls: () => calls }
}

const run = (decision: 'pending' | 'reaction', text = 'Her phone died.') => ({
  reactionId: 'r1', utteranceId: 'u1', language: 'en', text, holderLanguage: 'zh', startMs: 3400, endMs: 3700, decision,
})

describe('the meaning check starts at the first report', () => {
  test('a run inside the holder\'s text judged content before the engine decides stays where it was said', async () => {
    const { core, calls } = setup('content')
    const line = core.createLiveLine('u1')
    const a = { text: '我给房东打了三次电话，', language: 'zh', units: 9, startMs: 1000, endMs: 3000 }
    const b = { text: 'Her phone died. ', language: 'en', units: 3, startMs: 3400, endMs: 3400 }
    const c = { text: '后来他说明天来修', language: 'zh', units: 8, startMs: 4200, endMs: 5000 }
    line.updateSaid(a.text + b.text, { final: false, at: 3400, segments: [a, b] })
    core.acks.reaction(run('pending'), line)
    expect(calls()).toBe(1)
    await core.acks.settle()
    line.updateSaid(a.text + b.text + c.text, { final: false, at: 4200, segments: [a, b, c] })
    const decision = core.acks.reaction(run('reaction'), line)
    expect(decision.kind).toBe('turn')
    expect(line.getSnapshot().text).toContain('Her phone died.')
    expect(line.getSnapshot().chunks.every((chunk) => chunk.ack === null)).toBe(true)
    // Asked once.
    expect(calls()).toBe(1)
  })

  for (const answer of ['react', 'content', 'fail'] as const) {
    test(`a line of its own: answered "${answer}" before the engine's reaction, decided with no wait`, async () => {
      const { core, calls } = setup(answer)
      const holder = core.createLiveLine('h1')
      holder.updateSaid('我给房东打了三次电话，他一直没接。', { final: true, at: 3000 })
      // "Makes sense": no reaction by its form, so with no answer it would be a turn (S7).
      core.acks.reaction({ ...run('pending', 'Makes sense.') }, holder, { own: true })
      await core.acks.settle()
      const decision = core.acks.reaction({ ...run('reaction', 'Makes sense.') }, holder, { own: true })
      expect(decision.checking).toBeUndefined()
      expect(decision.kind).toBe(answer === 'react' ? 'ack' : 'turn')
      expect(calls()).toBe(1)
      // The core never touches the holder's line for a line of its own: the screen places it.
      expect(holder.getSnapshot().chunks.every((chunk) => chunk.ack === null)).toBe(true)
    })
  }

  test('a line of its own still waiting for its answer is checking; the answer decides it', async () => {
    const { core } = setup('react')
    const holder = core.createLiveLine('h1')
    holder.updateSaid('我给房东打了三次电话，他一直没接。', { final: true, at: 3000 })
    const seen: string[] = []
    core.acks.subscribe((d) => seen.push(`${d.kind}${d.checking === true ? ' checking' : ''}`))
    const decision = core.acks.reaction({ ...run('reaction', 'Makes sense.') }, holder, { own: true })
    expect(decision).toMatchObject({ kind: 'ack', checking: true })
    await core.acks.settle()
    expect(seen).toEqual(['ack checking', 'ack'])
  })
})
