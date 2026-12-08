// Alignment of each chunk's translation with what it translates (calm transcript 10.4; the owner: "short chunks,
// each with its own translation directly under it"). Streams every hand-checked turn through the learning core's
// live line on a fake clock, the way the engine delivers it (what was said and its translation each in batches, the
// translation behind), on the design's timing and on N variations of it (pace, lags, batch sizes and per-word jitter
// shifted at random), and reports for each chunk:
//
// - clause start / clause end: its translation starts where a clause of the translation starts (the start, after a
//   mark, or at a conjunction or subject pronoun) and ends where one ends (a mark, the end, or before such a word);
//   a translation ending on "and", "the", "to" … is counted as dangling;
// - right (sets with known pairs): the chunk group's translation (a joined chunk shares the one before it) holds the
//   translation of every piece said wholly inside it and none of a piece said wholly outside it (chunk-judge.ts);
// - joined: chunks with no translation of their own;
// - moved: a shown (settled) word that later changed or went to another chunk;
// - settle wait: for each translation character, from its delivery to the core marking it settled (what the stager
//   may show).
//
//   bun tools/reveal-check/align.ts [--variations 20] [--seed 1] [--list] [--only paragraph]
import { DESIGN, judge, makeCore, SETS, stream, variations, type AlignCase, type Verdict } from './alignment'

const arg = (name: string, fallback: number) => {
  const i = Bun.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : Number(Bun.argv[i + 1])
}
const VARIATIONS = arg('variations', 20)
const SEED = arg('seed', 1)
const LIST = Bun.argv.includes('--list')
const ONLY = (() => {
  const i = Bun.argv.indexOf('--only')
  return i < 0 ? undefined : Bun.argv[i + 1]
})()

// ---- Report ----

interface Tally {
  chunks: number
  misaligned: number
  badStart: number
  badEnd: number
  dangling: number
  joined: number
  known: number
  right: number
  groups: number
  groupsRight: number
  moves: number
  waits: number[]
}
const empty = (): Tally => ({ chunks: 0, misaligned: 0, badStart: 0, badEnd: 0, dangling: 0, joined: 0, known: 0, right: 0, groups: 0, groupsRight: 0, moves: 0, waits: [] })

export function tally(into: Tally, testCase: AlignCase, verdict: Verdict, moves: number, waits: readonly number[] = []): void {
  for (const w of waits) into.waits.push(w)
  for (const v of verdict.chunks) {
    into.chunks++
    if (!v.start || !v.end) into.misaligned++
    if (!v.start) into.badStart++
    if (!v.end) into.badEnd++
    if (v.dangling) into.dangling++
    if (v.joined) into.joined++
    if (testCase.known) {
      into.known++
      if (v.right) into.right++
    }
  }
  if (testCase.known) {
    into.groups += verdict.groups
    into.groupsRight += verdict.groupsRight ?? 0
  }
  into.moves += moves
}

const quantile = (xs: readonly number[], p: number) => {
  const sorted = [...xs].sort((a, b) => a - b)
  return Math.round(sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))] ?? 0)
}
const fmt = (t: Tally) =>
  `${t.misaligned}/${t.chunks} misaligned (start ${t.badStart}, end ${t.badEnd}, dangling ${t.dangling}), joined ${t.joined}` +
  (t.known > 0 ? `, right ${t.right}/${t.known} chunks, ${t.groupsRight}/${t.groups} groups` : '') +
  `, moved ${t.moves}; settle wait p50 ${quantile(t.waits, 0.5)} p95 ${quantile(t.waits, 0.95)} max ${quantile(t.waits, 1)} ms`

{
  const core = makeCore()
  const timings = [DESIGN, ...variations(VARIATIONS, SEED)]
  let serial = 0
  const all = { design: empty(), varied: empty() }
  for (const [setName, cases] of Object.entries(SETS)) {
    if (ONLY !== undefined && ONLY !== setName) continue
    const design = empty()
    const varied = empty()
    let worst = { label: '', misaligned: -1 }
    const seen = new Map<string, number>()
    for (const timing of timings) {
      const perTiming = empty()
      for (const testCase of cases) {
        const result = stream(core, testCase, timing, `align-${serial}`, serial++ * 600_000)
        const verdict = judge(testCase, result)
        tally(timing === DESIGN ? design : varied, testCase, verdict, result.moves.length, result.waits)
        tally(perTiming, testCase, verdict, result.moves.length)
        for (const v of verdict.chunks) {
          if (v.start && v.end && v.right !== false) continue
          const key = `${testCase.name} #${v.index + 1}: ${v.said} → "${v.translation}"${v.joined ? ' (joined)' : ''}${!v.start ? ' [start]' : ''}${!v.end ? ' [end]' : ''}${v.right === false ? ' [not its pair]' : ''}`
          seen.set(key, (seen.get(key) ?? 0) + 1)
        }
        if (LIST && result.moves.length > 0) console.log(`  moved (${timing.label}) ${testCase.name}: ${result.moves.slice(0, 3).join('; ')}`)
      }
      if (timing !== DESIGN && perTiming.misaligned > worst.misaligned) worst = { label: `${timing.label} (pace ${timing.pace.toFixed(2)}, lags ${timing.saidLag.toFixed(1)}/${timing.translationLag.toFixed(1)} s, batches ${timing.saidBatch}/${timing.translationBatch} s, jitter ${timing.jitter.toFixed(2)} s)`, misaligned: perTiming.misaligned }
    }
    for (const key of Object.keys(design) as (keyof Tally)[]) {
      if (key === 'waits') {
        all.design.waits.push(...design.waits)
        all.varied.waits.push(...varied.waits)
        continue
      }
      all.design[key] += design[key]
      all.varied[key] += varied[key]
    }
    console.log(`${setName} (${cases.length} turns)`)
    console.log(`  design timing: ${fmt(design)}`)
    console.log(`  ${VARIATIONS} variations: ${fmt(varied)}; worst ${worst.misaligned} misaligned in ${worst.label}`)
    if (LIST) for (const [key, n] of [...seen.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${n}× ${key}`)
  }
  console.log(`all, design timing: ${fmt(all.design)}`)
  console.log(`all, ${VARIATIONS} variations: ${fmt(all.varied)}`)
}
