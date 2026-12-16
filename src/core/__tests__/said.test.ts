// "You said it" (calm transcript 11.6) and the participation rule (11.9), through the public core API.
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, OWNER_SPEAKER } from '../index'
import { PARTICIPATION_WINDOW_MS } from '../knowledge'
import { wordSheetModel } from '../../screens/live/wordSheetModel'
import type { TranscriptLineData } from '../../ui'
import { manualScheduler, type TestClock } from './helpers'

const MINUTE = 60 * 1000
const dictionary = loadDictionary()

/** 9:42 PM local time, so the fact line's clock reads the same in any time zone. */
const EVENING = new Date(2026, 11, 7, 21, 42).getTime()

function setup(options: { ownerKnown?: boolean; start?: number } = {}) {
  const storage = createMemoryStorage()
  const clock: TestClock = {
    now: options.start ?? EVENING,
    advance(ms) {
      clock.now += ms
    },
  }
  const core = createLearningCore({
    dictionary,
    storage,
    writeScheduler: manualScheduler,
    srs: { enableFuzz: false },
    now: () => clock.now,
    ownerKnown: () => options.ownerKnown ?? true,
  })
  let next = 0
  /** Logs a line said now by `speaker` and returns its id. */
  const say = (speaker: string, text: string, language: 'zh' | 'en' = 'zh') => {
    const id = `u${++next}`
    core.finalizeUtterance({ id, time: clock.now, speaker, language, text })
    return id
  }
  /** The word's review cards, due or not (asked a year ahead, then the clock is put back), listen first. */
  const cardsOf = (word: string) => {
    clock.advance(YEAR)
    const cards = core.dueCards({ newLimit: Infinity }).filter((card) => card.text === word)
    clock.advance(-YEAR)
    return cards.sort((a, b) => a.direction.localeCompare(b.direction))
  }
  return { core, storage, clock, say, cardsOf }
}

const YEAR = 365 * 24 * 60 * MINUTE

