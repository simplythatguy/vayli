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
          // Resuming inside a run (an incremental split keeps the words before): those words share the clause, and the
          // rules that read the whole clause read them too (round 6B: 小王你好 resumed at 你 split the greeting that
          // the whole text keeps after a form of address; 青菜四百八十你好 did not count the number as a word).
          const prior: Token[] = []
          for (let k = out.length - 1, at = i; k >= 0; k--) {
            const token = out[k]!
            if (token.end !== at || !(token.kind === 'word' || token.kind === 'unknown' || token.kind === 'number') || classOf(text, token.start) !== CharClass.Han || classOf(text, token.end - 1) !== CharClass.Han) break
            prior.unshift(token)
            at = token.start
          }
          // A word that opens with Latin letters right before the run (T恤你好) is a word besides the run's own.
          const before = out.length > 0 ? out[out.length - prior.length - 1] : undefined
          const outside = prior.length === 0 && before !== undefined && before.end === i && before.kind === 'word' && !this.dictionary.isParticle(before.entryId)
          // A word that ends in Latin letters (唱K, 卡拉OK): the run up to it is split on its own, then the word.
          const mixed = j < length && classOf(text, j) === CharClass.Latin ? this.mixedWordEndingAt(text, i, j) : undefined
          if (mixed !== undefined) {
            if (mixed.start > i) this.segmentHan(text, i, mixed.start, out, outside, 'clause', prior)
            out.push(mixed)
            j = mixed.end
            break
          }
          this.segmentHan(text, i, j, out, outside, 'clause', prior)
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
          // A word written with Latin letters and characters (T恤, U盘, A4纸, K歌): one word, not a letter and a character.
          const mixed = j < length && classOf(text, j) === CharClass.Han ? this.mixedWordFrom(text, i, j) : undefined
          if (mixed !== undefined) {
            out.push(mixed)
            j = mixed.end
            break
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
   * The dictionary entry for `text.slice(start, end)` written as it is or with its Latin letters in capitals (t恤 is
   * T恤, k歌 is K歌), or -1.
   */
  private mixedId(text: string, start: number, end: number): number {
    const word = text.slice(start, end)
    const id = this.dictionary.idOf(word)
    if (id >= 0) return id
    const upper = word.toUpperCase()
    return upper === word ? -1 : this.dictionary.idOf(upper)
  }

  /**
   * The longest dictionary word that starts with the Latin letters at `start..latinEnd` and goes on into the characters
   * after them (T恤, U盘, X光, A4纸, K歌, OK绷), or undefined. The letters alone are never a word of this kind.
   */
  private mixedWordFrom(text: string, start: number, latinEnd: number): Token | undefined {
    let hanEnd = latinEnd
    while (hanEnd < text.length && hanEnd - start < this.maxLength && classOf(text, hanEnd) === CharClass.Han) hanEnd++
    for (let end = hanEnd; end > latinEnd; end--) {
      const id = this.mixedId(text, start, end)
      if (id >= 0) return { text: text.slice(start, end), start, end, kind: 'word', entryId: id }
    }
    return undefined
  }

  /**
   * The longest dictionary word that starts inside the run of characters `runStart..runEnd` and ends with the whole run
   * of Latin letters after it (唱K, 卡拉OK, 打call), or undefined.
   */
  private mixedWordEndingAt(text: string, runStart: number, runEnd: number): Token | undefined {
    let latinEnd = runEnd
    while (latinEnd < text.length && (classOf(text, latinEnd) === CharClass.Latin || classOf(text, latinEnd) === CharClass.Digit)) latinEnd++
    for (let start = Math.max(runStart, latinEnd - this.maxLength); start < runEnd; start++) {
      const id = this.mixedId(text, start, latinEnd)
      if (id >= 0) return { text: text.slice(start, latinEnd), start, end: latinEnd, kind: 'word', entryId: id }
    }
    return undefined
  }

  /**
   * Where the words of the clause still arriving stop being final (round 6B). Some rules after the best split read the
   * rest of the clause, not only the next word, so a word they decide can change, either way, until the clause has
   * ended (a mark, a Latin word or a number after it, or the line is final):
   *
   * - a word that is a word only as a clause of its own (你好, 好的, 知道了, 对了, 有了, 那是, 是的: `hasAloneWithOthers`).
   *   The clause still arriving is split both ways, as if it holds nothing else and as if it holds more, and its words
   *   are held from the first one where the two differ: more of the clause can add a word (你好吗 + 洗发水 is 你 好 吗
   *   洗发水) or turn one into such a word (你好好的有 + 了 is 你好 好的 有了);
   * - 最好 + 好X: 最 + 好吃 when only particles follow, 最好 + 吃完 when more does (`splitSuperlative`);
   * - 得了 as a clause of its own (`splitGot`);
   * - 几分, 十分 ending a clause after a score (`splitCountedPoints`);
   * - 妈的 with nothing after it in its clause (`splitMomsFromCurse`);
   * - 长得 by what is said after it, past any degree words (`splitGrow`);
   * - 把 + object: the object gives its last character back to the verb when no verb follows in the run
   *   (`splitObjectFromVerb`), so everything after 把.
   *
   * The others read only the word before, the word itself or the next word (`splitLittle`, `splitName`,
   * `splitSurnameFromVerb`, `splitWeekday`, `splitComparedCount`, `splitResultFromObject`, `splitMannerFromThing`,
   * `splitCountFromWord`, `splitCountedPoints` after a count), which `certainEnd` in live.ts covers by holding a word
   * until the next word is fixed. Returns the start of the first of `tokens` (the split of `text`) in the run of
   * characters that ends `text` that one of these rules decides, or `text.length`.
   */
  clauseOpenFrom(text: string, tokens: readonly Token[], from: number): number {
    const end = text.length
    if (end === 0 || classOf(text, end - 1) !== CharClass.Han) return end
    let runStart = end
    while (runStart > 0 && classOf(text, runStart - 1) === CharClass.Han) runStart--
    let hold = end
    // The clause split both ways.
    const before = tokens.find((token) => token.end === runStart && token.kind === 'word')
    const joined = before !== undefined && !this.dictionary.isParticle(before.entryId)
    const whole: Token[] = []
    const split: Token[] = []
    this.segmentHan(text, runStart, end, whole, joined, 'whole')
    this.segmentHan(text, runStart, end, split, joined, 'split')
    for (let k = 0; k < Math.min(whole.length, split.length); k++) {
      if (whole[k]!.end === split[k]!.end) continue
      hold = Math.min(whole[k]!.start, split[k]!.start)
      break
    }
    if (hold === end && whole.length !== split.length) hold = whole[Math.min(whole.length, split.length) - 1]?.end ?? runStart
    for (let k = from; k < tokens.length; k++) {
      const token = tokens[k]!
      if (token.start >= hold) break
      if (token.end <= runStart || token.kind !== 'word') continue
      const next = tokens[k + 1]?.text ?? ''
      if (/^(最好|得了|妈的|长得|几分|十分)$/.test(token.text)) return token.start
      if ((token.text === '最' && next.startsWith('好')) || (token.text === '得' && next === '了') || (token.text === '妈' && next === '的') || (/^[几十]$/.test(token.text) && next === '分') || (token.text === '长' && next === '得')) return token.start
      if (token.text === '把') return Math.min(hold, token.end)
    }
    return hold
  }

  /**
   * For text that ends in Latin letters still arriving: the first offset in the characters right before them that could
   * start one word with them (卡拉 + O may become 卡拉OK, 唱 + K may become 唱KTV), or `text.length` when none can. A
   * live line keeps no word that ends after it (live.ts, `certainEnd`).
   */
  latinJoinStart(text: string): number {
    const end = text.length
    let latinStart = end
    while (latinStart > 0 && (classOf(text, latinStart - 1) === CharClass.Latin || classOf(text, latinStart - 1) === CharClass.Digit)) latinStart--
    if (latinStart === end) return end
    let runStart = latinStart
    while (runStart > 0 && classOf(text, runStart - 1) === CharClass.Han) runStart--
    const upper = text.slice(0, latinStart) + text.slice(latinStart).toUpperCase()
    for (let start = Math.max(runStart, latinStart - this.maxLength + 1); start < latinStart; start++) {
      for (const candidate of [text, upper]) {
        if (this.dictionary.idAt(candidate, start, end - start) >= 0 || this.dictionary.continues(candidate, start, end - start)) return start
      }
    }
    return end
  }

  /**
   * Most probable split of a run of Chinese characters: a forward Viterbi pass
   * over every dictionary word that starts at each position, scored by -ln p
   * from conversational word counts.
   */
  private segmentHan(text: string, start: number, end: number, out: Token[], joined = false, alone: 'clause' | 'whole' | 'split' = 'clause', prior: readonly Token[] = []): void {
    const n = end - start
    this.bestPath(text, start, n, alone !== 'split')
    // A word that is a word only as a clause of its own (好的 "OK", 知道了 "got it") splits when the clause holds
    // anything besides it and particles: 好的东西 is 好 的 东西, 我知道了 is 我 知道 了.
    // `alone` (clauseOpenFrom only): 'whole' splits as if the clause holds nothing else, 'split' as if it holds more.
    if (alone === 'clause' && this.hasAloneWithOthers(n, joined, prior)) this.bestPath(text, start, n, false)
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
    splitCountedPoints(text, out, firstIndex, dictionary)
    splitCountFromWord(text, out, firstIndex, dictionary)
    mergeNumerals(out, firstIndex, dictionary)
    splitSuperlative(text, out, firstIndex, dictionary)
    splitLittle(text, out, firstIndex, dictionary)
    splitObjectFromVerb(text, out, firstIndex, dictionary)
    splitName(text, out, firstIndex, dictionary)
    splitSurnameFromVerb(text, out, firstIndex, dictionary)
    splitWeekday(text, out, firstIndex, dictionary)
    splitGot(text, out, firstIndex, dictionary)
    splitGrow(text, out, firstIndex, dictionary)
    splitComparedCount(text, out, firstIndex, dictionary)
    splitResultFromObject(text, out, firstIndex, dictionary)
    splitMannerFromThing(text, out, firstIndex, dictionary)
    splitMomsFromCurse(text, out, firstIndex, dictionary)
  }

  /**
   * The best path holds a one-clause word and some other word that is not a particle. A form of address before the
   * greeting 你好 is not another word (round 6): 李姐你好, 阿姨你好, 王老师你好 say hello to someone, as 李姐，你好 does.
   */
  private hasAloneWithOthers(n: number, joined: boolean, prior: readonly Token[] = []): boolean {
    const dictionary = this.dictionary
    // The words of the run kept before (a resumed split), then the best path: the whole clause.
    const ids: number[] = []
    for (let k = n; k > 0; k = this.back[k]!) ids.push(this.ids[k]!)
    ids.reverse()
    const path = [...prior.map((token) => ({ id: token.entryId, word: token.text, number: token.kind === 'number' })), ...ids.map((id) => ({ id, word: id < 0 ? '' : dictionary.wordOf(id), number: false }))]
    let greetingAt = path.findIndex(({ id }) => id >= 0 && dictionary.wordOf(id) === '你好')
    // Words that say which one may come before the form of address (快递小哥你好, 保安叔叔你好), not a person or a deed.
    const caller = path.slice(0, Math.max(0, greetingAt))
    const calls = caller.length > 0 && isAddressWord(caller[caller.length - 1]!.word) && caller.every(({ id, word }) => isAddressWord(word) || (word.length > 0 && !NOT_A_CALLER.test(word) && !(id >= 0 && dictionary.entry(id).gloss.startsWith('to '))))
    if (!calls) greetingAt = -1
    let alone = false
    let other = joined
    for (let i = 0; i < path.length; i++) {
      const { id, number } = path[i]!
      if (id >= 0 && !number && dictionary.isAlone(id)) alone = true
      else if (i < greetingAt) continue
      // 了 after it says something changed or got done, which a set phrase cannot take: 你好了吗 is 你 好 了 吗 "are you
      // ready?", not "hello" + 了 吗.
      else if (id < 0 || number || !dictionary.isParticle(id) || dictionary.wordOf(id) === '了') other = true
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
    // The verb may act only in another reading (他把树种在门口 is 树 种 "to plant", not 树种 "tree species"; 种 is zhǒng
    // "seed" first): annotate.ts reads it zhòng before 在.
    const verb = wordToken(text, object.end - 1, object.end, dictionary)
    if (verb !== undefined && actsInSomeReading(dictionary, verb)) list.splice(k, 1, head, verb)
  }
}

/** A word that acts in one of its readings: 种 zhòng "to plant" (its first reading is zhǒng "seed"). */
function actsInSomeReading(dictionary: Dictionary, token: Token): boolean {
  return !dictionary.isParticle(token.entryId) && dictionary.entry(token.entryId).readings.some((reading) => /^to /.test(reading.senses[0] ?? ''))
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
 * Titles said after a surname (谭先生, 王老师, 陈阿姨, 刘师傅): the surname before one is a name, whatever else the
 * character means (谭 "to speak", 邱 "mound"). 总 is left out: 钱总不够 is "money is never enough".
 */
export const TITLES: ReadonlySet<string> = new Set('先生 太太 小姐 女士 老师 师傅 阿姨 叔叔 同学 老板 医生 大夫 经理 大哥 大姐 哥 姐 奶奶 爷爷 大爷 大妈'.split(' '))
/**
 * Words said to call someone, before a greeting (round 6): 李姐你好, 阿姨你好, 王老师早, 大家好, 叔叔阿姨好. With the
 * titles, a common surname and 小/老 (李, 小王, 老张). Shared by the splitter (你好 stays one word after them) and the
 * meaning (早 "good morning", 好 "hello" after them).
 */
const ADDRESS: ReadonlySet<string> = new Set(
  '大家 各位 你 您 你们 同学们 朋友们 大伙 大伙儿 小哥 小姐姐 小朋友 妈 妈妈 爸 爸爸 哥哥 姐姐 弟弟 妹妹 姥姥 姥爷 外婆 外公 舅舅 舅妈 伯伯 伯母 婶婶 姑姑 宝贝 亲爱的 老公 老婆 帅哥 美女 们'.split(' '),
)
/** Before a form of address, these say it is not someone being called (我老师你好 is not a greeting to "my teacher"). */
const NOT_A_CALLER = /^(我|他|她|它|我们|他们|她们|的|是|在|了|说|也|都|就|还)$/
export function isAddressWord(word: string): boolean {
  if (ADDRESS.has(word) || TITLES.has(word) || word === '小' || word === '老') return true
  if (word.length === 1) return COMMON_SURNAMES.has(word)
  return word.length === 2 && /^[小老]$/.test(word.charAt(0)) && COMMON_SURNAMES.has(word.charAt(1))
}
/** Surnames that are also prepositions before a person (我向老师道歉 "apologise to the teacher"). */
const PREPOSITION_SURNAMES = new Set(['向', '于'])
/** Before these a 小/老 word the dictionary has is that word, not a name: 一点小钱, 他是个老赖, 我是小白, 我属小龙. */
const BEFORE_A_THING = /^(是|属|点|一点|些|一些|点儿|只|头|匹|条|位|种)$/

/** Where the parts of a name are in a token list: 小/老 + surname (老王), a surname + title (谭先生), or one word (小林). */
export interface NameParts {
  /** 小 or 老, when the name has one; the same index as `family` when the dictionary keeps them as one word (小林). */
  readonly prefixAt: number | undefined
  /** The surname, or the 小/老 word that holds it. */
  readonly familyAt: number
  /** The title after the surname (先生, 老师 …). */
  readonly titleAt: number | undefined
}

const wordBefore = (tokens: readonly Token[], index: number): number => {
  for (let i = index - 1; i >= 0; i--) if (tokens[i]!.kind !== 'space') return i
  return -1
}
const wordAfter = (tokens: readonly Token[], index: number): number => {
  for (let i = index + 1; i < tokens.length; i++) if (tokens[i]!.kind !== 'space') return i
  return -1
}
const NUMBER_TEXT = /^[零〇一二三四五六七八九十百千万亿两几半\d]+$/

/** What comes before a name may not make it a description (一小张纸, 这个老房子, 很小) or a count (三万先生). */
function describedBefore(tokens: readonly Token[], index: number): boolean {
  const ahead = tokens[wordBefore(tokens, index)]
  return ahead !== undefined && ahead.kind !== 'punct' && (ahead.kind === 'number' || NOT_BEFORE_NAME.test(ahead.text))
}

/**
 * The name `tokens[index]` is part of, or undefined. Housemates call each other 小林, 老王, 王老师, 谭先生: 小 or 老 + one
 * of the common surnames, or one of them + a title, is a name. Shared by the reading (annotate.ts: 曾老师 is Zēng, not
 * céng) and the meaning (sense.ts: "Xiao Lin (a name)").
 */
export function nameParts(dictionary: Dictionary, tokens: readonly Token[], index: number): NameParts | undefined {
  const token = tokens[index]
  if (token === undefined || token.kind !== 'word') return undefined
  const isPrefix = (t: Token | undefined) => t !== undefined && (t.text === '小' || t.text === '老')
  // One word: 小林 (the dictionary has it only as the Japanese surname), or 小黄, 小马, 老钱 said of a person.
  if (token.text.length === 2 && /^[小老]$/.test(token.text.charAt(0)) && COMMON_SURNAMES.has(token.text.charAt(1))) {
    if (dictionary.entry(token.entryId).properOnly) return { prefixAt: index, familyAt: index, titleAt: undefined }
    if (describedBefore(tokens, index) || BEFORE_A_THING.test(tokens[wordBefore(tokens, index)]?.text ?? '')) return undefined
    const after = tokens[wordAfter(tokens, index)]
    // 小于五 "less than five"; 小黄鸭 "a little yellow duck".
    if (after !== undefined && after.start === token.end && (after.kind === 'number' || NUMBER_TEXT.test(after.text) || thingAfter(dictionary, after))) return undefined
    return { prefixAt: index, familyAt: index, titleAt: undefined }
  }
  // A surname + a title: 谭先生, 王老师. The title points back at its surname.
  if (TITLES.has(token.text)) {
    const familyAt = wordBefore(tokens, index)
    const parts = familyAt >= 0 && tokens[familyAt]!.end === token.start ? nameParts(dictionary, tokens, familyAt) : undefined
    return parts !== undefined && parts.titleAt === index ? parts : undefined
  }
  if (token.text.length !== 1) return undefined
  // 小/老 and a one-character surname as two words: 老 王, 小 王 家.
  let prefixAt = -1
  if (isPrefix(token)) prefixAt = index
  else {
    const before = wordBefore(tokens, index)
    if (before >= 0 && tokens[before]!.end === token.start && isPrefix(tokens[before])) prefixAt = before
  }
  if (prefixAt >= 0) {
    const familyAt = wordAfter(tokens, prefixAt)
    const family = tokens[familyAt]
    if (family === undefined || family.kind !== 'word' || family.text.length !== 1 || family.start !== tokens[prefixAt]!.end || !COMMON_SURNAMES.has(family.text)) return undefined
    if (describedBefore(tokens, prefixAt)) return undefined
    // A one-character thing right after makes it a description: 小方桌 "a small square table", 小高个.
    const after = tokens[wordAfter(tokens, familyAt)]
    if (after !== undefined && after.start === family.end && thingAfter(dictionary, after)) return undefined
    return { prefixAt, familyAt, titleAt: undefined }
  }
  // A surname + a title.
  if (!COMMON_SURNAMES.has(token.text)) return undefined
  const titleAt = wordAfter(tokens, index)
  const title = tokens[titleAt]
  if (title === undefined || title.start !== token.end || !TITLES.has(title.text)) return undefined
  // Only a count before it makes the surname something else (一万先生); 那个王老师, 这位张先生 are names.
  const counted = tokens[wordBefore(tokens, index)]
  if (counted !== undefined && (counted.kind === 'number' || NUMBER_TEXT.test(counted.text))) return undefined
  // 我向老师道歉 is "to the teacher"; opening its clause or after a verb (我找向老师) 向 is a name.
  if (PREPOSITION_SURNAMES.has(token.text)) {
    const ahead = tokens[wordBefore(tokens, index)]
    if (ahead !== undefined && ahead.kind !== 'punct' && !acts(dictionary, ahead)) return undefined
  }
  return { prefixAt: undefined, familyAt: index, titleAt }
}

/** A one-character thing (not a particle, not "to …", not a word that follows a name): 桌 in 小方桌, 鸭 in 小黄鸭. */
function thingAfter(dictionary: Dictionary, token: Token): boolean {
  return token.kind === 'word' && token.text.length === 1 && !dictionary.isParticle(token.entryId) && !dictionary.entry(token.entryId).gloss.startsWith('to ') && !AFTER_NAME.test(token.text)
}

/**
 * 小 or 老 + a surname + 家/们/…: the surname is a name, not the start of a word (小王家 is 小 王 家 "Xiao Wang's
 * home", not 小 + 王家 "princely"). After 小, also before 来, 去 and 说 (小胡来了 is "Xiao Hu has come", not 小 + 胡来 "to
 * act arbitrarily"; 小向来了, 小何来了); after 老 only where 老 cannot be "always" (老胡来了, but 你别老胡来 "stop messing
 * about"): opening its clause or after a verb.
 */
function splitName(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const word = list[k]!
    const prefix = touching(list, k)
    if (prefix === undefined || (prefix.text !== '小' && prefix.text !== '老') || word.text.length !== 2) continue
    if (!COMMON_SURNAMES.has(word.text.charAt(0))) continue
    const rest = word.text.charAt(1)
    const ahead = touching(list, k - 1)
    const comesOrSays = /^(来|去|说)$/.test(rest) && (prefix.text === '小' || ahead === undefined || acts(dictionary, ahead))
    if (!AFTER_NAME.test(rest) && !comesOrSays) continue
    if (ahead !== undefined && (ahead.kind === 'number' || NOT_BEFORE_NAME.test(ahead.text))) continue
    const family = wordToken(text, word.start, word.start + 1, dictionary)
    const after = wordToken(text, word.start + 1, word.end, dictionary)
    if (family !== undefined && after !== undefined) list.splice(k, 1, family, after)
  }
}

/**
 * A verb word that took a surname before a title gives it back: 我找钱先生 is 找 钱 先生 "look for Mr. Qian", not 找钱
 * "to give change" + 先生. Only a verb word ("to …") whose first character is a verb on its own.
 */
function splitSurnameFromVerb(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k + 1 < list.length; k++) {
    const word = list[k]!
    const title = list[k + 1]!
    if (word.text.length !== 2 || title.start !== word.end || !TITLES.has(title.text) || !COMMON_SURNAMES.has(word.text.charAt(1)) || !acts(dictionary, word)) continue
    const verb = wordToken(text, word.start, word.start + 1, dictionary)
    const family = wordToken(text, word.start + 1, word.end, dictionary)
    if (verb !== undefined && family !== undefined && acts(dictionary, verb)) list.splice(k, 1, verb, family)
  }
}

