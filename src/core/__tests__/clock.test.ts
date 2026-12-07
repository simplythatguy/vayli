import { expect, test } from 'bun:test'
import { formatClock } from '../time'

const at = (h: number, m: number) => new Date(2026, 11, 7, h, m).getTime()

test('formatClock uses the 12-hour clock', () => {
  expect(formatClock(at(0, 5))).toBe('12:05 AM')
  expect(formatClock(at(8, 12))).toBe('8:12 AM')
  expect(formatClock(at(12, 0))).toBe('12:00 PM')
  expect(formatClock(at(21, 40))).toBe('9:40 PM')
  expect(formatClock(at(23, 59))).toBe('11:59 PM')
})
