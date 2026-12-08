import { describe, expect, test } from 'bun:test'
import type { SpeakerDecision, SpeakerInfo } from 'app-speakerid'
import { attributeTurn, ownerState, speakerLabel, voicePolicy } from '../attribution'
import { TurnSpeakers } from '../turnSpeakers'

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

const decision = (utteranceId: string, speakerId: string | undefined, extra: Partial<SpeakerDecision> = {}): SpeakerDecision => ({
  segmentId: 1,
  utteranceId,
  startMs: 0,
  endMs: 3000,
  speakerId,
  status: speakerId === undefined ? 'unknown' : 'confirmed',
  reason: speakerId === undefined ? 'ambiguous' : 'match',
  confidence: speakerId === undefined ? 0 : 0.9,
  isOwner: false,
  ownerProbability: 0,
  speechSeconds: 3,
  isFinal: true,
  revisesEarlier: false,
  decidedAtMs: 3100,
  ...extra,
})

const me = speaker('spk-1', { isOwner: true, ownerConfidence: 0.9, ownerSource: 'auto' })
const lin = speaker('spk-2', { name: 'Lin' })
const wei = speaker('spk-3')
const household = [me, lin, wei]
const known = ownerState(household)

describe('attributeTurn', () => {
  test('the owner practising Chinese is on the owner side', () => {
    expect(attributeTurn(decision('u', 'spk-1', { isOwner: true }), 'zh', known)).toEqual({ side: 'owner', basis: 'speaker', speakerId: 'spk-1' })
  })

  test('a roommate speaking English is on the roommate side', () => {
    expect(attributeTurn(decision('u', 'spk-2'), 'en', known).side).toBe('roommate')
  })

  test('unknown, provisional or unsure voices fall back to the language', () => {
    expect(attributeTurn(decision('u', undefined), 'zh', known)).toEqual({ side: 'roommate', basis: 'language' })
    expect(attributeTurn(decision('u', 'spk-1', { status: 'provisional' }), 'zh', known).basis).toBe('language')
    expect(attributeTurn(decision('u', 'spk-1', { confidence: 0.5 }), 'zh', known).basis).toBe('language')
    expect(attributeTurn(undefined, 'en', known)).toEqual({ side: 'owner', basis: 'language' })
  })

  test('without a surely known owner, the language decides', () => {
    const unsure = ownerState([speaker('spk-1', { isOwner: true, ownerConfidence: 0.6 }), lin])
    expect(attributeTurn(decision('u', 'spk-1'), 'zh', unsure)).toEqual({ side: 'roommate', basis: 'language' })
  })
})

describe('voicePolicy (never voice a translation back to its speaker)', () => {
  test("the owner's Chinese is not translated into the owner's ear", () => {
    expect(voicePolicy(decision('u', 'spk-1', { isOwner: true }), 'zh', known)).toEqual({ muteEnglish: true, muteChinese: false })
  })

  test("a roommate's English is not read back to them in Chinese", () => {
    expect(voicePolicy(decision('u', 'spk-2'), 'en', known)).toEqual({ muteEnglish: false, muteChinese: true })
  })

  test('the normal directions are never muted', () => {
    expect(voicePolicy(decision('u', 'spk-1', { isOwner: true }), 'en', known)).toEqual({ muteEnglish: false, muteChinese: false })
    expect(voicePolicy(decision('u', 'spk-2'), 'zh', known)).toEqual({ muteEnglish: false, muteChinese: false })
  })

  test('nothing is muted when unsure', () => {
    const open = { muteEnglish: false, muteChinese: false }
    expect(voicePolicy(decision('u', undefined), 'zh', known)).toEqual(open)
    // The engine sets `isOwner` on every owner match, however weak (bab54d7): the 0.8 confidence bar decides.
    expect(voicePolicy(decision('u', 'spk-1', { isOwner: true, confidence: 0.75 }), 'zh', known)).toEqual(open)
    expect(voicePolicy(decision('u', 'spk-1', { isOwner: true, confidence: 0.5 }), 'zh', known)).toEqual(open)
    expect(voicePolicy(decision('u', 'spk-1', { isOwner: false }), 'zh', known)).toEqual(open)
    expect(voicePolicy(decision('u', 'spk-2', { status: 'provisional' }), 'en', known)).toEqual(open)
    expect(voicePolicy(decision('u', 'spk-2'), 'en', { ownerConfidence: 0 })).toEqual(open)
  })
})