/**
 * 得了 is "all right!; that's enough!" as a clause of its own (得了吧, 得了，别说了). With more after it in its clause it
 * is 得 dé "to get" + 了 (你得了多少分, 他得了感冒), and right after a verb it is can or cannot (吃得了 "can finish").
 */
function splitGot(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k < list.length; k++) {
    const word = list[k]!
    if (word.text !== '得了') continue
    const more = list.slice(k + 1).some((rest) => rest.entryId < 0 || !dictionary.isParticle(rest.entryId))
    const verb = touching(list, k)
    if (!more && !(verb !== undefined && acts(dictionary, verb))) continue
    const got = wordToken(text, word.start, word.start + 1, dictionary)
    const done = wordToken(text, word.start + 1, word.end, dictionary)
    if (got !== undefined && done !== undefined) list.splice(k, 1, got, done)
  }
}

/** Said of how something grows, not how it looks: 草长得很快, 树长得很高, 西瓜长得很大. */
const GROWTH = /^(快|慢|高|大|壮|粗|旺|茂盛)$/
/** Said of how anything looks: 这花长得真好看, 她长得像她妈妈. */
const LOOKS = /^(好看|漂亮|可爱|帅|美|丑|难看|像|一样|一模一样)/
/** Degree words and adverbs between 长得 and what is said of it: 长得很快, 长得真好看, 长得越来越高. */
const BETWEEN = /^(很|真|太|挺|好|特别|非常|这么|那么|比较|有点|越来越|更|还|也|都|不|蛮)$/
/** Who 长得 can be said of as looks: a person. A pronoun, or a word whose sense names one. */
const PERSON_WORDS = new Set(['我', '你', '您', '他', '她', '我们', '你们', '他们', '她们', '咱们', '大家', '谁', '自己', '人', '别人'])
const PERSON_SENSE = /\b(child|children|kid|son|daughter|girl|boy|man|woman|person|people|baby|friend|wife|husband|mother|mom|father|dad|sister|brother|aunt|uncle|teacher|lady|gentleman|guy|student|grandson|granddaughter|grandmother|grandfather|niece|nephew|cousin|roommate|Mrs|Mr|miss|sir|master|nanny)\b/i

