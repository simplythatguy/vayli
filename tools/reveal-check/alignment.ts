// The alignment measure behind `align.ts` (calm transcript 10.4): the hand-checked turns, the timing model and its
// variations, streaming a turn through the learning core's live line on a fake clock, and judging each chunk's
// translation. Shared with the core's tests (src/core/__tests__/chunks.test.ts).
import { createLearningCore, createMemoryStorage, displayWords, loadDictionary, type Chunk, type LearningCore } from '../../src/core/index'
import { PARA_CHUNKS, PARA_EN } from '../../src/core/__tests__/fixtures/paragraph'
import { PUNCTUATED, UNPUNCTUATED } from '../../src/core/__tests__/fixtures/chunk-paragraphs'
import { BILLS, CLEANING, DINNER, EVENING, type ConversationTurn } from '../../src/core/__tests__/fixtures/household-conversations'
import { CONVERSATION_PIECES } from './conversation-pieces'

/** A turn: pieces of what was said with their translation ('' when the translator folded it into the piece before). */
export interface AlignCase {
  readonly name: string
  readonly said: 'zh' | 'en'
  readonly pieces: readonly (readonly [said: string, translation: string])[]
  /** The pieces are hand-checked pairs: a chunk's right translation is known. */
  readonly known: boolean
}

const flip = (pieces: readonly (readonly [string, string])[]) => pieces.map(([zh, en]) => [en, zh] as const)
const turnCase = (set: string, turn: ConversationTurn, k: number): AlignCase => ({
  name: `${set} ${k + 1}`,
  said: turn.speaker === 'roommate' ? 'zh' : 'en',
  pieces: CONVERSATION_PIECES[`${set} ${k + 1}`] ?? [[turn.text, turn.translation]],
  known: true,
})

export const SETS: Readonly<Record<string, readonly AlignCase[]>> = {
  paragraph: [{ name: "Lin's paragraph (12)", said: 'zh', pieces: PARA_CHUNKS.map((zh, k) => [zh, PARA_EN[k]!] as const), known: true }],
  punctuated: PUNCTUATED.map((c) => ({ name: c.name, said: 'zh', pieces: c.pieces, known: true })),
  unpunctuated: UNPUNCTUATED.map((c) => ({ name: c.name, said: 'zh', pieces: c.pieces, known: true })),
  owner: PUNCTUATED.map((c) => ({ name: `${c.name} (owner)`, said: 'en', pieces: flip(c.pieces), known: true })),
  conversations: [...[DINNER, CLEANING, BILLS, EVENING].entries()].flatMap(([s, turns]) => turns.map((turn, k) => turnCase(`conversation ${s + 1}`, turn, k))),
}

// ---- Timing ----

/** Seeded random numbers (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Timing {
  readonly label: string
  /** Speech pace factor (1: 4.8 Han characters or 2.6 English words a second). */
  readonly pace: number
  /** Seconds from speech to its text on screen, and to its translation's text. */
  readonly saidLag: number
  readonly translationLag: number
  /** Delivery batches: seconds between deliveries of each stream (each tick jittered ±30%). */
  readonly saidBatch: number
  readonly translationBatch: number
  /** Standard deviation of each translation unit's own time, seconds (kept in order). */
  readonly jitter: number
  readonly seed: number
}

/** The design's model (12.1): what `streamParagraph` in the Live fixtures plays, ticking every 100 ms. */
export const DESIGN: Timing = { label: 'design', pace: 1, saidLag: 0.9, translationLag: 2.0, saidBatch: 0.1, translationBatch: 0.1, jitter: 0, seed: 0 }

