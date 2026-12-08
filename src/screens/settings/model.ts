// Settings' pure logic: output-mode availability from the engine's route info, latency figures, key
// checks, speaker lists and HSK counts. No React, no native modules, so it runs under `bun test`.

import { OUTPUT_MODES, type OutputModeSetting } from '../../app/settings'
import type { SpeakerInfo } from '../../speakers'
import type { Utterance } from '../../core/log'
import type { AudioRouteInfo, LatencySummary } from '../../live/types'
import type { ReadingAid } from '../../theme/tokens'
import { defaultSpeakerName, isOwnerUtterance, relativeDay, speakerName } from '../history/model'

// ---------------------------------------------------------------------------------------------
// Output mode (Settings › Output)

export interface ModeAvailability {
  readonly mode: OutputModeSetting
  readonly label: string
  /** What the owner hears in this mode, or the engine's reason it can't play now. */
  readonly detail: string
  readonly available: boolean
  /** The engine is playing this mode right now. */
  readonly active: boolean
}

const HEADPHONES = new Set<AudioRouteInfo['output']>(['airpods', 'bluetooth', 'wiredHeadphones'])

const LABELS: Record<OutputModeSetting, string> = {
  auto: 'Automatic',
  earsAndSpeaker: 'AirPods and phone speaker',
  splitEars: 'One AirPod each',
  bothEars: 'Both ears hear both',
  speakerTurns: 'Phone speaker, taking turns',
}

/** Short form for the value on the main Settings page. */
const SHORT: Record<OutputModeSetting, string> = {
  auto: 'Automatic',
  earsAndSpeaker: 'AirPods and speaker',
  splitEars: 'One AirPod each',
  bothEars: 'Both ears',
  speakerTurns: 'Taking turns',
}

function splitBlocker(route: AudioRouteInfo): string | undefined {
  if (route.output === 'none') return 'Nothing is connected to play audio.'
  if (!HEADPHONES.has(route.output) || route.warning === 'notHeadphones') return "AirPods aren't connected."
  if (route.isMonoAudioEnabled || route.warning === 'monoAudio') return "Mono Audio is on, so the ears can't be split."
  if (route.warning === 'bluetoothHandsFree') return 'The AirPods are in hands-free mode, which is mono.'
  if (!route.isStereo || route.warning === 'monoOutput') return "This output can't play stereo."
  return undefined
}

/** The engine's sentence, as a sentence: capitalised and ending in a full stop. */
function sentence(text: string): string {
  const t = text.trim()
  if (t === '') return t
  // Capitalised, except a name that is lower-case on purpose ("iOS 26.2 is needed…", "iPhone").
  const capital = /^i[A-Z]/.test(t) ? t : t[0]!.toUpperCase() + t.slice(1)
  return /[.!?]$/.test(capital) ? capital : `${capital}.`
}

/**
 * Each output mode with its real availability on the current route, as the engine reports it, in one line
 * per row (a row's second line does not wrap). The engine's own sentence about it is `outputReason`, shown
 * in full under the list. A mode the phone can't do now stays choosable (the AirPods may connect later).
 */
export function outputModeAvailability(
  route: AudioRouteInfo | undefined,
  requested: OutputModeSetting,
  ownerEar: 'left' | 'right',
): ModeAvailability[] {
  const other = ownerEar === 'left' ? 'right' : 'left'
  const active = route?.activeMode
  const nothing = route?.output === 'none'
  const noBuds = route !== undefined && (!HEADPHONES.has(route.output) || route.warning === 'notHeadphones')
  const split = route === undefined ? undefined : splitBlocker(route)
  const tierDetail = route?.speakerTierDetail !== undefined && route.speakerTierDetail !== '' ? sentence(route.speakerTierDetail) : undefined
  const refused =
    route !== undefined &&
    (route.warning === 'dualOutputUnavailable' ||
      route.speakerTier === 'unavailable' ||
      (requested === 'earsAndSpeaker' && active !== 'earsAndSpeaker'))

  const detail: Record<OutputModeSetting, { detail: string; available: boolean }> = {
    auto: {
      detail:
        requested === 'auto' && route !== undefined && route.activeMode !== 'auto'
          ? `Now: ${SHORT[route.activeMode]}${route.isModeGuess === true ? ', a guess' : ''}`
          : 'Picks by the AirPods in your ears',
      available: !nothing,
    },
    earsAndSpeaker: noBuds
      ? { detail: "AirPods aren't connected.", available: false }
      : refused
        ? { detail: "This iPhone can't play both now", available: false }
        : route?.speakerTier === 'switching'
          ? { detail: 'One output at a time on this iPhone', available: true }
          : { detail: 'English in AirPods, Chinese from iPhone', available: true },
    splitEars: { detail: split ?? `English in your ${ownerEar} ear, Chinese in the ${other}`, available: split === undefined },
    bothEars: { detail: nothing ? 'Nothing is connected to play audio.' : 'English and Chinese in both ears', available: !nothing },
    speakerTurns: { detail: 'From iPhone, after each speaker', available: true },
  }

  // The settings store's order: `auto` first.
  return OUTPUT_MODES.map((mode) => ({
    mode,
    label: LABELS[mode],
    ...detail[mode],
    active: mode !== 'auto' && active === mode && detail[mode].available,
  }))
}

