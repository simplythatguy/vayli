import type { Dictionary } from './dict/dictionary'

/**
 * - `word`: Chinese word found in the dictionary.
 * - `unknown`: Chinese character(s) not in the dictionary.
 * - `number`: digits ("3.5", "10:30", "50%") or a run of Chinese numerals ("三百五十").
 * - `latin`: Latin-script word inside Chinese text ("WiFi", "OK").
 * - `punct`: punctuation, one token per mark.
 * - `space`: whitespace.
 * - `other`: anything else (emoji, symbols).
 */
export type TokenKind = 'word' | 'unknown' | 'number' | 'latin' | 'punct' | 'space' | 'other'

export interface Token {
  readonly text: string
  /** UTF-16 offsets into the segmented text; tokens cover the text with no gaps. */
  readonly start: number
  readonly end: number
  readonly kind: TokenKind
  /** Dictionary entry id, or -1. */
  readonly entryId: number
}

const enum CharClass {
  Han,
  Digit,
  Latin,
  Punct,
  Space,
  Other,
}

function isHan(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    code === 0x3007 // 〇
  )
}

function classOf(text: string, index: number): CharClass {
  const code = text.charCodeAt(index)
  if (code < 128) {
    if (code >= 48 && code <= 57) return CharClass.Digit
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return CharClass.Latin
    if (code === 32 || code === 9 || code === 10 || code === 13) return CharClass.Space
    return CharClass.Punct
  }
  if (isHan(code)) return CharClass.Han
  // Supplementary-plane Han (surrogate pair in CJK Extension B..G).
  if (code >= 0xd840 && code <= 0xd88f) return CharClass.Han
  // A low surrogate belongs with the high surrogate before it.
  if (code >= 0xdc00 && code <= 0xdfff) return index > 0 && text.charCodeAt(index - 1) >= 0xd800 && text.charCodeAt(index - 1) <= 0xdbff ? classOf(text, index - 1) : CharClass.Other
  if (code >= 0xff10 && code <= 0xff19) return CharClass.Digit
  if ((code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) return CharClass.Latin
  if (code === 0x3000 || code === 0xa0 || (code >= 0x2000 && code <= 0x200b)) return CharClass.Space
  if (
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xff65) ||
    (code >= 0x2010 && code <= 0x206f) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    code === 0xb7 ||
    code === 0x22ef
  )
    return CharClass.Punct
  if (code >= 0xc0 && code <= 0x24f) return CharClass.Latin
  return CharClass.Other
}

const CHINESE_NUMERALS = '零〇一二三四五六七八九十百千万亿两'
const NUMERAL_UNITS = '十百千万亿'
const DIGIT_JOINERS = '.,:：．%％'

function isNumeralChar(code: number): boolean {
  return CHINESE_NUMERALS.indexOf(String.fromCharCode(code)) >= 0
}

/** Word lengths the segmenter considers. Longer dictionary entries are rare idioms. */
export const MAX_SEGMENT_LENGTH = 8

export class Segmenter {
  private readonly dictionary: Dictionary
  private readonly maxLength: number
  private best = new Float64Array(64)
  private back = new Int32Array(64)
  private ids = new Int32Array(64)

  constructor(dictionary: Dictionary) {
    this.dictionary = dictionary
    this.maxLength = Math.min(MAX_SEGMENT_LENGTH, dictionary.maxWordLength)
  }

  /** Splits the whole text. */
  segment(text: string): Token[] {
    const out: Token[] = []
    this.segmentFrom(text, 0, out)
    return out
  }

