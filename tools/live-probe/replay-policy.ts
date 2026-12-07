// Replays recorded Gemini audio arrival timelines (tools/live-probe/results/*.json) through
// the playback policy at several cushion settings, offline. Reports underruns per minute and
// the lag the cushion adds.
//   bun tools/live-probe/replay-policy.ts [results/*.json]
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_JITTER, decideChunk, fixedJitter, initialJitterState, type JitterSettings,
} from '../../src/live/playback'
import { percentile } from '../../src/live/stats'

/** A silence longer than this between two speech chunks is a new turn, not a hole mid-utterance. */
const TURN_GAP_MS = 2000

type Chunk = { t: number; ms: number; voiced: [number, number] | null | undefined }
type Run = { file: string; target: string; chunks: Chunk[] }

function loadRuns(files: string[]): Run[] {
  return files.flatMap((file) => {
    const data = JSON.parse(readFileSync(file, 'utf8')) as { events: { target: string; events: Record<string, unknown>[] }[] }
    return data.events.flatMap((session) => {
      const chunks = session.events
        .filter((event) => event.type === 'audio' && typeof event.ms === 'number' && 'voiced' in event)
        .map((event) => ({ t: event.t as number, ms: event.ms as number, voiced: event.voiced as Chunk['voiced'] }))
      return chunks.length > 0 ? [{ file, target: session.target, chunks }] : []
    })
  })
}

/** The legacy policy shipped first: cushion on every dry queue, drop silence above the cushion. */
function legacy(run: Run, cushionMs: number) {
  const chops = { small: 0, large: 0 }
  let previous: Chunk | undefined
  let playhead = -Infinity
  let lastVoiced = false
  let underruns = 0
  let gapMs = 0
  const delays: number[] = []
  for (const chunk of run.chunks) {
    const voiced = chunk.voiced != null
    const backlog = playhead - chunk.t
    if (!voiced && backlog > cushionMs) {
      lastVoiced = false
      continue
    }
    const start = backlog >= 0 ? playhead : chunk.t + cushionMs
    if (voiced && lastVoiced && backlog < 0 && start - playhead < TURN_GAP_MS) {
      underruns++
      gapMs += start - playhead
      if (previous !== undefined && endsVoiced(previous)) {
        if (start - playhead < 400) chops.small++
        else chops.large++
      }
    }
    if (voiced) delays.push(start - chunk.t)
    playhead = start + chunk.ms
    lastVoiced = voiced
    previous = chunk
  }
  return { underruns, gapMs, delays, cushionEnd: cushionMs, chops }
}

/** The chunk's speech runs into its last 20 ms, so a hole right after it cuts a sound. */
function endsVoiced(chunk: Chunk): boolean {
  return chunk.voiced != null && chunk.voiced[1] >= (chunk.ms / 1000) * 24_000 - 480
}

function adaptive(run: Run, settings: JitterSettings) {
  const state = initialJitterState(settings)
  let playhead = -Infinity
  let underruns = 0
  let gapMs = 0
  let previous: Chunk | undefined
  const chops = { small: 0, large: 0 }
  const delays: number[] = []
  for (const chunk of run.chunks) {
    const voiced = chunk.voiced != null
    const backlog = Math.max(0, playhead - chunk.t)
    const decision = decideChunk(state, settings, playhead > chunk.t ? backlog : 0, voiced, Math.max(0, chunk.t - playhead))
    if (decision.action === 'drop') continue
    const start = playhead >= chunk.t ? playhead : chunk.t + decision.leadingMs
    if (decision.underrun) {
      underruns++
      gapMs += start - playhead
      if (previous !== undefined && endsVoiced(previous)) {
        if (start - playhead < 400) chops.small++
        else chops.large++
      }
    }
    if (voiced) delays.push(start - chunk.t)
    playhead = start + chunk.ms / decision.rate
    previous = chunk
  }
  return { underruns, gapMs, delays, cushionEnd: state.cushionMs, chops }
}

