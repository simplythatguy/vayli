import { describe, expect, test } from 'bun:test'
import { MAX_TAIL_UNITS, REPEAT_HOLD_MS, REPEAT_INPUT_GRACE_MS, RotationRepeat, type ReplacementEvent } from '../rotationRepeat'

// The same cases as RotationRepeat in Modules/LiveInterpreter/tests/swift/main.swift and tests/kotlin/RotationCheck.kt.
const out = (text: string): ReplacementEvent => ({ kind: 'output', text })
const voice = (ms = 250): ReplacementEvent => ({ kind: 'audio', voicedMs: ms })
const heard = (text: string): ReplacementEvent => ({ kind: 'input', text })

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
  test('recorded probe rotation 14-20-44: a run of five words said again in order is a replay; its pieces and the voice between them are dropped', () => {
    const filter = new RotationRepeat<string>(15_962, [' the kitchen and', ' living room because'])
    for (const piece of [' the floor is really', ' dirty.', ' After I finish', ' cleaning,']) filter.oldSaid(piece)
    const kept = replay(filter, [
      ['kitchen', out('the kitchen and'), 21_011], ['k1', voice(), 21_011], ['k2', voice(120), 21_011],
      ['living', out(' living room,'), 21_011], ['l1', voice(), 21_011],
      ['because', out(' because we can walk'), 21_011], ['b1', voice(), 21_011], ['market', out(' to the market'), 21_011],
    ])
    // The last 850 ms of voice after the run may be the next piece's voice running ahead: kept.
    expect(kept).toEqual(['l1', 'because', 'b1', 'market'])
    expect(filter.dropped).toEqual(['the kitchen and', ' living room,'])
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
      .toEqual(['new'])
  })
  test('the fresh prefix is heard however the model batches it (Sol, round 5): every split of the same sentence', () => {
    const splits = (words: string[]): string[][] => {
      if (words.length <= 1) return [words]
      return splits(words.slice(1)).flatMap((rest) => [[words[0]!, ...rest], [words[0]! + rest[0]!, ...rest.slice(1)]])
    }
    const cases: [string, string[], boolean][] = [
      ['I will wash the dishes.', ['I', ' will', ' wash', ' the', ' clothes.'], false],
      ['我今天早上买了牛奶和鸡蛋。', [...'我今天早上买了面包。'], false],
      ['I will wash the dishes.', ['I', ' will', ' wash', ' the', ' dishes.'], true],
      ['我今天早上买了牛奶和鸡蛋。', [...'我今天早上买了牛奶和鸡蛋。'], true],
    ]
    for (const [old, words, repeat] of cases) {
      for (const pieces of splits(words)) {
        // Fresh words: delivered whole at any cadence (together, 300 ms and 1000 ms apart), whatever the split.
        for (const gap of [0, 300, 1000]) {
          const filter = new RotationRepeat<string>(0, [old])
          const kept = replay(filter, pieces.flatMap((piece, i): [string, ReplacementEvent, number][] => [[piece, out(piece), 100 + i * gap], [`${piece}~`, voice(), 100 + i * gap + 10]]))
          // Words heard of a replay (a lone punctuation mark kept with the voice after a dropped replay says nothing).
          const text = kept.filter((label) => !label.endsWith('~') && /\p{L}/u.test(label)).join('')
          if (!repeat) expect(kept.filter((label) => !label.endsWith('~')).join('')).toBe(words.join(''))
          else if (gap === 0) {
            // What is heard of a replay is never out of order: a prefix. Pieces too short to start a run far from the
            // end of the old words (one word, or fewer than three Han characters) are heard; when every piece but the
            // last is distinctive, the whole replay is dropped.
            expect(words.filter((piece) => /\p{L}/u.test(piece)).join('').replace(/[。.]/g, '').startsWith(text.replace(/[。.]/g, ''))).toBe(true)
            const distinctive = pieces.slice(0, -1).every((piece) => (/[a-z]/i.test(piece) ? piece.trim().split(' ').length >= 2 : [...piece.replace(/[^一-鿿]/g, '')].length >= 3))
            if (distinctive) expect(text).toBe('')
          }
        }
      }
    }
  })
  test('no item waits longer than the hold, counted from the oldest held piece (Sol, round 5)', () => {
    const filter = new RotationRepeat<string>(0, ['I will wash the dishes.'])
    expect(filter.deliver(out('I'), 'i', 0)).toEqual([])
    expect(filter.deliver(out(' will'), 'will', 1000)).toEqual([])
    expect(filter.deadline).toBe(REPEAT_HOLD_MS)
    expect(filter.flush(REPEAT_HOLD_MS)).toEqual(['i', 'will'])
  })
  test('a short Chinese piece far from the end of the old words is not held (council round 5, S-1)', () => {
    const filter = new RotationRepeat<string>(0, ['我们先吃饭，然后再打扫厨房，最后一起看电影。'])
    expect(filter.deliver(out('我们'), 'fresh', 1)).toEqual(['fresh'])
    // Near the end the same length may start a run: 电影 is the old words' last two characters.
    expect(new RotationRepeat<string>(0, ['我们先吃饭，然后再打扫厨房，最后一起看电影。']).deliver(out('电影。'), 'held', 1)).toEqual([])
  })
  // Council round 6 (Sol 3) and round 7 (A-1): matching words cannot tell a replay from new words that begin the same way
  // or say the same in other words; the replacement's own first input can. A replay translates audio it never heard.
  test("new words said again are heard whole however they are batched (Sol's case)", () => {
    for (const pieces of [['I will wash the dishes', ' tomorrow.'], ['I', ' will', ' wash', ' the', ' dishes', ' tomorrow.'], ['I will wash the dishes tomorrow.']]) {
      const filter = new RotationRepeat<string>(0, ['I will wash the dishes tonight.'])
      const events: [string, ReplacementEvent, number][] = [['i1', heard('我明天'), 1000], ['i2', heard('洗碗。'), 1900], ...pieces.flatMap((piece, index): [string, ReplacementEvent, number][] => [[piece, out(piece), 2400 + index * 300], [`${piece}~`, voice(), 2450 + index * 300]])]
      expect(replay(filter, events)).toEqual(events.map(([label]) => label))
    }
    const zh = new RotationRepeat<string>(0, ['我今晚洗碗。'])
    expect(replay(zh, [['i1', heard(' I will wash'), 1000], ['t1', out('我今晚'), 2000], ['t2', out('洗碗。'), 2300]])).toEqual(['i1', 't1', 't2'])
  })
  test("the reviewer's paraphrase is heard whole; output 300 ms before its input is heard whole too (rounds 7 and 8)", () => {
    const paraphrase = new RotationRepeat<string>(0, [' I will wash the dishes tonight.'])
    expect(replay(paraphrase, [['in', heard('碗明天再刷吧'), 3000], ['out1', out(' I will wash the dishes'), 4500], ['out2', out(' tomorrow.'), 5500]])).toEqual(['in', 'out1', 'out2'])
    // Absence of input is not proof of a replay: the confirmed run waits the grace with its voice, and the input comes.
    const late = new RotationRepeat<string>(0, [' I will wash the dishes tonight.'])
    expect(replay(late, [['out1', out(' I will wash the dishes'), 2500], ['out1~', voice(500), 2550], ['in', heard('我明天会洗碗'), 2800], ['out2', out(' tomorrow.'), 3500]]))
      .toEqual(['out1', 'out1~', 'in', 'out2'])
    expect(late.dropped).toEqual([])
    // Sol's round 8 case: voice before text, its input 300 ms later.
    const door = new RotationRepeat<string>(0, [' Please leave the door open tonight.'])
    expect(replay(door, [['v', voice(500), 2400], ['t', out(' Please leave the door open'), 2500], ['in', heard('请让门开着'), 2800]])).toEqual(['v', 't', 'in'])
    // Input after the grace (counted from the piece that confirmed the run): a replay.
    const tooLate = new RotationRepeat<string>(0, [' Please leave the door open tonight.'])
    expect(replay(tooLate, [['t', out(' Please leave the door open'), 2500], ['in', heard('请让门开着'), 3800], ['next', out(' for the cat.'), 4500]])).toEqual(['in', 'next'])
    expect(tooLate.dropped).toEqual([' Please leave the door open'])
    // What arrives behind a run that waits for its input waits with it, and is decided as before at the grace's end.
    const behind = new RotationRepeat<string>(0, [' Please leave the door open tonight.'])
    expect(behind.deliver(out(' Please leave the door open'), 't', 2500)).toEqual([])
    expect(behind.deliver(out(' for the cat.'), 'cat', 2900)).toEqual([])
    expect(behind.deadline).toBe(2500 + REPEAT_INPUT_GRACE_MS)
    expect(behind.flush(2500 + REPEAT_INPUT_GRACE_MS)).toEqual(['cat'])
    expect(behind.dropped).toEqual([' Please leave the door open'])
  })
  test('a replay before the replacement hears anything is dropped when no input comes within the grace; after it, heard', () => {
    const before = new RotationRepeat<string>(0, ['I will wash the dishes tonight.'])
    expect(replay(before, [['t1', out('I will wash the dishes'), 2400], ['t2', out(' tonight.'), 2700], ['i1', heard('我们一起'), 3700], ['t3', out(' Then we can go'), 4400]])).toEqual(['i1', 't3'])
    // The input 600 ms after it, within the grace: the replay is heard (a repeat, the least harm).
    const soon = new RotationRepeat<string>(0, ['I will wash the dishes tonight.'])
    expect(replay(soon, [['t1', out('I will wash the dishes'), 2400], ['t2', out(' tonight.'), 2700], ['i1', heard('我们一起'), 3000], ['t3', out(' Then we can go'), 3700]])).toEqual(['t1', 't2', 'i1', 't3'])
    const after = new RotationRepeat<string>(0, ['I will wash the dishes tonight.'])
    expect(replay(after, [['i1', heard('我们一起'), 1000], ['t1', out('I will wash the dishes'), 2400], ['t2', out(' tonight.'), 2700]])).toEqual(['i1', 't1', 't2'])
  })
  test('a sentence across the switch: the part said again is heard twice with the input within the grace, dropped after it', () => {
    const filter = new RotationRepeat<string>(0, ["This weekend, let's go"])
    expect(replay(filter, [['t1', out("This weekend, let's go"), 2200], ['i1', heard('超市买菜吧。'), 2300], ['t2', out(' to the supermarket to buy groceries.'), 2600]])).toEqual(['t1', 'i1', 't2'])
    const late = new RotationRepeat<string>(0, ["This weekend, let's go"])
    expect(replay(late, [['t1', out("This weekend, let's go"), 2200], ['i1', heard('超市买菜吧。'), 3500], ['t2', out(' to the supermarket to buy groceries.'), 3800]])).toEqual(['i1', 't2'])
  })
  test('what is held is delivered with the first output after the replacement hears new words', () => {
    const held = new RotationRepeat<string>(0, ['I will wash the dishes tonight.'])
    expect(held.deliver(out('I will'), 't1', 1000)).toEqual([])
    expect(held.deliver(heard('洗碗'), 'i1', 1100)).toEqual(['i1'])
    expect(held.deliver(out(' wash'), 't2', 1300)).toEqual(['t1', 't2'])
    expect(held.state).toBe('done')
  })
  test('the tail is bounded and the window ends the filter', () => {
    const tail = Array.from({ length: MAX_TAIL_UNITS }, (_, index) => ` w${index}`)
    expect(new RotationRepeat<string>(0, [' we can eat after', ...tail]).deliver(out('we can eat after'), 't', 1)).toEqual(['t'])
    const late = new RotationRepeat<string>(0, ['we can watch a movie'])
    expect(late.deliver(out('we can watch'), 'held', 9_000)).toEqual([])
    expect(late.deliver(out(' a movie'), 'after', 10_001)).toEqual(['held', 'after'])
  })
})
