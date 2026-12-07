import { expect } from 'bun:test'
import type { ChunkCase } from './fixtures/chunk-paragraphs'

export interface JudgedChunk {
  readonly start: number
  readonly end: number
  readonly english: string
  readonly joined: boolean
}

const words = (text: string) => text.split(/\s+/).filter((word) => word.length > 0)

/** Every chunk group's English holds the English of the pieces inside it and none of the pieces outside it. */
export function judgeChunks(testCase: ChunkCase, chunks: readonly JudgedChunk[]): { groups: number; right: number } {
  const zh = testCase.pieces.map(([z]) => z).join('')
  const pieceSpans: { start: number; end: number; first: number; last: number }[] = []
  let at = 0
  let word = 0
  for (const [z, e] of testCase.pieces) {
    const count = words(e).length
    pieceSpans.push({ start: at, end: at + z.length, first: word, last: word + count })
    at += z.length
    word += count
  }
  const groups: { start: number; end: number; english: string }[] = []
  for (const chunk of chunks) {
    const english = chunk.english.trim()
    if (chunk.joined && groups.length > 0) {
      const last = groups[groups.length - 1]!
      groups[groups.length - 1] = { ...last, end: chunk.end, english: `${last.english} ${english}`.trim() }
    } else groups.push({ start: chunk.start, end: chunk.end, english })
  }
  let first = 0
  let right = 0
  for (const group of groups) {
    const span = { first, last: first + words(group.english).length }
    first = span.last
    let ok = true
    for (const piece of pieceSpans) {
      if (piece.last === piece.first) continue
      const inside = piece.start >= group.start && piece.end <= group.end
      const outside = piece.end <= group.start || piece.start >= group.end
      if (inside && !(piece.first >= span.first && piece.last <= span.last)) ok = false
      if (outside && piece.first < span.last && piece.last > span.first) ok = false
    }
    if (ok) right++
  }
  expect(zh.length).toBe(chunks[chunks.length - 1]!.end)
  return { groups: groups.length, right }
}
