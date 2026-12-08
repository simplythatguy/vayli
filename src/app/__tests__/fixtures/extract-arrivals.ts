// Builds `arrivals.json` for holdMeasure.test.ts from recorded simulator runs (git-ignored, tools/live-probe/results)
// and the timelines of the clips they replayed (tools/live-probe/clips/*.json): every transcript event the engine
// published, as it arrived, and when each utterance's voice really began and ended.
//   bun src/app/__tests__/fixtures/extract-arrivals.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const probe = join(import.meta.dir, '../../../../tools/live-probe')
const RUNS: readonly (readonly [string, string])[] = [
  ['simulator-2026-12-07T09-32-33-912Z', 'ack-zh-spaced'],
  ['simulator-2026-12-07T09-33-14-446Z', 'ack-zh-spaced'],
  ['simulator-2026-12-07T09-33-50-128Z', 'ack-en-spaced'],
  ['simulator-2026-12-07T09-34-28-687Z', 'ack-short'],
  ['simulator-2026-12-07T15-06-08-069Z', 'ack-questions'],
]

type Part = { who: string; language: string; text: string; startMs: number; endMs: number; kind: string }
type Event = { utteranceId: string; role: string; session: string; language: string; text: string; isFinal: boolean; timestampMs: number; speechStartMs: number; segments?: unknown[] }

const out = RUNS.map(([run, clip]) => {
  const parts = (JSON.parse(readFileSync(join(probe, 'clips', `${clip}.json`), 'utf8')) as { parts: Part[] }).parts
  const events = (JSON.parse(readFileSync(join(probe, 'results', `${run}.json`), 'utf8')) as { transcripts: Event[] }).transcripts
  const starts = [...new Set(events.map((e) => e.speechStartMs))].sort((a, b) => a - b)
  const t0 = starts[0]!
  const p0 = parts[0]!.startMs
  const utterances = starts.map((start, i) => {
    const rel = start - t0
    const next = i + 1 < starts.length ? starts[i + 1]! - t0 : Number.POSITIVE_INFINITY
    // The clip's parts this utterance's voice covers (the detector joins parts less than 600 ms apart).
    const covered = parts.filter((p) => p.startMs - p0 >= rel - 400 && p.startMs - p0 < next - 400)
    const id = events.find((e) => e.speechStartMs === start)!.utteranceId
    return {
      id,
      startMs: Math.round(rel),
      endMs: covered.length === 0 ? undefined : Math.round(Math.max(...covered.map((p) => p.endMs - p0))),
      parts: covered.map((p) => ({ who: p.who, language: p.language, text: p.text, kind: p.kind })),
    }
  })
  return {
    run,
    clip,
    utterances,
    events: events.map((e) => ({ ...e, timestampMs: Math.round(e.timestampMs - t0), speechStartMs: Math.round(e.speechStartMs - t0) })),
  }
})
writeFileSync(join(import.meta.dir, 'arrivals.json'), `${JSON.stringify(out, null, 1)}\n`)
console.log(out.map((r) => `${r.run}: ${r.utterances.length} utterances, ${r.events.length} events`).join('\n'))

// The phone's own voice in the default mode (`earsAndSpeaker`): the Chinese of each English line plays from the
// loudspeaker, and while it plays the engine mutes the meter (LiveEngine `measure`: `EchoGate` windows, the voiced chunks
// joined when less than `tailMs` apart, each held `tailMs` longer). Two recorded runs of the probe's `sides` clip give,
// for each English line, those windows on the clock of the line's voice onset (the clip's timeline; the runs' clock
// starts at the first utterance's onset, within about 0.1 s of the clip's first part).
const GATE_TAIL_MS = 300
const SIDES = ['simulator-2026-12-07T12-32-57-279Z', 'simulator-2026-12-07T12-34-19-081Z']
type Mark = { utteranceId: string; language: string; playAtMs: number; endMs: number }
const playback = SIDES.flatMap((run) => {
  const result = JSON.parse(readFileSync(join(probe, 'results', `${run}.json`), 'utf8')) as {
    t0: number
    summary: { id: string; spoken: string; source: string }[]
    parts: { language: string; startMs: number; endMs: number }[]
    marks: Mark[]
  }
  // `parts` is the clip's timeline in these runs; `summary` the utterances, with what each was.
  return result.summary.flatMap((u, i) => {
    const clip = result.parts[i]
    if (u.spoken !== 'en' || clip === undefined || clip.language !== 'en') return []
    const spans = result.marks
      .filter((m) => m.utteranceId === u.id && m.language.startsWith('zh'))
      .map((m) => [m.playAtMs - result.t0 - clip.startMs, m.endMs - result.t0 - clip.startMs] as [number, number])
      .sort((a, b) => a[0] - b[0])
    const windows: [number, number][] = []
    for (const [from, to] of spans) {
      const last = windows[windows.length - 1]
      if (last !== undefined && from <= last[1] + GATE_TAIL_MS) last[1] = Math.max(last[1], to)
      else windows.push([from, to])
    }
    if (windows.length === 0) return []
    return [{ run, text: u.source, spokenMs: clip.endMs - clip.startMs, windows: windows.map(([from, to]) => [Math.round(from), Math.round(to + GATE_TAIL_MS)]) }]
  })
})
writeFileSync(join(import.meta.dir, 'playback.json'), `${JSON.stringify(playback)}\n`)
console.log(`playback: ${playback.length} English lines`)
