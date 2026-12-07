// History's pure logic: conversations derived from the utterance log, and how their rows read.
// No React, no native modules, so it runs under `bun test`.
//
// The learning core logs utterances, not conversations. A conversation is a run of utterances on one
// local day with no silence longer than CONVERSATION_GAP_MS between two of them.

import { formatClock } from '../../core/time'
import type { Utterance } from '../../core/log'

/** Silence that ends a conversation. */
export const CONVERSATION_GAP_MS = 10 * 60 * 1000

/** Speaker id the live screen logs for the owner (same value as the core's OWNER_SPEAKER). */
export const OWNER_SPEAKER = 'owner'

export interface Conversation {
  /** `<day>/<first utterance id>`: stable while the conversation grows. */
  readonly id: string
  /** Local day, "YYYY-MM-DD". */
  readonly day: string
  readonly start: number
  /** Time of the last utterance. */
  readonly end: number
  readonly utteranceIds: readonly string[]
  /** The first Chinese line heard (or the first line when nobody spoke Chinese). */
  readonly firstLine: string
  readonly firstLineIsChinese: boolean
  /** Speaker ids other than the owner, in order of first appearance. */
  readonly speakers: readonly string[]
  readonly ownerSpoke: boolean
}

export function conversationId(day: string, firstUtteranceId: string): string {
  return `${day}/${firstUtteranceId}`
}

export function dayOfConversation(id: string): string {
  return id.slice(0, id.indexOf('/'))
}

export function isOwnerUtterance(u: Pick<Utterance, 'speaker' | 'language'>): boolean {
  return u.speaker === OWNER_SPEAKER || u.language === 'en'
}

/** Groups one day's utterances (oldest first, as the log returns them) into conversations, newest first. */
export function groupConversations(day: string, utterances: readonly Utterance[]): Conversation[] {
  const groups: Utterance[][] = []
  let current: Utterance[] = []
  let last = -Infinity
  for (const u of utterances) {
    if (current.length > 0 && u.time - last > CONVERSATION_GAP_MS) {
      groups.push(current)
      current = []
    }
    current.push(u)
    last = Math.max(last, u.time)
  }
  if (current.length > 0) groups.push(current)
  return groups.map((group) => summarize(day, group)).reverse()
}

function summarize(day: string, group: readonly Utterance[]): Conversation {
  const speakers: string[] = []
  let ownerSpoke = false
  let firstChinese: string | undefined
  for (const u of group) {
    if (isOwnerUtterance(u)) ownerSpoke = true
    else if (!speakers.includes(u.speaker)) speakers.push(u.speaker)
    if (firstChinese === undefined && u.language === 'zh' && u.text.trim().length > 0) firstChinese = u.text.trim()
  }
  const first = group[0]!
  return {
    id: conversationId(day, first.id),
    day,
    start: first.time,
    end: group[group.length - 1]!.time,
    utteranceIds: group.map((u) => u.id),
    firstLine: firstChinese ?? first.text.trim(),
    firstLineIsChinese: firstChinese !== undefined,
    speakers,
    ownerSpoke,
  }
}

// ---------------------------------------------------------------------------------------------
// Names

/** "S1" → "Speaker 1". Speakers are learned passively, so this is what they are called until renamed. */
export function defaultSpeakerName(id: string): string {
  const match = /^s?(\d+)$/i.exec(id)
  return match !== null ? `Speaker ${Number(match[1])}` : id
}

export function speakerName(id: string, names: Readonly<Record<string, string>>): string {
  if (id === OWNER_SPEAKER) return 'You'
  const named = names[id]
  return named !== undefined && named.trim().length > 0 ? named.trim() : defaultSpeakerName(id)
}

/** "Lin", "Lin and Speaker 2", "Lin, Speaker 2 and Speaker 3", "Lin, Speaker 2 and 3 others". */
export function joinNames(names: readonly string[]): string {
  if (names.length === 0) return ''
  if (names.length === 1) return names[0]!
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`
}

// ---------------------------------------------------------------------------------------------
// Dates and lengths (copy rules, DESIGN-SYSTEM.md 14.10: 12-hour clock, named days, "14 min")

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

/** Local midnight of a "YYYY-MM-DD" day key. */
export function dayStart(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}

function daysBetween(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((utcB - utcA) / 86_400_000)
}

/** "Today", "Yesterday", "Monday, 1 December", or "Monday, 1 December 2025" in another year. */
export function dayLabel(day: string, now: number): string {
  const date = dayStart(day)
  const today = new Date(now)
  const ago = daysBetween(date, today)
  if (ago === 0) return 'Today'
  if (ago === 1) return 'Yesterday'
  const base = `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`
  return date.getFullYear() === today.getFullYear() ? base : `${base} ${date.getFullYear()}`
}

/** "today", "yesterday", "Sunday" (this week), "3 December", "3 December 2025". For "Heard …". */
export function relativeDay(time: number, now: number): string {
  const date = new Date(time)
  const today = new Date(now)
  const ago = daysBetween(date, today)
  if (ago === 0) return 'today'
  if (ago === 1) return 'yesterday'
  if (ago > 1 && ago < 7) return WEEKDAYS[date.getDay()]!
  const base = `${date.getDate()} ${MONTHS[date.getMonth()]}`
  return date.getFullYear() === today.getFullYear() ? base : `${base} ${date.getFullYear()}`
}

/** "1 min", "14 min", "1 hr 5 min". A conversation of one line still lasts "1 min". */
export function durationLabel(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`
}

/** "Today, 9:40 PM": the conversation header and search result labels. */
export function dayAndClock(day: string, time: number, now: number): string {
  return `${dayLabel(day, now)}, ${formatClock(time)}`
}

// ---------------------------------------------------------------------------------------------
// Rows

export interface ConversationRowData {
  readonly id: string
  /** "9:40 PM", drawn in the 44-wide time column (it wraps to "9:40" / "PM"). */
  readonly time: string
  readonly title: string
  readonly titleIsChinese: boolean
  /** "Lin and Speaker 2, 14 min". */
  readonly subtitle: string
}

export function conversationRow(
  c: Conversation,
  names: Readonly<Record<string, string>>,
  customTitle: string | undefined,
): ConversationRowData {
  // Merged voices share a name: list each person once.
  const who = c.speakers.length > 0 ? joinNames([...new Set(c.speakers.map((id) => speakerName(id, names)))]) : 'You'
  const title = customTitle !== undefined && customTitle.trim().length > 0 ? customTitle.trim() : c.firstLine
  return {
    id: c.id,
    time: formatClock(c.start),
    title,
    titleIsChinese: title === c.firstLine ? c.firstLineIsChinese : hasHan(title),
    subtitle: `${who}, ${durationLabel(c.end - c.start)}`,
  }
}

export function hasHan(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if ((code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)) return true
  }
  return false
}

/** Rows for the History list: a day header, then that day's conversations. */
export type HistoryListRow =
  | { readonly type: 'day'; readonly key: string; readonly data: { readonly label: string; readonly first: boolean } }
  | { readonly type: 'conversation'; readonly key: string; readonly data: ConversationRowData }

export function dayRows(
  day: string,
  conversations: readonly Conversation[],
  names: Readonly<Record<string, string>>,
  titles: Readonly<Record<string, string>>,
  now: number,
  first: boolean,
): HistoryListRow[] {
  if (conversations.length === 0) return []
  const rows: HistoryListRow[] = [{ type: 'day', key: `day:${day}`, data: { label: dayLabel(day, now), first } }]
  for (const c of conversations) rows.push({ type: 'conversation', key: c.id, data: conversationRow(c, names, titles[c.id]) })
  return rows
}
