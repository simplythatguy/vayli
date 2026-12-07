/**
 * Background refinement of logged lines through Gemini, after the turn: each
 * word's meaning in its sentence, and which part of the English belongs under
 * each chunk. Results are stored with the line. The live screen never waits
 * for this and never redraws a turn because of it; History and the hold band
 * use what is stored.
 */
import type { Analyzer } from './analyzer'
import { requestJson, type GeminiOptions } from './gemini'
import type { ConversationLog, LoggedChunk, Utterance } from './log'
import { MAX_MEANING_LENGTH } from './sense'

/** Lines per Gemini request. */
export const REFINE_BATCH = 12
/** Requests in flight at once. */
export const REFINE_CONCURRENCY = 3

interface LineJob {
  readonly utterance: Utterance
  readonly chinese: string
  readonly english: string
  readonly words: readonly { readonly start: number; readonly text: string }[]
  readonly chunks: readonly LoggedChunk[]
}

const SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          meanings: {
            type: 'array',
            items: { type: 'object', properties: { start: { type: 'integer' }, meaning: { type: 'string' } }, required: ['start', 'meaning'] },
          },
          chunkEnglish: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'meanings', 'chunkEnglish'],
      },
    },
  },
  required: ['lines'],
}

function prompt(jobs: readonly LineJob[]): string {
  // Lines are named by their place in the batch (L1, L2, …), so no stored id leaves the phone.
  const lines = jobs.map((job, i) =>
    [
      `id: L${i + 1}`,
      `chinese: ${job.chinese}`,
      `english: ${job.english}`,
      `words (start: word): ${job.words.map((word) => `${word.start}: ${word.text}`).join(' | ')}`,
      `chunks: ${job.chunks.map((chunk, i) => `[${i}] ${job.chinese.slice(chunk.start, chunk.end)}`).join(' ')}`,
    ].join('\n'),
  )
  return [
    'You help an English speaker learn the Mandarin their Chinese roommates use at home.',
    'For each line below:',
    `- meanings: for every listed word, what it means in THIS sentence, in lowercase English, at most ${MAX_MEANING_LENGTH} characters: the word or words a translator would use for it here (a verb as "to …"; a modal, adverb, preposition or negation as its English word, never a description of its grammar). A particle with no English word of its own gets a short note in brackets, in this style: 了 "(completed action)" or "(change: now)", 过 "(have done before)", 着 "(ongoing state, -ing)", 在 before a verb "(doing: -ing)", 吗 "(yes/no question)", 呢 "(and…? what about…?)", 的 "('s; of)", 把 "(marks the object)". Copy each start number exactly.`,
    '- chunkEnglish: the given English split into one piece per chunk, in order, so each piece translates its chunk. Use the English words exactly as given, in order, every word once. If a chunk has no English of its own, give "" for it and keep its meaning in the neighbouring piece.',
    '',
    ...lines.flatMap((line) => [line, '']),
  ].join('\n')
}

interface Reply {
  readonly id: string
  readonly meanings: readonly { readonly start: number; readonly meaning: string }[]
  readonly chunkEnglish: readonly string[]
}

/** Checks the reply's shape; undefined when it has no `lines` array (the call is then retried once). */
function parse(value: unknown): Reply[] | undefined {
  const lines = (value as { lines?: unknown } | undefined)?.lines
  if (!Array.isArray(lines)) return undefined
  const out: Reply[] = []
  for (const raw of lines as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue
    const line = raw as Record<string, unknown>
    if (typeof line.id !== 'string') continue
    const meanings = Array.isArray(line.meanings)
      ? (line.meanings as unknown[])
          .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
          .filter((m) => Number.isInteger(m.start) && typeof m.meaning === 'string' && (m.meaning as string).trim().length > 0)
          .map((m) => ({ start: m.start as number, meaning: (m.meaning as string).trim() }))
      : []
    const chunkEnglish = Array.isArray(line.chunkEnglish) ? (line.chunkEnglish as unknown[]).map((piece) => (typeof piece === 'string' ? piece.trim() : '')) : []
    out.push({ id: line.id.trim(), meanings, chunkEnglish })
  }
  return out
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Refines the given logged lines. Returns how many lines were updated.
 * Never rejects: with no key, no network or a bad reply, nothing changes; each
 * failed request is in `recentGeminiCalls()` and `GeminiOptions.onCall` with why.
 */
export async function refineLines(
  utterances: readonly Utterance[],
  log: ConversationLog,
  analyzer: Analyzer,
  gemini: GeminiOptions,
  /** Called with the ids of lines whose request failed (no answer after the retry), so they can be tried again later. */
  onUnanswered?: (ids: readonly string[]) => void,
): Promise<number> {
  const jobs: LineJob[] = []
  for (const utterance of utterances) {
    const chinese = utterance.language === 'zh' ? utterance.text : utterance.translation
    const english = utterance.language === 'zh' ? utterance.translation : utterance.text
    if (chinese.length === 0 || english.length === 0) continue
    const words = analyzer
      .split(chinese)
      .filter((token) => token.kind === 'word')
      .map((token) => ({ start: token.start, text: token.text }))
    jobs.push({ utterance, chinese, english, words, chunks: utterance.chunks ?? [] })
  }
  const batches: LineJob[][] = []
  for (let i = 0; i < jobs.length; i += REFINE_BATCH) batches.push(jobs.slice(i, i + REFINE_BATCH))
  let updated = 0
  const refineBatch = async (batch: readonly LineJob[]) => {
    const result = await requestJson({ task: 'refine', prompt: prompt(batch), schema: SCHEMA, parse }, gemini)
    if (!result.ok) {
      if (result.error.kind !== 'no-key') onUnanswered?.(batch.map((job) => job.utterance.id))
      return
    }
    const replies = result.value
    for (const [i, job] of batch.entries()) {
      const reply = replies.find((candidate) => candidate.id === `L${i + 1}`)
      if (reply === undefined) continue
      const starts = new Set(job.words.map((word) => word.start))
      const meanings: Record<string, string> = {}
      for (const { start, meaning } of reply.meanings) {
        if (!starts.has(start)) continue
        meanings[String(start)] = meaning.length > MAX_MEANING_LENGTH ? meaning.slice(0, MAX_MEANING_LENGTH - 1).trimEnd() + '…' : meaning
      }
      const patch: { meanings?: Record<string, string>; chunks?: LoggedChunk[] } = {}
      if (Object.keys(meanings).length > 0) patch.meanings = meanings
      // Use Gemini's split only when it keeps every English word in order and has one piece per chunk.
      if (job.chunks.length > 1 && reply.chunkEnglish.length === job.chunks.length && normalize(reply.chunkEnglish.join(' ')) === normalize(job.english)) {
        patch.chunks = job.chunks.map((chunk, k) => {
          const english = reply.chunkEnglish[k]!
          return { start: chunk.start, end: chunk.end, english, joined: english.length === 0 && k > 0 }
        })
      }
      if (patch.meanings === undefined && patch.chunks === undefined) continue
      log.update(job.utterance.id, patch)
      updated++
    }
  }
  // A few batches at a time: a long conversation is refined in the time of its slowest batch, not their sum.
  for (let i = 0; i < batches.length; i += REFINE_CONCURRENCY) await Promise.all(batches.slice(i, i + REFINE_CONCURRENCY).map(refineBatch))
  return updated
}
