// Scores the tone core on the test sets built by dataset.ts.
//
//   bun tools/tone-probe/evaluate.ts [synth|lingualibre|ascend ...] [--cold] [--half A|B] [--json out.json]
//
// Correct speech: every attempt's audio says exactly the expected tones. Wrong tones: the same audio
// checked against a phrase where one syllable's tone is different (as if the learner said tone 3
// when tone 4 was asked), every syllable and every other tone. Reports per-tone accuracy, the
// confusion matrix, the false-alarm rate on correct speech, the catch rate on wrong tones, and the
// analysis time.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HERE = import.meta.dir
const CORE = join(HERE, '../../Modules/Platform/cpp/tone')
const BINARY = join(HERE, '.build/tone-probe')

interface Syllable {
  expected: number
  best: number
  detected: number
  verdict: 'match' | 'mismatch' | 'unclear' | 'silent'
  confidence: number
  p: number[]
  voicedMs: number
}
interface Attempt {
  id: string
  analyseMs: number
  autoStopMs: number
  speechEndMs: number
  audioMs: number
  nuclei: number
  countMismatch: number
  nothingHeard: number
  syllables: Syllable[]
  error?: string
}
interface Item {
  id: string
  wav: string
  tones: number[]
  speaker: string
  word: string
}

function build(): void {
  mkdirSync(join(HERE, '.build'), { recursive: true })
  const sources = [join(HERE, 'probe.cpp'), join(CORE, 'ToneCore.cpp'), join(CORE, 'include/ToneCore.h')]
  if (existsSync(BINARY) && sources.every((s) => statSync(s).mtimeMs < statSync(BINARY).mtimeMs)) return
  const r = Bun.spawnSync(['clang++', '-std=c++17', '-O2', '-Wall', '-I', join(CORE, 'include'), sources[0]!, sources[1]!, '-o', BINARY], { stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
}

function probe(lines: string[], cold: boolean): Map<string, Attempt> {
  const manifest = join(HERE, '.build', `run-${process.pid}.tsv`)
  writeFileSync(manifest, lines.join('\n') + '\n')
  const r = Bun.spawnSync([BINARY, 'batch', manifest, ...(cold ? ['--cold'] : [])], { stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
  const out = new Map<string, Attempt>()
  for (const line of r.stdout.toString().split('\n')) {
    if (line.trim() === '') continue
    const a = JSON.parse(line) as Attempt
    out.set(a.id, a)
  }
  return out
}

function readItems(set: string): Item[] {
  const file = join(HERE, '.data', set, 'manifest.tsv')
  if (!existsSync(file)) throw new Error(`no ${file}: run dataset.ts ${set} first`)
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const [id, wav, tones, speaker, word] = l.split('\t')
      return { id: id!, wav: wav!, tones: tones!.split(',').map(Number), speaker: speaker!, word: word! }
    })
}

const pct = (n: number, d: number) => (d === 0 ? '–' : `${((100 * n) / d).toFixed(1)}%`)
const quantile = (values: number[], q: number) => {
  if (values.length === 0) return NaN
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!
}

interface Tally {
  syllables: number
  correctBest: number
  match: number
  unclear: number
  mismatch: number
  silent: number
}
const tally = (): Tally => ({ syllables: 0, correctBest: 0, match: 0, unclear: 0, mismatch: 0, silent: 0 })

/** Half of the voices (by a hash of the speaker key): tune on A, report B as held out. */
function half(items: Item[], which: string | undefined): Item[] {
  if (which === undefined) return items
  return items.filter((i) => (hashKey(i.speaker) % 2 === 0) === (which === 'A'))
}
function hashKey(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

function evaluate(set: string, cold: boolean, which?: string) {
  const items = half(readItems(set), which)
  // Correct runs first in each speaker's order (they teach the speaker estimate), each followed by
  // its wrong-tone runs, which use the estimate without changing it.
  const lines: string[] = []
  const wrongOf = new Map<string, { item: Item; index: number; asked: number }>()
  for (const item of items) {
    lines.push([`ok:${item.id}`, item.wav, item.tones.join(','), item.speaker].join('\t'))
    item.tones.forEach((tone, index) => {
      if (tone < 1 || tone > 4) return
      for (const asked of [1, 2, 3, 4]) {
        if (asked === tone) continue
        const tones = [...item.tones]
        tones[index] = asked
        const id = `wrong:${item.id}:${index}:${asked}`
        wrongOf.set(id, { item, index, asked })
        lines.push([id, item.wav, tones.join(','), item.speaker, 'nolearn'].join('\t'))
      }
    })
  }
  const results = probe(lines, cold)

  const groups = ['isolated', 'multi'] as const
  const group = (item: Item) => (item.tones.length === 1 ? 'isolated' : 'multi')
  const byTone = new Map<string, Tally>()
  const confusion = new Map<string, number[][]>() // [truth 1–5][best 0–5]
  const attempts = { isolated: { n: 0, falseAlarm: 0, countMismatch: 0 }, multi: { n: 0, falseAlarm: 0, countMismatch: 0 } }
  const analyseMs: number[] = []
  const stopDelay: number[] = []
  let errors = 0
  for (const g of groups) confusion.set(g, Array.from({ length: 6 }, () => Array(6).fill(0)))
  for (const item of items) {
    const a = results.get(`ok:${item.id}`)
    if (a === undefined || a.error !== undefined) {
      errors++
      continue
    }
    const g = group(item)
    analyseMs.push(a.analyseMs)
    if (a.autoStopMs > 0) stopDelay.push(a.autoStopMs - a.speechEndMs)
    attempts[g].n++
    if (a.countMismatch) attempts[g].countMismatch++
    if (a.syllables.some((s) => s.verdict === 'mismatch')) attempts[g].falseAlarm++
    a.syllables.forEach((s, i) => {
      const truth = item.tones[i]!
      confusion.get(g)![truth]![s.best]!++
      if (truth === 5) return
      for (const key of [`${g}:${truth}`, `${g}:all`]) {
        const t = byTone.get(key) ?? tally()
        t.syllables++
        if (s.best === truth) t.correctBest++
        t[s.verdict]++
        byTone.set(key, t)
      }
    })
  }
  // Wrong tones: did the altered syllable come back as wrong?
  const caught = new Map<string, Tally>() // key `${g}:${asked}>${said}` and `${g}:all`
  for (const [id, w] of wrongOf) {
    const a = results.get(id)
    if (a === undefined || a.error !== undefined) continue
    const s = a.syllables[w.index]!
    const said = w.item.tones[w.index]!
    const g = group(w.item)
    for (const key of [`${g}:${w.asked}>${said}`, `${g}:all`]) {
      const t = caught.get(key) ?? tally()
      t.syllables++
      if (s.detected === said) t.correctBest++
      t[s.verdict]++
      caught.set(key, t)
    }
  }

  const out: string[] = []
  out.push(`## ${set}${which ? ` (voices half ${which})` : ''}${cold ? ' (cold: nothing known about the voice)' : ' (warm: the voice estimate carries across attempts)'}`)
  out.push(`${items.length} recordings, ${new Set(items.map((i) => i.speaker)).size} voices${errors ? `, ${errors} unreadable` : ''}.`)
  for (const g of groups) {
    const all = byTone.get(`${g}:all`)
    if (all === undefined) continue
    out.push('', `### ${g === 'isolated' ? 'Isolated syllables' : 'Words and phrases (2–5 syllables)'}`)
    out.push('', '| Spoken tone | Syllables | Classifier right | Judged right | Unclear | Judged wrong (false alarm) |', '|---|---|---|---|---|---|')
    for (const tone of [1, 2, 3, 4, 'all'] as const) {
      const t = byTone.get(`${g}:${tone}`)
      if (t === undefined) continue
      out.push(`| ${tone} | ${t.syllables} | ${pct(t.correctBest, t.syllables)} | ${pct(t.match, t.syllables)} | ${pct(t.unclear + t.silent, t.syllables)} | ${pct(t.mismatch, t.syllables)} |`)
    }
    const at = attempts[g]
    out.push('', `Attempts told something was wrong although all was right: ${at.falseAlarm} of ${at.n} (${pct(at.falseAlarm, at.n)}); syllable count far off: ${at.countMismatch}.`)
    const m = confusion.get(g)!
    out.push('', 'Confusion (rows: spoken tone, columns: classifier best; 0 = nothing heard):', '', '| | 0 | 1 | 2 | 3 | 4 | 5 |', '|---|---|---|---|---|---|---|')
    for (const truth of [1, 2, 3, 4, 5]) {
      if (m[truth]!.every((v) => v === 0)) continue
      out.push(`| ${truth} | ${m[truth]!.join(' | ')} |`)
    }
    const c = caught.get(`${g}:all`)
    if (c !== undefined) {
      out.push('', 'Wrong tones (asked for one tone, said another): rows asked → said.', '', '| Asked → said | Cases | Caught (judged wrong) | Unclear | Missed (judged right) | Caught with the right tone named |', '|---|---|---|---|---|---|')
      const keys = [...caught.keys()].filter((k) => k.startsWith(`${g}:`) && k !== `${g}:all`).sort()
      for (const key of [...keys, `${g}:all`]) {
        const t = caught.get(key)!
        out.push(`| ${key.slice(g.length + 1)} | ${t.syllables} | ${pct(t.mismatch, t.syllables)} | ${pct(t.unclear + t.silent, t.syllables)} | ${pct(t.match, t.syllables)} | ${pct(t.correctBest, t.syllables)} |`)
      }
    }
  }
  out.push('', `Analysis time after stop (desktop, Apple silicon): median ${quantile(analyseMs, 0.5).toFixed(2)} ms, p95 ${quantile(analyseMs, 0.95).toFixed(2)} ms, max ${Math.max(...analyseMs).toFixed(2)} ms.`)
  out.push(`Automatic stop after the end of speech: median ${quantile(stopDelay, 0.5).toFixed(0)} ms, p95 ${quantile(stopDelay, 0.95).toFixed(0)} ms (${stopDelay.length} of ${items.length - errors} attempts stopped on silence).`)
  return { text: out.join('\n'), byTone: Object.fromEntries(byTone), caught: Object.fromEntries(caught), attempts }
}

build()
const args = process.argv.slice(2)
const cold = args.includes('--cold')
const jsonAt = args.indexOf('--json')
const halfAt = args.indexOf('--half')
const which = halfAt >= 0 ? args[halfAt + 1] : undefined
const sets = args.filter((a, i) => !a.startsWith('--') && (jsonAt < 0 || i !== jsonAt + 1) && (halfAt < 0 || i !== halfAt + 1))
const report: Record<string, unknown> = {}
for (const set of sets.length > 0 ? sets : ['synth', 'lingualibre']) {
  const r = evaluate(set, cold, which)
  console.log(r.text + '\n')
  report[set] = { byTone: r.byTone, caught: r.caught, attempts: r.attempts }
}
if (jsonAt >= 0) writeFileSync(args[jsonAt + 1]!, JSON.stringify(report, null, 2))