  /** Appends tokens covering `text.slice(from)` to `out`. */
  segmentFrom(text: string, from: number, out: Token[]): void {
    const length = text.length
    let i = from
    while (i < length) {
      const cls = classOf(text, i)
      let j = i + 1
      switch (cls) {
        case CharClass.Han: {
          while (j < length && classOf(text, j) === CharClass.Han) j++
          // Resuming inside a run (an incremental split keeps the words before): those words share the clause.
          const before = out.length > 0 ? out[out.length - 1]! : undefined
          const joined = before !== undefined && before.end === i && (before.kind === 'unknown' || (before.kind === 'word' && !this.dictionary.isParticle(before.entryId)))
          this.segmentHan(text, i, j, out, joined)
          break
        }
        case CharClass.Digit: {
          while (j < length) {
            const next = classOf(text, j)
            if (next === CharClass.Digit) j++
            else if (
              DIGIT_JOINERS.indexOf(text.charAt(j)) >= 0 &&
              (text.charAt(j) === '%' || text.charAt(j) === '％' || (j + 1 < length && classOf(text, j + 1) === CharClass.Digit))
            )
              j++
            else break
          }
          out.push({ text: text.slice(i, j), start: i, end: j, kind: 'number', entryId: -1 })
          break
        }
        case CharClass.Latin: {
          while (j < length) {
            const next = classOf(text, j)
            if (next === CharClass.Latin || next === CharClass.Digit) j++
            else if ((text.charAt(j) === "'" || text.charAt(j) === '-') && j + 1 < length && classOf(text, j + 1) === CharClass.Latin) j++
            else break
          }
          out.push({ text: text.slice(i, j), start: i, end: j, kind: 'latin', entryId: -1 })
          break
        }
        case CharClass.Space: {
          while (j < length && classOf(text, j) === CharClass.Space) j++
          out.push({ text: text.slice(i, j), start: i, end: j, kind: 'space', entryId: -1 })
          break
        }
        case CharClass.Punct: {
          // "……" and "——" stay together; everything else is one mark per token.
          const ch = text.charAt(i)
          if (ch === '…' || ch === '—' || ch === '.') while (j < length && text.charAt(j) === ch) j++
          out.push({ text: text.slice(i, j), start: i, end: j, kind: 'punct', entryId: -1 })
          break
        }
        default: {
          const code = text.charCodeAt(i)
          if (code >= 0xd800 && code <= 0xdbff && j < length) j++
          out.push({ text: text.slice(i, j), start: i, end: j, kind: 'other', entryId: -1 })
        }
      }
      i = j
    }
  }

  /**
   * Most probable split of a run of Chinese characters: a forward Viterbi pass
   * over every dictionary word that starts at each position, scored by -ln p
   * from conversational word counts.
   */
  private segmentHan(text: string, start: number, end: number, out: Token[], joined = false): void {
    const n = end - start
    this.bestPath(text, start, n, true)
    // A word that is a word only as a clause of its own (好的 "OK", 知道了 "got it") splits when the clause holds
    // anything besides it and particles: 好的东西 is 好 的 东西, 我知道了 is 我 知道 了.
    if (this.hasAloneWithOthers(n, joined)) this.bestPath(text, start, n, false)
    const back = this.back
    const ids = this.ids
    const dictionary = this.dictionary
    // Walk back, then emit in order, merging Chinese numeral runs.
    const firstIndex = out.length
    let k = n
    while (k > 0) {
      const i = back[k]!
      const id = ids[k]!
      out.push({
        text: text.slice(start + i, start + k),
        start: start + i,
        end: start + k,
        kind: id >= 0 ? 'word' : 'unknown',
        entryId: id,
      })
      k = i
    }
    reverseFrom(out, firstIndex)
    mergeNumerals(out, firstIndex, dictionary)
    splitSuperlative(text, out, firstIndex, dictionary)
    splitLittle(text, out, firstIndex, dictionary)
    splitObjectFromVerb(text, out, firstIndex, dictionary)
    splitName(text, out, firstIndex, dictionary)
    splitWeekday(text, out, firstIndex, dictionary)
  }

  /** The best path holds a one-clause word and some other word that is not a particle. */
  private hasAloneWithOthers(n: number, joined: boolean): boolean {
    const dictionary = this.dictionary
    let alone = false
    let other = joined
    for (let k = n; k > 0; k = this.back[k]!) {
      const id = this.ids[k]!
      if (id >= 0 && dictionary.isAlone(id)) alone = true
      // 了 after it says something changed or got done, which a set phrase cannot take: 你好了吗 is 你 好 了 吗 "are you
      // ready?", not "hello" + 了 吗.
      else if (id < 0 || !dictionary.isParticle(id) || dictionary.wordOf(id) === '了') other = true
    }
    return alone && other
  }

