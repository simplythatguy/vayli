/**
 * Compares two built dictionary assets, entry by entry: headwords added or removed, default reading changed, first
 * sense changed, senses changed, cost, HSK level and flags. Use it after every rebuild to review what a build change
 * did to the whole asset.
 *
 *   bun tools/dict/compare.ts <old zh-dictionary.data.ts> [new zh-dictionary.data.ts] [--all]
 *
 * The new asset defaults to src/assets/dict/zh-dictionary.data.ts. Without --all, only entries whose first sense or
 * default reading changed are listed one per line (the counts cover everything).
 */
import { join, resolve } from 'node:path'
import { Dictionary } from '../../src/core/dict/dictionary'
import type { DictionaryData } from '../../src/core/dict/format'

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const listAll = process.argv.includes('--all')
if (args[0] === undefined) {
  console.error('usage: bun tools/dict/compare.ts <old asset> [new asset] [--all]')
  process.exit(1)
}
const load = async (path: string) => new Dictionary(((await import(resolve(path))) as { default: DictionaryData }).default)
const before = await load(args[0])
const after = await load(args[1] ?? join(import.meta.dir, '..', '..', 'src', 'assets', 'dict', 'zh-dictionary.data.ts'))

const words = (dictionary: Dictionary) => {
  const out = new Map<string, number>()
  for (let id = 0; id < dictionary.size; id++) out.set(dictionary.wordOf(id), id)
  return out
}
const oldWords = words(before)
const newWords = words(after)

const counts = { added: 0, removed: 0, firstSense: 0, defaultReading: 0, readingOrder: 0, senses: 0, cost: 0, hsk: 0, flags: 0 }
const lines: string[] = []
for (const [word, newId] of newWords) {
  const oldId = oldWords.get(word)
  if (oldId === undefined) {
    counts.added++
    lines.push(`+ ${word}`)
    continue
  }
  const a = before.entry(oldId)
  const b = after.entry(newId)
  const firstA = a.readings[0]?.senses[0] ?? ''
  const firstB = b.readings[0]?.senses[0] ?? ''
  const changed: string[] = []
  if (a.readings[0]?.numbered !== b.readings[0]?.numbered) {
    counts.defaultReading++
    changed.push(`reading ${a.readings[0]?.numbered} → ${b.readings[0]?.numbered}`)
  } else if (a.readings.map((r) => r.numbered).join('|') !== b.readings.map((r) => r.numbered).join('|')) counts.readingOrder++
  if (firstA !== firstB) {
    counts.firstSense++
    changed.push(`first "${firstA}" → "${firstB}"`)
  }
  const sensesA = a.readings.map((r) => `${r.numbered}: ${r.senses.join(' / ')}`).join(' || ')
  const sensesB = b.readings.map((r) => `${r.numbered}: ${r.senses.join(' / ')}`).join(' || ')
  if (sensesA !== sensesB) {
    counts.senses++
    if (changed.length === 0 && listAll) changed.push(`senses ${sensesA} → ${sensesB}`)
  }
  if (before.cost(oldId) !== after.cost(newId)) counts.cost++
  if (a.hsk !== b.hsk) counts.hsk++
  if (a.particle !== b.particle || a.properOnly !== b.properOnly || before.isAlone(oldId) !== after.isAlone(newId)) counts.flags++
  if (changed.length > 0) lines.push(`${word}: ${changed.join('; ')}`)
}
for (const word of oldWords.keys()) {
  if (!newWords.has(word)) {
    counts.removed++
    lines.push(`- ${word}`)
  }
}
console.log(lines.join('\n'))
console.log(JSON.stringify({ entriesBefore: oldWords.size, entriesAfter: newWords.size, ...counts }, null, 2))
