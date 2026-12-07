/**
 * Checks every respelling against how an English reader would say it.
 *
 * For each Mandarin syllable it asks espeak-ng (US English) to read the
 * respelling, reduces the IPA to coarse English sounds, and compares that with
 * the syllable's target: the Mandarin sound mapped to its nearest English
 * sounds (written below, independent of the respelling table). It prints every
 * syllable whose reading is off (wrong initial, wrong vowel, extra syllable,
 * dropped consonant), the justified exceptions with their reasons, and the
 * spellings that several syllables share.
 *
 *   brew install espeak-ng
 *   bun tools/respell-check/check.ts            # summary + problems
 *   bun tools/respell-check/check.ts --all      # every syllable with its reading
 *
 * Exit code 1 when a syllable is off and not in JUSTIFIED.
 */
import { MANDARIN_SYLLABLES, respellSyllable, splitSyllable } from '../../src/core/respell'
import { CLUSTERS, EXCEPTIONS, SHARED_REASONS } from './justified'

// ---------------------------------------------------------------------------
// Coarse English sounds. espeak-ng IPA → tokens.

const VOWELS: Readonly<Record<string, string>> = {
  iː: 'EE', i: 'EE', ɪ: 'IH', ᵻ: 'IH', eɪ: 'EY', e: 'EH', ɛ: 'EH', æ: 'AE', aɪ: 'AY', aʊ: 'OW', ɔɪ: 'OY',
  oʊ: 'OH', o: 'OH', ɑː: 'AH', ɑ: 'AH', a: 'AH', ɔː: 'AW', ɔ: 'AW', uː: 'UU', u: 'UU', ʊ: 'UU',
  ʌ: 'UH', ə: 'UH', ɐ: 'UH', ɜː: 'ER', ɜ: 'ER', ɚ: 'ER', ɝ: 'ER', 'ɑːɹ': 'AH r', 'ɔːɹ': 'AW r', 'ɛɹ': 'EH r', 'ɪɹ': 'IH r', 'ʊɹ': 'UU r', 'əl': 'UH l',
}
const CONSONANTS: Readonly<Record<string, string>> = {
  dʒ: 'j', tʃ: 'ch', ʃ: 'sh', ʒ: 'zh', ŋ: 'ng', ɹ: 'r', ɾ: 'd', ɡ: 'g', θ: 'th', ð: 'dh', j: 'y',
  b: 'b', p: 'p', m: 'm', f: 'f', v: 'v', d: 'd', t: 't', n: 'n', l: 'l', k: 'k', h: 'h', s: 's', z: 'z', w: 'w',
}
const SYMBOLS = [...Object.keys(VOWELS), ...Object.keys(CONSONANTS)].sort((a, b) => b.length - a.length)
const VOWEL_CODES = new Set(['EE', 'IH', 'EY', 'EH', 'AE', 'AY', 'OW', 'OY', 'OH', 'AH', 'AW', 'UU', 'UH', 'ER'])

export function tokens(ipa: string): string[] {
  const text = ipa.replace(/[ˈˌ‿ʔ\s-]/g, '')
  const out: string[] = []
  let i = 0
  while (i < text.length) {
    const symbol = SYMBOLS.find((candidate) => text.startsWith(candidate, i))
    if (symbol === undefined) {
      out.push(`?${text.charAt(i)}`)
      i++
      continue
    }
    out.push(...(VOWELS[symbol] ?? CONSONANTS[symbol]!).split(' '))
    i += symbol.length
  }
  return out
}

/**
 * espeak spells a word letter by letter when it cannot pronounce its start
 * ("shway" → "es aitch way", "tsway" → "tee sway"): a letter name first and a
 * second stressed part after it.
 */
const LETTER_NAMES = /^(?:ɛs|ɛl|ɛn|ɛm|eɪtʃ|siːeɪtʃ|ɑːɹ|dʒeɪ|tiː|diː|ziː|siː)/
const isSpelledOut = (ipa: string) => (ipa.match(/[ˈˌ]/g)?.length ?? 0) >= 2 && LETTER_NAMES.test(ipa.replace(/[ˈˌ]/g, ''))

