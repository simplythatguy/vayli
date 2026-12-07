// Streams WAV speech to Gemini Live Translate exactly as the native engine does:
// two sessions (target en, target zh-Hans) open before the first audio, the same
// 16 kHz PCM chunks sent to both in real time. Prints per-clip lag and texts.
//
//   GEMINI_API_KEY=… bun tools/live-probe/probe.ts [--chunk-ms 40] [--gap-ms 2000] clip.wav …
//
// The key is read from the environment only and is never printed or written.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  buildAudioMessage, buildAudioStreamEndMessage, buildSetupMessage, liveEndpointUrl,
  OUTPUT_SAMPLE_RATE, parseServerMessage, type ServerEvent, type TargetLanguage,
} from '../../src/live/protocol'
import { chunkSamples, frameChunks, level } from '../../src/live/pcm'
import { readWav } from './wav'

type Options = { chunkMs: number; gapMs: number; tailMs: number; files: string[]; targets: TargetLanguage[]; dropSilence: boolean }

function parseOptions(argv: string[]): Options {
  const options: Options = { chunkMs: 40, gapMs: 2000, tailMs: 8000, files: [], targets: ['en', 'zh-Hans'], dropSilence: true }
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!
    const next = () => {
      const value = argv[++index]
      if (value === undefined) throw new Error(`${argument} needs a value`)
      return value
    }
    if (argument === '--chunk-ms') options.chunkMs = Number(next())
    else if (argument === '--gap-ms') options.gapMs = Number(next())
    else if (argument === '--tail-ms') options.tailMs = Number(next())
    else if (argument === '--keep-silence') options.dropSilence = false
    else if (argument === '--targets') options.targets = next().split(',') as TargetLanguage[]
    else options.files.push(argument)
  }
  if (options.files.length === 0) throw new Error('Pass at least one WAV file')
  return options
}

type Segment = { name: string; language: 'en' | 'zh'; startSample: number; endSample: number; onsetSample: number; offsetSample: number }
type Received = { at: number; event: ServerEvent; pcm: Int16Array | undefined }
type Session = {
  target: TargetLanguage
  socket: WebSocket
  received: Received[]
  openedAt: number
  setupAt: number
  closed: string | undefined
}

const now = () => performance.now()
const VOICE_LEVEL = 0.25 // about -45 dBFS on the 0…1 scale of level()
const FRAME_MS = 10

function decodeFrame(data: unknown): unknown {
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer)
  return JSON.parse(text)
}

function decodePcm(base64: string): Int16Array {
  const bytes = Buffer.from(base64, 'base64')
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new Int16Array(copy.buffer, 0, Math.floor(copy.length / 2))
}

/** Offsets in samples of the first and last voiced 10 ms frame, or undefined when silent. */
function voicedSpan(pcm: Int16Array, sampleRate: number): [number, number] | undefined {
  const size = chunkSamples(FRAME_MS, sampleRate)
  const { chunks } = frameChunks(pcm, size)
  let first = -1
  let last = -1
  chunks.forEach((frame, index) => {
    if (level(frame) < VOICE_LEVEL) return
    if (first < 0) first = index
    last = index
  })
  return first < 0 ? undefined : [first * size, (last + 1) * size]
}

function openSession(apiKey: string, target: TargetLanguage): Promise<Session> {
  return new Promise((resolve, reject) => {
    const startedAt = now()
    const socket = new WebSocket(liveEndpointUrl(apiKey))
    socket.binaryType = 'arraybuffer'
    const session: Session = { target, socket, received: [], openedAt: 0, setupAt: 0, closed: undefined }
    socket.addEventListener('open', () => {
      session.openedAt = now() - startedAt
      const setup = buildSetupMessage(target, undefined) as { setup: Record<string, unknown> }
      if (process.env.TRANSCRIPTION_HINT !== undefined) {
        setup.setup.inputAudioTranscription = { languageCodes: process.env.TRANSCRIPTION_HINT.split(',') }
      }
      socket.send(JSON.stringify(setup))
    })
    socket.addEventListener('message', (message) => {
      const at = now()
      for (const event of parseServerMessage(decodeFrame(message.data))) {
        const pcm = event.type === 'audio' ? decodePcm(event.base64Pcm) : undefined
        session.received.push({ at, event, pcm })
        if (event.type === 'setupComplete') {
          session.setupAt = at - startedAt
          resolve(session)
        }
      }
    })
    socket.addEventListener('close', (close) => {
      session.closed = `${close.code} ${close.reason}`
      if (session.setupAt === 0) reject(new Error(`Session ${target} closed before setup: ${session.closed}`))
    })
    socket.addEventListener('error', () => {
      if (session.setupAt === 0) reject(new Error(`Session ${target} failed to connect`))
    })
  })
}

