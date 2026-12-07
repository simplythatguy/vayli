// A held word's peek and the soft edges (round 1 review: while a word in the middle was held, the top edge went
// away and the top line was cut hard). Only an edge the peek reaches into gives way.
import { describe, expect, test } from 'bun:test'
import { claimPeek, closePeek, onPeekChange, openPeekArea } from '../transcript/peek'
import { softEdge } from '../../theme/tokens'

// SoftEdges imports native views; its pure rule is loaded after the stubs.
import '../../screens/learn/__tests__/nativeHarness'
const { edgesUnderPeek } = await import('../SoftEdges')

describe('soft edges while a word is held', () => {
  const feed = { y: 100, height: 600 }
  test('a peek in the middle keeps both edges', () => {
    expect(edgesUnderPeek({ top: 300, bottom: 380 }, feed, softEdge.top, softEdge.bottom)).toEqual({ top: false, bottom: false })
  })
  test('a peek on the top line lowers only the top edge; one on the last line only the bottom', () => {
    expect(edgesUnderPeek({ top: 120, bottom: 200 }, feed, softEdge.top, softEdge.bottom)).toEqual({ top: true, bottom: false })
    expect(edgesUnderPeek({ top: 620, bottom: 690 }, feed, softEdge.top, softEdge.bottom)).toEqual({ top: false, bottom: true })
  })
  test('the peek says where it is, and holding another word tells the edges again', () => {
    const seen: boolean[] = []
    const off = onPeekChange((open) => seen.push(open))
    const a = {}
    const b = {}
    claimPeek(a, () => {}, { top: 300, bottom: 380 })
    expect(openPeekArea()).toEqual({ top: 300, bottom: 380 })
    claimPeek(b, () => {}, { top: 120, bottom: 200 })
    expect(openPeekArea()).toEqual({ top: 120, bottom: 200 })
    closePeek()
    expect(openPeekArea()).toBeUndefined()
    expect(seen).toEqual([true, true, false])
    off()
  })
})
