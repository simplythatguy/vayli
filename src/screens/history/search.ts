// Word search across every conversation (history-03): "every sentence where I heard 饺子".
// Pure view model; the screen pages through the generator so a long history never blocks a frame.
//
// Chinese queries use the core's word index (`log.byWord`): the query is split into words, the
// utterances that contain all of its learnable words are intersected, then kept when their Chinese
// contains the query itself. Latin letters are also read as pinyin without tones (14.7): the core names
// the heard words that sound like it (`heardWordsBySound`, "jiaozi" → 饺子) and their lines come first,
// the word underlined. English (and Chinese with no learnable word, such as 的) is a scan of the log,
// newest day first, one day per step.

import type { Utterance } from '../../core/log'
import { dayKey } from '../../core/time'
import { hasHan } from './model'
import type { LogLike } from './store'

export type Range = readonly [start: number, end: number]

export interface SearchHit {
  readonly utteranceId: string
  readonly day: string
  readonly time: number
  /** The Chinese side of the line: what was heard, or the Chinese translation of the owner's English. */
  readonly chinese: string
  readonly english: string
  /** Which side the ranges index into. */
  readonly matchIn: 'zh' | 'en'
  readonly ranges: readonly Range[]
}

export interface SplitToken {
  readonly text: string
  readonly start: number
  readonly end: number
  readonly learnable: boolean
}

export interface SearchSource {
  readonly log: Pick<LogLike, 'days' | 'byDay' | 'byWord'>
  /** The core's word splitter (`core.split`). */
  split(text: string): readonly SplitToken[]
  /** The core's heard words that sound like a pinyin query, ignoring tones (`core.heardWordsBySound`). */
  heardWordsBySound(pinyin: string): readonly string[]
}

export function chineseOf(u: Utterance): string {
  return u.language === 'zh' ? u.text : u.translation
}

export function englishOf(u: Utterance): string {
  return u.language === 'zh' ? u.translation : u.text
}

/** Every non-overlapping occurrence of `needle` in `haystack`. */
export function findRanges(haystack: string, needle: string, ignoreCase: boolean): Range[] {
  if (needle.length === 0) return []
  const h = ignoreCase ? haystack.toLowerCase() : haystack
  const n = ignoreCase ? needle.toLowerCase() : needle
  const out: Range[] = []
  let from = 0
  for (;;) {
    const at = h.indexOf(n, from)
    if (at < 0) break
    out.push([at, at + n.length])
    from = at + n.length
  }
  return out
}

function hit(day: string, u: Utterance, query: string, chineseQuery: boolean): SearchHit | undefined {
  const chinese = chineseOf(u)
  const english = englishOf(u)
  if (chineseQuery) {
    const ranges = findRanges(chinese, query, false)
    return ranges.length > 0 ? { utteranceId: u.id, day, time: u.time, chinese, english, matchIn: 'zh', ranges } : undefined
  }
  const ranges = findRanges(english, query, true)
  return ranges.length > 0 ? { utteranceId: u.id, day, time: u.time, chinese, english, matchIn: 'en', ranges } : undefined
}

/**
 * Yields hits in batches, newest first. The indexed (Chinese) path yields once; the scan path yields
 * once per logged day, so a caller can stop between days or after `limit` hits.
 */
export function* searchHistory(rawQuery: string, source: SearchSource, limit = 200): Generator<SearchHit[], void, void> {
  const query = rawQuery.trim()
  if (query.length === 0) return
  const chineseQuery = hasHan(query)

  if (chineseQuery) {
    const words = [...new Set(source.split(query).filter((t) => t.learnable).map((t) => t.text))]
    if (words.length > 0) {
      const lists = words.map((w) => source.log.byWord(w)).sort((a, b) => a.length - b.length)
      const others = lists.slice(1).map((list) => new Set(list.map((u) => u.id)))
      const hits: SearchHit[] = []
      for (const u of lists[0]!) {
        if (others.some((set) => !set.has(u.id))) continue
        const h = hit(dayKey(u.time), u, query, true)
        if (h !== undefined) hits.push(h)
      }
      hits.sort((a, b) => b.time - a.time)
      yield hits.slice(0, limit)
      return
    }
  }

  // Pinyin without tones: lines with a heard word that sounds like the query, its word underlined.
  const bySound = new Set<string>()
  if (!chineseQuery) {
    const hits: SearchHit[] = []
    for (const word of source.heardWordsBySound(query)) {
      for (const u of source.log.byWord(word)) {
        if (bySound.has(u.id)) continue
        const chinese = chineseOf(u)
        const ranges = findRanges(chinese, word, false)
        if (ranges.length === 0) continue
        bySound.add(u.id)
        hits.push({ utteranceId: u.id, day: dayKey(u.time), time: u.time, chinese, english: englishOf(u), matchIn: 'zh', ranges })
      }
    }
    hits.sort((a, b) => b.time - a.time)
    const first = hits.slice(0, limit)
    if (first.length > 0) yield first
    if (first.length >= limit) return
  }

  let found = bySound.size
  for (const day of source.log.days()) {
    const batch: SearchHit[] = []
    const lines = source.log.byDay(day)
    for (let i = lines.length - 1; i >= 0 && found < limit; i--) {
      const u = lines[i]!
      if (bySound.has(u.id)) continue
      const h = hit(day, u, query, chineseQuery)
      if (h !== undefined) {
        batch.push(h)
        found++
      }
    }
    yield batch
    if (found >= limit) return
  }
}

// ---------------------------------------------------------------------------------------------
// Emphasis: NitroUI `Text` has one colour, so a sentence with an emphasised match is a wrapping row
// of runs. Runs are cut at word edges (so lines still break between words) and at the match edges.

export interface Segment {
  readonly text: string
  readonly match: boolean
}

/** Start offsets of each "word plus its trailing spaces" in English text. */
export function wordStarts(text: string): number[] {
  const out: number[] = []
  const re = /\S+\s*/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m.index)
  return out
}

export function emphasisSegments(text: string, ranges: readonly Range[], boundaries: readonly number[]): Segment[] {
  const cuts = new Set<number>([0, text.length])
  for (const b of boundaries) if (b > 0 && b < text.length) cuts.add(b)
  for (const [s, e] of ranges) {
    if (s > 0 && s < text.length) cuts.add(s)
    if (e > 0 && e < text.length) cuts.add(e)
  }
  const sorted = [...cuts].sort((a, b) => a - b)
  const out: Segment[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i]!
    const end = sorted[i + 1]!
    const match = ranges.some(([s, e]) => start >= s && end <= e)
    out.push({ text: text.slice(start, end), match })
  }
  return out
}