  /** Forward Viterbi pass over the run; fills `best`, `back`, `ids`. `alone`: one-clause words are candidates. */
  private bestPath(text: string, start: number, n: number, alone: boolean): void {
    if (this.best.length < n + 1) {
      const size = Math.max(n + 1, this.best.length * 2)
      this.best = new Float64Array(size)
      this.back = new Int32Array(size)
      this.ids = new Int32Array(size)
    }
    const best = this.best
    const back = this.back
    const ids = this.ids
    const dictionary = this.dictionary
    const unknownCost = dictionary.data.unknownCost
    best[0] = 0
    for (let k = 1; k <= n; k++) best[k] = Infinity
    for (let i = 0; i < n; i++) {
      const base = best[i]!
      if (base === Infinity) continue
      const position = start + i
      // A single character (or surrogate pair) is always a candidate.
      const code = text.charCodeAt(position)
      const single = code >= 0xd800 && code <= 0xdbff && i + 1 < n ? 2 : 1
      const singleId = dictionary.idAt(text, position, single)
      const singleCost = base + (singleId >= 0 ? dictionary.cost(singleId) : unknownCost)
      if (singleCost < best[i + single]!) {
        best[i + single] = singleCost
        back[i + single] = i
        ids[i + single] = singleId
      }
      const limit = Math.min(this.maxLength, n - i)
      for (let length = single + 1; length <= limit; length++) {
        const id = dictionary.idAt(text, position, length)
        if (id < 0 || (!alone && dictionary.isAlone(id))) continue
        const cost = base + dictionary.cost(id)
        if (cost < best[i + length]!) {
          best[i + length] = cost
          back[i + length] = i
          ids[i + length] = id
        }
      }
    }
  }
}

/**
 * 最好 is "had better" before a verb phrase (你最好吃完再走) but 最 + 好吃 "the tastiest" when 好 and the next word
 * make an adjective that ends the clause (这个最好吃, 这件最好看): grammar, not a list of adjectives (the dictionary says
 * whether 好X is a word, and only particles may follow it).
 */
function splitSuperlative(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k + 1 < list.length; k++) {
    const token = list[k]!
    const next = list[k + 1]!
    if (token.text !== '最好' || next.start !== token.end) continue
    if (!list.slice(k + 2).every((rest) => rest.entryId >= 0 && dictionary.isParticle(rest.entryId))) continue
    const adjective = dictionary.idAt(text, token.start + 1, next.end - token.start - 1)
    if (adjective < 0) continue
    list.splice(
      k,
      2,
      { text: '最', start: token.start, end: token.start + 1, kind: 'word', entryId: dictionary.idAt(text, token.start, 1) },
      { text: text.slice(token.start + 1, next.end), start: token.start + 1, end: next.end, kind: 'word', entryId: adjective },
    )
  }
}

/** A word whose everyday sense acts: "to buy", "to lock". */
function acts(dictionary: Dictionary, token: Token | undefined): boolean {
  return token !== undefined && token.entryId >= 0 && !dictionary.isParticle(token.entryId) && dictionary.entry(token.entryId).gloss.startsWith('to ')
}

/** The word before `index` that touches it (same run of characters), or undefined. Never changed, only read. */
function touching(list: readonly Token[], index: number): Token | undefined {
  const before = list[index - 1]
  return before !== undefined && before.end === list[index]!.start && before.kind !== 'punct' && before.kind !== 'space' ? before : undefined
}

function wordToken(text: string, start: number, end: number, dictionary: Dictionary): Token | undefined {
  const id = dictionary.idAt(text, start, end - start)
  return id < 0 ? undefined : { text: text.slice(start, end), start, end, kind: 'word', entryId: id }
}

/** Verbs that take another verb after them (去点菜 "go and order", 想点菜 "want to order"), not a thing. */
const TAKES_A_VERB = new Set('去 来 要 想 会 能 帮 给 让 叫 请 爱 敢 得 学 开始 继续 准备 打算 喜欢 需要 应该 可以 记得 忘 忘了 负责 帮忙'.split(' '))

