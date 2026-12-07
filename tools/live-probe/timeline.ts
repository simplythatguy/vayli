// Prints what each session returned over time for one probe run of one composed clip: the parts as
// spoken (from the clip's .json), every input and output transcript piece, and each run of voiced
// translated audio, all on the speaker's clock (ms since the clip started).
//   bun tools/live-probe/timeline.ts results/<run>.json clips/<clip>.json [--gap-ms 1000]
import { readFileSync } from 'node:fs'

type Part = { who: string; language: string; text: string; startMs: number; endMs: number; kind: string }
type Event = { t: number; type: string; kind?: string; text?: string; languageCode?: string; ms?: number; voiced?: [number, number] | null }
type Run = { chunkMs: number; events: { target: string; events: Event[] }[] }

export type Row = { at: number; lane: string; text: string }

/** Rows for one run: parts, transcript pieces and voiced audio runs, sorted by time on the clip's clock. */
export function timelineRows(run: Run, parts: Part[], gapMs: number): Row[] {
  // Chunk i (captured during [i, i+1) × chunkMs) is sent at its end; the clip starts after the gap.
  const clip = (t: number) => t - gapMs + run.chunkMs
  const rows: Row[] = parts.map((part) => ({ at: part.startMs, lane: `said ${part.who}`, text: `${part.text}  [${part.kind}, ${part.language}, ${part.startMs}–${part.endMs}]` }))
  for (const session of run.events) {
    let voicedFrom: number | undefined
    let voicedTo = 0
    const flush = () => {
      if (voicedFrom !== undefined) rows.push({ at: voicedFrom, lane: `voice ${session.target}`, text: `voiced audio arrived ${voicedFrom}–${voicedTo}` })
      voicedFrom = undefined
    }
    for (const event of session.events) {
      const at = Math.round(clip(event.t))
      if (event.type === 'transcript') {
        rows.push({ at, lane: `${event.kind} ${session.target}`, text: `${event.text} (${event.languageCode ?? '?'})` })
      } else if (event.type === 'audio') {
        if (event.voiced != null) {
          const start = at + Math.round((event.voiced[0] / 24_000) * 1000)
          if (voicedFrom === undefined || start - voicedTo > 400) { flush(); voicedFrom = start }
          voicedTo = at + Math.round((event.voiced[1] / 24_000) * 1000)
        }
      }
    }
    flush()
  }
  return rows.sort((a, b) => a.at - b.at)
}

if (import.meta.main) {
  const [runFile, clipFile, ...rest] = process.argv.slice(2)
  if (runFile === undefined || clipFile === undefined) {
    console.error('usage: timeline.ts results/<run>.json clips/<clip>.json [--gap-ms 1000]')
    process.exit(2)
  }
  const gapIndex = rest.indexOf('--gap-ms')
  const gapMs = gapIndex >= 0 ? Number(rest[gapIndex + 1]) : 1000
  const run = JSON.parse(readFileSync(runFile, 'utf8')) as Run
  const { parts } = JSON.parse(readFileSync(clipFile, 'utf8')) as { parts: Part[] }
  for (const row of timelineRows(run, parts, gapMs)) console.log(`${String(row.at).padStart(6)}  ${row.lane.padEnd(16)} ${row.text}`)
}
