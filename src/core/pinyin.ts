/** Tone 1-4, or 5 for the neutral tone. 0 marks a syllable that is not pinyin (Latin letters, digits). */
export type Tone = 0 | 1 | 2 | 3 | 4 | 5

export interface Syllable {
  /** Base letters without tone, "ü" spelled out, e.g. "lü", "hao", "r". */
  readonly base: string
  readonly tone: Tone
}

const MARKS: Record<string, readonly string[]> = {
  a: ['a', 'ā', 'á', 'ǎ', 'à', 'a'],
  e: ['e', 'ē', 'é', 'ě', 'è', 'e'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù', 'u'],
  ü: ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
  A: ['A', 'Ā', 'Á', 'Ǎ', 'À', 'A'],
  E: ['E', 'Ē', 'É', 'Ě', 'È', 'E'],
  I: ['I', 'Ī', 'Í', 'Ǐ', 'Ì', 'I'],
  O: ['O', 'Ō', 'Ó', 'Ǒ', 'Ò', 'O'],
  U: ['U', 'Ū', 'Ú', 'Ǔ', 'Ù', 'U'],
  Ü: ['Ü', 'Ǖ', 'Ǘ', 'Ǚ', 'Ǜ', 'Ü'],
}

/** Parses one numbered syllable such as "lu:4", "lv4", "hao3", "r5", "ma". */
export function parseSyllable(raw: string): Syllable {
  const last = raw.charCodeAt(raw.length - 1)
  let tone: Tone = 0
  let body = raw
  if (last >= 49 && last <= 53) {
    tone = (last - 48) as Tone
    body = raw.slice(0, -1)
  }
  body = body.replace(/u:/g, 'ü').replace(/U:/g, 'Ü')
  if (tone !== 0) body = body.replace(/v/g, 'ü').replace(/V/g, 'Ü')
  return { base: body, tone }
}

/** Splits numbered pinyin ("ni3 hao3") into syllables. Separators such as "," or "·" are dropped. */
export function parseNumbered(pinyin: string): Syllable[] {
  const out: Syllable[] = []
  for (const part of pinyin.split(' ')) {
    if (part.length === 0 || part === ',' || part === '·' || part === '-') continue
    out.push(parseSyllable(part))
  }
  return out
}

/** Writes a syllable with its tone mark: ("hao", 3) → "hǎo". Neutral and unknown tones get no mark. */
export function markSyllable(base: string, tone: Tone): string {
  if (tone < 1 || tone > 4) return base
  const lower = base.toLowerCase()
  let index = lower.indexOf('a')
  if (index < 0) index = lower.indexOf('e')
  if (index < 0) index = lower.indexOf('ou')
  if (index < 0) {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ('iouü'.includes(lower.charAt(i))) {
        index = i
        break
      }
    }
  }
  if (index < 0) {
    // Syllabic nasals: m, n, ng, hm, hng.
    const nasal = lower.search(/[mn]/)
    if (nasal < 0) return base
    const mark = tone === 2 ? '\u0301' : tone === 4 ? '\u0300' : tone === 3 ? '\u030C' : '\u0304'
    return base.slice(0, nasal + 1) + mark + base.slice(nasal + 1)
  }
  const ch = base.charAt(index)
  const marked = MARKS[ch]?.[tone] ?? ch
  return base.slice(0, index) + marked + base.slice(index + 1)
}

export function syllableToMarked(syllable: Syllable): string {
  return markSyllable(syllable.base, syllable.tone)
}

/** "ni3 hao3" → "nǐ hǎo" (space-separated, one entry per syllable). */
export function numberedToMarked(pinyin: string): string {
  return parseNumbered(pinyin).map(syllableToMarked).join(' ')
}
