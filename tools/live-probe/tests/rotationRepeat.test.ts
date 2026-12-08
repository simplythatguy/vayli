import { describe, expect, test } from 'bun:test'
import { MAX_TAIL_UNITS, REPEAT_HOLD_MS, RotationRepeat, type ReplacementEvent } from '../rotationRepeat'

// The same cases as RotationRepeat in Modules/LiveInterpreter/tests/swift/main.swift and tests/kotlin/RotationCheck.kt.
const out = (text: string): ReplacementEvent => ({ kind: 'output', text })
const voice = (ms = 250): ReplacementEvent => ({ kind: 'audio', voicedMs: ms })

/** Feeds events (label, event, received at) and returns the labels delivered, in order, after a final flush. */
function replay(filter: RotationRepeat<string>, events: [string, ReplacementEvent, number][]): string[] {
  const kept: string[] = []
  for (const [label, event, at] of events) kept.push(...filter.deliver(event, label, at))
  return [...kept, ...filter.flush(Infinity)]
}

describe('RotationRepeat (probe copy)', () => {
  test('a fresh piece that matches the old words is delivered when what follows diverges (Sol P1)', () => {
    const filter = new RotationRepeat<string>(0, ['I will wash the dishes.'])
    const kept = replay(filter, [['t1', out('I will wash the'), 1], ['a1', voice(), 2], ['t2', out(' clothes.'), 3], ['a2', voice(), 4]])
    expect(kept).toEqual(['t1', 'a1', 't2', 'a2'])
    expect(filter.dropped).toEqual([])
  })
  test('recorded probe rotation 14-20-44: a piece followed by more of the same run is dropped with its audio; the last one is not proof', () => {
    const filter = new RotationRepeat<string>(15_962, [' the kitchen and', ' living room because'])
    for (const piece of [' the floor is really', ' dirty.', ' After I finish', ' cleaning,']) filter.oldSaid(piece)
    const kept = replay(filter, [
      ['kitchen', out('the kitchen and'), 21_011], ['k1', voice(), 21_011], ['k2', voice(120), 21_011],
      ['living', out(' living room,'), 21_011], ['l1', voice(), 21_011],
      ['because', out(' because we can walk'), 21_011], ['b1', voice(), 21_011], ['market', out(' to the market'), 21_011],
    ])
    expect(kept).toEqual(['living', 'l1', 'because', 'b1', 'market'])
    expect(filter.dropped).toEqual(['the kitchen and'])
    expect(filter.state).toBe('done')
  })
  test('recorded drain 14-07-39: a run that reaches the end of the old words is all dropped; its trailing voice is cut except what may be the new words\' voice', () => {
    const filter = new RotationRepeat<string>(14_328, [' After I finish', ' cleaning,'])
    const kept = replay(filter, [
      ['after', out('After'), 19_356], ['a1', voice(240), 19_356], ['a2', voice(250), 19_356],
      ['finish', out(' I finish cleaning,'), 19_356], ['f1', voice(250), 19_356], ['f2', voice(250), 19_356], ['f3', voice(250), 19_356], ['f4', voice(250), 19_356],
      ['go', out(" I'll go to the market"), 19_356], ['g1', voice(), 19_356],
    ])
    expect(filter.dropped).toEqual(['After', ' I finish cleaning,'])
    // 1000 ms of voice after the last repeated piece: the last 850 ms (three whole chunks, 750 ms) may be the new piece's.
    expect(kept).toEqual(['f2', 'f3', 'f4', 'go', 'g1'])
  })
  test('a possible repeat with nothing after it is delivered once it has waited the hold', () => {
    const filter = new RotationRepeat<string>(0, ['we can watch a movie together'])
    expect(filter.deliver(out('we can watch'), 't', 100)).toEqual([])
    expect(filter.deliver(voice(), 'a', 300)).toEqual([])
    expect(filter.deadline).toBe(100 + REPEAT_HOLD_MS)
    expect(filter.flush(100 + REPEAT_HOLD_MS - 1)).toEqual([])
    expect(filter.flush(100 + REPEAT_HOLD_MS)).toEqual(['t', 'a'])
  })
  test('same words in a new order are delivered at once', () => {
    const filter = new RotationRepeat<string>(0, ['We can eat after we clean.'])
    expect(filter.deliver(out('We can clean after we eat.'), 't', 1)).toEqual(['t'])
    expect(filter.deliver(voice(), 'a', 2)).toEqual(['a'])
  })
  test('Chinese made only of characters already said, in a new order, is delivered', () => {
    expect(replay(new RotationRepeat<string>(0, ['我们先吃饭，然后再打扫厨房。']), [['t', out('然后我们再吃饭。'), 1]])).toEqual(['t'])
  })
  test('a Chinese repeat that ends the old words is dropped; the new line is kept', () => {
    const filter = new RotationRepeat<string>(0, ['我今天早上买了牛奶和鸡蛋。'])
    expect(replay(filter, [['repeat', out('牛奶和鸡蛋。'), 1], ['new', out('你想吃什么？'), 2]])).toEqual(['new'])
  })
  test('a one-word answer is not clearly a repeat: delivered', () => {
    expect(replay(new RotationRepeat<string>(0, ['Yes.']), [['t', out('Yes.'), 1], ['a', voice(), 2]])).toEqual(['t', 'a'])
  })
  test('voice before any text waits for its text and shares its fate; silence and other events pass', () => {
    const ahead = new RotationRepeat<string>(0, [' the kitchen and', ' living room because'])
    expect(ahead.deliver(voice(0), 'silence', 1)).toEqual(['silence'])
    expect(ahead.deliver(voice(), 'early', 1)).toEqual([])
    expect(ahead.deliver({ kind: 'other' }, 'input', 1)).toEqual(['input'])
    expect(replay(ahead, [['new', out('Hello,'), 2]])).toEqual(['early', 'new'])
    const repeated = new RotationRepeat<string>(0, [' the kitchen and', ' living room because'])
    expect(replay(repeated, [['early', voice(), 1], ['kitchen', out('the kitchen and'), 2], ['living', out(' living room'), 3], ['new', out(' so we can eat'), 4]]))
      .toEqual(['living', 'new'])
  })
  test('the tail is bounded and the window ends the filter', () => {
    const tail = Array.from({ length: MAX_TAIL_UNITS }, (_, index) => ` w${index}`)
    expect(new RotationRepeat<string>(0, [' we can eat after', ...tail]).deliver(out('we can eat after'), 't', 1)).toEqual(['t'])
    const late = new RotationRepeat<string>(0, ['we can watch a movie'])
    expect(late.deliver(out('we can watch'), 'held', 9_000)).toEqual([])
    expect(late.deliver(out(' a movie'), 'after', 10_001)).toEqual(['held', 'after'])
  })
})
