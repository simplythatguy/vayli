// Streams WAV speech to Gemini Live Translate exactly as the native engine does:
// two sessions (target en, target zh-Hans) open before the first audio, the same
// 16 kHz PCM chunks sent to both in real time. Prints per-clip lag and texts.
//
//   GEMINI_API_KEY=… bun tools/live-probe/probe.ts [--chunk-ms 40] [--gap-ms 2000] clip.wav …
//
// --rotate-at-ms N [--rotation cut|drain|pause] replaces each session's connection N ms into the
// stream, as the engine does on `goAway`: a second connection resumes the session with the latest
// handle. `cut`: once it is set up, the audio goes to it and the old connection is closed (the engine
// before R1-ENGINE). `drain`: the same switch, but the old connection's audio stream is ended and its
// translation is still received until no voiced audio or text came for `DRAIN_QUIET_MS` (or
// `DRAIN_MAX_MS` passed); the new connection's events wait meanwhile so the two never interleave.
// `pause`: like `drain`, but the switch waits for the speaker's next pause (`PAUSE_MS` without
// voice), at most `SWITCH_MAX_WAIT_MS` after the replacement is ready.
// `idle` (shipped, TranslateSession.swift): the replacement is opened only from a resumption handle
// that arrived after the speaker stopped (`IDLE_SPEECH_MS` without voice) and the connection had sent
// no voiced audio or text for `IDLE_OUTPUT_MS`, so the resumed state has nothing in flight; at the
// deadline (`--rotate-deadline-ms` after the request) it is opened from the latest handle instead.
// It switches at the next `PAUSE_MS` pause; the old connection drains on silence, not
// `audioStreamEnd` (measured: after `audioStreamEnd` it dropped words it had heard).
//
// --idle-stream stops sending in long silence, as the engine does (StreamGate.swift): after
// `IDLE_SPEECH_GATE_MS` without voice, once no session has sent voiced audio or text for
// `IDLE_SESSIONS_QUIET_MS`, it sends `audioStreamEnd` and nothing more; at the next voice onset
// (`ONSET_FRAMES` voiced 10 ms frames) it first sends the last `PREROLL_MS` of audio at once, then
// streams in real time again. The report adds messages and bytes sent per minute of silence.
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
import { REPEAT_BATCH_MS, REPEAT_HEARD_LEAD_MS, RotationRepeat } from './rotationRepeat'

type Rotation = 'cut' | 'drain' | 'pause' | 'idle'
type Options = {
  chunkMs: number; gapMs: number; tailMs: number; files: string[]; targets: TargetLanguage[]; dropSilence: boolean
  rotateAtMs: number | undefined; rotation: Rotation; rotateDeadlineMs: number; idleStream: boolean
}

function parseOptions(argv: string[]): Options {
  const options: Options = { chunkMs: 40, gapMs: 2000, tailMs: 8000, files: [], targets: ['en', 'zh-Hans'], dropSilence: true, rotateAtMs: undefined, rotation: 'drain', rotateDeadlineMs: 30_000, idleStream: false }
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
    else if (argument === '--rotate-at-ms') options.rotateAtMs = Number(next())
    else if (argument === '--rotation') options.rotation = next() as Rotation
    else if (argument === '--rotate-deadline-ms') options.rotateDeadlineMs = Number(next())
    else if (argument === '--idle-stream') options.idleStream = true
    else options.files.push(argument)
  }
  if (options.files.length === 0) throw new Error('Pass at least one WAV file')
  return options
}

