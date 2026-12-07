// Chooses the verdict thresholds: for each (accept, reject, minimum reliability) it replays the
// decision rule of ToneCore.cpp `classify` over the posteriors of every correct recording, and
// reports the false-alarm rate (a right tone judged wrong) against the catch rate (a wrong tone
// judged wrong). A wrong tone is simulated by asking for another tone than the one spoken; the
// posteriors do not depend on what was asked, so one probe run serves every case.
//
//   bun tools/tone-probe/sweep.ts synth ascend --half A

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HERE = import.meta.dir
const BINARY = join(HERE, '.build/tone-probe')

interface Syl {
  expected: number
  best: number
  rel: number
  p: number[]
}

function hashKey(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const args = process.argv.slice(2)
const halfAt = args.indexOf('--half')
const which = halfAt >= 0 ? args[halfAt + 1] : undefined
const sets = args.filter((a, i) => !a.startsWith('--') && (halfAt < 0 || i !== halfAt + 1))

for (const set of sets) {
  const lines = readFileSync(join(HERE, '.data', set, 'manifest.tsv'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .filter((l) => which === undefined || set === 'synth' || (hashKey(l.split('\t')[3]!) % 2 === 0) === (which === 'A'))
  const manifest = join(HERE, '.build', `sweep-${process.pid}.tsv`)
  writeFileSync(manifest, lines.join('\n') + '\n')
  const out = Bun.spawnSync([BINARY, 'batch', manifest], { stdout: 'pipe' }).stdout.toString()
  const syllables: (Syl & { judged: boolean })[] = []
  for (const line of out.split('\n')) {
    if (line.trim() === '') continue
    const a = JSON.parse(line)
    if (a.error) continue
    for (const s of a.syllables) if (s.expected >= 1 && s.expected <= 4) syllables.push({ ...s, judged: !a.countMismatch && s.verdict !== 'silent' })
  }
  console.log(`\n## ${set}${which && set !== 'synth' ? ` (half ${which})` : ''}: ${syllables.length} syllables`)
  console.log('| temperature | accept | reject | min reliability | false alarm | caught | unclear when right |')
  console.log('|---|---|---|---|---|---|---|')
  // The probe's posteriors use the core's temperature (1.5); another temperature T re-weights them as p^(1.5/T).
  for (const temperature of [1, 1.5]) {
  const tempered = syllables.map((s) => {
    const raised = s.p.map((v) => Math.pow(v, 1.5 / temperature))
    const sum = raised.reduce((a, b) => a + b, 0)
    return { ...s, p: raised.map((v) => v / sum) }
  })
  for (const accept of [0.1, 0.15, 0.2, 0.25]) {
    for (const reject of [0.5, 0.6, 0.7, 0.8]) {
      for (const minRel of [0.4, 0.55, 0.7]) {
        let fa = 0, unclear = 0, caught = 0, cases = 0
        for (const s of tempered) {
          const decide = (asked: number) => {
            if (!s.judged) return 'unclear'
            const p = (t: number) => s.p[t - 1]!
            if (p(asked) >= accept) return 'match'
            if (s.best !== 5 && p(s.best) >= reject && s.rel >= minRel) return 'mismatch'
            return 'unclear'
          }
          const right = decide(s.expected)
          if (right === 'mismatch') fa++
          if (right === 'unclear') unclear++
          for (const asked of [1, 2, 3, 4]) {
            if (asked === s.expected) continue
            cases++
            if (decide(asked) === 'mismatch') caught++
          }
        }
        const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`
        console.log(`| ${temperature} | ${accept} | ${reject} | ${minRel} | ${pct(fa, syllables.length)} | ${pct(caught, cases)} | ${pct(unclear, syllables.length)} |`)
      }
    }
  }
  }
}
