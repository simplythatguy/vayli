/**
 * Display words: the units the transcript reveals one at a time (docs/MOTION.md, "How text arrives"). English: a word
 * with the punctuation attached to it ("fridge?", "“Hey,"). Chinese: the segmenter's words, a mark riding on the word
 * before it, a Latin run ("Costco", "New York") as one unit, and a number with its unit as one ("7点45", "12月", "3.5").
 * See docs/learning-core.md, "Display words".
 */
import type { ChunkLine } from './live'
import type { Language } from './log'
import type { Token } from './segment'

export type DisplayWordKind = 'word' | 'latin' | 'number' | 'mark'

/** One unit of a line, as a range of the line's text. */
export interface WordUnit {
  /** The unit's text, with its marks; no surrounding spaces. */
  readonly text: string
  /** UTF-16 offsets into the text the unit was cut from. */
  readonly start: number
  readonly end: number
  /** `mark`: a line that is only punctuation so far. */
  readonly kind: DisplayWordKind
}

/** A unit of a live chunk line. */
export interface DisplayWord extends WordUnit {
  /**
   * Stable for the turn: the stream and the unit's start in it (`said:12`, `en:40`, `zh:7`). A settled word's id, text
   * and range never change; an unsettled word's text may still grow ("grocerie" → "groceries?").
   */
  readonly id: string
  /** Final for this chunk (inside `ChunkLine.settled`): it can be shown. */
  readonly settled: boolean
}

const isHan = (code: number) => (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)
const isDigit = (code: number) => (code >= 0x30 && code <= 0x39) || (code >= 0xff10 && code <= 0xff19)
const OPENERS = /^[“‘"'（(「『《【\[]+$/u
/** Han characters that belong with the number before them: 7点, 12月, 3号, 20块, 5岁. */
const NUMBER_UNITS = '点号月日年岁块元分秒个次度号楼层'

/**
 * English units: whitespace-separated words, each keeping its punctuation; an opening quote or bracket standing alone
 * joins the word after it.
 */
function englishUnits(text: string, from: number, to: number): WordUnit[] {
  const out: WordUnit[] = []
  const re = /\S+/g
  re.lastIndex = from
  let pendingStart = -1
  for (let match = re.exec(text); match !== null && match.index < to; match = re.exec(text)) {
    const start = pendingStart >= 0 ? pendingStart : match.index
    const end = Math.min(to, match.index + match[0].length)
    if (OPENERS.test(match[0]) && end < to) {
      pendingStart = start
      continue
    }
    pendingStart = -1
    const piece = text.slice(start, end)
    out.push({ text: piece, start, end, kind: /[A-Za-z0-9㐀-鿿]/.test(piece) ? (/^[\d.,:%]+$/.test(piece.replace(/\p{P}+$/u, '')) ? 'number' : 'word') : 'mark' })
  }
  if (pendingStart >= 0) out.push({ text: text.slice(pendingStart, to).trimEnd(), start: pendingStart, end: pendingStart + text.slice(pendingStart, to).trimEnd().length, kind: 'mark' })
  return out
}

/**
 * Chinese units from the segmenter's tokens inside [from, to): marks ride on the unit before them (an opening quote on
 * the one after), a run of Latin words separated by single spaces is one unit, a digit number takes the unit
 * character after it (and, after 点, the minutes: 7点45).
 */
function chineseUnits(text: string, tokens: readonly Token[], from: number, to: number): WordUnit[] {
  const out: { text: string; start: number; end: number; kind: DisplayWordKind }[] = []
  let opener = -1
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]!
    if (token.end <= from) continue
    if (token.start >= to) break
    const start = Math.max(from, token.start)
    const end = Math.min(to, token.end)
    if (token.kind === 'space') continue
    const last = out[out.length - 1]
    if (token.kind === 'punct') {
      if (OPENERS.test(token.text)) {
        if (opener < 0) opener = start
        continue
      }
      if (last !== undefined && last.end === start) {
        last.end = end
        last.text = text.slice(last.start, end)
      } else out.push({ text: text.slice(start, end), start, end, kind: 'mark' })
      continue
    }
    const latin = token.kind === 'latin' || (token.kind === 'number' && !isHan(token.text.charCodeAt(0)))
    // A Latin run: words joined by single spaces stay one unit.
    if (latin && last !== undefined && last.kind === 'latin' && start - last.end <= 1 && /^ ?$/.test(text.slice(last.end, start)) && !/\p{P}$/u.test(last.text)) {
      last.end = end
      last.text = text.slice(last.start, end)
      continue
    }
    // A number's unit, and the minutes after 点.
    if (last !== undefined && last.kind === 'number' && last.end === start && !/\p{P}$/u.test(last.text)) {
      const lastIsDigits = isDigit(last.text.charCodeAt(last.text.length - 1))
      const unitChar = token.text.length === 1 && NUMBER_UNITS.includes(token.text)
      const minutes = token.kind === 'number' && /点$/.test(last.text)
      if ((lastIsDigits && unitChar) || minutes) {
        last.end = end
        last.text = text.slice(last.start, end)
        continue
      }
    }
    const kind: DisplayWordKind = token.kind === 'number' ? 'number' : latin ? 'latin' : 'word'
    const unitStart = opener >= 0 ? opener : start
    opener = -1
    out.push({ text: text.slice(unitStart, end), start: unitStart, end, kind })
  }
  if (opener >= 0) out.push({ text: text.slice(opener, to).trim(), start: opener, end: opener + text.slice(opener, to).trim().length, kind: 'mark' })
  return out
}