type Segment = { name: string; language: 'en' | 'zh'; startSample: number; endSample: number; onsetSample: number; offsetSample: number }
/** `arrivedAt`: when a held-back event really arrived (`at` is when it was delivered). */
type Received = { at: number; event: ServerEvent; pcm: Int16Array | undefined; connection: number; arrivedAt?: number }
type Session = {
  target: TargetLanguage
  socket: WebSocket
  received: Received[]
  openedAt: number
  setupAt: number
  closed: string | undefined
  handle: string | undefined
  connection: number
  /** While the old connection drains: the new connection's events, delivered when it ends. */
  heldBack: Received[] | undefined
  /** `idle` mode: a rotation was asked for and no replacement is open yet. */
  due: { requestedAt: number; deadline: number } | undefined
  /** When the active connection last sent voiced audio or text, and its last resumable handle. */
  lastMeaningfulAt: number
  handleAt: number
  /** While draining on silence: the old connection. */
  drainingSocket: WebSocket | undefined
  /** `pause` mode: the replacement is set up and waits for the speaker's next pause. */
  waiting: { socket: WebSocket; requestedAt: number; readyAt: number } | undefined
  rotation: { requestedAt: number; readyAt: number; switchedAt: number; oldClosedAt: number; oldLastEventAt: number; heldBackCount: number } | undefined
  /** The engine's RotationRepeat (rotationRepeat.ts): the old connection's words since the replacement's handle, and what was dropped. */
  repeat: RotationRepeat<Received> | undefined
  /** The active connection's output text with arrival times, and when the replacement's handle arrived. */
  outputs: { at: number; text: string }[]
  inputs: { at: number; text: string }[]
  replacementHandleAt: number
}

/** RotationPlan.owesOutput: voiced audio, output text, or input text not in the session's target language. */
function owesOutput(event: ServerEvent, pcm: Int16Array | undefined, target: TargetLanguage): boolean {
  if (pcm !== undefined) return voicedSpan(pcm, OUTPUT_SAMPLE_RATE) !== undefined
  if (event.type !== 'transcript') return false
  if (event.kind === 'output') return true
  if (event.text.trim() === '') return false
  const han = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(event.text)
  const latin = /[A-Za-z]/.test(event.text)
  const family = han ? 'zh' : latin && /^[\x00-\x7f\u2018-\u201d…]*$/.test(event.text) ? 'en' : undefined
  return family !== (target === 'en' ? 'en' : 'zh')
}

/** RotationRepeat.deliver for one received item of the replacement: the items to keep now, in order. */
function keepFromReplacement(session: Session, item: Received): Received[] {
  if (session.repeat === undefined) return [item]
  if (item.pcm !== undefined) {
    const span = voicedSpan(item.pcm, OUTPUT_SAMPLE_RATE)
    return session.repeat.deliver({ kind: 'audio', voicedMs: span === undefined ? 0 : ((span[1] - span[0]) / OUTPUT_SAMPLE_RATE) * 1000 }, item, item.at)
  }
  const event = item.event
  const kind = event.type === 'transcript' ? (event.kind === 'output' ? 'output' : 'input') : undefined
  return session.repeat.deliver(event.type === 'transcript' && kind !== undefined ? { kind, text: event.text } : { kind: 'other' }, item, item.at)
}