export function variations(count: number, seed: number): Timing[] {
  const rnd = random(seed)
  const between = (a: number, b: number) => a + (b - a) * rnd()
  return Array.from({ length: count }, (_, i) => ({
    label: `v${i + 1}`,
    pace: between(0.8, 1.25),
    saidLag: between(0.6, 1.4),
    translationLag: between(1.2, 2.8),
    saidBatch: [0.1, 0.3, 0.6, 1.0][i % 4]!,
    translationBatch: [0.1, 0.5, 1.0, 0.3][Math.floor(i / 4) % 4]!,
    jitter: between(0, 0.35),
    seed: Math.floor(rnd() * 1e9),
  }))
}

interface Unit {
  readonly text: string
  readonly at: number
}

const isMark = (ch: string) => /[，。？！；：、,.?!;:…—]/.test(ch)
const splitEnglish = (text: string) => text.split(/(?<=\s)/).filter((w) => w.length > 0)

/**
 * Each unit of what was said (a Han character or an English word, with its marks) and of the translation (an English
 * word or a Chinese character), with the time it is on screen. The translation of a piece is spread over that piece's
 * speech, behind it by the translation lag.
 */
export function timeline(testCase: AlignCase, timing: Timing): { said: Unit[]; translation: Unit[]; end: number } {
  const rnd = random(timing.seed + 7)
  const said: Unit[] = []
  const translation: Unit[] = []
  let t = 0
  let lastTr = 0
  testCase.pieces.forEach(([source, target], k) => {
    const s0 = t
    const units = testCase.said === 'zh' ? [...source] : splitEnglish(source)
    for (const unit of units) {
      if (testCase.said === 'zh' && isMark(unit)) {
        t += unit === '，' || unit === '、' ? 0.15 : 0.35
        said.push({ text: unit, at: t - (unit === '，' || unit === '、' ? 0.15 : 0.35) + timing.saidLag })
        continue
      }
      t += (testCase.said === 'zh' ? 1 / 4.8 : 1 / 2.6) / timing.pace
      said.push({ text: unit, at: t + timing.saidLag })
      if (testCase.said === 'en' && /[.?!]\s*$/.test(unit)) t += 0.3
      else if (testCase.said === 'en' && /,\s*$/.test(unit)) t += 0.12
    }
    const s1 = t
    // English pieces are said with a space between them.
    if (testCase.said === 'en' && k < testCase.pieces.length - 1 && said.length > 0) said[said.length - 1] = { ...said[said.length - 1]!, text: `${said[said.length - 1]!.text.trimEnd()} ` }
    const out = testCase.said === 'zh' ? splitEnglish(target) : [...target]
    // Pieces' translations are joined with a space (English) or nothing (Chinese).
    if (testCase.said === 'zh' && out.length > 0 && translation.length > 0) translation[translation.length - 1] = { ...translation[translation.length - 1]!, text: `${translation[translation.length - 1]!.text.trimEnd()} ` }
    out.forEach((unit, i) => {
      const base = s0 + timing.translationLag + ((s1 - s0) * (i + 1)) / out.length
      const noisy = base + timing.jitter * gauss(rnd)
      lastTr = Math.max(lastTr, noisy)
      translation.push({ text: unit, at: lastTr })
    })
  })
  const end = Math.max(said.at(-1)?.at ?? 0, translation.at(-1)?.at ?? 0)
  return { said, translation, end }
}

function gauss(rnd: () => number): number {
  const u = Math.max(1e-9, rnd())
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd())
}

/** Delivery ticks of one stream: every `batch` seconds, jittered ±30%. */
function ticks(batch: number, end: number, rnd: () => number): number[] {
  const out: number[] = []
  for (let t = batch * rnd(); t <= end + batch; t += batch * (0.7 + 0.6 * rnd())) out.push(t)
  return out
}

// ---- Streaming through the core ----

export interface Streamed {
  readonly chunks: readonly Chunk[]
  /** The whole translation as the line kept it. */
  readonly translation: string
  readonly moves: string[]
  /** For each translation character (spaces left out): ms from its delivery to the core marking it settled. */
  readonly waits: number[]
}

export function makeCore(): LearningCore {
  return createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} }, srs: { enableFuzz: false }, now: () => Date.UTC(2026, 11, 7, 9) })
}