/**
 * 长得 is "to look (pretty, like …)" said of a person; of anything else, or before how fast or tall something grows, it is
 * 长 zhǎng "to grow" + 得: 草长得很快, 这棵树长得很高, 孩子长得很快; 她长得很漂亮 and 这花长得真好看 keep 长得.
 */
function splitGrow(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k < list.length; k++) {
    const word = list[k]!
    if (word.text !== '长得') continue
    let said = k + 1
    while (said < list.length && BETWEEN.test(list[said]!.text)) said++
    const what = list[said]?.text ?? ''
    if (LOOKS.test(what)) continue
    if (!GROWTH.test(what)) {
      // Neither: looks when said of a person or of no one named (她长得很胖, 长得怎么样？), else growing (庄稼长得很好).
      const subject = touching(list, k)
      if (subject === undefined) continue
      if (PERSON_WORDS.has(subject.text) || (subject.entryId >= 0 && PERSON_SENSE.test(dictionary.entry(subject.entryId).gloss)) || nameParts(dictionary, list, k - 1) !== undefined) continue
    }
    const grow = wordToken(text, word.start, word.start + 1, dictionary)
    const how = wordToken(text, word.start + 1, word.end, dictionary)
    if (grow !== undefined && how !== undefined) list.splice(k, 1, grow, how)
  }
}

