import '../../screens/learn/__tests__/nativeHarness'
// The screen splits a turn where the core does (round 2, R2-CORE: a sentence end closes its chunk at once). The live
// feed maps the core's chunks one to one and the stager only paces them, so Live's chunks are the core's, as in History.
import { describe, expect, test } from 'bun:test'
import { StagedFeed } from '../stage'

describe('Live splits where the core does', () => {
  test('live-03: the milk turn is one chunk per sentence, in the feed and on the stage', async () => {
    const { createFixtureSession } = await import('../../screens/live/fixtures')
    const { session } = createFixtureSession('live-03-speaking')
    const milk = session.feed.getLines().at(-1)!
    const chunks = milk.chunks!
    // Three finished sentences, three chunks, each with its own English; then the sentence still being said.
    expect(chunks.map((c) => [c.words.map((w) => w.text).join(''), c.english, c.closed])).toEqual([
      ['冰箱里的牛奶是谁的', 'Whose milk is in the fridge?', true],
      ['快过期了', 'It’s about to expire.', true],
      ['如果没人要我明天就扔了', 'If nobody wants it, I’ll throw it out tomorrow.', true],
      ['你要是喝的话', '', false],
    ])
    // Everything already there when the stager starts is shown as it is: the same chunks.
    const staged = new StagedFeed({ getLines: () => session.feed.getLines(), subscribe: (fn) => session.feed.subscribe(() => fn()) })
    expect(staged.getLines().at(-1)!.chunks!.map((c) => c.id)).toEqual(chunks.map((c) => c.id))
    session.dispose()
  })
})