/**
 * The display units of any text in either language, for a logged line or any line not shown live. Chinese needs the
 * text's tokens (`learning.split(text)`, or a snapshot's words); without them each Han character is a unit.
 */
export function wordUnits(text: string, language: Language, tokens?: readonly Token[]): readonly WordUnit[] {
  if (language === 'en') return englishUnits(text, 0, text.length)
  return chineseUnits(text, tokens ?? charTokens(text), 0, text.length)
}

function charTokens(text: string): Token[] {
  const out: Token[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    const kind = /\s/.test(ch) ? 'space' : /\p{P}/u.test(ch) ? 'punct' : isHan(text.charCodeAt(i)) ? 'word' : /\d/.test(ch) ? 'number' : 'latin'
    const previous = out[out.length - 1]
    if (previous !== undefined && previous.kind === kind && (kind === 'latin' || kind === 'number')) {
      out[out.length - 1] = { ...previous, text: previous.text + ch, end: i + 1 }
      continue
    }
    out.push({ text: ch, start: i, end: i + 1, kind, entryId: -1 })
  }
  return out
}

const cache = new WeakMap<ChunkLine, readonly DisplayWord[]>()

/**
 * The display words of a live chunk line (`chunk.lead`, `chunk.secondary`), with ids that stay the same as text
 * arrives and `settled` true for those inside `line.settled`. Offsets are into `line.text + line.partial`. Cached per
 * line object (unchanged lines keep their object), so calling it on every render costs a lookup.
 */
export function displayWords(line: ChunkLine): readonly DisplayWord[] {
  const cached = cache.get(line)
  if (cached !== undefined) return cached
  const whole = `${line.text}${line.partial}`
  let units: readonly WordUnit[]
  if (line.language === 'zh' && line.words.length > 0) {
    // The line's own words are the segmenter's, with offsets into its stream; cut them to the line.
    const base = line.offset
    const local: Token[] = line.words.map((word) => ({ text: word.text, start: word.start - base, end: word.end - base, kind: word.kind, entryId: word.entryId }))
    units = chineseUnits(whole, local, 0, whole.length)
  } else units = wordUnits(whole, line.language)
  const out = units.map((unit) => ({ ...unit, id: `${line.stream}:${line.offset + unit.start}`, settled: unit.end <= line.settled }))
  cache.set(line, out)
  return out
}
