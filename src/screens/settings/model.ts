// Settings' pure logic: output-mode availability from the engine's route info, latency figures, key
// checks, speaker lists and HSK counts. No React, no native modules, so it runs under `bun test`.

import type { OutputModeSetting } from '../../app/settings'
import type { Utterance } from '../../core/log'
import type { AudioRouteInfo, LatencySummary, OutputMode } from '../../live/types'
import type { ReadingAid } from '../../theme/tokens'
import { defaultSpeakerName, isOwnerUtterance, relativeDay, speakerName } from '../history/model'

// ---------------------------------------------------------------------------------------------
// Output mode (Settings › Output)

export const OUTPUT_MODES: readonly OutputModeSetting[] = ['split', 'bothEars', 'earsAndSpeaker']

const ENGINE_MODE: Record<OutputMode, OutputModeSetting> = {
  splitEars: 'split',
  bothEars: 'bothEars',
  earsAndSpeaker: 'earsAndSpeaker',
}

export interface ModeAvailability {
  readonly mode: OutputModeSetting
  readonly label: string
  /** What the owner hears in this mode, or why the phone can't do it now. */
  readonly detail: string
  readonly available: boolean
  /** The engine is playing this mode right now. */
  readonly active: boolean
}

const HEADPHONES = new Set<AudioRouteInfo['output']>(['airpods', 'bluetooth', 'wiredHeadphones'])

function splitBlocker(route: AudioRouteInfo): string | undefined {
  if (route.output === 'none') return "Nothing is connected to play audio."
  if (!HEADPHONES.has(route.output) || route.warning === 'notHeadphones') return "AirPods aren't connected."
  if (route.isMonoAudioEnabled || route.warning === 'monoAudio') return "Mono Audio is on, so the ears can't be split."
  if (route.warning === 'bluetoothHandsFree') return 'The AirPods are in hands-free mode, which is mono.'
  if (!route.isStereo || route.warning === 'monoOutput') return "This output can't play stereo."
  return undefined
}

/**
 * Each output mode with its real availability on the current route. The third mode is only known
 * once tried: the engine falls back to the split and reports `dualOutputUnavailable` when the phone
 * refuses to open the AirPods and its speaker together. That reason is shown, never hidden.
 */
export function outputModeAvailability(
  route: AudioRouteInfo | undefined,
  requested: OutputModeSetting,
  ownerEar: 'left' | 'right',
): ModeAvailability[] {
  const other = ownerEar === 'left' ? 'right' : 'left'
  const active = route === undefined ? undefined : ENGINE_MODE[route.activeMode]
  const split = route === undefined ? undefined : splitBlocker(route)
  const nothing = route?.output === 'none'
  const refused = route !== undefined && (route.warning === 'dualOutputUnavailable' || (requested === 'earsAndSpeaker' && active !== 'earsAndSpeaker' && active !== undefined))
  const noBuds = route !== undefined && (!HEADPHONES.has(route.output) || route.warning === 'notHeadphones')

  return [
    {
      mode: 'split',
      label: 'One AirPod each',
      detail: split ?? `English in your ${ownerEar} ear, Chinese in the ${other}`,
      available: split === undefined,
      active: active === 'split' && split === undefined,
    },
    {
      mode: 'bothEars',
      label: 'Both ears hear both',
      detail: nothing ? 'Nothing is connected to play audio.' : 'English and Chinese in both ears',
      available: !nothing,
      active: active === 'bothEars',
    },
    {
      mode: 'earsAndSpeaker',
      label: 'AirPods and phone speaker',
      detail: noBuds
        ? "AirPods aren't connected."
        : refused
          ? "This iPhone won't play the AirPods and its speaker together."
          : 'English in the AirPods, Chinese from the phone',
      available: !noBuds && !refused,
      active: active === 'earsAndSpeaker',
    },
  ]
}

export function outputModeLabel(mode: OutputModeSetting): string {
  return mode === 'split' ? 'One AirPod each' : mode === 'bothEars' ? 'Both ears' : 'AirPods and speaker'
}

// ---------------------------------------------------------------------------------------------
// Latency (Settings › Latency)

/** "0.62 s", "12.3 s". Seconds, because the owner thinks of lag in seconds. */
export function seconds(ms: number): string {
  const s = ms / 1000
  return `${s < 10 ? s.toFixed(2) : s.toFixed(1)} s`
}

export interface LatencyView {
  readonly measured: boolean
  /** The big figure: median lag behind the speaker. */
  readonly lag: string
  readonly lagWorst: string
  readonly samples: number
  readonly stages: readonly { readonly label: string; readonly typical: string; readonly worst: string }[]
  /** Holes in the translated audio, per minute of playback. */
  readonly gapsPerMinute: string
}

export function latencyView(summary: LatencySummary): LatencyView {
  return {
    measured: summary.samples > 0,
    lag: seconds(summary.lag.p50),
    lagWorst: seconds(summary.lag.p95),
    samples: summary.samples,
    stages: [
      { label: 'Microphone to Google', typical: seconds(summary.capture.p50), worst: seconds(summary.capture.p95) },
      { label: 'First translated audio', typical: seconds(summary.model.p50), worst: seconds(summary.model.p95) },
      { label: 'Audio to your ear', typical: seconds(summary.playout.p50), worst: seconds(summary.playout.p95) },
    ],
    gapsPerMinute: `${summary.playback.underrunsPerMinute.toFixed(1)} per min`,
  }
}