describe('You said it', () => {
  test('the owner says a deck word once: both its cards move further out, the fact line has the time, no review is counted', () => {
    const { core, clock, say, cardsOf } = setup()
    core.practise('冰箱')
    const before = cardsOf('冰箱')
    expect(before.map((card) => card.stage)).toEqual(['new', 'new'])
    say(OWNER_SPEAKER, '冰箱里还有饺子吗？')

    const after = core.describeWord('冰箱')
    expect(after.saidAt).toBe(EVENING)
    // Both cards were rated Good: out of "new", due later than they were.
    clock.advance(24 * 60 * MINUTE)
    const moved = cardsOf('冰箱')
    expect(moved.map((card) => card.stage)).toEqual(['learning', 'learning'])
    for (const card of moved) expect(card.due).toBeGreaterThan(before.find((b) => b.id === card.id)!.due)
    expect(core.summary().reviewedToday).toBe(0)

    expect(wordSheetModel(core, { text: '冰箱' }, EVENING + MINUTE).said).toBe('You said it, 9:42 PM')
  })

  test('twice: the second time moves the review out again and the fact line shows the latest time', () => {
    const { core, clock, say, cardsOf } = setup()
    core.practise('冰箱')
    say(OWNER_SPEAKER, '冰箱坏了。')
    const once = cardsOf('冰箱').map((card) => card.due)
    clock.advance(30 * MINUTE)
    say(OWNER_SPEAKER, '我明天买一个新冰箱。')
    const twice = cardsOf('冰箱')
    for (const [i, card] of twice.entries()) expect(card.due).toBeGreaterThan(once[i]!)
    expect(twice.every((card) => card.stage === 'review')).toBe(true)
    expect(core.describeWord('冰箱').saidAt).toBe(EVENING + 30 * MINUTE)
    expect(wordSheetModel(core, { text: '冰箱' }, clock.now).said).toBe('You said it, 10:12 PM')
    // The next day the fact line names the day.
    expect(wordSheetModel(core, { text: '冰箱' }, clock.now + 24 * 60 * MINUTE).said).toBe('You said it, yesterday')
  })

  test('a long line: every word in it is said, each once however often it repeats', () => {
    const { core, say, cardsOf } = setup()
    for (const word of ['冰箱', '超市', '牛奶']) core.practise(word)
    say(OWNER_SPEAKER, '冰箱里没有牛奶了，我下班以后去超市买牛奶，顺便买点水果，你要不要什么？牛奶要大瓶的还是小瓶的？')
    for (const word of ['冰箱', '超市', '牛奶']) {
      expect(core.describeWord(word).saidAt).toBe(EVENING)
      expect(cardsOf(word).map((card) => card.reps)).toEqual([1, 1])
    }
    for (const word of ['下班', '水果', '顺便']) expect(core.describeWord(word).saidAt).toBe(EVENING)
    // A word not in the deck has no review to move; it still remembers being said.
    expect(cardsOf('水果')).toEqual([])
  })

  test('a roommate saying the word is not the owner saying it', () => {
    const { core, say, cardsOf } = setup()
    core.practise('冰箱')
    say('S2', '冰箱坏了。')
    expect(core.describeWord('冰箱').saidAt).toBeNull()
    expect(cardsOf('冰箱').map((card) => card.reps)).toEqual([0, 0])
    expect(wordSheetModel(core, { text: '冰箱' }).said).toBeUndefined()
  })

  test('misrecognised as someone else, then corrected to the owner: it fires on the correction, and back again takes the time away', () => {
    const { core, say, cardsOf } = setup()
    core.practise('冰箱')
    const id = say('S1', '冰箱坏了。')
    expect(core.describeWord('冰箱').saidAt).toBeNull()
    expect(cardsOf('冰箱').map((card) => card.reps)).toEqual([0, 0])

    core.log.update(id, { speaker: OWNER_SPEAKER })
    expect(core.describeWord('冰箱').saidAt).toBe(EVENING)
    expect(cardsOf('冰箱').map((card) => card.reps)).toEqual([1, 1])
    // The same correction again changes nothing.
    core.log.update(id, { speaker: OWNER_SPEAKER })
    expect(cardsOf('冰箱').map((card) => card.reps)).toEqual([1, 1])

    core.log.update(id, { speaker: 'S1' })
    expect(core.describeWord('冰箱').saidAt).toBeNull()
  })

  test("a Chinese word inside the owner's English is said (11.4), with or without speaker recognition", () => {
    const { core, say, cardsOf } = setup({ ownerKnown: false })
    core.practise('酱油')
    say(OWNER_SPEAKER, 'Can you get me some 酱油?', 'en')
    expect(core.describeWord('酱油').saidAt).toBe(EVENING)
    expect(cardsOf('酱油').map((card) => card.reps)).toEqual([1, 1])
  })

  test("deleting the owner's line takes the time away; an earlier line of theirs keeps its own", () => {
    const { core, clock, say } = setup()
    say(OWNER_SPEAKER, '冰箱坏了。')
    clock.advance(MINUTE)
    const later = say(OWNER_SPEAKER, '冰箱真的坏了。')
    expect(core.describeWord('冰箱').saidAt).toBe(EVENING + MINUTE)
    core.log.remove([later])
    expect(core.describeWord('冰箱').saidAt).toBe(EVENING)
  })

  test("the sheet opened on the owner's own line does not repeat its time", () => {
    const { core, say } = setup()
    say(OWNER_SPEAKER, '冰箱坏了。')
    const line = { source: 'owner', startedAt: EVENING, words: [] } as unknown as TranscriptLineData
    expect(wordSheetModel(core, { text: '冰箱', source: { line, speaker: 'You' } }).said).toBeUndefined()
  })
})

