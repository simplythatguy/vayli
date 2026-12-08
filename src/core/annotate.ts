import type { Dictionary } from './dict/dictionary'
import { markSyllable, parseNumbered, type Tone } from './pinyin'
import { joinRespelling, respellSyllable } from './respell'
import type { Token } from './segment'

/** One spoken syllable, after the tone changes of its sentence. */
export interface SyllableReading {
  /** Pinyin with tone mark, e.g. "xiè". */
  readonly pinyin: string
  /** English-style respelling, plain letters, no tone mark, e.g. "sheeyeh". The UI draws `tone`. */
  readonly respelling: string
  /** Spoken tone: 1-4, 5 neutral, 0 for non-pinyin. */
  readonly tone: Tone
}

/** A token with its pronunciation in this sentence and a short meaning. */
export interface AnnotatedToken extends Token {
  /**
   * Spoken pinyin with tone marks, one syllable per Chinese character, after the
   * tone changes of this sentence (不 bú/bu, 一 yī/yí/yì/yi, third-tone pairs).
   * Empty for punctuation, Latin and digits.
   */
  readonly syllables: readonly string[]
  /** `syllables` joined without spaces, e.g. "níhǎo". */
  readonly pinyin: string
  /** Per syllable: pinyin, respelling and spoken tone. */
  readonly readings: readonly SyllableReading[]
  /** English-style respelling of the word, syllables hyphenated, e.g. "nee-how". */
  readonly respelling: string
  /** Dictionary (citation) pinyin of the reading used here, e.g. "nǐ hǎo". */
  readonly citation: string
  /** Numbered pinyin of the reading used here, e.g. "ni3 hao3". */
  readonly numbered: string
  /** Short English meaning of the reading used here, or "". */
  readonly gloss: string
  /** Function words (的 了 吗 …) and particle uses of 得 着 过 地. Never coloured or counted. */
  readonly particle: boolean
  /** True for Chinese words that get a knowledge state (not particles, numbers, punctuation, Latin). */
  readonly learnable: boolean
}

interface MutableSyllable {
  base: string
  tone: Tone
  char: string
}