describe('speakerLabel', () => {
  test('names, numbers, and nothing for the owner or a provisional voice', () => {
    expect(speakerLabel(lin)).toBe('Lin')
    expect(speakerLabel(wei)).toBe('Speaker 3')
    expect(speakerLabel(me)).toBeUndefined()
    expect(speakerLabel(speaker('spk-4', { status: 'provisional' }))).toBeUndefined()
    expect(speakerLabel(undefined)).toBeUndefined()
  })
})

describe('TurnSpeakers: late and corrected identities', () => {
  test('a decision arriving after the turn opened adds its label; the side stays', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    const opened = turns.openTurn('t1', 'u1', 'zh')
    expect(opened).toEqual({ turnId: 't1', side: 'roommate', basis: 'language', speakerId: undefined, label: undefined })
    expect(turns.addDecision(decision('u1', 'spk-3'))).toEqual([{ turnId: 't1', label: 'Speaker 3' }])
    expect(turns.turn('t1')?.side).toBe('roommate')
  })

  test('a late decision that the owner spoke never flips a turn already on screen', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.openTurn('t1', 'u1', 'zh')
    turns.addDecision(decision('u1', 'spk-1', { isOwner: true }))
    expect(turns.turn('t1')).toMatchObject({ side: 'roommate', speakerId: 'spk-1', label: undefined })
  })

  test('a decision known before the turn opens decides its side', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.addDecision(decision('u1', 'spk-1', { isOwner: true, isFinal: false }))
    expect(turns.openTurn('t1', 'u1', 'zh')).toMatchObject({ side: 'owner', basis: 'speaker' })
  })

  test('an early decision never overrides a final one', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.openTurn('t1', 'u1', 'zh')
    turns.addDecision(decision('u1', 'spk-2'))
    expect(turns.addDecision(decision('u1', 'spk-3', { isFinal: false }))).toEqual([])
    expect(turns.turn('t1')?.label).toBe('Lin')
  })

  test('a final decision that revises the early one replaces the label', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.addDecision(decision('u1', 'spk-2', { isFinal: false }))
    turns.openTurn('t1', 'u1', 'zh')
    expect(turns.addDecision(decision('u1', 'spk-3', { revisesEarlier: true }))).toEqual([{ turnId: 't1', label: 'Speaker 3' }])
  })

  test('merge relabels turns of the merged voice; forget removes the label but keeps the side', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.openTurn('t1', 'u1', 'zh')
    turns.addDecision(decision('u1', 'spk-3'))
    turns.setSpeakers([me, lin])
    expect(turns.applyChange({ kind: 'merged', speakerId: 'spk-3', intoId: 'spk-2', ownerConfidence: 0, timestampMs: 0 })).toEqual([{ turnId: 't1', label: 'Lin' }])
    expect(turns.applyChange({ kind: 'forgotten', speakerId: 'spk-2', ownerConfidence: 0, timestampMs: 0 })).toEqual([{ turnId: 't1', label: undefined }])
    expect(turns.turn('t1')?.side).toBe('roommate')
  })

  test('a rename reaches the turns on screen', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.openTurn('t1', 'u1', 'zh')
    turns.addDecision(decision('u1', 'spk-3'))
    expect(turns.setSpeakers([me, lin, { ...wei, name: 'Wei' }])).toEqual([{ turnId: 't1', label: 'Wei' }])
  })

  test('a turn of several utterances takes the voice with the most sure speech', () => {
    const turns = new TurnSpeakers()
    turns.setSpeakers(household)
    turns.openTurn('t1', 'u1', 'zh')
    turns.addDecision(decision('u1', 'spk-2', { speechSeconds: 1.2 }))
    turns.extendTurn('t1', 'u2')
    expect(turns.addDecision(decision('u2', 'spk-3', { speechSeconds: 4 }))).toEqual([{ turnId: 't1', label: 'Speaker 3' }])
  })
})

describe('app-speakerid under Bun', () => {
  test('the stand-in reports itself unavailable and decides nothing', async () => {
    const { SpeakerId } = await import('app-speakerid')
    const speakers = new SpeakerId()
    expect(speakers.isAvailable).toBe(false)
    const d = await speakers.addSegment(new ArrayBuffer(0), 0, 100, { isFinal: true, overlap: false, budsInEar: false })
    expect(d.status).toBe('unknown')
  })
})
