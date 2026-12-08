// What each translation character's settle wait (align.ts) is spent waiting for. At every delivery the line's state is
// read, and each character delivered but not settled is in one of these states until it settles:
//
// - said: its chunk (the one it ends up under) has not closed yet, so no break after it can be chosen;
// - break: its chunk has closed but the break that ends the piece before it, or its own, is not decided (a better
//   break may still come, the next chunk's first words are not known, or a join is still open);
// - word: it is placed under its chunk, but the end of its word is not certain yet (a Chinese word end inside the last
//   `STABLE_LOOKBACK` characters may still be re-split; an English word at the end of the text may go on);
// - final: the turn's last piece, waiting for the final text.
//
// The time between two deliveries is charged to the state at the first of them.
//
//   bun tools/reveal-check/settle-why.ts [--variations 20] [--seed 1] [--only owner] [--worst 20]
import { DESIGN, lineText, makeCore, SETS, stream, translationLine, variations, type AlignCase, type Timing } from './alignment'
import { displayWords, type Chunk } from '../../src/core/index'

const arg = (name: string, fallback: number) => {
  const i = Bun.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : Number(Bun.argv[i + 1])
}
const ONLY = (() => {
  const i = Bun.argv.indexOf('--only')
  return i < 0 ? undefined : Bun.argv[i + 1]
})()
const WORST = arg('worst', 20)

type State = 'said' | 'break' | 'word' | 'final'
const STATES: readonly State[] = ['said', 'break', 'word', 'final']

const visible = (text: string) => text.replace(/\s/g, '')

/** Characters settled, and characters placed under a chunk, in delivery order (as align.ts counts them). */
function counts(chunks: readonly Chunk[]): { settled: number; placed: number; chunkOf: number[]; closed: boolean[] } {
  let settled = 0
  let placed = 0
  let stop = false
  const chunkOf: number[] = []
  for (const chunk of chunks) {
    const tr = translationLine(chunk)
    const n = visible(lineText(chunk)).length
    for (let i = 0; i < n; i++) chunkOf.push(chunk.index)
    placed += n
    if (stop) continue
    if (tr.done) {
      settled += n
      continue
    }
    for (const w of displayWords(tr)) {
      if (!w.settled) break
      settled += visible(w.text).length
    }
    stop = true
  }
  return { settled, placed, chunkOf, closed: chunks.map((c) => c.closed) }
}

interface CharWait {
  readonly total: number
  readonly by: Record<State, number>
  readonly chunk: number
}

function why(core: ReturnType<typeof makeCore>, testCase: AlignCase, timing: Timing, id: string, base: number): CharWait[] {
  const ticks: { t: number; delivered: number; settled: number; placed: number; closed: boolean[]; final: boolean }[] = []
  let finalChunkOf: number[] = []
  stream(core, testCase, timing, id, base, (t, chunks, delivered, final) => {
    const c = counts(chunks)
    ticks.push({ t: t * 1000, delivered: visible(delivered).length, settled: Math.min(c.settled, visible(delivered).length), placed: c.placed, closed: c.closed, final })
    if (final) finalChunkOf = c.chunkOf
  })
  const out: CharWait[] = []
  const total = ticks.at(-1)?.delivered ?? 0
  for (let i = 0; i < total; i++) {
    const by: Record<State, number> = { said: 0, break: 0, word: 0, final: 0 }
    const from = ticks.findIndex((k) => k.delivered > i)
    const to = ticks.findIndex((k) => k.settled > i)
    const chunk = finalChunkOf[i] ?? -1
    for (let k = from; k < to; k++) {
      const tick = ticks[k]!
      const span = Math.max(0, ticks[k + 1]!.t - tick.t)
      const last = k === ticks.length - 2
      const state: State = last && ticks[k + 1]!.final && tick.placed > i ? 'final' : i < tick.placed ? 'word' : tick.closed[chunk] === true ? 'break' : 'said'
      by[state] += span
    }
    out.push({ total: to < 0 || from < 0 ? 0 : ticks[to]!.t - ticks[from]!.t, by, chunk })
  }
  return out
}

const quantile = (xs: readonly number[], p: number) => {
  const sorted = [...xs].sort((a, b) => a - b)
  return Math.round(sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))] ?? 0)
}

{
  const core = makeCore()
  const timings = [DESIGN, ...variations(arg('variations', 20), arg('seed', 1))]
  let serial = 0
  for (const [setName, cases] of Object.entries(SETS)) {
    if (ONLY !== undefined && ONLY !== setName) continue
    const all: CharWait[] = []
    const runs: { name: string; timing: string; waits: CharWait[] }[] = []
    for (const timing of timings) {
      for (const testCase of cases) {
        const waits = why(core, testCase, timing, `why-${serial}`, serial++ * 600_000)
        all.push(...waits)
        runs.push({ name: testCase.name, timing: timing.label, waits })
      }
    }
    const sum = (state: State) => all.reduce((n, w) => n + w.by[state], 0)
    const grand = STATES.reduce((n, s) => n + sum(s), 0)
    console.log(`${setName}: ${all.length} characters, wait p50 ${quantile(all.map((w) => w.total), 0.5)} p95 ${quantile(all.map((w) => w.total), 0.95)} max ${quantile(all.map((w) => w.total), 1)} ms`)
    console.log(`  share of all waiting: ${STATES.map((s) => `${s} ${Math.round((100 * sum(s)) / Math.max(1, grand))}%`).join(', ')}`)
    for (const s of STATES) {
      const xs = all.map((w) => w.by[s])
      console.log(`  ${s}: p50 ${quantile(xs, 0.5)} p95 ${quantile(xs, 0.95)} max ${quantile(xs, 1)} ms`)
    }
    const worst = runs.map((r) => ({ ...r, max: Math.max(0, ...r.waits.map((w) => w.total)) })).sort((a, b) => b.max - a.max).slice(0, WORST)
    console.log(`  worst ${WORST} turns (per chunk: the longest-waiting character's wait = said + break + word + final):`)
    for (const r of worst) {
      const chunks = new Map<number, CharWait>()
      for (const w of r.waits) if ((chunks.get(w.chunk)?.total ?? -1) < w.total) chunks.set(w.chunk, w)
      const parts = [...chunks.entries()]
        .filter(([, w]) => w.total >= 900)
        .map(([k, w]) => `#${k + 1} ${Math.round(w.total)} = ${STATES.map((s) => Math.round(w.by[s])).join(' + ')}`)
      console.log(`    ${r.name} (${r.timing}) max ${Math.round(r.max)} ms: ${parts.join('; ')}`)
    }
  }
}