const PRONOUNS = new Set(['我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '咱们', '咱', '您', '大家', '自己', '谁'])
const DEGREE = new Set(['很', '太', '挺', '真', '好', '多', '特别', '非常', '比较', '这么', '那么', '有点', '不'])
const NUMERAL_CHARS = '零〇一二三四五六七八九十百千万亿两几'
const NOT_BEFORE_PARTICLE_GUO = new Set(['不', '没', '要', '想', '能', '会', '可以', '得', '别', '先', '再', '就', '刚', '快', '难'])

type Context = {
  readonly prev: Token | undefined
  readonly next: Token | undefined
  /** The token before `prev`, when it is in the same clause. */
  readonly before?: Token | undefined
  /** Whether a token is something done: a verb, or a word that leads into one (先, 马上, 把). */
  readonly doing?: (token: Token | undefined) => boolean
}

/** Words that point at a thing, so the word after them, or they themselves, are a subject (这个得修). */
const DEMONSTRATIVES = new Set(['这', '那', '这个', '那个', '这些', '那些', '这儿', '那儿', '这里', '那里'])
/** Words that lead into what is to be done: 得先…, 得马上…, 得把…. */
const LEADS_INTO_ACTION = new Set(['先', '马上', '赶紧', '赶快', '快', '早点', '好好', '再', '去', '来', '把', '给', '跟', '自己', '多', '少'])

const isNumeralText = (text: string | undefined) =>
  text !== undefined && text.length > 0 && [...text].every((ch) => NUMERAL_CHARS.includes(ch))
const isHanWord = (token: Token | undefined) => token !== undefined && (token.kind === 'word' || token.kind === 'unknown')
const isCounting = (token: Token | undefined) =>
  token !== undefined && (token.kind === 'number' || isNumeralText(token.text) || ['这', '那', '哪', '每', '几', '各', '一'].includes(token.text))

/**
 * Picks the reading of a one-character word from its neighbours. Returns
 * numbered pinyin, or undefined to use the dictionary default.
 */
function contextReading(char: string, { prev, next, before, doing = () => false }: Context): string | undefined {
  const p = prev?.text
  const n = next?.text
  switch (char) {
    case '得':
      if (p !== undefined && (PRONOUNS.has(p) || ['就', '还', '也', '都', '必须', '总', '可', '又'].includes(p)) && isHanWord(next)) return 'dei3'
      // "Have to" before what is to be done: opening its clause (得叫人来修) or after a subject that is plainly a thing
      // (这个得修, 这些碗得洗, 我的车得修). The manner 得 follows a verb or a quality (跑得快, 急得哭了), never these.
      if ((prev === undefined || prev.kind === 'punct' || DEMONSTRATIVES.has(p!) || before !== undefined && (isCounting(before) || DEMONSTRATIVES.has(before.text) || before.text === '的')) && doing(next)) return 'dei3'
      return 'de5'
    case '长':
      if (n !== undefined && ['得', '大', '高', '胖', '出', '成'].includes(n)) return 'zhang3'
      if (p !== undefined && DEGREE.has(p)) return 'chang2'
      if (n === '了' && p !== undefined && !DEGREE.has(p)) return 'zhang3'
      return 'chang2'
    case '还':
      if (n !== undefined && (['给', '钱', '书'].includes(n) || PRONOUNS.has(n))) return 'huan2'
      // hái "still" always leads into something said; 还 right before 了, 完 or 清, or ending its clause, is the verb
      // huán "to give back": 你借的书还了吗, 钱还完了, 什么时候还？
      if (n !== undefined && ['了', '完', '清'].includes(n)) return 'huan2'
      if (prev !== undefined && isHanWord(prev) && (next === undefined || next.kind === 'punct')) return 'huan2'
      return 'hai2'
    case '觉':
      if (p !== undefined && ['睡', '一', '个', '午', '着'].includes(p)) return 'jiao4'
      return 'jue2'
    case '只':
      return isCounting(prev) ? 'zhi1' : 'zhi3'
    case '种':
      if (isCounting(prev)) return 'zhong3'
      if ((p !== undefined && PRONOUNS.has(p)) || (n !== undefined && ['花', '菜', '树', '地', '草'].includes(n))) return 'zhong4'
      return 'zhong3'
    case '干':
      if (p !== undefined && ['很', '太', '挺', '真', '特别', '非常', '比较'].includes(p)) return 'gan1'
      if (n === '了' && p !== undefined && isHanWord(prev) && !PRONOUNS.has(p) && !['在', '要', '想', '又', '都', '还'].includes(p)) return 'gan1'
      return 'gan4'
    case '地':
      if ((n !== undefined && ['了', '上', '下', '里', '板'].includes(n)) || (p !== undefined && ['扫', '拖', '擦', '在', '到', '一', '过', '满'].includes(p)) || next === undefined || next.kind === 'punct')
        return 'di4'
      return 'de5'
    case '过':
      if (isHanWord(prev) && p !== undefined && !PRONOUNS.has(p) && !NOT_BEFORE_PARTICLE_GUO.has(p) && !isCounting(prev)) return 'guo5'
      return 'guo4'
    case '着':
      if (p !== undefined && ['睡', '找', '猜', '点', '打'].includes(p) && (n === '了' || n === '没')) return 'zhao2'
      // A result after can / cannot: 睡不着 "can't fall asleep", 找不着, 用得着, 睡得着. The aspect particle zhe follows
      // a verb, never 不 or 得.
      if (p === '不' || p === '得') return 'zhao2'
      return 'zhe5'
    case '数':
      if (n !== undefined && ['一下', '了', '到'].includes(n)) return 'shu3'
      return undefined
    case '量':
      if (n !== undefined && ['一下', '体温'].includes(n)) return 'liang2'
      return undefined
    case '中':
      if (n === '了' && p !== undefined && !['在', '从', '其'].includes(p)) return 'zhong4'
      return undefined
    case '教':
      if (n !== undefined && (PRONOUNS.has(n) || isHanWord(next))) return 'jiao1'
      return undefined
    case '哪':
      if ((next === undefined || next.kind === 'punct') && prev !== undefined && isHanWord(prev)) return 'na5'
      return undefined
    case '了':
      // 了 is "liǎo" only inside words (了解, 受不了); on its own it is "le".
      return 'le5'
    default:
      return undefined
  }
}

/** Something done: a word whose everyday sense is "to …" (叫, 修, 走), or one that leads into it (先, 马上, 把). */
function doing(dictionary: Dictionary, token: Token | undefined): boolean {
  if (token === undefined || token.kind !== 'word') return false
  if (LEADS_INTO_ACTION.has(token.text)) return true
  const entry = dictionary.entry(token.entryId)
  return !entry.particle && entry.gloss.startsWith('to ')
}

function pickReading(dictionary: Dictionary, token: Token, context: Context): string {
  const readings = dictionary.numberedReadings(token.entryId)
  if (token.text.length === 1) {
    const wanted = contextReading(token.text, context)
    if (wanted !== undefined) {
      const match = readings.find((reading) => reading === wanted)
      if (match !== undefined) return match
    }
  }
  return readings[0] ?? ''
}

const parsedCache = new Map<string, { syllables: ReturnType<typeof parseNumbered>; citation: string }>()

/** Parsed syllables and citation pinyin of a numbered reading, cached. */
function parsed(numbered: string): { syllables: ReturnType<typeof parseNumbered>; citation: string } {
  let hit = parsedCache.get(numbered)
  if (hit === undefined) {
    const syllables = parseNumbered(numbered)
    hit = { syllables, citation: syllables.map((s) => markSyllable(s.base, s.tone)).join(' ') }
    if (parsedCache.size > 8192) parsedCache.clear()
    parsedCache.set(numbered, hit)
  }
  return hit
}

const markCache = new Map<string, string>()
function marked(base: string, tone: Tone): string {
  const key = base + tone
  let hit = markCache.get(key)
  if (hit === undefined) {
    hit = markSyllable(base, tone)
    markCache.set(key, hit)
  }
  return hit
}

function numberReading(dictionary: Dictionary, text: string): string {
  const out: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    const id = dictionary.idOf(ch)
    out.push(id < 0 ? ch : (dictionary.numberedReadings(id)[0] ?? ch))
  }
  return out.join(' ')
}

/** Adds in-context pinyin, glosses and particle flags to a split sentence. */
export function annotate(dictionary: Dictionary, tokens: readonly Token[]): AnnotatedToken[] {
  const numberedList: string[] = []
  const particle: boolean[] = []
  const glosses: string[] = []
  const syllableOwner: number[] = []
  const syllables: MutableSyllable[] = []
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!
    let numbered = ''
    let gloss = ''
    let isParticle = false
    if (token.kind === 'word') {
      const prev = tokens[t - 1]
      const context: Context = { prev, next: tokens[t + 1], before: prev === undefined || prev.kind === 'punct' ? undefined : tokens[t - 2], doing: (other) => doing(dictionary, other) }
      numbered = pickReading(dictionary, token, context)
      const entry = dictionary.entry(token.entryId)
      const reading = entry.readings.find((item) => item.numbered === numbered) ?? entry.readings[0]
      const sense = reading?.senses[0] ?? ''
      gloss = reading === entry.readings[0] ? entry.gloss : shortSense(sense)
      if (entry.particle) isParticle = ['得', '着', '过', '地'].includes(token.text) ? numbered.endsWith('5') : true
    } else if (token.kind === 'number' && /^[零〇一二三四五六七八九十百千万亿两]+$/.test(token.text)) {
      numbered = numberReading(dictionary, token.text)
    }
    numberedList.push(numbered)
    particle.push(isParticle)
    glosses.push(gloss)
    if (numbered.length > 0) {
      const list = parsed(numbered).syllables
      const chars = token.text.length === list.length ? undefined : [...token.text]
      for (let k = 0; k < list.length; k++) {
        syllables.push({ base: list[k]!.base, tone: list[k]!.tone, char: (chars === undefined ? token.text.charAt(k) : chars[k]) ?? '' })
        syllableOwner.push(t)
      }
    }
  }
  applyToneChanges(tokens, syllables, syllableOwner)
  const out: AnnotatedToken[] = []
  let cursor = 0
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!
    const mine: string[] = []
    const readings: SyllableReading[] = []
    const parts: { base: string; respelling: string }[] = []
    while (cursor < syllables.length && syllableOwner[cursor] === t) {
      const { base, tone } = syllables[cursor]!
      const pinyin = marked(base, tone)
      const respelling = respellSyllable(base)
      mine.push(pinyin)
      readings.push({ pinyin, respelling, tone })
      parts.push({ base, respelling })
      cursor++
    }
    const numbered = numberedList[t]!
    out.push({
      ...token,
      syllables: mine,
      pinyin: mine.join(''),
      readings,
      respelling: joinRespelling(parts),
      citation: numbered.length === 0 ? '' : parsed(numbered).citation,
      numbered,
      gloss: glosses[t]!,
      particle: particle[t]!,
      learnable: token.kind === 'word' && !particle[t]!,
    })
  }
  return out
}