// ---------------------------------------------------------------------------------------------
// Gemini key (Settings › Gemini key)

export type KeyCheck = 'valid' | 'rejected' | 'offline'

/** A Gemini API key's shape: "AIza" keys are 39 characters; accept any plausible token. */
export function looksLikeKey(text: string): boolean {
  return /^[A-Za-z0-9_-]{30,80}$/.test(text.trim())
}

/** The first 8 and last 3 characters, the rest as dots (14.8). */
export function maskKey(key: string): string {
  const k = key.trim()
  if (k.length <= 11) return '•'.repeat(k.length)
  return `${k.slice(0, 8)}${'•'.repeat(14)}${k.slice(-3)}`
}

/** The short form for the Settings row: "•••• 7Qx". */
export function keyHint(key: string): string {
  const k = key.trim()
  return k.length === 0 ? 'Not set' : `•••• ${k.slice(-3)}`
}

/**
 * What an HTTP status from the models list says about the key. 429 means the key works but is over
 * quota; a server error says nothing about the key, so it is treated like being offline.
 */
export function classifyKeyStatus(status: number): KeyCheck {
  if (status >= 200 && status < 300) return 'valid'
  if (status === 429) return 'valid'
  if (status === 400 || status === 401 || status === 403) return 'rejected'
  return 'offline'
}

export const KEY_ERRORS: Record<Exclude<KeyCheck, 'valid'> | 'noClipboard', string> = {
  rejected: 'Google rejected this key. Paste a new one.',
  offline: "No internet. The key is saved and will be checked when you're online.",
  noClipboard: 'The clipboard has no key.',
}

export type FetchStatus = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<{ status: number }>

/**
 * One cheap authenticated request: list one model. The key goes in a header, never in the URL.
 * Network failure or no answer within `timeoutMs` reads as offline.
 */
export async function checkGeminiKey(key: string, fetchImpl: FetchStatus, timeoutMs = 8000): Promise<KeyCheck> {
  const request = fetchImpl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
    method: 'GET',
    headers: { 'x-goog-api-key': key.trim() },
  })
    .then((response) => classifyKeyStatus(response.status))
    .catch((): KeyCheck => 'offline')
  const timeout = new Promise<KeyCheck>((resolve) => setTimeout(() => resolve('offline'), timeoutMs))
  return Promise.race([request, timeout])
}

// ---------------------------------------------------------------------------------------------
// Speakers (Settings › Speakers), learned passively from the log

export interface SpeakerRow {
  readonly id: string
  readonly name: string
  readonly lastHeard: number
  /** "Heard today", "Heard Sunday". */
  readonly heard: string
}

/** Every speaker other than the owner in the log, most recently heard first. Scans the whole log. */
export function listSpeakers(
  log: { days(): string[]; byDay(day: string): readonly Utterance[] },
  isVisible: (u: Utterance) => boolean,
  names: Readonly<Record<string, string>>,
  now: number,
): SpeakerRow[] {
  const last = new Map<string, number>()
  for (const day of log.days()) {
    for (const u of log.byDay(day)) {
      if (isOwnerUtterance(u) || !isVisible(u)) continue
      if ((last.get(u.speaker) ?? -Infinity) < u.time) last.set(u.speaker, u.time)
    }
  }
  return [...last.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, time]) => ({ id, name: speakerName(id, names), lastHeard: time, heard: `Heard ${relativeDay(time, now)}` }))
}

/** A rename: an empty name, or the default "Speaker N", removes the custom name. */
export function renameSpeaker(names: Readonly<Record<string, string>>, id: string, name: string): Record<string, string> {
  const next = { ...names }
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed === defaultSpeakerName(id)) delete next[id]
  else next[id] = trimmed
  return next
}

// ---------------------------------------------------------------------------------------------
// Reading aid

export const READING_AIDS: readonly { readonly value: ReadingAid; readonly label: string }[] = [
  { value: 'soundItOut', label: 'Sound it out' },
  { value: 'pinyin', label: 'Pinyin' },
  { value: 'both', label: 'Both' },
  { value: 'none', label: 'None' },
]

export function readingAidLabel(value: ReadingAid): string {
  return READING_AIDS.find((a) => a.value === value)?.label ?? 'Sound it out'
}

// ---------------------------------------------------------------------------------------------
// Words you know (HSK seeding)

export const HSK_LEVELS = [1, 2, 3, 4, 5, 6] as const

/** Cumulative counts: HSK n means every word of levels 1…n. */
export function cumulative(perLevel: readonly number[]): number[] {
  let total = 0
  return perLevel.map((n) => (total += n))
}

export function hskLabel(level: number): string {
  return level === 0 ? 'None' : `HSK ${level}`
}

/** "1,200", "5,000". */
export function count(n: number): string {
  return n.toLocaleString('en-US')
}

/** "214 MB", "1.4 MB", "820 KB". */
export function bytes(n: number): string {
  if (n < 1000) return `${n} B`
  if (n < 1_000_000) return `${Math.round(n / 1000)} KB`
  const mb = n / 1_000_000
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}