export const translationLine = (chunk: Chunk) => (chunk.lead.said ? chunk.secondary : chunk.lead)
export const lineText = (chunk: Chunk) => `${translationLine(chunk).text}${translationLine(chunk).partial}`.trim()

/** Called after each delivery with its time (s), the line's chunks and the translation delivered so far (`settle-why.ts`). */
export type StreamObserver = (t: number, chunks: readonly Chunk[], delivered: string, final: boolean) => void

export function stream(core: LearningCore, testCase: AlignCase, timing: Timing, id: string, base = 0, observe?: StreamObserver): Streamed {
  const { said, translation, end } = timeline(testCase, timing)
  const line = core.createLiveLine(id, testCase.said === 'en' ? { said: 'en' } : undefined)
  const rnd = random(timing.seed + 13)
  const events = [...ticks(timing.saidBatch, end, rnd).map((t) => ({ t, kind: 'said' as const })), ...ticks(timing.translationBatch, end, rnd).map((t) => ({ t, kind: 'translation' as const }))].sort((a, b) => a.t - b.t)
  const joinSaid = (upTo: number) => said.filter((u) => u.at <= upTo).map((u) => u.text).join('')
  const joinTr = (upTo: number) => translation.filter((u) => u.at <= upTo).map((u) => u.text).join('')
  const updateSaid = (text: string, options: { at: number; final?: boolean }) => (testCase.said === 'zh' ? line.update(text, options) : line.updateEnglish(text, options))
  const updateTr = (text: string, options: { at: number; final?: boolean }) => (testCase.said === 'zh' ? line.updateEnglish(text, options) : line.update(text, options))
  // What each chunk has shown: its settled words (never to change or move).
  const shown = new Map<number, string>()
  const joinedWhenDrawn = new Map<number, boolean>()
  const moves: string[] = []
  const check = () => {
    for (const chunk of line.getSnapshot().chunks) {
      const tr = translationLine(chunk)
      const settled = displayWords(tr).filter((w) => w.settled).map((w) => w.text).join(' ')
      const was = shown.get(chunk.index) ?? ''
      // Each shown word stays whole: "下" shown, then "下个", is a moved word (a word that grew), not text added after it.
      const kept = (now: string) => was === '' || `${now} `.startsWith(`${was} `)
      if (!kept(settled) && !(tr.done && kept(lineText(chunk).replace(/\s+/g, ' ')))) moves.push(`chunk ${chunk.index + 1}: "${was}" → "${settled}"`)
      if (settled.length >= was.length) shown.set(chunk.index, settled)
      // Live draws a chunk's said line once both its lines are done (src/app/liveFeed.ts), and places a chunk with no
      // translation of its own as the continuation of the one above: that must be known by then and never change.
      const drawn = chunk.closed && chunk.lead.done && chunk.secondary.done
      const joinedThen = joinedWhenDrawn.get(chunk.index)
      if (joinedThen === undefined && drawn) joinedWhenDrawn.set(chunk.index, chunk.joined)
      else if (joinedThen !== undefined && joinedThen !== chunk.joined) moves.push(`chunk ${chunk.index + 1}: joined ${joinedThen} → ${chunk.joined} after its said line showed`)
    }
  }
  // Delivery and settling, per translation character.
  const deliveredAt: number[] = []
  const settledAt: number[] = []
  const settledChars = () => {
    let n = 0
    for (const chunk of line.getSnapshot().chunks) {
      const tr = translationLine(chunk)
      const words = displayWords(tr)
      if (tr.done) {
        n += lineText(chunk).replace(/\s/g, '').length
        continue
      }
      for (const w of words) {
        if (!w.settled) return n
        n += w.text.replace(/\s/g, '').length
      }
      return n
    }
    return n
  }
  const note = (t: number) => {
    const delivered = lastTr.replace(/\s/g, '').length
    while (deliveredAt.length < delivered) deliveredAt.push(t)
    const settled = Math.min(settledChars(), deliveredAt.length)
    while (settledAt.length < settled) settledAt.push(t)
  }
  let lastSaid = ''
  let lastTr = ''
  for (const event of events) {
    const at = base + Math.round(event.t * 1000)
    if (event.kind === 'said') {
      const text = joinSaid(event.t)
      if (text !== lastSaid) updateSaid((lastSaid = text), { at })
    } else {
      const text = joinTr(event.t)
      if (text !== lastTr) updateTr((lastTr = text), { at })
    }
    check()
    note(event.t * 1000)
    observe?.(event.t, line.getSnapshot().chunks, lastTr, false)
  }
  const final = base + Math.round((end + 0.4) * 1000)
  updateSaid(said.map((u) => u.text).join(''), { at: final, final: true })
  check()
  updateTr((lastTr = translation.map((u) => u.text).join('')), { at: final + 300, final: true })
  check()
  note((end + 0.7) * 1000)
  observe?.(end + 0.7, line.getSnapshot().chunks, lastTr, true)
  const waits = settledAt.map((t, i) => t - deliveredAt[i]!)
  return { chunks: line.getSnapshot().chunks, translation: translation.map((u) => u.text).join(''), moves, waits }
}

