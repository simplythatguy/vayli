// What `app-speakerid` exports under Bun (unit tests): Bun cannot load the native runtime, so the
// class is an inert stand-in with the same shape, reporting itself unavailable. The app's bundler
// never selects this file. Selected by the "bun" export condition in package.json.
import type { SegmentHints } from './types/SegmentHints'
import type { SpeakerChange } from './types/SpeakerChange'
import type { SpeakerDecision } from './types/SpeakerDecision'
import type { SpeakerIdStats } from './types/SpeakerIdStats'
import type { SpeakerInfo } from './types/SpeakerInfo'
import type { SpeakerSubscription } from './types/SpeakerSubscription'

export type * from './index'

const none: SpeakerSubscription = { remove: () => {} }
const stats: SpeakerIdStats = {
  isAvailable: false,
  unavailableReason: 'native runtime not loaded (Bun)',
  isModelLoaded: false,
  modelLoadMs: 0,
  modelBytes: 0,
  embeddings: 0,
  embedMsP50: 0,
  embedMsP95: 0,
  segments: 0,
  segmentsDropped: 0,
  workerCpuMs: 0,
  uptimeMs: 0,
  footprintMb: 0,
  footprintBeforeLoadMb: 0,
  footprintAfterLoadMb: 0,
}

function unknown(startMs: number, endMs: number, hints: SegmentHints): SpeakerDecision {
  return {
    segmentId: 0,
    utteranceId: hints.utteranceId,
    startMs,
    endMs,
    status: 'unknown',
    reason: 'ambiguous',
    confidence: 0,
    isOwner: false,
    ownerProbability: 0,
    speechSeconds: 0,
    isFinal: hints.isFinal,
    revisesEarlier: false,
    decidedAtMs: endMs,
  }
}

export class SpeakerId {
  readonly isAvailable = false
  async prepare(): Promise<SpeakerIdStats> {
    return stats
  }
  beginSession(): void {}
  async addSegment(_pcm: ArrayBuffer, startMs: number, endMs: number, hints: SegmentHints): Promise<SpeakerDecision> {
    return unknown(startMs, endMs, hints)
  }
  async addSegmentFromFile(_path: string, fromMs: number, toMs: number, hints: SegmentHints): Promise<SpeakerDecision> {
    return unknown(fromMs, toMs, hints)
  }
  getSpeakers(): SpeakerInfo[] {
    return []
  }
  setOwner(_speakerId?: string): void {}
  rename(_speakerId: string, _name?: string): void {}
  merge(_fromId: string, _intoId: string): void {}
  forget(_speakerId: string): void {}
  async forgetAll(): Promise<void> {}
  getStats(): SpeakerIdStats {
    return stats
  }
  addOnDecisionListener(_listener: (decision: SpeakerDecision) => void): SpeakerSubscription {
    return none
  }
  addOnChangeListener(_listener: (change: SpeakerChange) => void): SpeakerSubscription {
    return none
  }
}