function shortSense(sense: string): string {
  const semicolon = sense.indexOf(';')
  const text = (semicolon > 0 ? sense.slice(0, semicolon) : sense).trim()
  return text.length > 40 ? text.slice(0, 39) + '…' : text
}

/**
 * Applies the spoken tone changes across a sentence. Syllables in different
 * clauses (split by punctuation) never affect each other.
 */
function applyToneChanges(tokens: readonly Token[], syllables: MutableSyllable[], owner: number[]): void {
  const sameClause = (a: number, b: number) => {
    for (let t = Math.min(owner[a]!, owner[b]!) + 1; t < Math.max(owner[a]!, owner[b]!); t++) {
      const kind = tokens[t]!.kind
      if (kind === 'punct' || kind === 'latin' || kind === 'other') return false
    }
    return true
  }
  const nextTone = (i: number): Tone | undefined => (i + 1 < syllables.length && sameClause(i, i + 1) ? syllables[i + 1]!.tone : undefined)

  // 一 and 不 first, using the citation tone of the following syllable.
  for (let i = 0; i < syllables.length; i++) {
    const syllable = syllables[i]!
    const token = tokens[owner[i]!]!
    if (syllable.char === '不' && syllable.tone === 4) {
      const prevToken = tokens[owner[i]! - 1]
      const nextToken = tokens[owner[i]! + 1]
      // A-不-A questions: 好不好, 去不去, 喜不喜欢.
      if (token.text === '不' && prevToken !== undefined && nextToken !== undefined && nextToken.text.startsWith(prevToken.text.charAt(0)) && isHanWord(prevToken)) {
        syllable.tone = 5
      } else if (token.text === '不' && isHanWord(prevToken) && nextToken?.text === '着' && syllables[i + 1]?.base === 'zhao') {
        // Can / cannot between a verb and its result is unstressed: 睡不着 shuì bu zháo.
        syllable.tone = 5
      } else if (nextTone(i) === 4) syllable.tone = 2
    } else if (syllable.char === '一' && syllable.tone === 1) {
      syllable.tone = yiTone(tokens, syllables, owner, i, nextTone(i))
    }
  }

  // Third-tone pairs. Inside a word first (你好 → ní hǎo), then across a word
  // boundary only after a one-syllable word (很好 → hén hǎo, 我很好 → wǒ hén hǎo,
  // 只有我 → zhí yǒu wǒ).
  for (let i = syllables.length - 2; i >= 0; i--) {
    if (owner[i] === owner[i + 1] && syllables[i]!.tone === 3 && syllables[i + 1]!.tone === 3) syllables[i]!.tone = 2
  }
  for (let i = syllables.length - 2; i >= 0; i--) {
    if (owner[i] === owner[i + 1]) continue
    const monosyllabic = (i === 0 || owner[i - 1] !== owner[i]) && tokens[owner[i]!]!.text.length === 1
    if (monosyllabic && syllables[i]!.tone === 3 && nextTone(i) === 3) syllables[i]!.tone = 2
  }
}