/** The engine's drain rule (TranslateSession.swift): quiet this long, or at most this long in all. */
const DRAIN_QUIET_MS = 1200
const DRAIN_MAX_MS = 6000
/** The engine's pause rule: this long without a voiced 10 ms frame, or at most this long a wait. */
const PAUSE_MS = 150
const SWITCH_MAX_WAIT_MS = 4000
/** `idle`: the speaker silent this long (the voice detector's end of an utterance)… */
const IDLE_SPEECH_MS = 600
/** …and the connection quiet this long, then a handle that arrived after both. */
const IDLE_OUTPUT_MS = 1000
/** --idle-stream (StreamGate.swift): stop after this long without voice… */
const IDLE_SPEECH_GATE_MS = 3000
/** …once every session has been quiet this long (its translation is finished). */
const IDLE_SESSIONS_QUIET_MS = 1500
/** Resume at this many voiced 10 ms frames (the engine's onset), after first sending this much of what came before. */
const ONSET_FRAMES = 3
const PREROLL_MS = 500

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
    const session: Session = { target, socket, received: [], openedAt: 0, setupAt: 0, closed: undefined, handle: undefined, connection: 0, heldBack: undefined, due: undefined, lastMeaningfulAt: 0, handleAt: 0, drainingSocket: undefined, waiting: undefined, rotation: undefined, repeat: undefined, outputs: [], inputs: [], replacementHandleAt: 0 }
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
        if (event.type === 'transcript' && event.kind === 'output' && session.connection === 0) session.outputs.push({ at, text: event.text })
        if (event.type === 'transcript' && event.kind !== 'output' && session.connection === 0) session.inputs.push({ at, text: event.text })
        if (event.type === 'resumption' && event.resumable && event.handle !== undefined && session.connection === 0) {
          session.handle = event.handle
          session.handleAt = at
        }
        session.received.push({ at, event, pcm, connection: 0 })
        // Quiet means no voiced audio and no text: the connection keeps sending silent chunks.
        const meaningful = event.type === 'transcript' || (pcm !== undefined && voicedSpan(pcm, OUTPUT_SAMPLE_RATE) !== undefined)
        if (meaningful && session.connection === 0) session.lastMeaningfulAt = at
        if (session.rotation !== undefined && owesOutput(event, pcm, target)) session.rotation.oldLastEventAt = at
        if (session.repeat !== undefined && event.type === 'transcript') {
          if (event.kind === 'output') session.repeat.oldSaid(event.text)
          else session.repeat.oldHeard(event.text)
        }
        if (event.type === 'setupComplete') {
          session.setupAt = at - startedAt
          resolve(session)
        }
      }
    })
    socket.addEventListener('close', (close) => {
      if (session.connection === 0) session.closed = `${close.code} ${close.reason}`
      if (session.setupAt === 0) reject(new Error(`Session ${target} closed before setup: ${session.closed}`))
    })
    socket.addEventListener('error', () => {
      if (session.setupAt === 0) reject(new Error(`Session ${target} failed to connect`))
    })
  })
}

/** Replaces the session's connection as the engine does on goAway (see the header). */
function rotate(apiKey: string, session: Session, mode: Rotation) {
  const requestedAt = now()
  session.replacementHandleAt = session.handleAt
  const replacement = new WebSocket(liveEndpointUrl(apiKey))
  replacement.binaryType = 'arraybuffer'
  replacement.addEventListener('open', () => replacement.send(JSON.stringify(buildSetupMessage(session.target, session.handle))))
  replacement.addEventListener('message', (message) => {
    const at = now()
    for (const event of parseServerMessage(decodeFrame(message.data))) {
      const pcm = event.type === 'audio' ? decodePcm(event.base64Pcm) : undefined
      if (event.type === 'resumption' && event.resumable && event.handle !== undefined) session.handle = event.handle
      if (event.type === 'setupComplete') {
        if (mode === 'pause' || mode === 'idle') session.waiting = { socket: replacement, requestedAt, readyAt: at }
        else switchOver(session, replacement, mode, requestedAt, at)
        continue
      }
      const item: Received = { at, event, pcm, connection: 1 }
      for (const kept of keepFromReplacement(session, item)) {
        if (session.heldBack !== undefined) session.heldBack.push(kept)
        else session.received.push(kept)
      }
    }
  })
}