/**
 * A number before 分 counts points, minutes or cents (考了一百分, 九十分, 三点二十分, 三毛二分): 一 + 百分 "percent"
 * becomes 一百 + 分, 九 + 十分 "very" becomes 九十 + 分. Also after 点 or a money unit (三点十分, 两毛五分), and 几分 or
 * 几分 ending its clause (你得了几分？, 现在几点几分？), and 十分 there after a score was got (我得了十分); 十分难 "very
 * hard" and 有几分道理 "somewhat" stay words.
 * Runs before the numerals are joined.
 */
function splitCountedPoints(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k < list.length; k++) {
    const word = list[k]!
    if (word.text.length < 2 || !word.text.endsWith('分')) continue
    const count = word.text.slice(0, -1)
    if (![...count].every((ch) => CHINESE_NUMERALS.includes(ch) || ch === '几')) continue
    const before = touching(list, k)
    const counted = before !== undefined && (isNumeralToken(before) || /(点|毛|块|角|元)$/.test(before.text))
    // 十分 ending its clause only after a score was got (得了十分, 考十分): 这个菜十分 is a line still being said ("very").
    const scored = count === '几' || (before !== undefined && (before.text.endsWith('了') || acts(dictionary, before)))
    const ends = /^(几|十)$/.test(count) && scored && list.slice(k + 1).every((rest) => rest.entryId >= 0 && dictionary.isParticle(rest.entryId))
    if (!counted && !ends) continue
    const number = wordToken(text, word.start, word.end - 1, dictionary) ?? { text: count, start: word.start, end: word.end - 1, kind: 'number' as const, entryId: -1 }
    const unit = wordToken(text, word.end - 1, word.end, dictionary)
    if (unit !== undefined) list.splice(k, 1, number, unit)
  }
}

