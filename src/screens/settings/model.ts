// Settings' pure logic: latency figures, key masking, speaker lists and HSK counts (where each language plays is
// src/app/audioRoute.ts). No React, no native modules, so it runs under `bun test`.

import type { SpeakerInfo } from '../../speakers'
import type { Utterance } from '../../core/log'
import type { AudioRouteInfo, LatencySummary, LiveEngineKind } from '../../live/types'
import type { ReadingAid } from '../../theme/tokens'
import { defaultSpeakerName, isOwnerUtterance, relativeDay, speakerName } from '../history/model'

// ---------------------------------------------------------------------------------------------
// The route as Settings › Latency names it

/** Short names of the output modes (Latency's "Playing" row). */
const SHORT: Record<AudioRouteInfo['activeMode'], string> = {
  auto: 'Automatic',
  earsAndSpeaker: 'AirPods and speaker',
  splitEars: 'One AirPod each',
  bothEars: 'Both ears',
  speakerTurns: 'Taking turns',
}

/** The engine's sentence, as a sentence: capitalised and ending in a full stop. */
export function sentence(text: string): string {
  const t = text.trim()
  if (t === '') return t
  // Capitalised, except a name that is lower-case on purpose ("iOS 26.2 is needed…", "iPhone").
  const capital = /^i[A-Z]/.test(t) ? t : t[0]!.toUpperCase() + t.slice(1)
  return /[.!?]$/.test(capital) ? capital : `${capital}.`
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

/**
 * Real measurements only: the demo conversation's lines are scripted, so its timings are not the owner's latency, and
 * with it running (or no line measured yet) Settings shows nothing measured.
 */
export function latencyView(summary: LatencySummary, kind: LiveEngineKind): LatencyView {
  return {
    measured: kind === 'native' && summary.samples > 0,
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
// Gemini key (Settings › Gemini key). Checking a key and its error copy live in `src/app/geminiKey.ts`,
// shared with first run.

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