/**
 * After a verb, 点 is "a little" and the noun after it is the verb's object: 买点菜 is 买 点 菜 "buy some groceries",
 * 拿点钱 is 拿 点 钱, not 点菜 "to order dishes" or 点钱 "to count money". Only when the 点 word is itself a verb and
 * object (its sense is "to …") and the rest is a word: 吃点心 keeps 点心 "snack", 去点菜 keeps 点菜 (go and order).
 */
function splitLittle(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const token = list[k]!
    if (token.text.length < 2 || token.text.charAt(0) !== '点' || !acts(dictionary, token)) continue
    const verb = touching(list, k)
    if (verb === undefined || TAKES_A_VERB.has(verb.text) || !acts(dictionary, verb)) continue
    const little = wordToken(text, token.start, token.start + 1, dictionary)
    const thing = wordToken(text, token.start + 1, token.end, dictionary)
    if (little === undefined || thing === undefined) continue
    list.splice(k, 1, little, thing)
  }
}

/** The words after `index` up to the end of the run: a 把 clause ends at punctuation. */
function restOfRun(list: readonly Token[], index: number): Token[] {
  const out: Token[] = []
  for (let k = index + 1; k < list.length && list[k]!.start === list[k - 1]!.end && list[k]!.kind !== 'punct'; k++) out.push(list[k]!)
  return out
}

/**
 * After 把 come the object and then its verb (他把门锁上了: 把 门 锁上 了). When the best split leaves no verb after
 * the object because the object took the verb's first character (门锁 "door lock" + 上), the object gives it back:
 * its last character joins the next word when that makes a verb (锁上 "to lock"), or stands as the verb on its own.
 * Not after a number or 这/那 (一把椅子: 把 is a measure).
 */
function splitObjectFromVerb(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const object = list[k]!
    const ba = touching(list, k)
    if (ba === undefined || ba.text !== '把' || object.text.length < 2 || object.kind !== 'word' || acts(dictionary, object)) continue
    const measure = touching(list, k - 1)
    if (measure !== undefined && (measure.kind === 'number' || /^[一二三四五六七八九十两几这那哪每]/.test(measure.text))) continue
    const rest = restOfRun(list, k)
    if (rest.some((token) => acts(dictionary, token))) continue
    const head = wordToken(text, object.start, object.end - 1, dictionary)
    if (head === undefined) continue
    const next = rest[0]
    const joined = next === undefined ? undefined : wordToken(text, object.end - 1, next.end, dictionary)
    if (joined !== undefined && acts(dictionary, joined)) {
      list.splice(k, 2, head, joined)
      continue
    }
    const verb = wordToken(text, object.end - 1, object.end, dictionary)
    if (verb !== undefined && acts(dictionary, verb)) list.splice(k, 1, head, verb)
  }
}

/**
 * The most common surnames (the national surname ranking, top 100 or so). After 小 or 老 one of them is a name
 * (小林, 老王): `nameAt` in sense.ts. Rarer surnames that are also everyday words (门, 车, 包) stay words.
 */
export const COMMON_SURNAMES: ReadonlySet<string> = new Set(
  '王 李 张 刘 陈 杨 黄 赵 吴 周 徐 孙 马 朱 胡 郭 何 林 高 罗 郑 梁 谢 宋 唐 许 韩 邓 冯 曹 彭 曾 肖 田 董 潘 袁 蔡 蒋 余 于 杜 叶 程 魏 苏 吕 丁 任 卢 姚 沈 钟 姜 崔 谭 陆 范 汪 廖 石 金 韦 贾 夏 付 傅 方 邹 熊 白 孟 秦 邱 侯 江 尹 薛 闫 段 雷 龙 黎 史 陶 贺 毛 郝 顾 龚 邵 万 覃 武 钱 戴 严 莫 孔 向 常 汤 康 易 乔 赖 文 施 洪 牛'.split(' '),
)
/** Before these 小 and 老 describe a thing (一小张纸, 这个老房子, 很小), so what follows is not a name. */
export const NOT_BEFORE_NAME = /^(一|个|这|那|这个|那个|哪|哪个|每|几|的|很|太|好|真|挺|最|更|有点|比较|不|没|多|这么|那么|特别|非常)$/
/** One-character words that follow a name without being a thing it describes: 小刘不在, 老王也来, 小王家. */
export const AFTER_NAME = /^(不|没|也|都|就|还|又|才|刚|先|再|在|是|跟|和|与|给|把|被|让|对|帮|叫|家|们|今|这|那)$/

