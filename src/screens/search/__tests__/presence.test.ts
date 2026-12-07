import { describe, expect, test } from 'bun:test'
import { listChange } from '../presence'

describe('search list changes: no row ever passes over another', () => {
  test('new rows resolve in when every kept row stays where it was', () => {
    // First results, and results that only grow at the end.
    expect(listChange([], ['a', 'b'])).toEqual({ arriving: new Set(['a', 'b']), animate: true })
    expect(listChange(['a', 'b'], ['a', 'b', 'c'])).toEqual({ arriving: new Set(['c']), animate: true })
    // A row at the end goes at once and another takes its place: no kept row moved.
    expect(listChange(['a', 'b'], ['a', 'c']).animate).toBe(true)
  })

  test('when a kept row would move, the list changes without animating', () => {
    // A new best match on top pushes the kept rows down.
    expect(listChange(['a', 'b'], ['c', 'a', 'b']).animate).toBe(false)
    // A row above a kept row goes: the kept row moves up.
    expect(listChange(['a', 'b'], ['b']).animate).toBe(false)
    // Re-ranked.
    expect(listChange(['a', 'b'], ['b', 'a']).animate).toBe(false)
  })

  test('a row that keeps matching is not arriving, so it never replays', () => {
    expect([...listChange(['a', 'b'], ['a', 'b']).arriving]).toEqual([])
  })
})
