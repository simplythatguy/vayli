/**
 * Audits the default (first) reading of the most frequent characters and words
 * in the shipped dictionary against two independent references:
 *
 * - Unicode Unihan `kMandarin` (the most customary mainland reading of a character),
 *   from Unihan_Readings.txt in https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip
 * - mozillazg/phrase-pinyin-data large_pinyin.txt (MIT), for words.
 *
 *   bun tools/dict/audit-readings.ts <sources-dir> <Unihan_Readings.txt> <large_pinyin.txt> [chars=2000] [words=5000]
 *
 * <sources-dir> is the folder from tools/dict/fetch.sh (for the subtitle counts that rank
 * frequency). Syllables must match exactly; tones must match unless either side is neutral
 * (the references rarely mark neutral tones: 东西 dōng xī). Prints each disagreement as
 * `order` (another reading of the entry matches the reference: the default is chosen wrong)
 * or `data` (no reading matches: a difference between CC-CEDICT and the reference).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadDictionary } from '../../src/core/index'
import { parseNumbered } from '../../src/core/pinyin'

const [sourcesDir, unihanPath, phrasesPath] = process.argv.slice(2)
const charLimit = Number(process.argv[5] ?? 2000)
const wordLimit = Number(process.argv[6] ?? 5000)
if (sourcesDir === undefined || unihanPath === undefined || phrasesPath === undefined) {
  console.error('usage: bun tools/dict/audit-readings.ts <sources-dir> <Unihan_Readings.txt> <large_pinyin.txt> [chars] [words]')
  process.exit(1)
}

/** Tone-marked pinyin syllable → [base, tone 1–5]. */
const MARKS: Record<string, [string, number]> = {}
for (const [base, marks] of [['a', 'āáǎà'], ['e', 'ēéěè'], ['i', 'īíǐì'], ['o', 'ōóǒò'], ['u', 'ūúǔù'], ['ü', 'ǖǘǚǜ']] as const) {
  for (let t = 0; t < 4; t++) MARKS[marks.charAt(t)] = [base, t + 1]
}
function parseMarked(syllable: string): [string, number] {
  let base = ''
  let tone = 5
  for (const ch of syllable.toLowerCase().normalize('NFC')) {
    const mark = MARKS[ch]
    if (mark !== undefined) {
      base += mark[0]
      tone = mark[1]
    } else base += ch
  }
  return [base.replace(/ü/g, 'v').replace(/[^a-z]/g, ''), tone]
}
const fromNumbered = (numbered: string): [string, number][] =>
  parseNumbered(numbered).map((syllable) => [syllable.base.toLowerCase().replace(/ü/g, 'v'), syllable.tone === 0 ? 5 : syllable.tone])

/**
 * Same syllables; same tones unless either is neutral. The reference writes the
 * spoken tone changes of 一 and 不 (一个 yí gè) and erhua as a full syllable
 * (这儿 zhè er); the dictionary keeps citation tones and "r", so those agree too.
 */
function agrees(ours: [string, number][], reference: [string, number][]): boolean {
  if (ours.length !== reference.length) return false
  return ours.every(([base, tone], i) => {
    const [refBase, refTone] = reference[i]!
    if (base === 'r' && refBase === 'er') return true
    if (base !== refBase) return false
    if (tone === refTone || tone === 5 || refTone === 5) return true
    return (base === 'yi' && tone === 1) || (base === 'bu' && tone === 4)
  })
}

const subtitle = new Map<string, number>()
for (const line of readFileSync(join(sourcesDir, 'fw_zh_cn_full.txt'), 'utf8').split('\n')) {
  const space = line.lastIndexOf(' ')
  if (space > 0) subtitle.set(line.slice(0, space), Number(line.slice(space + 1)))
}

const unihan = new Map<string, [string, number]>()
for (const line of readFileSync(unihanPath, 'utf8').split('\n')) {
  const match = /^U\+([0-9A-F]+)\tkMandarin\t(\S+)/.exec(line)
  if (match !== null) unihan.set(String.fromCodePoint(parseInt(match[1]!, 16)), parseMarked(match[2]!))
}

const phrases = new Map<string, [string, number][]>()
for (const line of readFileSync(phrasesPath, 'utf8').split('\n')) {
  const colon = line.indexOf(': ')
  if (colon <= 0 || line.startsWith('#')) continue
  const word = line.slice(0, colon)
  const reading = line.slice(colon + 2).split('#')[0]!.trim()
  phrases.set(word, reading.split(/\s+/).map(parseMarked))
}

const dictionary = loadDictionary()
const show = (reading: [string, number][]) => reading.map(([base, tone]) => base + tone).join(' ')

function audit(label: string, candidates: string[], reference: (word: string) => [string, number][] | undefined, limit: number): void {
  const ranked = candidates.sort((a, b) => (subtitle.get(b) ?? 0) - (subtitle.get(a) ?? 0)).slice(0, limit)
  let checked = 0
  let noReference = 0
  const order: string[] = []
  const data: string[] = []
  ranked.forEach((word, rank) => {
    const ref = reference(word)
    if (ref === undefined) {
      noReference++
      return
    }
    checked++
    const readings = dictionary.lookup(word)!.readings.map((reading) => fromNumbered(reading.numbered))
    if (agrees(readings[0]!, ref)) return
    const line = `#${rank + 1} ${word} ours ${show(readings[0]!)} reference ${show(ref)}${readings.length > 1 ? ` (all: ${readings.map(show).join(' | ')})` : ''}`
    if (readings.some((reading) => agrees(reading, ref))) order.push(line)
    else data.push(line)
  })
  console.log(`\n## ${label}: top ${ranked.length} by subtitle count, ${checked} with a reference, ${noReference} without`)
  console.log(`order (default reading chosen wrong, another reading matches): ${order.length}`)
  for (const line of order) console.log('  ' + line)
  console.log(`data (no reading matches the reference): ${data.length}`)
  for (const line of data) console.log('  ' + line)
}

const singles: string[] = []
const multis: string[] = []
for (let id = 0; id < dictionary.size; id++) {
  const word = dictionary.wordOf(id)
  if (!/^[㐀-鿿]+$/.test(word) || !subtitle.has(word)) continue
  if (word.length === 1) singles.push(word)
  else multis.push(word)
}
audit('Characters (Unihan kMandarin)', singles, (word) => (unihan.has(word) ? [unihan.get(word)!] : undefined), charLimit)
audit('Words (phrase-pinyin-data)', multis, (word) => phrases.get(word), wordLimit)