/**
 * A count goes on into a word that starts with a numeral (round 6B, the round-6B blind set): 发烧三十八度 split as 三十 +
 * 八度 "octave"; it is 三十八 + 度 "degrees". Likewise 二十 + 一天, 五十 + 一岁. When a number touches a word made of
 * numerals and one character that is a word on its own, the numerals join the number (mergeNumerals) and the character
 * stands alone. Runs before the numerals are joined; 十一 + 点 and 一百分 are left to the rules above.
 */
function splitCountFromWord(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const word = list[k]!
    if (word.text.length < 2 || word.kind !== 'word') continue
    const count = word.text.slice(0, -1)
    if (![...count].every((ch) => CHINESE_NUMERALS.includes(ch))) continue
    const before = touching(list, k)
    if (before === undefined || !isNumeralToken(before) || isNumeralToken(word)) continue
    const number = { text: count, start: word.start, end: word.end - 1, kind: 'number' as const, entryId: dictionary.idAt(text, word.start, count.length) }
    const unit = wordToken(text, word.end - 1, word.end, dictionary)
    if (unit !== undefined) list.splice(k, 1, number, unit)
  }
}

/** Qualities said with a count after them: 大一岁 "a year older", 小一号 "a size smaller", 早两天 "two days earlier". */
const COMPARED = /^[大小多少高矮早晚长短胖瘦重轻贵快慢]$/
/** What such a count counts (not 点: 大一点 is 大 + 一点 "a bit bigger"). */
const COUNTED_AFTER = /^(岁|号|倍|圈|次|天|年|个|块|斤|口|遍|趟|分钟|小时|公斤|米|截|级|届|周|个月|毛|分)$/
/**
 * A quality + a count is not the word they make (round 6, the round-6 blind set): 你比我大一岁 is 大 一 岁 "a year
 * older", not 大一 "first year of university" + 岁; also 小一号, 早两天, 晚一个小时. Only before what the count counts.
 */
