/**
 * `created`: a provisional voice. `confirmed`: it became "Speaker N". `merged`: `speakerId` joined
 * `intoId` (re-label anything shown as `speakerId`). `forgotten`: removed. `renamed`. `ownerChanged`:
 * who the owner is, or how sure, changed (`speakerId` absent: no owner known).
 */
export type SpeakerChangeKind = 'created' | 'confirmed' | 'merged' | 'forgotten' | 'renamed' | 'ownerChanged'

export interface SpeakerChange {
  kind: SpeakerChangeKind
  speakerId?: string
  intoId?: string
  ownerConfidence: number
  timestampMs: number
}