/**
 * The engine's own sentence about the output, shown in full under the modes: why Automatic picked what it
 * did (and that the AirPod count is a guess), or why AirPods and phone speaker is refused or switching.
 * Undefined when there is nothing to explain.
 */
export function outputReason(route: AudioRouteInfo | undefined, requested: OutputModeSetting): string | undefined {
  if (route === undefined) return undefined
  const tier = route.speakerTierDetail !== undefined && route.speakerTierDetail !== '' ? sentence(route.speakerTierDetail) : undefined
  const speakerTrouble = route.warning === 'dualOutputUnavailable' || route.speakerTier === 'unavailable' || route.speakerTier === 'switching'
  const speakerMode = requested === 'earsAndSpeaker' || (requested === 'auto' && route.activeMode === 'earsAndSpeaker')
  if (speakerMode && speakerTrouble) return tier ?? "This iPhone won't play the AirPods and its speaker together."
  if (requested === 'auto' && route.modeReason !== undefined && route.modeReason !== '') return sentence(route.modeReason)
  return undefined
}

export function outputModeLabel(mode: OutputModeSetting): string {
  return SHORT[mode]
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
  readonly playback: LatencySummary['playback']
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
    playback: summary.playback,
  }
}

/** One row of the route block on the Latency page. */
export interface RouteRow {
  readonly title: string
  readonly value: string
  readonly subtitle?: string
}

const TIER: Record<'simultaneous' | 'switching' | 'unavailable', string> = {
  simultaneous: 'Together',
  switching: 'Switching',
  unavailable: 'Not available',
}

/** Why the meaning check cannot judge short lines now (`AckDetector.meaningState`). */
export type MeaningState = 'no-key' | 'quota' | 'offline' | 'limited' | 'rejected'

/**
 * The Latency page's words for a meaning check that cannot answer (short lines are then reactions only by their form,
 * so more of them show and are voiced as turns). Nothing while it can.
 */
export function meaningWords(state: MeaningState | undefined): string | undefined {
  switch (state) {
    case undefined:
      return undefined
    case 'no-key':
      return 'No key'
    case 'quota':
      return 'Quota used up'
    case 'offline':
      return 'Offline'
    case 'limited':
      return 'Rate limited'
    case 'rejected':
      return 'Key refused'
  }
}

/**
 * What decides how the audio is delivered, which is most of what the owner can change about the lag: the mode
 * playing and why (and whether the AirPod count behind it is a guess), how the phone speaker is used, and how often
 * the output switched between AirPod and speaker (each switch makes the audio wait).
 */
export function routeRows(route: AudioRouteInfo | undefined, playback: LatencySummary['playback'] | undefined): RouteRow[] {
  if (route === undefined) return []
  const rows: RouteRow[] = []
  const mode = route.activeMode === 'auto' ? 'auto' : route.activeMode
  const reason = route.modeReason !== undefined && route.modeReason !== '' ? sentence(route.modeReason) : undefined
  rows.push({ title: 'Playing', value: `${SHORT[mode]}${route.isModeGuess === true ? ', guessed' : ''}`, ...(reason === undefined ? {} : { subtitle: reason }) })
  const tier = route.speakerTier
  if (tier !== undefined && tier !== 'off') {
    const detail = route.speakerTierDetail !== undefined && route.speakerTierDetail !== '' ? sentence(route.speakerTierDetail) : undefined
    rows.push({ title: 'Phone speaker', value: TIER[tier], ...(detail === undefined ? {} : { subtitle: detail }) })
  }
  const switches = playback?.routeSwitches ?? 0
  if (tier === 'switching' || switches > 0) {
    const slowest = playback?.routeSwitchMsMax ?? route.routeSwitchMs ?? 0
    rows.push({ title: 'Output switches', value: String(switches), ...(slowest > 0 ? { subtitle: `Slowest ${seconds(slowest)}` } : {}) })
  }
  return rows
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
  /** The most recently heard voice of this person. */
  readonly id: string
  /** Every voice id shown under this name: more than one after "Merge with…". */
  readonly ids: readonly string[]
  readonly name: string
  readonly lastHeard: number
  /** "Heard today", "Heard Sunday". */
  readonly heard: string
}

