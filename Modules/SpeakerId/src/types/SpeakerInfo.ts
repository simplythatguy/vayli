export type SpeakerStatus = 'provisional' | 'confirmed'
/** `auto`: inferred; `user`: the owner said "this is me". */
export type OwnerSource = 'none' | 'auto' | 'user'

/** One remembered voice. The voiceprint itself (numbers only) never leaves native code. */
export interface SpeakerInfo {
  id: string
  /** "Speaker N" once confirmed. */
  number?: number
  name?: string
  status: SpeakerStatus
  isOwner: boolean
  /** How sure the app is that this is the owner (0 when it is not the owner). */
  ownerConfidence: number
  ownerSource: OwnerSource
  /** Speech attributed to this voice, by language. */
  englishSeconds: number
  chineseSeconds: number
  totalSeconds: number
  /** Wall-clock milliseconds since 1970. */
  firstHeardAt: number
  lastHeardAt: number
}
