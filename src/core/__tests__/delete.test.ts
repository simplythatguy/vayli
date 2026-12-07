import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, phraseCandidates, type WordStateChange } from '../index'
import { createTestCore } from './helpers'

const MINUTE = 60 * 1000

const LINES = [
  { id: 'a', speaker: 'S1', text: '冰箱里还有饺子，你饿了就自己煮一点吧。', translation: 'There are dumplings in the fridge.', audioPath: 'clips/a.m4a' },
  { id: 'b', speaker: 'S2', text: '房租这个月十五号交给房东。', translation: 'Rent goes to the landlord on the 15th.', audioPath: 'clips/b.m4a' },
  { id: 'c', speaker: 'S1', text: '饺子好吃吗？', translation: 'Are the dumplings good?' },
  { id: 'd', speaker: 'S1', text: '我们一起吃饺子吧', translation: "Let's eat dumplings together", audioPath: 'clips/d.m4a' },
]

function logLines(core: ReturnType<typeof createTestCore>['core'], clock: ReturnType<typeof createTestCore>['clock']) {
  for (const line of LINES) {
    core.finalizeUtterance({ ...line, time: clock.now, language: 'zh' })
    clock.advance(MINUTE)
  }
  core.finalizeUtterance({ id: 'e', time: clock.now, speaker: 'owner', language: 'en', text: 'Who took my charger?', translation: '谁拿了我的充电器？' })
}

/** Every key and value in raw storage, for scanning. */
const everything = (storage: ReturnType<typeof createMemoryStorage>) => Array.from(storage.map, ([key, value]) => key + '\u0000' + value).join('\n')

describe('deleting conversation lines', () => {
  test('remove(ids) deletes the lines, their index entries and returns their clip paths', () => {
    const { core, storage, clock } = createTestCore()
    logLines(core, clock)
    const removed = core.log.remove(['a', 'b', 'missing'])
    expect(removed.ids).toEqual(['a', 'b'])
    expect([...removed.clipPaths].sort()).toEqual(['clips/a.m4a', 'clips/b.m4a'])
    expect(core.log.get('a')).toBeUndefined()
    expect(core.log.get('b')).toBeUndefined()
    expect(core.log.bySpeaker('S2')).toEqual([])
    expect(core.log.bySpeaker('S1').map((u) => u.id)).toEqual(['c', 'd'])
    expect(core.log.byWord('饺子').map((u) => u.id)).toEqual(['c', 'd'])
    expect(core.log.byWord('房租')).toEqual([])
    expect(core.log.byDay(clock.now).map((u) => u.id)).toEqual(['c', 'd', 'e'])
    core.flush()
    const raw = everything(storage)
    expect(raw).not.toContain('房东')
    expect(raw).not.toContain('landlord')
    expect(raw).not.toContain('clips/a.m4a')
    expect(storage.map.has('l/s/S2')).toBe(false)
  })

  test('remove survives a restart: a new core over the same storage no longer has the lines', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    logLines(first.core, first.clock)
    first.core.flush()
    first.core.log.remove(['d'])
    const second = createTestCore({ storage })
    expect(second.core.log.get('d')).toBeUndefined()
    expect(second.core.log.byWord('饺子').map((u) => u.id)).toEqual(['a', 'c'])
  })

  test('heard counts that came from deleted lines are taken back, and live lines see the new state', () => {
    const { core, clock } = createTestCore()
    logLines(core, clock)
    expect(core.getState('饺子')).toBe('heard') // in a, c, d
    expect(core.describeWord('饺子').heardCount).toBe(3)
    const changes: WordStateChange[] = []
    core.onWordStateChange((batch) => changes.push(...batch))
    const line = core.createLiveLine()
    line.update('饺子')
    const before = line.getSnapshot().words[0]
    core.log.remove(['d'])
    expect(core.describeWord('饺子').heardCount).toBe(2)
    expect(core.getState('饺子')).toBe('new')
    expect(changes.some((c) => c.word === '饺子' && c.from === 'heard' && c.to === 'new')).toBe(true)
    expect(line.getSnapshot().words[0]).not.toBe(before)
    expect(line.getSnapshot().words[0]?.state).toBe('new')
  })

  test('words the owner marked or saved keep that state when their lines go', () => {
    const { core, clock } = createTestCore()
    logLines(core, clock)
    core.markKnown('房租')
    core.practise('冰箱')
    core.log.clear()
    expect(core.getState('房租')).toBe('known')
    expect(core.getState('冰箱')).toBe('practising')
    expect(core.describeWord('冰箱').heardCount).toBe(0)
  })

  test('phrases heard only in deleted lines leave the phrase bank; phrases still heard stay', () => {
    const { core, clock } = createTestCore()
    logLines(core, clock)
    core.finalizeUtterance({ id: 'f', time: clock.now, speaker: 'S2', language: 'zh', text: '饺子好吃吗？' })
    expect(core.topPhrases(50).find((p) => p.text === '饺子好吃吗')?.count).toBe(2)
    core.log.remove(['c', 'b'])
    const texts = core.topPhrases(50).map((p) => p.text)
    expect(texts).not.toContain('房租这个月十五号交给房东')
    const kept = core.topPhrases(50).find((p) => p.text === '饺子好吃吗')
    expect(kept?.count).toBe(1)
    expect(kept?.utteranceIds).toEqual(['f'])
  })

  test('clear({ before }) deletes only older lines', () => {
    const { core, clock } = createTestCore()
    logLines(core, clock)
    const cutoff = core.log.get('c')!.time
    const removed = core.log.clear({ before: cutoff })
    expect([...removed.ids].sort()).toEqual(['a', 'b'])
    expect(core.log.get('c')).toBeDefined()
    expect(core.log.days()).toHaveLength(1)
  })

  test('deleting everything leaves no transcript text, translation, clip path or phrase in storage', () => {
    const { core, storage, clock } = createTestCore()
    logLines(core, clock)
    core.flush()
    const removed = core.log.clear()
    expect([...removed.ids].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect([...removed.clipPaths].sort()).toEqual(['clips/a.m4a', 'clips/b.m4a', 'clips/d.m4a'])
    core.flush()
    const raw = everything(storage)
    for (const line of LINES) {
      const fragments = [line.text, line.translation, ...(line.audioPath === undefined ? [] : [line.audioPath]), ...phraseCandidates(core.split(line.text))]
      for (const fragment of fragments) expect(raw).not.toContain(fragment)
      // No word of a deleted line is left behind either (nothing was marked or saved).
      for (const word of core.split(line.text).filter((token) => token.learnable)) expect(raw).not.toContain('k/w/' + word.text + '\u0000')
    }
    expect(raw).not.toContain('charger')
    expect(raw).not.toContain('充电器')
    expect(core.log.days()).toEqual([])
    expect(core.topPhrases(50)).toEqual([])
  })

  test('deleting asks the storage to compact when it can, so removed values are not left in its file', () => {
    let compacted = 0
    const storage = Object.assign(createMemoryStorage(), { compact: () => compacted++ })
    const { core, clock } = createTestCore({ storage })
    logLines(core, clock)
    core.log.remove(['a'])
    expect(compacted).toBe(1)
    expect(storage.map.has('l/u/a')).toBe(false) // flushed before compacting
  })
})
