// Round 7 (Sol UI-1): a word is in exactly one chunk. The feed builds each chunk's words from the core's words that
// overlap the chunk's range, so a chunk boundary inside a word would put that word in both chunks (门锁 was). The
// text is fed through LiveFeed as the engine sends it, cumulative prefixes 100 ms apart, and every state of every
// line is checked: no word id in two chunks, and the characters of the chunks' words, in order, are the line's
// words' characters, each once.
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../core'
import { capRuns, prefixes } from '../../core/__tests__/streamTexts'
import type { LiveEvent } from '../../live/types'
import type { TranscriptLineData } from '../../ui'
import { LiveFeed } from '../liveFeed'

const SOL = '今天晚上我回家以后发现外面的风很大就把门锁上了然后我就去做饭了'

const dictionary = loadDictionary()

function problemsOf(lines: readonly TranscriptLineData[]): string[] {
  const out: string[] = []
  for (const line of lines) {
    const chunks = line.chunks ?? []
    if (chunks.length === 0) continue
    const seen = new Map<string, string>()
    for (const chunk of chunks) {
      for (const word of chunk.words) {
        const other = seen.get(word.id)
        if (other !== undefined) out.push(`${word.text} in ${other} and ${chunk.id}`)
        seen.set(word.id, chunk.id)
      }
    }
    const inChunks = chunks.flatMap((chunk) => chunk.words.map((word) => word.text)).join('')
    const inLine = line.words.map((word) => word.text).join('')
    if (inChunks !== inLine) out.push(`chunks ${chunks.map((c) => c.words.map((w) => w.text).join('|')).join(' / ')} ≠ line ${inLine}`)
  }
  return out
}

/** Streams `text` as one roommate turn and returns every problem met along the way, with the prefix it was met at. */
function stream(text: string, step: number): { problems: string[]; chunks: number } {
  const core = createLearningCore({ dictionary, storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
  const feed = new LiveFeed({ core, speakerName: () => 'Lin' })
  const problems: string[] = []
  const steps = prefixes(text, step)
  steps.forEach((prefix, i) => {
    const isFinal = i === steps.length - 1
    const event: LiveEvent = { type: 'transcript', event: { utteranceId: 'u1', role: 'source', session: 'en', language: 'zh-Hans', text: prefix, isFinal, timestampMs: 1000 + i * 100, speechStartMs: 1000 } }
    feed.handle(event)
    for (const problem of problemsOf(feed.getLines())) problems.push(`${prefix}: ${problem}`)
  })
  const chunks = feed.getLines()[0]?.chunks?.length ?? 0
  feed.dispose?.()
  return { problems, chunks }
}

describe('a word is in exactly one chunk, through the feed', () => {
  test("Sol's text, one and three characters at a time", () => {
    for (const step of [1, 3]) {
      const { problems, chunks } = stream(SOL, step)
      expect(chunks).toBeGreaterThan(1)
      expect(problems.slice(0, 5)).toEqual([])
    }
  })

  test(`the ${capRuns.length} runs held at the cap, one character at a time`, () => {
    const problems: string[] = []
    let chunks = 0
    for (const text of capRuns) {
      const run = stream(text, 1)
      chunks += run.chunks
      problems.push(...run.problems.map((problem) => `${text} → ${problem}`))
    }
    expect(chunks).toBeGreaterThan(capRuns.length)
    expect(problems.slice(0, 5)).toEqual([])
  }, 300_000)
})