// ---------------------------------------------------------------------------
// Targets: Mandarin initial and final → nearest English sounds, as a regex over
// the space-joined tokens. Independent of the respelling table.

const INITIAL_TARGET: Readonly<Record<string, string>> = {
  b: 'b', p: 'p', m: 'm', f: 'f', d: 'd', t: 't', n: 'n', l: 'l', g: 'g', k: 'k', h: 'h',
  j: 'j', q: 'ch', x: 'sh', zh: 'j', ch: 'ch', sh: 'sh', r: 'r', z: '(?:z|d z)', c: 't s', s: 's', '': '',
}

/** i-glide before a vowel: "ee-y…", "ee…", "y…". */
const I_GLIDE = '(?:(?:EE|IH) (?:y )?|y )'
/** u-glide: "w" or "oo-". */
const W = '(?:UU w|w|UU)'
/** ü-glide: rounded "oo" with or without a y before it. */
const U_GLIDE = '(?:y )?(?:UU w|UU|w)'

const FINAL_TARGET: Readonly<Record<string, { readonly re: string; readonly sound: string }>> = {
  a: { re: 'AH', sound: 'ah (father)' },
  o: { re: `(?:${W} )?(?:AW|AH|OH)`, sound: 'aw / oh' },
  e: { re: 'UH', sound: 'uh' },
  ê: { re: '(?:EH|EY)', sound: 'eh' },
  ai: { re: 'AY', sound: 'eye' },
  ei: { re: 'EY', sound: 'ay (say)' },
  ao: { re: 'OW', sound: 'ow (how)' },
  ou: { re: 'OH', sound: 'oh' },
  an: { re: '(?:AH|AE) n', sound: 'ahn' },
  en: { re: 'UH n', sound: 'un (fun)' },
  ang: { re: '(?:AH|AW) ng', sound: 'ahng' },
  eng: { re: 'UH ng', sound: 'ung (lung)' },
  ong: { re: 'UU ng', sound: 'oong' },
  er: { re: '(?:AH r|ER)', sound: 'ar / er' },
  i: { re: 'EE', sound: 'ee' },
  '-i': { re: '(?:ER|UH r)', sound: 'ur (church)' },
  '-i-dental': { re: '(?:UH|IH)', sound: 'uh' },
  ia: { re: `${I_GLIDE}(?:AH|UH)`, sound: 'ee-yah' },
  io: { re: `${I_GLIDE}OH`, sound: 'yoh' },
  ie: { re: `${I_GLIDE}(?:EH|EY)`, sound: 'ee-yeh' },
  iao: { re: `${I_GLIDE}OW`, sound: 'ee-yow' },
  iou: { re: `${I_GLIDE}OH`, sound: 'ee-oh' },
  ian: { re: `${I_GLIDE}(?:EH|AE|UH) n`, sound: 'ee-yen' },
  in: { re: '(?:y )?(?:EE|IH) n', sound: 'een / in' },
  iang: { re: `${I_GLIDE}(?:AH|AW|AE) ng`, sound: 'ee-yahng' },
  ing: { re: '(?:y )?(?:EE|IH) ng', sound: 'ing' },
  iong: { re: `${I_GLIDE}UU ng`, sound: 'ee-yoong' },
  u: { re: '(?:w )?UU', sound: 'oo' },
  ua: { re: `${W} AH`, sound: 'wah' },
  uo: { re: `${W} (?:AW|AH|OH)`, sound: 'woh / waw' },
  uai: { re: `${W} AY`, sound: 'why' },
  uei: { re: `${W} EY`, sound: 'way' },
  uan: { re: `${W} (?:AH|AE) n`, sound: 'wahn' },
  uen: { re: `${W} UH n`, sound: 'wun' },
  uang: { re: `${W} (?:AH|AW) ng`, sound: 'wahng' },
  ueng: { re: `${W} UH ng`, sound: 'wung' },
  ü: { re: '(?:y )?UU', sound: 'yoo (ee with rounded lips)' },
  üe: { re: `${U_GLIDE} (?:EH|EY)`, sound: 'yoo-eh' },
  üan: { re: `${U_GLIDE} (?:EH|AE|UH|AH) n`, sound: 'yoo-en' },
  ün: { re: '(?:y )?(?:UU|EE|IH) n', sound: 'yoon' },
}