describe('participation', () => {
  test('roommates talking to each other with the owner silent: nothing counts toward heard', () => {
    const { core, clock, say } = setup()
    for (let i = 0; i < 10; i++) {
      say(i % 2 === 0 ? 'S1' : 'S2', '饺子好吃吗？')
      clock.advance(MINUTE)
    }
    expect(core.describeWord('饺子').heardCount).toBe(0)
    expect(core.getState('饺子')).toBe('new')
    // Still in the log, still searchable.
    expect(core.log.byWord('饺子').length).toBe(10)
  })

  test('the owner speaking counts the lines within 2 minutes before it, and lines within 2 minutes after it count at once', () => {
    const { core, clock, say } = setup()
    // Roommate lines at 0, 1, 2, 3 and 4 minutes; the owner at 4 minutes 30.
    for (let i = 0; i < 5; i++) {
      say('S1', '饺子好吃吗？')
      clock.advance(MINUTE)
    }
    expect(core.describeWord('饺子').heardCount).toBe(0)
    clock.advance(-MINUTE / 2)
    say(OWNER_SPEAKER, 'Yes, really good.', 'en')
    // The lines at 3 and 4 minutes are within 2 minutes of 4:30; those at 0, 1 and 2 are not.
    expect(core.describeWord('饺子').heardCount).toBe(2)
    clock.advance(90 * 1000)
    say('S1', '饺子还有吗？')
    expect(core.describeWord('饺子').heardCount).toBe(3)
    expect(core.getState('饺子')).toBe('heard')
  })

  test('the window is 2 minutes, inclusive', () => {
    const { core, clock, say } = setup()
    say(OWNER_SPEAKER, 'Hi.', 'en')
    clock.advance(PARTICIPATION_WINDOW_MS)
    say('S1', '饺子好吃吗？')
    expect(core.describeWord('饺子').heardCount).toBe(1)
    clock.advance(1000)
    say('S1', '饺子好吃吗？')
    expect(core.describeWord('饺子').heardCount).toBe(1)
  })

  test("the owner's own Chinese counts, and counts the talk around it", () => {
    const { core, clock, say } = setup()
    say('S1', '饺子好吃吗？')
    clock.advance(MINUTE)
    say(OWNER_SPEAKER, '饺子很好吃。')
    expect(core.describeWord('饺子').heardCount).toBe(2)
  })

  test('the speaker patch: an owner line logged as a roommate is corrected, and the held talk around it counts', () => {
    const { core, clock, say } = setup()
    say('S1', '饺子好吃吗？')
    clock.advance(MINUTE)
    const mine = say('S2', '好吃，我还要饺子。')
    expect(core.describeWord('饺子').heardCount).toBe(0)
    core.log.update(mine, { speaker: OWNER_SPEAKER })
    expect(core.describeWord('饺子').heardCount).toBe(2)
    // A second correction does not count anything twice.
    core.log.update(mine, { speaker: 'S2' })
    core.log.update(mine, { speaker: OWNER_SPEAKER })
    expect(core.describeWord('饺子').heardCount).toBe(2)
  })

  test("the owner's English reaction recorded on a line counts the talk around it", () => {
    const { core, clock, say } = setup()
    const story = say('S1', '饺子好吃吗？')
    clock.advance(MINUTE)
    say('S1', '我妈妈包的饺子最好吃。')
    expect(core.describeWord('饺子').heardCount).toBe(0)
    core.log.update(story, { acks: [{ id: 'r1', text: 'yeah', language: 'en', chunk: 0 }] })
    expect(core.describeWord('饺子').heardCount).toBe(2)
  })

  test('deleting a held line takes back nothing; deleting a counted one takes back its count', () => {
    const { core, clock, say } = setup()
    const silent = say('S1', '饺子好吃吗？')
    clock.advance(10 * MINUTE)
    say(OWNER_SPEAKER, 'Dumplings?', 'en')
    clock.advance(MINUTE)
    const counted = say('S1', '饺子，我包的。')
    expect(core.describeWord('饺子').heardCount).toBe(1)
    core.log.remove([silent])
    expect(core.describeWord('饺子').heardCount).toBe(1)
    core.log.remove([counted])
    expect(core.describeWord('饺子').heardCount).toBe(0)
  })

  test('a held line stays held after a restart and is counted when the owner then speaks', () => {
    const storage = createMemoryStorage()
    const make = (time: number) =>
      createLearningCore({ dictionary, storage, writeScheduler: manualScheduler, srs: { enableFuzz: false }, now: () => time, ownerKnown: () => true })
    const first = make(EVENING)
    first.finalizeUtterance({ id: 'a', time: EVENING, speaker: 'S1', language: 'zh', text: '饺子好吃吗？' })
    first.flush()
    const second = make(EVENING + MINUTE)
    expect(second.describeWord('饺子').heardCount).toBe(0)
    second.finalizeUtterance({ id: 'b', time: EVENING + MINUTE, speaker: OWNER_SPEAKER, language: 'en', text: 'Very good.' })
    expect(second.describeWord('饺子').heardCount).toBe(1)
  })

  test('before speaker recognition knows the owner, every line counts as before', () => {
    const { core, clock, say } = setup({ ownerKnown: false })
    for (let i = 0; i < 3; i++) {
      say('S1', '饺子好吃吗？')
      clock.advance(5 * MINUTE)
    }
    expect(core.describeWord('饺子').heardCount).toBe(3)
  })
})