/**
 * Every person other than the owner in the log, most recently heard first. Scans the whole log.
 * Voices that share a name are one person (that is what "Merge with…" does), so they are one row.
 * A forgotten voice is left out until it is heard again after it was forgotten.
 */
export function listSpeakers(
  log: { days(): string[]; byDay(day: string): readonly Utterance[] },
  names: Readonly<Record<string, string>>,
  now: number,
  forgotten: Readonly<Record<string, number>> = {},
): SpeakerRow[] {
  const last = new Map<string, number>()
  for (const day of log.days()) {
    for (const u of log.byDay(day)) {
      if (isOwnerUtterance(u)) continue
      if ((last.get(u.speaker) ?? -Infinity) < u.time) last.set(u.speaker, u.time)
    }
  }
  const people = new Map<string, { ids: string[]; lastHeard: number; id: string }>()
  for (const [id, time] of [...last.entries()].sort((a, b) => b[1] - a[1])) {
    if (time <= (forgotten[id] ?? -Infinity)) continue
    const name = speakerName(id, names)
    const person = people.get(name)
    if (person === undefined) people.set(name, { ids: [id], lastHeard: time, id })
    else person.ids.push(id)
  }
  return [...people.entries()].map(([name, p]) => ({ id: p.id, ids: p.ids, name, lastHeard: p.lastHeard, heard: `Heard ${relativeDay(p.lastHeard, now)}` }))
}

/** "Merge with…": every voice of `from` takes the name of `into`, so the two are one person everywhere. */
export function mergeSpeakers(names: Readonly<Record<string, string>>, from: SpeakerRow, into: SpeakerRow): Record<string, string> {
  const next = { ...names }
  for (const id of from.ids) next[id] = into.name
  // `into` keeps its name even when it is the default "Speaker N": the merged voices carry it explicitly.
  return next
}

/** A rename of a person renames every voice they have. */
export function renamePerson(names: Readonly<Record<string, string>>, person: SpeakerRow, name: string): Record<string, string> {
  let next: Record<string, string> = { ...names }
  for (const id of person.ids) next = renameSpeaker(next, id, name)
  return next
}

/** "Forget": the name goes and the person leaves the list until Ting hears them again. */
export function forgetPerson(names: Readonly<Record<string, string>>, person: SpeakerRow): Record<string, string> {
  const next = { ...names }
  for (const id of person.ids) delete next[id]
  return next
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

/** The spelling to use wherever an aid appears. "None" is gone: nothing appears unasked to turn off. */
export const READING_AIDS: readonly { readonly value: Exclude<ReadingAid, 'none'>; readonly label: string }[] = [
  { value: 'soundItOut', label: 'Sound it out' },
  { value: 'pinyin', label: 'Pinyin' },
  { value: 'both', label: 'Both' },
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

/** A learned voice on the Speakers page (docs/speaker-id.md §8.5). */
export interface VoiceRow {
  readonly id: string
  /** "You" for the owner; the given name, or "Speaker N". */
  readonly name: string
  /** The name the owner gave, for the rename field (empty: none). */
  readonly given: string
  readonly heard: string
  readonly isOwner: boolean
  /** Ting found the owner by itself (a "Not me" can undo it). */
  readonly ownerInferred: boolean
}

/**
 * The voices worth listing: confirmed ones (a provisional voice is not a person yet), the owner first, then most
 * recently heard first.
 */
export function voiceRows(speakers: readonly SpeakerInfo[], now: number): VoiceRow[] {
  return speakers
    .filter((s) => s.status === 'confirmed')
    .map((s) => ({
      id: s.id,
      name: s.isOwner ? 'You' : (s.name ?? (s.number !== undefined ? `Speaker ${s.number}` : 'Speaker')),
      given: s.name ?? '',
      heard: `Heard ${relativeDay(s.lastHeardAt, now)}`,
      isOwner: s.isOwner,
      ownerInferred: s.isOwner && s.ownerSource === 'auto',
      lastHeard: s.lastHeardAt,
    }))
    .sort((a, b) => (a.isOwner === b.isOwner ? b.lastHeard - a.lastHeard : a.isOwner ? -1 : 1))
    .map(({ lastHeard: _, ...row }) => row)
}
