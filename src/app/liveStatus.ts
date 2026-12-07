// What the Live screen shows for the engine's real state (design system 14.2 and section 9). Pure, so
// every state can be tested and forced for screenshots without an engine.
import type { AudioRouteInfo, LiveEngineKind, LiveIssue, LiveState, RouteWarning } from '../live/types'
import type { EarMode, IconName, ListenState } from '../ui'

/** What a press on the listen control or a notice's text button does. */
export type LiveAction = 'toggle' | 'addKey' | 'allowMic' | 'openSettings' | 'openBluetooth' | 'retry'

export interface LiveSnapshot {
  readonly kind: LiveEngineKind
  readonly state: LiveState
  readonly issue: LiveIssue
  readonly route: AudioRouteInfo | undefined
  /** The owner paused listening (the engine is then idle on purpose). */
  readonly paused: boolean
  /** iOS has already refused the microphone once, so only Settings can grant it. */
  readonly micRefused: boolean
}

export interface LiveView {
  /** `micNeeded` replaces the feed with one centred statement (live-09). */
  readonly page: 'feed' | 'micNeeded'
  readonly control: {
    readonly state: ListenState
    readonly action: LiveAction
    readonly label?: string
    readonly icon?: IconName
  }
  readonly ears: EarMode
  /** One centred line above the bar (route problem, connection problem), with an optional fix. */
  readonly notice?: { readonly message: string; readonly fix?: { readonly label: string; readonly action: LiveAction } }
}

export const INITIAL_SNAPSHOT: LiveSnapshot = {
  kind: 'demo',
  state: 'idle',
  issue: 'none',
  route: undefined,
  paused: false,
  micRefused: false,
}

const SPLIT_IMPOSSIBLE: ReadonlySet<RouteWarning> = new Set(['monoAudio', 'bluetoothHandsFree', 'notHeadphones', 'monoOutput'])

function routeNotice(warning: RouteWarning): LiveView['notice'] {
  switch (warning) {
    case 'monoAudio':
      return { message: 'Mono Audio is on, so the ears can’t be split.', fix: { label: 'Fix', action: 'openSettings' } }
    case 'notHeadphones':
      return { message: 'AirPods aren’t connected.', fix: { label: 'Connect', action: 'openBluetooth' } }
    case 'bluetoothHandsFree':
      return { message: 'AirPods are in call mode, so the ears can’t be split.' }
    case 'monoOutput':
      return { message: 'This output can’t play stereo.' }
    case 'dualOutputUnavailable':
      return { message: 'This iPhone can’t play AirPods and the speaker at once.' }
    case 'none':
      return undefined
  }
}

function issueNotice(issue: LiveIssue): LiveView['notice'] {
  switch (issue) {
    case 'network':
      return { message: 'No internet, so Ting can’t translate.' }
    case 'server':
      return { message: 'Google closed the translation.' }
    case 'audioDevice':
      return { message: 'The microphone or AirPods didn’t start.' }
    case 'keyRejected':
      return { message: 'Google rejected the key.' }
    default:
      return undefined
  }
}

export function earMode(snapshot: Pick<LiveSnapshot, 'kind' | 'route'>): EarMode {
  if (snapshot.kind === 'demo') return 'demo'
  const route = snapshot.route
  if (route === undefined) return 'split'
  if (SPLIT_IMPOSSIBLE.has(route.warning)) return 'both'
  if (route.activeMode === 'bothEars') return 'both'
  if (route.activeMode === 'earsAndSpeaker') return 'englishOnly'
  return 'split'
}

export function liveView(snapshot: LiveSnapshot): LiveView {
  const ears = earMode(snapshot)
  const { state, issue } = snapshot

  if (issue === 'microphonePermission') {
    return {
      page: 'micNeeded',
      ears,
      control: snapshot.micRefused
        ? { state: 'action', action: 'openSettings', label: 'Open Settings', icon: 'mic' }
        : { state: 'action', action: 'allowMic', label: 'Allow microphone', icon: 'mic' },
    }
  }

  if (snapshot.kind === 'demo' || issue === 'noKey') {
    return { page: 'feed', ears, control: { state: 'action', action: 'addKey', label: 'Add your key', icon: 'key' } }
  }

  if (state === 'error') {
    const notice = issueNotice(issue)
    if (issue === 'keyRejected') {
      return { page: 'feed', ears, control: { state: 'action', action: 'addKey', label: 'Add your key', icon: 'key' }, ...(notice ? { notice } : {}) }
    }
    return { page: 'feed', ears, control: { state: 'action', action: 'retry', label: 'Try again', icon: 'retry' }, ...(notice ? { notice } : {}) }
  }

  if (state === 'idle') {
    return { page: 'feed', ears, control: { state: snapshot.paused ? 'paused' : 'connecting', action: 'toggle' } }
  }
  if (state === 'connecting' || state === 'reconnecting') {
    return { page: 'feed', ears, control: { state, action: 'toggle' } }
  }

  // Listening. A route that cannot keep the languages apart says so above the bar; translation goes on.
  const notice = snapshot.route === undefined ? undefined : routeNotice(snapshot.route.warning)
  return { page: 'feed', ears, control: { state: 'listening', action: 'toggle' }, ...(notice ? { notice } : {}) }
}

/** Five meter bars from the engine's one input level: a fixed centre-high envelope times the real level. */
const ENVELOPE = [0.55, 0.8, 1, 0.75, 0.5] as const
export function meterLevels(level: number): number[] {
  return ENVELOPE.map((weight) => weight * level)
}
