// Who a recorded reaction is (learning-core.md, "Participation"): the live feed records the reaction's speaker as it
// would log the line (`loggedSpeaker`), so the owner's Chinese reaction counts as taking part once speaker recognition
// is sure of the owner's voice, and another roommate's does not.
import { describe, expect, test } from 'bun:test'
import type { SpeakerDecision, SpeakerInfo } from 'app-speakerid'
import { createLearningCore, createMemoryStorage, loadDictionary, OWNER_SPEAKER } from '../../core'
import type { LiveEvent } from '../../live/types'
import { TurnSpeakers } from '../../speakers/turnSpeakers'
import { LiveFeed } from '../liveFeed'

const speaker = (id: string, extra: Partial<SpeakerInfo> = {}): SpeakerInfo => ({
  id,
  number: Number(id.slice(4)),
  status: 'confirmed',
  isOwner: false,
  ownerConfidence: 0,
  ownerSource: 'none',
  englishSeconds: 0,
  chineseSeconds: 0,
  totalSeconds: 0,
  firstHeardAt: 0,
  lastHeardAt: 0,
  ...extra,
})
const decision = (utteranceId: string, speakerId: string): SpeakerDecision => ({
  segmentId: 1,
  utteranceId,
  startMs: 0,
  endMs: 3000,
  speakerId,
  status: 'confirmed',
  reason: 'match',
  confidence: 0.9,
  isOwner: false,
  ownerProbability: 0,
  speechSeconds: 3,
  isFinal: true,
  revisesEarlier: false,
  decidedAtMs: 3100,
})
const household = [speaker('spk-1', { isOwner: true, ownerConfidence: 0.9, ownerSource: 'auto' }), speaker('spk-2', { name: 'Lin' }), speaker('spk-3')]

function run(reactionVoice: string) {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} }, ownerKnown: () => true })
  const speakers = new TurnSpeakers()
  speakers.setSpeakers(household)
  speakers.addDecision(decision('u1', 'spk-2'))
  speakers.addDecision(decision('u2', reactionVoice))
  const feed = new LiveFeed({ core, speakerName: () => 'Lin', speakers, ownerUnknown: () => false, isOwnerVoice: (id) => id === 'spk-1' })
  const said = (id: string, text: string, timestampMs: number): LiveEvent => ({
    type: 'transcript',
    event: { utteranceId: id, role: 'source', session: 'en', language: 'zh-Hans', text, isFinal: true, timestampMs, speechStartMs: timestampMs - 2000 },
  })
  feed.handle(said('u1', '我给房东打了三次电话，他一直没接。', 3000))
  feed.handle(said('u2', '对对对，', 3700))
  feed.handle({
    type: 'reaction',
    event: {
      reactionId: 'r1', utteranceId: 'u2', language: 'zh', text: '对对对，', holderLanguage: 'zh', startMs: 3400, endMs: 3700, speechMs: 300, units: 3,
      isShort: true, overlapsHolder: false, holderResumed: true, afterQuestion: false, decision: 'reaction', voice: 'none', heldMs: 0, timestampMs: 4600,
    },
  })
  return core
}

describe("the owner's reaction in Chinese", () => {
  test("the owner's voice: recorded as the owner's, and the roommate's line it fell in counts as heard", () => {
    const core = run('spk-1')
    expect(core.log.get('u2')).toBeUndefined()
    expect(core.log.get('u1')?.acks).toMatchObject([{ id: 'u2', text: '对对对', language: 'zh', speaker: OWNER_SPEAKER }])
    expect(core.describeWord('房东').heardCount).toBe(1)
  })

  test("another roommate's voice: recorded as theirs, and the line stays held", () => {
    const core = run('spk-3')
    expect(core.log.get('u1')?.acks).toMatchObject([{ id: 'u2', text: '对对对', language: 'zh', speaker: 'spk-3' }])
    expect(core.describeWord('房东').heardCount).toBe(0)
  })
})