function yiTone(tokens: readonly Token[], syllables: MutableSyllable[], owner: number[], i: number, next: Tone | undefined): Tone {
  const token = tokens[owner[i]!]!
  const prevChar = syllables[i - 1]?.char
  const nextChar = syllables[i + 1]?.char
  // Ordinals and counting: 第一, 十一, 一二三, 一九九八.
  if (token.text.startsWith('第') || (prevChar !== undefined && owner[i - 1] === owner[i] && NUMERAL_CHARS.includes(prevChar))) return 1
  if (prevChar === '第') return 1
  if (token.kind === 'number') {
    if (nextChar === '百' || nextChar === '千') return 4
    if (nextChar === '万' || nextChar === '亿') return 2
    return 1
  }
  if (nextChar !== undefined && '零〇一二三四五六七八九'.includes(nextChar)) return 1
  // 看一看: a verb repeated around 一.
  const prevToken = tokens[owner[i]! - 1]
  const nextToken = tokens[owner[i]! + 1]
  if (token.text === '一' && prevToken !== undefined && nextToken !== undefined && prevToken.text === nextToken.text && isHanWord(prevToken)) return 5
  if (prevChar !== undefined && prevChar === nextChar && owner[i - 1] === owner[i] && owner[i + 1] === owner[i]) return 5
  if (next === undefined) return 1
  if (next === 4) return 2
  if (next === 5) return nextChar === '个' ? 2 : 4
  return 4
}