function lateChunks(run: Run): number {
  let late = 0
  for (let index = 1; index < run.chunks.length; index++) {
    if (run.chunks[index]!.t - run.chunks[index - 1]!.t > run.chunks[index - 1]!.ms + 50) late++
  }
  return late
}

const directory = join(import.meta.dir, 'results')
const files = process.argv.slice(2).length > 0
  ? process.argv.slice(2)
  : readdirSync(directory).filter((name) => name.endsWith('.json') && !name.startsWith('simulator')).map((name) => join(directory, name))
const runs = loadRuns(files)
const minutes = runs.reduce((sum, run) => sum + (run.chunks.at(-1)!.t - run.chunks[0]!.t), 0) / 60_000
const late = runs.reduce((sum, run) => sum + lateChunks(run), 0)
console.log(`${runs.length} session streams from ${files.length} runs, ${minutes.toFixed(1)} min of audio, ${late} chunks arrived >50 ms late (${(late / minutes).toFixed(1)}/min)\n`)
console.log('policy                       underruns/min  gap ms/min  mid-word cuts/min (<400 ms | >=400 ms)  voiced chunk delay p50 / p95 (ms)')
const report = (name: string, results: ReturnType<typeof adaptive>[]) => {
  const underruns = results.reduce((sum, r) => sum + r.underruns, 0)
  const gaps = results.reduce((sum, r) => sum + r.gapMs, 0)
  const delays = results.flatMap((r) => r.delays)
  const small = results.reduce((sum, r) => sum + r.chops.small, 0)
  const large = results.reduce((sum, r) => sum + r.chops.large, 0)
  console.log(`${name.padEnd(28)} ${(underruns / minutes).toFixed(2).padStart(13)} ${(gaps / minutes).toFixed(0).padStart(11)}  ${(small / minutes).toFixed(2).padStart(17)} | ${(large / minutes).toFixed(2).padEnd(18)}  ${percentile(delays, 50).toFixed(0).padStart(6)} / ${percentile(delays, 95).toFixed(0)}`)
}
report('legacy 150 ms (first build)', runs.map((run) => legacy(run, 150)))
for (const cushion of [0, 40, 80, 120, 160, 200, 250, 300, 350, 400, 500]) report(`fixed ${cushion} ms`, runs.map((run) => adaptive(run, fixedJitter(cushion))))
report(`adaptive ${DEFAULT_JITTER.startMs}/${DEFAULT_JITTER.minMs}-${DEFAULT_JITTER.maxMs} (shipped)`, runs.map((run) => adaptive(run, DEFAULT_JITTER)))
for (const variant of [
  { startMs: 400, minMs: 400, maxMs: 600, growMs: 100, shrinkMs: 10, shrinkAfter: 32 },
  { startMs: 350, minMs: 350, maxMs: 600, growMs: 100, shrinkMs: 10, shrinkAfter: 32 },
  { startMs: 400, minMs: 300, maxMs: 600, growMs: 100, shrinkMs: 10, shrinkAfter: 32 },
]) {
  report(`adaptive ${variant.startMs}/${variant.minMs}-${variant.maxMs}`, runs.map((run) => adaptive(run, variant)))
}
if (process.env.SHOW_CUTS !== undefined) {
  for (const run of runs) {
    const settings = fixedJitter(Number(process.env.SHOW_CUTS))
    const state = initialJitterState(settings)
    let playhead = -Infinity
    let previous: Chunk | undefined
    for (const chunk of run.chunks) {
      const decision = decideChunk(state, settings, Math.max(0, playhead - chunk.t), chunk.voiced != null, Math.max(0, chunk.t - playhead))
      if (decision.action === 'drop') continue
      const start = playhead >= chunk.t ? playhead : chunk.t + decision.leadingMs
      if (decision.underrun && previous !== undefined && endsVoiced(previous) && start - playhead < 400) {
        console.log(`cut ${run.file.split('/').at(-1)!.slice(11, 19)} ${run.target} t=${chunk.t} gap ${(start - playhead).toFixed(0)} interval ${chunk.t - previous.t} rate ${decision.rate}`)
      }
      playhead = start + chunk.ms / decision.rate
      previous = chunk
    }
  }
}
