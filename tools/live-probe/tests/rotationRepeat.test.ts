import { describe, expect, test } from 'bun:test'
import { MAX_TAIL_UNITS, RotationRepeat } from '../rotationRepeat'

// The same cases as RotationRepeat in Modules/LiveInterpreter/tests/swift/main.swift and tests/kotlin/RotationCheck.kt.
const out = (text: string) => ({ kind: 'output' as const, text })
const voice = { kind: 'audio' as const, voicedMs: 250 }

describe('RotationRepeat (probe copy)', () => {
  test('recorded probe rotation: the repeated start is dropped with its audio, the new words kept', () => {
    const filter = new RotationRepeat(15_962, [' the kitchen and', ' living room because'])
    for (const piece of [' the floor is really', ' dirty.', ' After I finish', ' cleaning,']) filter.oldSaid(piece)
    const kept: string[] = []
    let audioKept = 0
    for (const piece of ['the kitchen and', ' living room,', ' because we can walk', ' to the market', ' next to the train']) {
      if (filter.deliver(out(piece), 21_011)) kept.push(piece)
      if (filter.deliver(voice, 21_011)) audioKept += 1
    }
    expect(kept).toEqual([' because we can walk', ' to the market', ' next to the train'])
    expect(audioKept).toBe(3)
    expect(filter.state).toBe('done')
  })
  test('same words in a new order are delivered', () => {
    const filter = new RotationRepeat(0, ['We can eat after we clean.'])
    expect(filter.deliver(out('We can clean after we eat.'), 1)).toBe(true)
    expect(filter.deliver(voice, 2)).toBe(true)
  })
  test('Chinese made only of characters already said, in a new order, is delivered', () => {
    const filter = new RotationRepeat(0, ['我们先吃饭，然后再打扫厨房。'])
    expect(filter.deliver(out('然后我们再吃饭。'), 1)).toBe(true)
  })
  test('a Chinese repeat in order is dropped', () => {
    const filter = new RotationRepeat(0, ['我今天早上买了牛奶和鸡蛋。'])
    expect(filter.deliver(out('牛奶和鸡蛋。'), 1)).toBe(false)
    expect(filter.deliver(out('你想吃什么？'), 2)).toBe(true)
  })
  test('a one-word answer is not clearly a repeat', () => {
    expect(new RotationRepeat(0, ['Yes.']).deliver(out('Yes.'), 1)).toBe(true)
  })
  test('audio after a matched piece beyond its words is kept; audio played before counts against it', () => {
    const ahead = new RotationRepeat(0, [' the kitchen and', ' living room because'])
    expect(ahead.deliver(out('the kitchen and'), 1)).toBe(false)
    expect([0, 1, 2, 3, 4].map(() => ahead.deliver(voice, 2))).toEqual([false, false, false, true, true])
    const early = new RotationRepeat(0, [' the kitchen and', ' living room because'])
    expect(early.deliver(voice, 1) && early.deliver(voice, 1)).toBe(true)
    expect(early.deliver(out('the kitchen and'), 2)).toBe(false)
    expect([early.deliver(voice, 3), early.deliver(voice, 3)]).toEqual([false, true])
    expect(new RotationRepeat(0, []).deliver({ kind: 'audio', voicedMs: 0 }, 1)).toBe(true)
  })
  test('the tail is bounded and the window ends the filter', () => {
    const tail = Array.from({ length: MAX_TAIL_UNITS }, (_, index) => ` w${index}`)
    expect(new RotationRepeat(0, [' we can eat after', ...tail]).deliver(out('we can eat after'), 1)).toBe(true)
    expect(new RotationRepeat(0, ['we can watch a movie']).deliver(out('we can watch a movie'), 10_001)).toBe(true)
  })
})