/** Audio goes to the replacement from now on; the old connection is closed (`cut`) or drained. */
function switchOver(session: Session, replacement: WebSocket, mode: Rotation, requestedAt: number, readyAt: number) {
  const old = session.socket
  const at = now()
  session.socket = replacement
  session.connection = 1
  session.waiting = undefined
  session.rotation = { requestedAt, readyAt, switchedAt: at, oldClosedAt: at, oldLastEventAt: at, heldBackCount: 0 }
  session.repeat = new RotationRepeat<Received>(at, session.outputs.filter((output) => output.at >= session.replacementHandleAt - REPEAT_BATCH_MS).map((output) => output.text),
    session.inputs.filter((input) => input.at >= session.replacementHandleAt - REPEAT_HEARD_LEAD_MS).map((input) => input.text))
  if (mode === 'cut') {
    old.close(1001)
    return
  }
  if (mode === 'idle') session.drainingSocket = old
  else old.send(JSON.stringify(buildAudioStreamEndMessage()))
  session.heldBack = []
  const rotation = session.rotation
  const check = () => {
    const t = now()
    if (t - rotation.oldLastEventAt >= DRAIN_QUIET_MS || t - rotation.switchedAt >= DRAIN_MAX_MS) {
      session.drainingSocket = undefined
      old.close(1000)
      rotation.oldClosedAt = t
      const held = session.heldBack ?? []
      rotation.heldBackCount = held.length
      session.heldBack = undefined
      for (const item of held) session.received.push({ ...item, at: Math.max(item.at, t), arrivedAt: item.at })
    } else {
      setTimeout(check, 50)
    }
  }
  setTimeout(check, 50)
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
  let rotated = false
  let unvoicedMs = 0
  let voicedRun = 0
  // --idle-stream state and the silence accounting (both modes).
  let streaming = true
  const preroll: string[] = []
  const prerollChunks = Math.round(PREROLL_MS / options.chunkMs)
  let silentMs = 0
  let silentMessages = 0
  let silentBytes = 0
  let pauses = 0
  let resumes = 0
  const silentWindows: [number, number][] = []
  const sendAll = (message: string, silent: boolean) => {
    for (const session of sessions) session.socket.send(message)
    if (silent) { silentMessages += sessions.length; silentBytes += sessions.length * message.length }
  }
  for (let index = 0; index < chunks.length; index++) {
    if (!rotated && options.rotateAtMs !== undefined && now() - streamStart >= options.rotateAtMs) {
      rotated = true
      for (const session of sessions) {
        if (options.rotation === 'idle') session.due = { requestedAt: now(), deadline: now() + options.rotateDeadlineMs }
        else rotate(apiKey, session, options.rotation)
      }
    }
    // The engine's pause signal: 10 ms frames without voice at the end of what was captured.
    let onset = false
    for (const frame of frameChunks(chunks[index]!, chunkSamples(FRAME_MS, 16_000)).chunks) {
      const voiced = level(frame) >= VOICE_LEVEL
      unvoicedMs = voiced ? 0 : unvoicedMs + FRAME_MS
      voicedRun = voiced ? voicedRun + 1 : 0
      if (voicedRun === ONSET_FRAMES) onset = true
    }
    // "Silence" for the accounting: more than 2 s since the last voiced frame.
    const deepSilence = unvoicedMs >= 2000
    if (deepSilence) {
      silentMs += options.chunkMs
      const last = silentWindows.at(-1)
      if (last !== undefined && now() - last[1] < options.chunkMs * 3) last[1] = now()
      else silentWindows.push([now(), now()])
    }
    for (const session of sessions) {
      const due = session.due
      if (due !== undefined) {
        const t = now()
        const quietSince = Math.max(t - unvoicedMs, session.lastMeaningfulAt)
        const idle = unvoicedMs >= IDLE_SPEECH_MS && t - session.lastMeaningfulAt >= IDLE_OUTPUT_MS && session.handleAt > quietSince
        if (idle || t >= due.deadline) {
          session.due = undefined
          rotate(apiKey, session, 'idle')
        }
      }
      // A connection draining on silence hears silence, as when a person stops talking.
      if (session.drainingSocket !== undefined) session.drainingSocket.send(JSON.stringify(buildAudioMessage(Buffer.alloc(chunks[index]!.byteLength).toString('base64'))))
      const waiting = session.waiting
      if (waiting !== undefined && (unvoicedMs >= PAUSE_MS || now() - waiting.readyAt >= SWITCH_MAX_WAIT_MS)) {
        switchOver(session, waiting.socket, options.rotation, waiting.requestedAt, waiting.readyAt)
      }
    }
    const due = streamStart + index * options.chunkMs
    const wait = due - now()
    if (wait > 1) await Bun.sleep(wait)
    const chunk = chunks[index]!
    const base64 = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString('base64')
    const message = JSON.stringify(buildAudioMessage(base64))
    if (options.idleStream) {
      const t = now()
      if (streaming && unvoicedMs >= IDLE_SPEECH_GATE_MS && sessions.every((s) => t - s.lastMeaningfulAt >= IDLE_SESSIONS_QUIET_MS)) {
        streaming = false
        pauses += 1
        sendAll(JSON.stringify(buildAudioStreamEndMessage()), deepSilence)
      } else if (!streaming && onset) {
        streaming = true
        resumes += 1
        for (const earlier of preroll) sendAll(earlier, false)
      }
      preroll.push(message)
      if (preroll.length > prerollChunks) preroll.shift()
      if (!streaming) continue
    }
    sendAll(message, deepSilence)
  }
  for (const session of sessions) session.socket.send(JSON.stringify(buildAudioStreamEndMessage()))
  await Bun.sleep(options.tailMs)
  for (const session of sessions) {
    session.socket.close()
    // A possible repeat still waiting for what follows is delivered.
    for (const kept of session.repeat?.flush(Infinity) ?? []) (session.heldBack ?? session.received).push(kept)
  }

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
  if (silentMs > 0) {
    const minutes = silentMs / 60_000
    // Received in those windows, later than 6 s into each (translations of the speech before are over).
    const received = sessions.map((session) => {
      const inSilence = session.received.filter((item) => silentWindows.some(([a, b]) => item.at >= a + 6000 && item.at <= b))
      const windowMs = silentWindows.reduce((sum, [a, b]) => sum + Math.max(0, b - a - 6000), 0)
      const bytes = inSilence.reduce((sum, item) => sum + (item.pcm?.length ?? 0) * 2, 0)
      return `${session.target} received ${(inSilence.length / (windowMs / 60_000)).toFixed(0)} messages, ${(bytes / 1024 / (windowMs / 60_000)).toFixed(0)} KiB of audio per minute`
    })
    log(`silence (more than 2 s after voice): ${(silentMs / 1000).toFixed(1)} s; sent ${(silentMessages / minutes).toFixed(0)} messages and ${(silentBytes / minutes / 1024).toFixed(0)} KiB per minute of it (both sessions)${options.idleStream ? `; stream ended ${pauses} times, resumed ${resumes} times` : ''}; ${received.join(', ')}`)
  }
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
    const rotation = session.rotation
    if (rotation !== undefined) {
      const fromOld = session.received.filter((item) => item.connection === 0 && item.at >= rotation.switchedAt)
      const oldText = fromOld.flatMap((item) => (item.event.type === 'transcript' && item.event.kind === 'output' ? [item.event.text] : [])).join('')
      const oldVoiced = fromOld.filter((item) => item.pcm !== undefined && voicedSpan(item.pcm, OUTPUT_SAMPLE_RATE) !== undefined).length
      log(`\nrotation ${options.rotation}, target ${session.target}: requested at ${(rotation.requestedAt - streamStart).toFixed(0)} ms, replacement ready after ${(rotation.readyAt - rotation.requestedAt).toFixed(0)} ms, switched ${(rotation.switchedAt - rotation.readyAt).toFixed(0)} ms later (at ${(rotation.switchedAt - streamStart).toFixed(0)} ms); old connection closed ${(rotation.oldClosedAt - rotation.switchedAt).toFixed(0)} ms after the switch, having sent ${oldVoiced} voiced chunks and "${oldText}" after it; ${rotation.heldBackCount} events of the new connection held back; the new connection's repeat of the old one's words dropped: "${session.repeat?.dropped.join('') ?? ''}"`)
    }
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
  const name = `${stamp}-chunk${options.chunkMs}${options.rotateAtMs === undefined ? '' : `-rotate-${options.rotation}`}`
  writeFileSync(join(directory, `${name}.txt`), report.join('\n') + '\n')
  const events = sessions.map((session) => ({
    target: session.target,
    events: session.received.map((item) => ({
      t: Math.round(item.at - streamStart),
      ...(item.connection === 0 ? {} : { connection: item.connection }),
      ...(item.arrivedAt === undefined ? {} : { arrived: Math.round(item.arrivedAt - streamStart) }),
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