function splitComparedCount(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k + 1 < list.length; k++) {
    const word = list[k]!
    const next = list[k + 1]!
    if (word.text.length !== 2 || next.start !== word.end || !COMPARED.test(word.text.charAt(0)) || !/[一二两三四五六七八九十几]/.test(word.text.charAt(1))) continue
    if (!COUNTED_AFTER.test(next.text) && !COUNTED_AFTER.test(next.text.charAt(0))) continue
    const quality = wordToken(text, word.start, word.start + 1, dictionary)
    const count = wordToken(text, word.start + 1, word.end, dictionary)
    if (quality !== undefined && count !== undefined) list.splice(k, 1, quality, count)
  }
}

/**
 * One-character words that come before a verb without being one that 上/下 completes (在上菜 "serving", 别上班, 还上班,
 * 去上课): helping verbs, adverbs and negations, whatever other readings they have (在 "to exist", 还 huán, 别 "to leave").
 */
const NOT_A_RESULT_VERB = /^(在|正|要|想|会|能|该|得|别|不|没|都|也|就|还|再|先|快|又|才|刚|去|来|让|叫|请|帮|给|爱|敢|学|跟|和|把|被|从|往|向|到|一|老|总|早|晚)$/

/**
 * A verb + 上 or 下 + a thing: 上/下 completes the verb and the thing is its object (种上菜 is 种 上 菜 "plant
 * vegetables", 换上鞋 is 换 上 鞋 "put shoes on", 端上菜来 is 端 上 菜 来), not 上菜 "to serve food" or 上鞋 "to sole a
 * shoe" after a word that cannot take an object then. Only when the word before is one character that is a verb in some
 * reading (种 is zhǒng "seed" or zhòng "to plant") and not a helping word (他们在上菜, 别上班, 去上课 keep their word),
 * the word is itself something done (上衣 "jacket" after 穿 stays), and its rest is a word on its own that names a thing.
 */