const SPECIAL_TARGET: Readonly<Record<string, { readonly re: string; readonly sound: string }>> = {
  m: { re: '(?:UH )?m', sound: 'mm' },
  n: { re: '(?:UH )?n', sound: 'nn' },
  ng: { re: '(?:UH )?ng', sound: 'ng' },
  hm: { re: 'h (?:UH )?m', sound: 'hmm' },
  hng: { re: 'h (?:UH )?ng', sound: 'hng' },
  r: { re: '.*', sound: 'r (suffix)' },
}

function target(syllable: string): { initial: string; re: RegExp; sound: string } {
  const special = SPECIAL_TARGET[syllable]
  if (special !== undefined) return { initial: '', re: new RegExp(`^${special.re}$`), sound: special.sound }
  const parts = splitSyllable(syllable)!
  const key = parts.final === '-i' && ['z', 'c', 's'].includes(parts.initial) ? '-i-dental' : parts.final
  const final = FINAL_TARGET[key]!
  const initial = INITIAL_TARGET[parts.initial]!
  return { initial, re: new RegExp(`^${initial === '' ? '' : initial + ' '}${final.re}$`), sound: `${parts.initial}+${final.sound}` }
}

// ---------------------------------------------------------------------------
// espeak-ng

async function readAll(words: readonly string[]): Promise<string[]> {
  const proc = Bun.spawn(['espeak-ng', '-q', '--ipa', '-v', 'en-us'], { stdin: 'pipe', stdout: 'pipe' })
  proc.stdin.write(words.map((word) => `${word}.\n`).join(''))
  proc.stdin.end()
  const lines = (await new Response(proc.stdout).text()).split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
  if (lines.length !== words.length) throw new Error(`espeak-ng returned ${lines.length} lines for ${words.length} words`)
  return lines
}

export interface Verdict {
  readonly syllable: string
  readonly spelling: string
  readonly ipa: string
  readonly reading: string
  readonly sound: string
  readonly problem: string | undefined
  /** Onset letters espeak spelled out ("shw"); the rest was read on its own and the onset sound taken from its letters. */
  readonly cluster: string | undefined
}

/** English sound of the consonant letters that start a respelling. */
const ONSET_LETTERS: Readonly<Record<string, string>> = {
  sh: 'sh', ch: 'ch', ts: 't s', j: 'j', h: 'h', z: 'z', l: 'l', n: 'n', r: 'r', d: 'd', t: 't', g: 'g', k: 'k', s: 's',
}

function diagnose(read: readonly string[], want: { initial: string; re: RegExp }): string | undefined {
  if (want.re.test(read.join(' '))) return undefined
  const firstVowel = read.findIndex((token) => VOWEL_CODES.has(token))
  const onset = read.slice(0, firstVowel < 0 ? read.length : firstVowel).join(' ')
  const vowels = read.filter((token) => VOWEL_CODES.has(token)).length
  if (want.initial !== '' && !new RegExp(`^${want.initial}(?: |$)`).test(onset + ' ')) return `initial: read "${onset}"`
  if (firstVowel < 0) return 'no vowel'
  if (vowels > 2 || (vowels === 2 && !/EE|IH|UU|y |w /.test(want.re.source))) return 'extra syllable'
  const last = read[read.length - 1]!
  if (!VOWEL_CODES.has(last) && !want.re.source.includes(last)) return `extra consonant "${last}"`
  return 'wrong vowel or ending'
}

