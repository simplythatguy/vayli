// Speaker identity for the app (docs/speaker-id.md). The native module learns voices passively;
// these helpers decide what the screen and the voices do with its decisions.
export { SpeakerId } from 'app-speakerid'
export type {
  OwnerSource,
  SegmentHints,
  SpeakerChange,
  SpeakerChangeKind,
  SpeakerDecision,
  SpeakerDecisionReason,
  SpeakerDecisionStatus,
  SpeakerIdStats,
  SpeakerInfo,
  SpeakerStatus,
} from 'app-speakerid'
export { MATCH_SURE, MUTE_SURE, OWNER_KNOWN, attributeTurn, ownerState, speakerLabel, voicePolicy } from './attribution'
export type { OwnerState, Side, SpokenLanguage, TurnAttribution, VoicePolicy } from './attribution'
export { TurnSpeakers } from './turnSpeakers'
export type { LabelUpdate, TurnSpeaker } from './turnSpeakers'