function splitResultFromObject(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k < list.length; k++) {
    const word = list[k]!
    if (word.text.length !== 2 || !/^[上下]$/.test(word.text.charAt(0)) || !acts(dictionary, word)) continue
    const verb = touching(list, k)
    if (verb === undefined || verb.kind !== 'word' || verb.text.length !== 1 || NOT_A_RESULT_VERB.test(verb.text) || !actsInSomeReading(dictionary, verb)) continue
    // 上楼, 下山, 上车: going somewhere, which a verb of moving takes whole (搬上楼 "carry upstairs").
    if (/^(楼|山|车|床|班|课|街|网|学|岸|台|坡|桥)$/.test(word.text.charAt(1))) continue
    const thing = wordToken(text, word.start + 1, word.end, dictionary)
    const result = wordToken(text, word.start, word.start + 1, dictionary)
    if (thing === undefined || result === undefined || acts(dictionary, thing) || dictionary.isParticle(thing.entryId)) continue
    list.splice(k, 1, result, thing)
  }
}

/**
 * The manner 得 before a clause of its own (冰得手都麻了 "so cold my hands went numb", 冻得手也红了) is 得 + 手, not 得手
 * "to go smoothly": after a word in the same run, when 都/也/直/一直/全 follows, which says how far it went. 他得手了 and
 * 小偷没得手 keep the word.
 */
