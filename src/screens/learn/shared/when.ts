// Words for times and people on Learn, Phrases and Search. Pure, so `bun test` runs it.
// Times use the 12-hour clock (formatClock); days are named ("Tuesday"), never "in 2 days" (DESIGN-SYSTEM 14.10).

import { formatClock } from '../../../core/time'
import { OWNER_SPEAKER } from '../../../core/replies'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

function midnight(time: number): number {
  const d = new Date(time)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Whole local calendar days from `from` to `to` (negative when `to` is earlier). */
export function calendarDaysBetween(from: number, to: number): number {
  return Math.round((midnight(to) - midnight(from)) / 86_400_000)
}

function weekday(time: number): string {
  return WEEKDAYS[new Date(time).getDay()]!
}

function dayMonth(time: number): string {
  const d = new Date(time)
  return `${d.getDate()} ${MONTHS[d.getMonth()]!}`
}

/** The day something was heard: "today", "yesterday", "Tuesday" this past week, "1 December" before that. */
export function heardDay(time: number, now: number): string {
  const ago = calendarDaysBetween(time, now)
  if (ago <= 0) return 'today'
  if (ago === 1) return 'yesterday'
  if (ago < 7) return weekday(time)
  return dayMonth(time)
}

/** When the next review is: "at 9:50 PM" today, "on Tuesday" this coming week, "on Tuesday, 15 December" later. */
export function nextReviewWhen(time: number, now: number): string {
  const ahead = calendarDaysBetween(now, time)
  if (ahead <= 0) return `at ${formatClock(time)}`
  if (ahead < 7) return `on ${weekday(time)}`
  return `on ${weekday(time)}, ${dayMonth(time)}`
}

/** The name to show for a speaker id: the owner's chosen name, else "Speaker 2" for the engine's "S2". */
export function speakerLabel(id: string, names: Readonly<Record<string, string>>): string {
  if (id === OWNER_SPEAKER) return 'You'
  const named = names[id]
  if (named !== undefined && named.trim() !== '') return named
  const numbered = /^S(\d+)$/.exec(id)
  return numbered === null ? id : `Speaker ${numbered[1]}`
}

/** "1,204": counts use commas from 1,000. */
export function digits(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** "3 words", "1 phrase". */
export function count(n: number, one: string, many: string): string {
  return `${digits(n)} ${n === 1 ? one : many}`
}
