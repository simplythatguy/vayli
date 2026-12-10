// Texts for the streaming tests (segment.test.ts, src/app/__tests__/chunk-words.test.ts): every Chinese string in the
// fixtures, runs of two and three fixture clauses with nothing between them, words that only a whole clause decides put
// at the joins, and runs past the chunk's length cap with such a word put across the cap.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const fixtures = join(import.meta.dir, 'fixtures')
const texts = new Set<string>()
for (const file of readdirSync(fixtures, { withFileTypes: true })) {
  if (file.isDirectory()) continue
  for (const match of readFileSync(join(fixtures, file.name), 'utf8').matchAll(/['"`]([^'"`\n]*[一-鿿][^'"`\n]*)['"`]/g)) texts.add(match[1]!)
}

export const base = [...texts]
export const clauses = [...new Set(base.flatMap((text) => text.split(/[^一-鿿]+/)).filter((clause) => clause.length >= 2))]
const n = clauses.length
export const pairs = clauses.map((clause, i) => clause + clauses[(i * 7 + 3) % n]!)
export const triples = clauses.map((clause, i) => clause + clauses[(i * 13 + 5) % n]! + clauses[(i * 31 + 11) % n]!)
export const RULE_WORDS = ['你好', '好的', '知道了', '对了', '有了', '那是', '是的', '最好', '这个最好吃', '得了', '你得了几分', '十分', '妈的', '长得', '他把门', '你把电视', '小王', '下周', '大一']
export const joins = clauses.slice(0, 600).map((clause, i) => RULE_WORDS[i % RULE_WORDS.length]! + clause + RULE_WORDS[(i * 5 + 2) % RULE_WORDS.length]! + clauses[(i * 17 + 1) % n]!)

/**
 * Runs past the length cap with a word that only its clause decides put across the cap (the fixtures cut few chunks
 * for length, and none at such a word): 把门锁上了 streamed is 把 门 锁上 until 了 arrives, 下周五 is 下周 五 until 五 does.
 */
export const capRuns = clauses.slice(0, 40).flatMap((_, i) => {
  let run = ''
  for (let j = i; run.length < 30; j = (j * 7 + 3) % n) run += clauses[(j * 7 + 3) % n]!
  return [...RULE_WORDS, '把门锁上了', '下周五'].flatMap((word) => [14, 15, 16, 17, 18, 19, 20, 21].map((at) => run.slice(0, at) + word + run.slice(at)))
})

/** Cumulative prefixes, `step` characters apart. */
export const prefixes = (text: string, step: number) => Array.from({ length: Math.ceil(text.length / step) }, (_, i) => text.slice(0, Math.min(text.length, (i + 1) * step)))
