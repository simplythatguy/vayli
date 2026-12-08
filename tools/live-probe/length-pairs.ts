// Measures how long a Live Translate translation is against what it translates, from every recorded probe run
// (tools/live-probe/results/*.txt: each clip's input and output transcript for each translating session).
// Pairs are whole clips and, where the two texts have the same number of sentences, sentence by sentence in order.
// Length is in units, as the engine counts them (`RotationRepeatRule.units`: a word, or one Han character).
//   bun tools/live-probe/length-pairs.ts
// Prints, per direction, the translation's units per source unit over all pairs, and the bounds the engine uses
// (`UtteranceTracker.fitsLength`) with how many pairs fall outside them.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const resultsDir = join(import.meta.dir, 'results')

/** Words (letters, digits, apostrophes) and single Han characters, as `RotationRepeatRule.units`. */
export function units(text: string): string[] {
  const out: string[] = []
  let word = ''
  for (const char of text.toLowerCase()) {
    if (/\p{Script=Han}/u.test(char)) {
      if (word) { out.push(word); word = '' }
      out.push(char)
    } else if (/[\p{L}\p{N}'’]/u.test(char)) {
      word += char === '’' ? "'" : char
    } else if (word) {
      out.push(word)
      word = ''
    }
  }
  if (word) out.push(word)
  return out
}

export function sentences(text: string): string[] {
  return (text.match(/[^。！？.!?]+[。！？.!?]*/g) ?? []).map((s) => s.trim()).filter((s) => units(s).length > 0)
}

type Pair = { direction: string; source: string; translation: string; kind: 'clip' | 'sentence' }

function pairsOf(file: string): Pair[] {
  const pairs: Pair[] = []
  const blocks = readFileSync(file, 'utf8').split('\n  [target ')
  for (const block of blocks.slice(1)) {
    const target = block.slice(0, block.indexOf(']'))
    if (!block.includes('] translating')) continue
    const input = /\n {4}input {2}\(([^)]*)\): (.*)/.exec(block)
    const output = /\n {4}output \(([^)]*)\): (.*)/.exec(block)
    if (!input || !output || !output[2].trim() || !input[2].trim()) continue
    // A source heard as another script (kana, Vietnamese) has no units in Ting's scripts and is never judged by length.
    const hanSource = /\p{Script=Han}/u.test(input[2])
    const latinSource = /[a-z]/i.test(input[2])
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(input[2])) continue
    const direction = target === 'en' ? 'zh→en' : 'en→zh'
    if ((direction === 'zh→en' && !hanSource) || (direction === 'en→zh' && !latinSource)) continue
    // Whole composed clips (several speakers and languages) are not one line: keep sources in one script only.
    const han = units(input[2]).filter((u) => /\p{Script=Han}/u.test(u)).length
    if (han > 0 && han < units(input[2]).length) continue
    pairs.push({ direction, source: input[2], translation: output[2], kind: 'clip' })
    const s = sentences(input[2])
    const t = sentences(output[2])
    if (s.length > 1 && s.length === t.length) s.forEach((source, i) => pairs.push({ direction, source, translation: t[i], kind: 'sentence' }))
  }
  return pairs
}

/** The engine's bounds: at most 2.6 units per source unit plus 1, at least `minRatio` per source unit minus 2. */
export const bounds = { maxRatio: 2.6, maxSlack: 1, minRatio: { 'en→zh': 0.6, 'zh→en': 0.25 } as Record<string, number>, minSlack: 2 }

function main() {
  const files = readdirSync(resultsDir).filter((name) => name.endsWith('.txt')).map((name) => join(resultsDir, name))
  const all = files.flatMap(pairsOf)
  const unique = [...new Map(all.map((p) => [`${p.direction}|${p.source}|${p.translation}`, p])).values()]
  for (const direction of ['en→zh', 'zh→en']) {
    const mine = unique.filter((p) => p.direction === direction)
    const ratios = mine.map((p) => ({ p, s: units(p.source).length, t: units(p.translation).length })).map((x) => ({ ...x, r: x.t / x.s }))
    ratios.sort((a, b) => a.r - b.r)
    const q = (f: number) => ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))].r.toFixed(2)
    console.log(`${direction}: ${mine.length} distinct pairs (${mine.filter((p) => p.kind === 'clip').length} clips, ${mine.filter((p) => p.kind === 'sentence').length} sentences); units per source unit min ${q(0)}, p5 ${q(0.05)}, p50 ${q(0.5)}, p95 ${q(0.95)}, max ${ratios[ratios.length - 1].r.toFixed(2)}`)
    const below = ratios.filter((x) => x.t < bounds.minRatio[direction] * x.s - bounds.minSlack)
    const above = ratios.filter((x) => x.t > bounds.maxRatio * x.s + bounds.maxSlack)
    console.log(`  below the lower bound (${bounds.minRatio[direction]} × source − ${bounds.minSlack}): ${below.length}; above the upper bound: ${above.length}`)
    for (const x of [...ratios.slice(0, 4), ...below, ...above]) console.log(`    ${x.r.toFixed(2)} (${x.s} → ${x.t}) ${x.p.source.trim()} → ${x.p.translation.trim()}`)
  }
}

if (import.meta.main) main()

/**
 * The quantity the tracker decides on: the first complete sentence of a translation against the first sentence of the
 * line it may translate (the whole line when its transcript has no sentence end). Printed per direction.
 */
export function firstSentenceRatios() {
  const files = readdirSync(resultsDir).filter((name) => name.endsWith('.txt')).map((name) => join(resultsDir, name))
  const clips = [...new Map(files.flatMap(pairsOf).filter((p) => p.kind === 'clip').map((p) => [`${p.direction}|${p.source}|${p.translation}`, p])).values()]
  for (const direction of ['en→zh', 'zh→en']) {
    const rows = clips.filter((p) => p.direction === direction).flatMap((p) => {
      const t = sentences(p.translation)
      if (t.length === 0 || !/[。！？.!?]$/.test(t[0])) return []
      const s1 = units(sentences(p.source)[0] ?? p.source).length
      return [{ p, s1, t1: units(t[0]).length, r: units(t[0]).length / s1 }]
    }).sort((a, b) => a.r - b.r)
    console.log(`${direction} first sentences: ${rows.length}; min ${rows[0]?.r.toFixed(2)}, p5 ${rows[Math.floor(rows.length * 0.05)]?.r.toFixed(2)}, max ${rows[rows.length - 1]?.r.toFixed(2)}`)
    for (const x of rows.slice(0, 5)) console.log(`    ${x.r.toFixed(2)} (${x.s1} → ${x.t1}) ${x.p.source.trim()} → ${sentences(x.p.translation)[0]}`)
  }
}
if (import.meta.main) firstSentenceRatios()