function splitMannerFromThing(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = Math.max(from, 1); k + 1 < list.length; k++) {
    const word = list[k]!
    if (word.text.length !== 2 || word.text.charAt(0) !== '得' || touching(list, k) === undefined) continue
    const next = list[k + 1]!
    if (next.start !== word.end || !/^(都|也|直|一直|全)$/.test(next.text)) continue
    const de = wordToken(text, word.start, word.start + 1, dictionary)
    const thing = wordToken(text, word.start + 1, word.end, dictionary)
    if (de === undefined || thing === undefined || acts(dictionary, thing)) continue
    list.splice(k, 1, de, thing)
  }
}

/**
 * 妈的 "damn it" is a curse said on its own (妈的，又停电了; 去你妈的！). With a word after it in its clause it is 妈 + 的,
 * whose: 你妈的手机 "your mom's phone" (round 6B, once 你妈 stopped being one word).
 */
function splitMomsFromCurse(text: string, list: Token[], from: number, dictionary: Dictionary): void {
  for (let k = from; k + 1 < list.length; k++) {
    const word = list[k]!
    if (word.text !== '妈的') continue
    const rest = restOfRun(list, k)
    if (!rest.some((token) => token.entryId < 0 || !dictionary.isParticle(token.entryId))) continue
    const mom = wordToken(text, word.start, word.start + 1, dictionary)
    const of = wordToken(text, word.start + 1, word.end, dictionary)
    if (mom !== undefined && of !== undefined) list.splice(k, 1, mom, of)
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