function buildStream(options: Options) {
  const gap = new Int16Array(Math.round((16_000 * options.gapMs) / 1000))
  const parts: Int16Array[] = [gap]
  const segments: Segment[] = []
  let cursor = gap.length
  for (const file of options.files) {
    const { samples } = readWav(readFileSync(file))
    const span = voicedSpan(samples, 16_000)
    if (span === undefined) throw new Error(`${file} has no speech above the voice threshold`)
    const name = basename(file, '.wav')
    const language = name.startsWith('zh') ? 'zh' : 'en'
    segments.push({
      name, language, startSample: cursor, endSample: cursor + samples.length,
      onsetSample: cursor + span[0], offsetSample: cursor + span[1],
    })
    parts.push(samples, gap)
    cursor += samples.length + gap.length
  }
  const stream = new Int16Array(cursor)
  let offset = 0
  for (const part of parts) {
    stream.set(part, offset)
    offset += part.length
  }
  const { chunks } = frameChunks(stream, chunkSamples(options.chunkMs, 16_000))
  return { chunks, segments }
}

/**
 * The engine's playback policy, replayed on the received chunks:
 * - a chunk that arrives while audio is queued plays right after it;
 * - when the queue has run dry, playback restarts `cushionMs` after arrival (jitter buffer);
 * - a fully silent chunk is dropped while more than `cushionMs` is already queued, so a
 *   burst never turns into a standing delay and no speech is lost.
 * Counts gaps inside translated speech: a voiced chunk that starts after the previous voiced
 * chunk finished.
 */
function simulatePlayback(received: Received[], cushionMs: number, dropSilence: boolean) {
  const audio = received.filter((item) => item.pcm !== undefined)
  const spans: { arrival: number; playStart: number; playEnd: number }[] = []
  let playhead = -Infinity
  let previousVoiced = false
  let dropped = 0
  let gapCount = 0
  let gapTotal = 0
  for (const item of audio) {
    const span = voicedSpan(item.pcm!, OUTPUT_SAMPLE_RATE)
    const backlog = playhead - item.at
    if (span === undefined && dropSilence && backlog > cushionMs) {
      // Shortens a pause; the next voiced chunk starting later is not a gap inside speech.
      dropped++
      previousVoiced = false
      continue
    }
    const start = backlog >= 0 ? playhead : item.at + cushionMs
    if (span !== undefined && previousVoiced && start > playhead) {
      gapCount++
      gapTotal += start - playhead
    }
    if (span !== undefined) {
      spans.push({
        arrival: item.at + (span[0] / OUTPUT_SAMPLE_RATE) * 1000,
        playStart: start + (span[0] / OUTPUT_SAMPLE_RATE) * 1000,
        playEnd: start + (span[1] / OUTPUT_SAMPLE_RATE) * 1000,
      })
    }
    playhead = start + (item.pcm!.length / OUTPUT_SAMPLE_RATE) * 1000
    previousVoiced = span !== undefined
  }
  return { spans, dropped, gapCount, gapTotal }
}

const CUSHION_LADDER = [0, 20, 40, 60, 80, 100, 150, 200, 300]