export async function check(): Promise<Verdict[]> {
  const syllables = MANDARIN_SYLLABLES.filter((syllable) => syllable !== 'r')
  const spellings = syllables.map((syllable) => respellSyllable(syllable))
  const ipas = await readAll(spellings)
  // Words espeak spells out: read the part from the first vowel letter or w on its own.
  const spelled = ipas.map(isSpelledOut)
  const onsets = spellings.map((spelling) => /^[^aeiouwy]*/.exec(spelling)![0])
  const restIpas = await readAll(spellings.map((spelling, i) => (spelled[i] ? spelling.slice(onsets[i]!.length) : 'a')))
  return syllables.map((syllable, i) => {
    const want = target(syllable)
    const onsetSound = ONSET_LETTERS[onsets[i]!]
    const read = spelled[i] && onsetSound !== undefined ? [...onsetSound.split(' '), ...tokens(restIpas[i]!)] : tokens(ipas[i]!)
    const cluster = spelled[i] ? spellings[i]!.slice(0, onsets[i]!.length + 1) : undefined
    return {
      syllable,
      spelling: spellings[i]!,
      ipa: spelled[i] ? `${ipas[i]} → ${restIpas[i]}` : ipas[i]!,
      reading: read.join(' '),
      sound: want.sound,
      problem: diagnose(read, want) ?? (cluster === undefined ? undefined : `onset "${cluster}" spelled out by espeak`),
      cluster,
    }
  })
}

export function sharedSpellings(): Map<string, string[]> {
  const bySpelling = new Map<string, string[]>()
  for (const syllable of MANDARIN_SYLLABLES) {
    const spelling = respellSyllable(syllable)
    bySpelling.set(spelling, [...(bySpelling.get(spelling) ?? []), syllable])
  }
  return new Map([...bySpelling].filter(([, list]) => list.length > 1))
}

const reasonFor = (verdict: Verdict): string | undefined =>
  EXCEPTIONS[verdict.syllable] ?? (verdict.problem?.startsWith('onset') && verdict.cluster !== undefined ? CLUSTERS[verdict.cluster] : undefined)

if (import.meta.main) {
  const all = process.argv.includes('--all')
  const verdicts = await check()
  const off = verdicts.filter((verdict) => verdict.problem !== undefined)
  const justified = off.filter((verdict) => reasonFor(verdict) !== undefined)
  const unexplained = off.filter((verdict) => reasonFor(verdict) === undefined)
  const stale = Object.keys(EXCEPTIONS).filter((syllable) => !off.some((verdict) => verdict.syllable === syllable))
  const row = (v: Verdict) =>
    `  ${v.syllable.padEnd(7)}${v.spelling.padEnd(10)}reads ${v.reading.padEnd(18)} want ${v.sound.padEnd(24)} ${v.problem ?? 'ok'}`
  if (all) for (const verdict of verdicts) console.log(row(verdict))
  console.log(`\n${verdicts.length} syllables. ${verdicts.length - off.length} read cleanly, ${justified.length} justified exceptions, ${unexplained.length} unexplained.`)
  const byReason = new Map<string, Verdict[]>()
  for (const verdict of justified) byReason.set(reasonFor(verdict)!, [...(byReason.get(reasonFor(verdict)!) ?? []), verdict])
  if (justified.length > 0) {
    console.log('\nJustified exceptions:')
    for (const [reason, list] of byReason) {
      console.log(`  ${list.map((v) => `${v.syllable}=${v.spelling}`).join(' ')}`)
      if (list.length === 1) console.log(`    espeak: ${list[0]!.reading} (${list[0]!.problem})`)
      console.log(`    why: ${reason}`)
    }
  }
  if (unexplained.length > 0) {
    console.log('\nOFF (not justified):')
    for (const verdict of unexplained) console.log(`${row(verdict)}   [${verdict.ipa}]`)
  }
  if (stale.length > 0) console.log(`\nJustified exceptions that now read cleanly (remove them): ${stale.join(' ')}`)
  console.log('\nShared spellings:')
  const shared = sharedSpellings()
  const unexplainedShares: string[] = []
  for (const [spelling, list] of shared) {
    const reason = SHARED_REASONS[spelling]
    if (reason === undefined) unexplainedShares.push(spelling)
    console.log(`  ${spelling.padEnd(9)} ${list.join(' / ').padEnd(16)} ${reason ?? 'NO REASON GIVEN'}`)
  }
  process.exit(unexplained.length > 0 || stale.length > 0 || unexplainedShares.length > 0 ? 1 : 0)
}
