import { describe, expect, test } from 'bun:test'
import { createTestCore } from './helpers'

const leads = (line: { getSnapshot(): { chunks: readonly { lead: { text: string; partial: string } }[] } }) => line.getSnapshot().chunks.map((chunk) => `${chunk.lead.text}${chunk.lead.partial}`.trim())

describe('read-back text is not a translation (gap 4)', () => {
  test("ZH reads back the roommate's 几点？ after translating the owner's sentence: shown and logged without it", () => {
    const { core } = createTestCore()
    // The roommate said the same sentence in Chinese 12 s earlier: a real translation that equals it is kept.
    const earlier = core.createLiveLine('u1')
    earlier.updateSaid('我明天要去机场接我妈妈。', { at: 1000, final: true })
    const owner = core.createLiveLine('u5', { said: 'en' })
    owner.updateSaid('I am going to the airport tomorrow', { at: 14_300 })
    owner.updateSaid('I am going to the airport tomorrow to pick up my mom.', { at: 16_300 })
    owner.updateTranslation('zh', '我明天要去机场', { at: 15_900 })
    owner.updateTranslation('zh', '我明天要去机场接我妈妈。', { at: 17_100 })
    // The roommate's short reply arrives as its own utterance; ZH then reads it back inside the owner's stream.
    core.acks.update({ id: 'u6', language: 'zh', text: '几点？', final: true, speechStartMs: 16_550, speechEndMs: 17_060, atMs: 17_600 })
    owner.updateTranslation('zh', '我明天要去机场接我妈妈。几', { at: 18_000 })
    // Held back while it may still be a copy: nothing of it shows.
    expect(owner.translationText('zh')).toBe('我明天要去机场接我妈妈。')
    owner.updateTranslation('zh', '我明天要去机场接我妈妈。几点？', { at: 18_400 })
    owner.updateSaid('I am going to the airport tomorrow to pick up my mom.', { at: 19_000, final: true })
    owner.updateTranslation('zh', '我明天要去机场接我妈妈。几点？', { at: 20_500, final: true })
    expect(owner.translationText('zh')).toBe('我明天要去机场接我妈妈。')
    expect(owner.readBack('zh')).toBe('几点？')
    expect(leads(owner)).toEqual(['我明天要去机场接我妈妈。'])
    expect(owner.getSnapshot().text).toBe('我明天要去机场接我妈妈。')
    const logged = core.finalizeUtterance({ id: 'u5', time: Date.UTC(2026, 11, 7, 9), speaker: 'owner', language: 'en', text: 'I am going to the airport tomorrow to pick up my mom.', translation: '我明天要去机场接我妈妈。几点？', line: owner })
    expect(logged?.translation).toBe('我明天要去机场接我妈妈。')
  })

  test('a turn that switches language: each session reading back the part said in its own language is dropped', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine('m1')
    line.updateSaid('我刚下班， so tired, man.', { at: 1000, final: true })
    line.updateTranslation('zh', '我刚下班，累死了，哥们。', { at: 2500, final: true })
    line.updateTranslation('en', 'I just got off work, so tired, man.', { at: 2600, final: true })
    expect(line.translationText('zh')).toBe('累死了，哥们。')
    expect(line.readBack('zh')).toBe('我刚下班，')
    expect(line.translationText('en')).toBe('I just got off work, ')
    expect(line.readBack('en')).toBe('so tired, man.')
    expect(leads(line)).toEqual(['I just got off work,', 'so tired, man.'])
    expect(line.getSnapshot().chunks[1]!.secondary.text).toBe('累死了，哥们。')
  })

  test('a real translation that shares words with what was just said is kept', () => {
    const { core } = createTestCore()
    const roommate = core.createLiveLine('r1')
    roommate.updateSaid('我们应该再给他打个电话。好的。', { at: 1000, final: true })
    const owner = core.createLiveLine('o1', { said: 'en' })
    owner.updateSaid('Okay. We should call him again tomorrow.', { at: 2000, final: true })
    owner.updateTranslation('zh', '好的。我们应该明天再给他打电话。', { at: 3000, final: true })
    // 好的 equals the roommate's own 好的 said a second earlier, but it is the translation this line still owed.
    expect(owner.translationText('zh')).toBe('好的。我们应该明天再给他打电话。')
    expect(owner.readBack('zh')).toBe('')
    // The same with the said text in the other order, and the translation of a reused phrase 4.4 s later.
    const later = core.createLiveLine('o2', { said: 'en' })
    later.updateSaid('We should call him again.', { at: 5400, final: true })
    later.updateTranslation('zh', '我们应该再给他打个电话。', { at: 6400, final: true })
    expect(later.translationText('zh')).toBe('我们应该再给他打个电话。')
  })

  test('the speaker going on in the same clause as a copy keeps the whole clause once it differs', () => {
    const { core } = createTestCore()
    const roommate = core.createLiveLine('r2')
    roommate.updateSaid('你明天上午在家吗？', { at: 1000, final: true })
    const owner = core.createLiveLine('o3', { said: 'en' })
    owner.updateSaid('Are you home tomorrow? I can bring the package.', { at: 1500, final: true })
    owner.updateTranslation('zh', '你明天', { at: 2000 })
    // Not held back: the owner's English is still owed its translation, so this cannot be a read-back.
    expect(owner.translationText('zh')).toBe('你明天')
    owner.updateTranslation('zh', '你明天上午在家吗？', { at: 2400 })
    owner.updateTranslation('zh', '你明天上午在家吗？我可以把包裹带过去。', { at: 3200, final: true })
    // Owed: the owner's English before the copy is not translated yet, so this is the translation, not a read-back.
    expect(owner.translationText('zh')).toBe('你明天上午在家吗？我可以把包裹带过去。')
    const other = core.createLiveLine('o4', { said: 'en' })
    other.updateSaid('I can bring the package.', { at: 5000, final: true })
    other.updateTranslation('zh', '我可以把', { at: 5600 })
    other.updateTranslation('zh', '我可以把包裹带过去。', { at: 6000, final: true })
    expect(other.translationText('zh')).toBe('我可以把包裹带过去。')
  })
})