/** Smallest cushion on the ladder with no gap inside translated speech. */
function cushionNeeded(received: Received[], dropSilence: boolean): number {
  for (const candidate of CUSHION_LADDER) {
    if (simulatePlayback(received, candidate, dropSilence).gapCount === 0) return candidate
  }
  return CUSHION_LADDER[CUSHION_LADDER.length - 1]!
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY
  if (apiKey === undefined || apiKey.trim() === '') {
    console.error('GEMINI_API_KEY is not set. The probe talks to the real API and has no offline mode.')
    process.exit(2)
  }
  const options = parseOptions(process.argv.slice(2))
  const { chunks, segments } = buildStream(options)
  const connectStart = now()
  const sessions = await Promise.all(options.targets.map((target) => openSession(apiKey, target)))
  console.log(`connect: ${sessions.map((s) => `${s.target} open ${s.openedAt.toFixed(0)} ms, setupComplete ${s.setupAt.toFixed(0)} ms`).join('; ')} (both ready ${(now() - connectStart).toFixed(0)} ms)`)

  const streamStart = now()
  for (let index = 0; index < chunks.length; index++) {
    const due = streamStart + index * options.chunkMs
    const wait = due - now()
    if (wait > 1) await Bun.sleep(wait)
    const chunk = chunks[index]!
    const base64 = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('base64')
    const message = JSON.stringify(buildAudioMessage(base64))
    for (const session of sessions) session.socket.send(message)
  }
  for (const session of sessions) session.socket.send(JSON.stringify(buildAudioStreamEndMessage()))
  await Bun.sleep(options.tailMs)
  for (const session of sessions) session.socket.close()

  const report: string[] = []
  const log = (line: string) => {
    console.log(line)
    report.push(line)
  }
  // Chunk i holds speech captured during [i, i+1) * chunkMs and is sent at its end, so the
  // speaker said sample s at speakerZero + s / 16 ms. Lags below include the chunking delay.
  const speakerZero = streamStart - options.chunkMs
  const speakerTime = (sample: number) => speakerZero + sample / 16
  log(`chunk ${options.chunkMs} ms, ${chunks.length} chunks, gap ${options.gapMs} ms`)
  const buffers = new Map(sessions.map((session) => [session.target, cushionNeeded(session.received, options.dropSilence)]))
  for (const session of sessions) {
    const ladder = [0, 40, 80, 150].map((ms) => { const run = simulatePlayback(session.received, ms, options.dropSilence); return `${ms} ms: ${run.gapCount} gaps (${run.gapTotal.toFixed(0)} ms)` })
    log(`gaps inside translated speech, target ${session.target}: ${ladder.join('; ')}`)
  }
  log(`jitter buffer needed for gap-free playback: ${sessions.map((s) => `${s.target} ${buffers.get(s.target)!.toFixed(0)} ms`).join(', ')}`)
  const summary: string[] = []
  segments.forEach((segment, index) => {
    const onset = speakerTime(segment.onsetSample)
    const offset = speakerTime(segment.offsetSample)
    const next = segments[index + 1]
    const windowEnd = next === undefined ? Infinity : speakerTime(next.onsetSample)
    log(`\n== ${segment.name}: speech ${((offset - onset) / 1000).toFixed(2)} s`)
    for (const session of sessions) {
      const inWindow = session.received.filter((item) => item.at >= onset && item.at < windowEnd)
      const translating = !(segment.language === 'en' ? session.target === 'en' : session.target === 'zh-Hans')
      const bufferMs = buffers.get(session.target)!
      const played = simulatePlayback(session.received, bufferMs, options.dropSilence)
      const voiced = played.spans.filter((span) => span.arrival >= onset && span.arrival < windowEnd)
      const texts = (kind: string) => inWindow
        .flatMap((item) => (item.event.type === 'transcript' && item.event.kind === kind ? [item.event] : []))
      const joined = (kind: string) => texts(kind).map((event) => event.text).join('')
      const languages = (kind: string) => [...new Set(texts(kind).map((event) => event.languageCode ?? '?'))].join(',')
      const firstOf = (kind: string) => {
        const first = inWindow.find((item) => item.event.type === 'transcript' && item.event.kind === kind)
        return first === undefined ? undefined : first.at - onset
      }
      const format = (value: number | undefined) => (value === undefined ? '—' : `${value.toFixed(0)} ms`)
      const audioChunks = inWindow.filter((item) => item.pcm !== undefined).length
      log(`  [target ${session.target}] ${translating ? 'translating' : 'same language (silent; voiced chunks here are the previous clip finishing)'}; ${audioChunks} audio chunks, ${voiced.length} voiced`)
      const firstVoiced = voiced[0]
      const lastVoiced = voiced[voiced.length - 1]
      if (translating && firstVoiced !== undefined && lastVoiced !== undefined) {
        const received = firstVoiced.arrival - onset
        const heard = firstVoiced.playStart - onset
        const tail = lastVoiced.playEnd - offset
        log(`    first voiced translation received ${format(received)} after the speaker started; heard at ${format(heard)} (with ${bufferMs.toFixed(0)} ms buffer)`)
        log(`    translation finished ${format(tail)} after the speaker stopped`)
        summary.push(`${segment.name} -> ${session.target}: start ${received.toFixed(0)} ms, heard ${heard.toFixed(0)} ms, end ${tail.toFixed(0)} ms`)
      }
      log(`    first transcript: input ${format(firstOf('input'))}, interim ${format(firstOf('interimInput'))}, output ${format(firstOf('output'))}`)
      log(`    input  (${languages('input')}): ${joined('input')}`)
      if (texts('interimInput').length > 0) log(`    interim (${texts('interimInput').length}): ${texts('interimInput').at(-1)?.text}`)
      log(`    output (${languages('output')}): ${joined('output')}`)
    }
  })
  for (const session of sessions) {
    const resumptions = session.received.filter((item) => item.event.type === 'resumption')
    const kinds = new Map<string, number>()
    for (const item of session.received) kinds.set(item.event.type, (kinds.get(item.event.type) ?? 0) + 1)
    log(`\nsession ${session.target}: closed ${session.closed ?? 'by probe'}; resumption updates ${resumptions.length}; events ${[...kinds].map(([k, n]) => `${k}x${n}`).join(' ')}`)
  }
  log(`\nsilent chunks dropped while queued: ${sessions.map((s) => `${s.target} ${simulatePlayback(s.received, buffers.get(s.target)!, options.dropSilence).dropped}`).join(', ')}`)
  log(`\nsummary (chunk ${options.chunkMs} ms, ${options.dropSilence ? 'drop queued silence' : 'keep silence'}; start = first voiced translation received after speaker started, end = translation finished playing after speaker stopped):\n  ${summary.join('\n  ')}`)
  const directory = join(import.meta.dir, 'results')
  mkdirSync(directory, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const name = `${stamp}-chunk${options.chunkMs}`
  writeFileSync(join(directory, `${name}.txt`), report.join('\n') + '\n')
  const events = sessions.map((session) => ({
    target: session.target,
    events: session.received.map((item) => ({
      t: Math.round(item.at - streamStart),
      ...(item.event.type === 'audio' ? { type: 'audio', ms: (item.pcm!.length / OUTPUT_SAMPLE_RATE) * 1000, voiced: voicedSpan(item.pcm!, OUTPUT_SAMPLE_RATE) } : item.event),
    })),
  }))
  for (const session of sessions) {
    // Raw audio exactly as it arrived from Gemini, chunks concatenated (no playback timing).
    const pcm = session.received.flatMap((item) => (item.pcm === undefined ? [] : [item.pcm]))
    const total = pcm.reduce((sum, chunk) => sum + chunk.length, 0)
    const samples = new Int16Array(total)
    let at = 0
    for (const chunk of pcm) {
      samples.set(chunk, at)
      at += chunk.length
    }
    writeFileSync(join(directory, `${name}-raw-${session.target}.wav`), wavBytes(samples, OUTPUT_SAMPLE_RATE))
  }
  writeFileSync(join(directory, `${name}.json`), JSON.stringify({ sendStart: 0, chunkMs: options.chunkMs, events }, null, 1))
}

function wavBytes(samples: Int16Array, rate: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples.length * 2, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples.length * 2, 40)
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)])
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
