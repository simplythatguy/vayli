import { describe, expect, test } from 'bun:test'
import { splitReactions, type ReactionRun, type SaidSegment } from '../index'
import { createTestCore } from './helpers'

const seg = (text: string, language: 'zh' | 'en', startMs: number, endMs = startMs): SaidSegment => ({ text, language, units: language === 'zh' ? [...text].filter((ch) => /[㐀-鿿]/.test(ch)).length : text.split(/\s+/).filter((w) => /\w/.test(w)).length, startMs, endMs })
const run = (id: string, text: string, decision: ReactionRun['decision'], startMs: number, language: 'zh' | 'en' = 'en'): ReactionRun => ({ reactionId: id, utteranceId: 'u1', language, text, holderLanguage: language === 'en' ? 'zh' : 'en', startMs, endMs: startMs + 300, decision })

describe('reactions said inside the turn-holder\'s utterance (gap 5)', () => {
  test('the pure split: a reaction comes out with its place, an embedded word stays, an undecided run holds the rest back', () => {
    const a = seg('我给房东打了三次电话，他一直没接。', 'zh', 1000, 3000)
    const b = seg('Oh no, ', 'en', 3400)
    const c = seg('后来他说明天来修。', 'zh', 4200, 5000)
    const text = a.text + b.text + c.text
    expect(splitReactions(text, [a, b, c], [run('r1', 'Oh no,', 'reaction', 3400)], 'zh', true, 5000)).toEqual({
      said: a.text + c.text,
      reactions: [{ id: 'r1', text: 'Oh no', language: 'en', offset: a.text.length, atMs: 3400 }],
      held: false,
    })
    expect(splitReactions(text, [a, b, c], [run('r1', 'Oh no,', 'pending', 3400)], 'zh', true, 5000)).toEqual({ said: a.text, reactions: [], held: true })
    // No decision yet from an engine that sends them: held back for at most 2 s after the run.
    expect(splitReactions(text, [a, b, c], [], 'zh', true, 4000).said).toBe(a.text)
    expect(splitReactions(text, [a, b, c], [], 'zh', true, 6000).said).toBe(text)
    // An engine that sends no reaction events: nothing is held.
    expect(splitReactions(text, [a, b, c], [], 'zh', false, 4000).said).toBe(text)
    // At the end of the utterance nothing is held.
    expect(splitReactions(text, [a, b, c], [run('r1', 'Oh no,', 'pending', 3400)], 'zh', true, 5000, true).said).toBe(text)
    const costco = [seg('明天去', 'zh', 1000), seg('Costco，', 'en', 1500), seg('你要什么？', 'zh', 2000)]
    expect(splitReactions('明天去Costco，你要什么？', costco, [run('r2', 'Costco,', 'embedded', 1500)], 'zh', true, 2500)).toEqual({ said: '明天去Costco，你要什么？', reactions: [], held: false })
    // Segments that do not join to the text are not trusted.
    expect(splitReactions('别的', [a, b, c], [run('r1', 'Oh no,', 'reaction', 3400)], 'zh', true, 5000).said).toBe('别的')
  })

  test('on the live line: the said text never shows the reaction, and it is placed after the chunk it fell in once that chunk closes', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('u1')
    const a = seg('我给房东打了三次电话，他一直没接。', 'zh', 1000, 3000)
    const b = seg('Oh no, ', 'en', 3400)
    line.updateSaid(a.text, { at: 3000, segments: [a] })
    line.updateSaid(a.text + b.text, { at: 3400, segments: [a, b] })
    let decision = core.acks.reaction(run('r1', 'Oh no,', 'pending', 3400), line)
    expect(decision.kind).toBe('pending')
    const shown = line.getSnapshot()
    expect(shown.text).toBe(a.text)
    const c = seg('后来他说明天', 'zh', 4200)
    line.updateSaid(a.text + b.text + c.text, { at: 4200, segments: [a, b, c] })
    // Still pending: what follows it is held back too, so nothing shown changes when it is decided.
    expect(line.getSnapshot().text).toBe(a.text)
    decision = core.acks.reaction(run('r1', 'Oh no,', 'reaction', 3400), line)
    expect(decision).toMatchObject({ kind: 'ack', behaviour: 'ack', holder: 'u1' })
    const after = line.getSnapshot()
    expect(after.text).toBe(a.text + c.text)
    expect(after.text.startsWith(shown.text)).toBe(true)
    const holderChunk = after.chunks.findIndex((chunk) => chunk.secondary.text.includes('没接'))
    expect(after.chunks[holderChunk]!.ack).toMatchObject({ text: 'Oh no', language: 'en', parts: [{ id: 'r1', text: 'Oh no', language: 'en', atMs: 3400 }] })
    expect(after.chunks.every((chunk) => !`${chunk.secondary.text}${chunk.secondary.partial}`.includes('Oh no'))).toBe(true)
    line.updateSaid(a.text + b.text + c.text + '来修。', { at: 5000, final: true, segments: [a, b, seg(c.text + '来修。', 'zh', 4200, 5000)] })
    expect(line.getSnapshot().text).toBe(a.text + c.text + '来修。')
    expect(line.getSnapshot().chunks[holderChunk]!.ack?.text).toBe('Oh no')
  })

  test('an embedded word stays in the sentence; a real turn inside the utterance stays where it was said', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('u2')
    const parts = [seg('明天去', 'zh', 1000), seg('Costco，', 'en', 1500), seg('你要什么？', 'zh', 2000)]
    line.updateSaid('明天去Costco，你要什么？', { at: 2000, segments: parts, final: true })
    const decision = core.acks.reaction({ ...run('r2', 'Costco,', 'embedded', 1500), utteranceId: 'u2' }, line)
    expect(decision).toMatchObject({ kind: 'turn', inline: true, embedded: true })
    expect(line.getSnapshot().text).toBe('明天去Costco，你要什么？')
    expect(line.getSnapshot().chunks.every((chunk) => chunk.ack === null)).toBe(true)
    expect(line.getSnapshot().words.some((word) => word.text === 'Costco' && word.kind === 'latin')).toBe(true)
  })

  test('a run the engine calls a reaction that asks something, or is unsure with no meaning check, stays where it was said', () => {
    const { core } = createTestCore()
    for (const [id, text, kept] of [['q1', 'how much?', true], ['q2', 'totally', true], ['q3', 'oh no', false]] as const) {
      const line = core.createLiveLine(`u-${id}`)
      const a = seg('这个周末我想打扫一下厨房，', 'zh', 1000, 2000)
      const b = seg(`${text} `, 'en', 2300)
      const c = seg('然后', 'zh', 3000)
      line.updateSaid(a.text + b.text + c.text, { at: 3000, segments: [a, b, c] })
      const decision = core.acks.reaction({ ...run(id, text, 'reaction', 2300), utteranceId: `u-${id}` }, line)
      expect([text, decision.kind, line.getSnapshot().text.includes(text)]).toEqual([text, kept ? 'turn' : 'ack', kept])
      // Decided again (the meaning check now available, or the engine repeating itself): what is shown stays.
      if (kept) expect(core.acks.reaction({ ...run(id, text, 'reaction', 2300), utteranceId: `u-${id}` }, line).kind).toBe('turn')
    }
  })

  test('a reaction never placed is removed by an upgrade; one placed stays where it is', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('u3')
    const a = seg('这个周末我想打扫一下厨房，', 'zh', 1000, 2000)
    const b = seg('yeah ', 'en', 2300)
    const c = seg('然后', 'zh', 3000)
    line.updateSaid(a.text + b.text + c.text, { at: 3000, segments: [a, b, c] })
    core.acks.reaction(run('r3', 'yeah', 'reaction', 2300), line)
    const placed = line.getSnapshot().chunks.find((chunk) => chunk.ack !== null)
    expect(placed?.ack?.text).toBe('yeah')
    expect(line.upgradeAck('r3')).toBe(true)
    expect(line.getSnapshot().chunks.find((chunk) => chunk.ack !== null)?.ack).toMatchObject({ text: 'yeah', grew: true })
  })
})
