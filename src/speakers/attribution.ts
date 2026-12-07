// Who said a turn, whose side it goes on, and which translated voice must stay silent. Pure: the
// app and the engine apply these rules to what `app-speakerid` decides (docs/speaker-id.md).
import type { SpeakerDecision, SpeakerInfo } from 'app-speakerid'

export type Side = 'owner' | 'roommate'
export type SpokenLanguage = 'en' | 'zh'

/** How sure the app must be before speaker identity overrides the language rule. */
export const OWNER_KNOWN = 0.8
export const MATCH_SURE = 0.7
/** Silencing a translation needs more: a wrong mute costs someone their translation. */
export const MUTE_SURE = 0.8

export interface OwnerState {
  ownerId?: string
  ownerConfidence: number
}

export function ownerState(speakers: readonly SpeakerInfo[]): OwnerState {
  const owner = speakers.find((s) => s.isOwner)
  return owner ? { ownerId: owner.id, ownerConfidence: owner.ownerConfidence } : { ownerConfidence: 0 }
}

export interface TurnAttribution {
  side: Side
  /** `speaker`: decided by voice; `language`: the old rule (English is the owner's), used when the voice is not known surely. */
  basis: 'speaker' | 'language'
  /** Shown as the turn's speaker only when `basis` is `speaker` and the voice is confirmed. */
  speakerId?: string
}

/**
 * The side of a turn, decided once, at its first chunk. A confirmed voice with a sure match and a
 * surely known owner decides it; anything less falls back to the language, as before speaker identity.
 */
export function attributeTurn(decision: SpeakerDecision | undefined, spoken: SpokenLanguage, owner: OwnerState): TurnAttribution {
  if (
    decision?.speakerId !== undefined &&
    decision.status === 'confirmed' &&
    decision.confidence >= MATCH_SURE &&
    owner.ownerId !== undefined &&
    owner.ownerConfidence >= OWNER_KNOWN
  ) {
    return { side: decision.speakerId === owner.ownerId ? 'owner' : 'roommate', basis: 'speaker', speakerId: decision.speakerId }
  }
  return { side: spoken === 'en' ? 'owner' : 'roommate', basis: 'language' }
}

export interface VoicePolicy {
  /** Do not play the English translation (the owner said this in Chinese: they know what they said). */
  muteEnglish: boolean
  /** Do not play the Chinese translation (a roommate said this in English: it would be read back to them). */
  muteChinese: boolean
}

/**
 * E2: never voice a translation back to the person who said it. Only on a final or early decision
 * that is sure; when unsure, both voices play, as they do today.
 */
export function voicePolicy(decision: SpeakerDecision | undefined, spoken: SpokenLanguage, owner: OwnerState): VoicePolicy {
  const none = { muteEnglish: false, muteChinese: false }
  if (decision?.speakerId === undefined || decision.status !== 'confirmed' || decision.confidence < MUTE_SURE) return none
  if (owner.ownerId === undefined || owner.ownerConfidence < OWNER_KNOWN) return none
  const byOwner = decision.speakerId === owner.ownerId
  return { muteEnglish: byOwner && decision.isOwner && spoken === 'zh', muteChinese: !byOwner && spoken === 'en' }
}

/** The name on a turn: the owner's own turns carry none; a provisional voice carries none yet. */
export function speakerLabel(speaker: SpeakerInfo | undefined): string | undefined {
  if (speaker === undefined || speaker.isOwner || speaker.status !== 'confirmed') return undefined
  return speaker.name ?? (speaker.number !== undefined ? `Speaker ${speaker.number}` : undefined)
}