/**
 * 小 or 老 + a surname + 家/们/…: the surname is a name, not the start of a word (小王家 is 小 王 家 "Xiao Wang's
 * home", not 小 + 王家 "princely").
 */
function splitName(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const word = list[k]!
    const prefix = touching(list, k)
    if (prefix === undefined || (prefix.text !== '小' && prefix.text !== '老') || word.text.length !== 2) continue
    if (!COMMON_SURNAMES.has(word.text.charAt(0)) || !AFTER_NAME.test(word.text.charAt(1))) continue
    const ahead = touching(list, k - 1)
    if (ahead !== undefined && (ahead.kind === 'number' || NOT_BEFORE_NAME.test(ahead.text))) continue
    const family = wordToken(text, word.start, word.start + 1, dictionary)
    const after = wordToken(text, word.start + 1, word.end, dictionary)
    if (family !== undefined && after !== undefined) list.splice(k, 1, family, after)
  }
}

/** 下周, 上星期, 这礼拜…: a week word whose unit (周 星期 礼拜) can start a day's name. */
const WEEK_WORD = /^(上|下|这|本|每|上个|下个|这个)(周|星期|礼拜)$/
const DAY_NUMBER = /^[一二三四五六日天]$/

/**
 * A week word + a day number names a day: 下周一 is 下 周一 "next Monday" (yī), not 下周 "next week" + 一 "one". The
 * week word gives its unit to the day (周一, 星期一, 礼拜天) when the dictionary has that day's name.
 */
function splitWeekday(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 0); k + 1 < list.length; k++) {
    const week = list[k]!
    const day = list[k + 1]!
    const match = WEEK_WORD.exec(week.text)
    if (match === null || day.start !== week.end || !DAY_NUMBER.test(day.text)) continue
    const unitStart = week.end - match[2]!.length
    const before = wordToken(text, week.start, unitStart, dictionary)
    const named = wordToken(text, unitStart, day.end, dictionary)
    if (before !== undefined && named !== undefined) list.splice(k, 2, before, named)
  }
}

function reverseFrom(list: Token[], from: number): void {
  for (let a = from, b = list.length - 1; a < b; a++, b--) {
    const tmp = list[a]!
    list[a] = list[b]!
    list[b] = tmp
  }
}

function isNumeralToken(token: Token): boolean {
  for (let i = 0; i < token.text.length; i++) if (!isNumeralChar(token.text.charCodeAt(i))) return false
  return true
}

/**
 * Joins adjacent all-numeral tokens into one number when the result reads as
 * a number: "三 百 五十" → "三百五十", "十一" stays a word. Words such as
 * 万一 or 一一 that the dictionary chose on their own are left alone.
 */
function mergeNumerals(list: Token[], from: number, dictionary: Dictionary): void {
  let write = from
  let read = from
  while (read < list.length) {
    const token = list[read]!
    if (!isNumeralToken(token)) {
      list[write++] = token
      read++
      continue
    }
    let end = read + 1
    while (end < list.length && isNumeralToken(list[end]!)) end++
    if (end - read === 1) {
      list[write++] = token
      read++
      continue
    }
    const text = list
      .slice(read, end)
      .map((item) => item.text)
      .join('')
    let hasUnit = false
    for (let i = 0; i < text.length; i++) if (NUMERAL_UNITS.indexOf(text.charAt(i)) >= 0) hasUnit = true
    if (hasUnit) {
      list[write++] = {
        text,
        start: token.start,
        end: list[end - 1]!.end,
        kind: 'number',
        entryId: dictionary.idOf(text),
      }
    } else for (let r = read; r < end; r++) list[write++] = list[r]!
    read = end
  }
  list.length = write
}
