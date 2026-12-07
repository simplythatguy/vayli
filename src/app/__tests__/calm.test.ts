// The calm transcript through the live feed, on the real learning core (docs/learning-core.md, "Calm transcript").
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../core'
import type { LiveEvent } from '../../live/types'
import { LiveFeed } from '../liveFeed'

const dictionary = loadDictionary()
const freshCore = () => createLearningCore({ dictionary, storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })

function say(feed: LiveFeed, id: string, side: 'owner' | 'roommate', zh: string, en: string, isFinal = true) {
  const send = (role: 'source' | 'translation', text: string, language: string) => {
    const event: LiveEvent = {
      type: 'transcript',
      event: { utteranceId: id, role, session: language === 'en' ? 'en' : 'zh-Hans', language, text, isFinal, timestampMs: 1000, speechStartMs: 0 },
    }
    feed.handle(event)
  }
  send(side === 'roommate' ? 'source' : 'translation', zh, 'zh-Hans')
  send(side === 'roommate' ? 'translation' : 'source', en, 'en')
}

describe('calm transcript in the live feed (core-driven)', () => {
  test('speaker line: the roommate on their first turn only, with the time at the start; "You" never', () => {
    const feed = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin', now: () => Date.UTC(2026, 11, 7, 3, 40) })
    say(feed, 'u1', 'roommate', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    say(feed, 'u2', 'owner', '对，我在家。', 'Yes, I am.')
    say(feed, 'u3', 'roommate', '牛奶是谁的？', 'Whose milk is it?')
    const [a, b, c] = feed.getLines()
    expect(a!.speaker).toMatch(/^Lin · \d{1,2}:\d{2} (AM|PM)$/)
    expect(b!.speaker).toBeUndefined()
    expect(c!.speaker).toBeUndefined()
  })

  test('a turn becomes the core chunks, each with its own English; closed chunks keep their object', () => {
    const feed = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin' })
    say(feed, 'u1', 'roommate', '冰箱里的牛奶是谁的？快过期了。如果', 'Whose milk is in the fridge? It’s about to expire.', false)
    const before = feed.getLines()[0]!.chunks!
    expect(before.length).toBeGreaterThanOrEqual(2)
    expect(before[0]!.words.map((w) => w.text + (w.trailing ?? '')).join('')).toBe('冰箱里的牛奶是谁的？')
    say(feed, 'u1', 'roommate', '冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。', 'Whose milk is in the fridge? It’s about to expire. If nobody wants it, I’ll throw it out tomorrow.')
    const after = feed.getLines()[0]!.chunks!
    if (before[0]!.closed) expect(after[0]).toBe(before[0]!) // a closed chunk is never rebuilt
    expect(after.every((c) => c.closed)).toBeTrue()
    expect(after.map((c) => c.words.map((w) => w.text + (w.trailing ?? '')).join('')).join('')).toBe('冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。')
    expect(after.map((c) => c.english).join(' ')).toContain('expire')
  })

  test('a roommate turn gets the core spotlight, and its gloss arrives only when revealed (the pause)', () => {
    const feed = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin' })
    say(feed, 'u1', 'roommate', '我做了红烧肉，做多了，你要不要吃一点？', 'I made braised pork and made too much. Do you want some?')
    const line = feed.getLines()[0]!
    const spot = line.words.filter((w) => w.spotlight === true)
    expect(spot.length).toBeLessThanOrEqual(1)
    expect(line.gloss).toBeUndefined()
    feed.revealGloss('u1')
    const after = feed.getLines()[0]!
    if (spot.length === 1) {
      // Only under the newest chunk: a gloss under an earlier one would push the chunks after it.
      const inLast = after.chunks!.at(-1)!.words.some((w) => w.id === spot[0]!.id)
      expect(after.gloss?.wordId).toBe(inLast ? spot[0]!.id : undefined)
      expect(after.glossVisible === true).toBe(inLast)
    }
  })

  test('a gloss shows only under the newest chunk of the newest turn', () => {
    const feed = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin' })
    say(feed, 'u1', 'roommate', '我做了红烧肉。', 'I made braised pork.')
    const spot = feed.getLines()[0]!.words.find((w) => w.spotlight === true)
    say(feed, 'u2', 'owner', '好啊，谢谢！', 'Sure, thanks!')
    feed.revealGloss('u1')
    expect(feed.getLines()[0]!.gloss).toBeUndefined()
    if (spot !== undefined) {
      const fresh = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin' })
      say(fresh, 'u1', 'roommate', '我做了红烧肉。', 'I made braised pork.')
      fresh.revealGloss('u1')
      expect(fresh.getLines()[0]!.gloss?.wordId).toBe(spot.id)
    }
  })

  test('the owner\'s turns never have a spotlight', () => {
    const feed = new LiveFeed({ core: freshCore(), speakerName: () => 'Lin' })
    say(feed, 'u1', 'owner', '好啊，我想吃一点。谢谢！', 'Sure, I’d love some. Thank you!')
    expect(feed.getLines()[0]!.words.some((w) => w.spotlight === true)).toBeFalse()
  })
})