// ---- Judging ----

const EN_OPENER = /^(because|since|so|therefore|but|however|though|although|then|if|unless|when|once|until|while|or|and (then|so|i|i'm|i'll|i've|we|he|she|they|you|it)\b|(and|so|but) (i|we|he|she|they)\b|i|i'm|i'll|i've|i'd|we|we're|we'll|we've|he|he's|he'll|she|she's|she'll|they|they're|they'll|let's)\b/i
const ZH_OPENER = /^(因为|由于|所以|因此|但是|可是|不过|但|然后|接着|如果|要是|虽然|而且|并且|或者|还是|等到|我|你|他|她|我们|你们|他们|她们|咱们)/
const EN_DANGLING = /\b(and|or|but|so|to|the|a|an|of|for|with|in|on|at|my|your|his|her|their|our|that|which|who|is|are|was|were|will|would|can|could|should|i|you|he|she|we|they|it's|let)$/i
const ZH_DANGLING = /(和|跟|或者|还是|的|把|被|给|在|从|对|如果|因为|所以|但是|可是|就|也|都|还|要|会|能|想)$/

export interface ChunkVerdict {
  readonly index: number
  readonly said: string
  readonly translation: string
  readonly joined: boolean
  readonly start: boolean
  readonly end: boolean
  readonly dangling: boolean
  /** Known pairs only: this chunk's own translation is exactly that of the pieces said in it. */
  readonly right: boolean | undefined
}

export interface Verdict {
  readonly chunks: readonly ChunkVerdict[]
  /** Groups (a chunk with the joined ones after it) whose translation is exactly that of their pieces. */
  readonly groups: number
  readonly groupsRight: number | undefined
}

const norm = (text: string) => text.replace(/\s+/g, ' ').trim()

export function judge(testCase: AlignCase, result: Streamed): Verdict {
  const target = testCase.said === 'zh' ? 'en' : 'zh'
  const full = norm(result.translation)
  const opener = target === 'en' ? EN_OPENER : ZH_OPENER
  const dangling = target === 'en' ? EN_DANGLING : ZH_DANGLING
  // Each chunk's translation span in the whole translation (the line keeps the same text in order).
  let at = 0
  const spans = result.chunks.map((chunk) => {
    const text = norm(lineText(chunk))
    if (text.length === 0) return { start: at, end: at, text }
    const start = full.indexOf(text, at)
    const s = start < 0 ? at : start
    at = s + text.length
    return { start: s, end: at, text }
  })
  // Known pairs (the semantics of chunk-judge.ts): a group (a chunk and the joined ones after it) is right when the
  // translation of every piece said wholly inside it is inside its translation, and no piece said wholly outside it
  // has a word in it. A piece the chunker split across chunks binds neither.
  const sep = testCase.said === 'en' ? ' ' : ''
  const fullSaid = norm(testCase.pieces.map(([x]) => x).join(sep))
  const units = (text: string) => (target === 'en' ? text.split(' ').filter((w) => w.length > 0) : [...text.replace(/\s+/g, '')])
  const pieceSpans: { start: number; end: number; first: number; last: number }[] = []
  {
    let p = 0
    let w = 0
    for (const [x, y] of testCase.pieces) {
      const n = units(norm(y)).length
      pieceSpans.push({ start: p, end: p + norm(x).length, first: w, last: w + n })
      p += norm(x).length + sep.length
      w += n
    }
  }
  const snapText = (chunk: Chunk) => (chunk.lead.said ? chunk.lead : chunk.secondary)
  let cursor = 0
  const saidSpans: { start: number; end: number }[] = []
  const saidOf: string[] = []
  for (const chunk of result.chunks) {
    const s = norm(`${snapText(chunk).text}${snapText(chunk).partial}`)
    saidOf.push(s)
    const found = fullSaid.indexOf(s, cursor)
    const at = found < 0 ? cursor : found
    saidSpans.push({ start: at, end: at + s.length })
    cursor = at + s.length
  }
  const verdicts: ChunkVerdict[] = result.chunks.map((chunk, k) => {
    const span = spans[k]!
    const joined = span.text.length === 0
    const before = full.slice(0, span.start).trimEnd()
    const after = full.slice(span.end).trimStart()
    const start = joined || span.start === 0 || isMark(before.charAt(before.length - 1)) || /["'”’)]$/.test(before) || opener.test(span.text)
    const endsMark = isMark(span.text.charAt(span.text.length - 1)) || /[.?!,]["'”’)]$/.test(span.text)
    const isDangling = !joined && !endsMark && dangling.test(span.text)
    const end = joined || span.end >= full.length || endsMark || (!isDangling && opener.test(after))
    return { index: k, said: saidOf[k]!, translation: span.text, joined, start, end, dangling: isDangling, right: undefined }
  })
  let groups = 0
  let groupsRight = 0
  let unit = 0
  const rightOf: boolean[] = []
  for (let k = 0; k < verdicts.length; ) {
    let j = k + 1
    while (j < verdicts.length && verdicts[j]!.joined) j++
    groups++
    const text = verdicts.slice(k, j).map((v) => v.translation).filter((x) => x.length > 0).join(target === 'en' ? ' ' : '')
    const span = { first: unit, last: unit + units(norm(text)).length }
    unit = span.last
    const said = { start: saidSpans[k]!.start, end: saidSpans[j - 1]!.end }
    let ok = true
    for (const piece of pieceSpans) {
      if (piece.last === piece.first) continue
      const inside = piece.start >= said.start && piece.end <= said.end
      const outside = piece.end <= said.start || piece.start >= said.end
      if (inside && !(piece.first >= span.first && piece.last <= span.last)) ok = false
      if (outside && piece.first < span.last && piece.last > span.first) ok = false
    }
    if (ok) groupsRight++
    for (let i = k; i < j; i++) rightOf[i] = ok && !verdicts[i]!.joined
    k = j
  }
  return { chunks: verdicts.map((v, k) => ({ ...v, right: testCase.known ? rightOf[k] === true || (v.joined && rightOf[k] !== undefined && groupRight(rightOf, verdicts, k)) : undefined })), groups, groupsRight: testCase.known ? groupsRight : undefined }
}

/** A joined chunk is right when its group is. */
function groupRight(rightOf: readonly boolean[], verdicts: readonly ChunkVerdict[], k: number): boolean {
  let i = k
  while (i > 0 && verdicts[i]!.joined) i--
  return rightOf[i] === true
}

