// What the Live screen shows for the engine's real state (design system 14.2 and section 9). Pure, so
// every state can be tested and forced for screenshots without an engine.
import { device } from './device'
import type { AudioRouteInfo, LiveEngineKind, LiveIssue, LiveState, RouteWarning } from '../live/types'
import type { EarMode, IconName, ListenState } from '../ui'
import type { RouteWithPlaces } from './audioRoute'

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
  /**
   * A pair remembered as worn one at a time has just connected again: until the first turn has finished, the ear row
   * offers "both are in" once more (the memory is kept; nothing else changes).
   */
  readonly budsOffer?: boolean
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
  /**
   * The engine picked the output from a bud count it could not see (`auto`, `isModeGuess`), or a pair remembered as
   * one AirPod has just connected again (`budsOffer`): the ear row offers the one-tap correction.
   */
  readonly budsGuessed: boolean
  /**
   * Why listening stopped by itself, said in the ear row (calm transcript 11.9, live-28): another app on this iPhone
   * plays sound (engine `paused`, issue `otherAudio`). Ting resumes when it stops.
   */
  readonly reason?: string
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
      return { message: `This ${device.name} can’t play AirPods and the speaker at once.` }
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

/** What the ear row shows: which output mode is actually playing (the engine's `activeMode`). */
export function earMode(snapshot: Pick<LiveSnapshot, 'kind' | 'route'>): EarMode {
  if (snapshot.kind === 'demo') return 'demo'
  const route = snapshot.route
  // Before the first route event: the owner's usual setup, English in the AirPod and Chinese on the speaker.
  if (route === undefined) return 'speaker'
  switch (route.activeMode) {
    case 'speakerTurns':
      return 'turns'
    case 'earsAndSpeaker':
      return 'speaker'
    case 'bothEars':
      return 'both'
    case 'splitEars':
    case 'auto':
      return SPLIT_IMPOSSIBLE.has(route.warning) ? 'both' : 'split'
  }
}

/** A route warning that matters for the mode playing. Turn by turn needs no AirPods; a single AirPod for English needs no stereo. */
function relevantWarning(route: AudioRouteInfo): RouteWarning {
  // The engine knows the AirPods are connected while the phone speaker plays (it sent it to the speaker itself, or a
  // language plays there by choice): nothing to connect (engine contract 2026-12-16, `earbudsConnected`).
  if (route.warning === 'notHeadphones' && (route as RouteWithPlaces).earbudsConnected === true) return 'none'
  switch (route.activeMode) {
    case 'speakerTurns':
      return 'none'
    case 'earsAndSpeaker':
      return route.warning === 'notHeadphones' ? route.warning : 'none'
    default:
      return route.warning
  }
}

function budsGuessed(snapshot: Pick<LiveSnapshot, 'kind' | 'route' | 'budsOffer'>): boolean {
  return snapshot.kind === 'native' && (snapshot.route?.isModeGuess === true || snapshot.budsOffer === true)
}

export function liveView(snapshot: LiveSnapshot): LiveView {
  const view = baseView(snapshot)
  const guessed = view.page === 'feed' && view.control.state === 'listening' && budsGuessed(snapshot)
  return guessed === view.budsGuessed ? view : { ...view, budsGuessed: guessed }
}

function baseView(snapshot: LiveSnapshot): LiveView {
  const ears = earMode(snapshot)
  const budsGuessed = false
  const { state, issue } = snapshot

  if (issue === 'microphonePermission') {
    return {
      page: 'micNeeded',
      ears,
      budsGuessed,
      control: snapshot.micRefused
        ? { state: 'action', action: 'openSettings', label: 'Open Settings', icon: 'mic' }
        : { state: 'action', action: 'allowMic', label: 'Allow microphone', icon: 'mic' },
    }
  }

  if (snapshot.kind === 'demo' || issue === 'noKey') {
    return { page: 'feed', ears, budsGuessed, control: { state: 'action', action: 'addKey', label: 'Add your key', icon: 'key' } }
  }

  if (state === 'error') {
    const notice = issueNotice(issue)
    if (issue === 'keyRejected') {
      return { page: 'feed', ears, budsGuessed, control: { state: 'action', action: 'addKey', label: 'Add your key', icon: 'key' }, ...(notice ? { notice } : {}) }
    }
    return { page: 'feed', ears, budsGuessed, control: { state: 'action', action: 'retry', label: 'Try again', icon: 'retry' }, ...(notice ? { notice } : {}) }
  }

  if (state === 'paused') {
    // The engine stopped by itself for another app's sound and resumes by itself; the owner can still pause. With no
    // issue it lent the microphone to tone practice for a few seconds: nothing to explain.
    if (issue !== 'otherAudio') return { page: 'feed', ears, budsGuessed, control: { state: 'paused', action: 'toggle' } }
    return { page: 'feed', ears, budsGuessed, control: { state: 'paused', action: 'toggle' }, reason: 'Paused while another app plays sound' }
  }
  if (state === 'idle') {
    return { page: 'feed', ears, budsGuessed, control: { state: snapshot.paused ? 'paused' : 'connecting', action: 'toggle' } }
  }
  if (state === 'connecting' || state === 'reconnecting') {
    return { page: 'feed', ears, budsGuessed, control: { state, action: 'toggle' } }
  }

  // Listening. A route that cannot keep the languages apart says so above the bar; translation goes on.
  const notice = snapshot.route === undefined ? undefined : routeNotice(relevantWarning(snapshot.route))
  return { page: 'feed', ears, budsGuessed, control: { state: 'listening', action: 'toggle' }, ...(notice ? { notice } : {}) }
}
