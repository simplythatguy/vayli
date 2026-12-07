// What the service does over a long session with stretches of no audio at all:
// - does a connection survive minutes without audio (after `audioStreamEnd`, or with nothing sent)?
// - does translation resume with the next audio, and how fast?
// - when `goAway` comes, what `timeLeft` it gives.
//   GEMINI_API_KEY=… bun tools/live-probe/idle-probe.ts [--idle-s 300] [--total-s 660] [--no-end] clip.wav
// Sends the clip, then (unless --no-end) `audioStreamEnd`, then nothing for --idle-s, then the clip
// again, then silence chunks until --total-s, logging every non-audio event with its time.
// The key is read from the environment only and is never printed or written.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { buildAudioMessage, buildAudioStreamEndMessage, buildSetupMessage, liveEndpointUrl, parseServerMessage, type TargetLanguage } from '../../src/live/protocol'
import { chunkSamples, frameChunks, level } from '../../src/live/pcm'
import { readWav } from './wav'

const args = process.argv.slice(2)
const value = (name: string, fallback: number) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : fallback }
const idleS = value('--idle-s', 300)
const totalS = value('--total-s', 660)
const sendEnd = !args.includes('--no-end')
const clip = args.at(-1)!
const apiKey = process.env.GEMINI_API_KEY ?? ''
if (apiKey === '') { console.error('GEMINI_API_KEY is not set'); process.exit(2) }

const start = performance.now()
const t = () => Math.round(performance.now() - start)
const log: string[] = []
const say = (line: string) => { console.log(line); log.push(line) }
const { samples } = readWav(readFileSync(clip))
const chunks = frameChunks(samples, chunkSamples(40, 16_000)).chunks
const voicedOutput = (b64: string) => {
  const bytes = Buffer.from(b64, 'base64')
  const pcm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - (bytes.length % 2)))
  return frameChunks(pcm, chunkSamples(10, 24_000)).chunks.some((frame) => level(frame) >= 0.25)
}

type S = { target: TargetLanguage; socket: WebSocket; firstVoicedAfter: Map<number, number>; marks: number[] }
function open(target: TargetLanguage): Promise<S> {
  return new Promise((resolve) => {
    const socket = new WebSocket(liveEndpointUrl(apiKey))
    const s: S = { target, socket, firstVoicedAfter: new Map(), marks: [] }
    socket.addEventListener('open', () => socket.send(JSON.stringify(buildSetupMessage(target, undefined))))
    socket.addEventListener('message', (message) => {
      const text = typeof message.data === 'string' ? message.data : new TextDecoder().decode(message.data as ArrayBuffer)
      for (const event of parseServerMessage(JSON.parse(text))) {
        if (event.type === 'setupComplete') resolve(s)
        else if (event.type === 'audio') {
          if (voicedOutput(event.base64Pcm)) for (const mark of s.marks) if (!s.firstVoicedAfter.has(mark)) s.firstVoicedAfter.set(mark, t() - mark)
        } else if (event.type === 'transcript') say(`${t()} ${target} ${event.kind} ${JSON.stringify(event.text)}`)
        else if (event.type === 'goAway') say(`${t()} ${target} goAway timeLeft=${event.timeLeft}`)
        else if (event.type === 'resumption') { /* about once a second */ }
        else say(`${t()} ${target} ${event.type}`)
      }
    })
    socket.addEventListener('close', (close) => say(`${t()} ${target} CLOSED ${close.code} ${close.reason}`))
  })
}

const sessions = await Promise.all((['en', 'zh-Hans'] as const).map(open))
say(`${t()} both ready`)
const send = (message: string) => { for (const s of sessions) if (s.socket.readyState === WebSocket.OPEN) s.socket.send(message) }
async function play(label: string) {
  const at = t()
  for (const s of sessions) s.marks.push(at)
  say(`${at} play ${label} (${(chunks.length * 0.04).toFixed(1)} s)`)
  const begin = performance.now()
  for (let i = 0; i < chunks.length; i++) {
    const wait = begin + i * 40 - performance.now()
    if (wait > 1) await Bun.sleep(wait)
    const c = chunks[i]!
    send(JSON.stringify(buildAudioMessage(Buffer.from(c.buffer, c.byteOffset, c.byteLength).toString('base64'))))
  }
}
async function silence(seconds: number) {
  const zero = Buffer.alloc(1280).toString('base64')
  const begin = performance.now()
  for (let i = 0; i < seconds * 25; i++) {
    const wait = begin + i * 40 - performance.now()
    if (wait > 1) await Bun.sleep(wait)
    send(JSON.stringify(buildAudioMessage(zero)))
  }
}
await play('first')
await silence(4)
if (sendEnd) { send(JSON.stringify(buildAudioStreamEndMessage())); say(`${t()} sent audioStreamEnd`) }
say(`${t()} idle ${idleS} s, nothing sent`)
await Bun.sleep(idleS * 1000)
await play('after idle')
await silence(Math.max(0, totalS - t() / 1000))
for (const s of sessions) say(`${s.target}: first voiced translation after each play: ${[...s.firstVoicedAfter].map(([m, d]) => `${m} ms → +${d} ms`).join(', ')}`)
for (const s of sessions) s.socket.close()
mkdirSync(join(import.meta.dir, 'results'), { recursive: true })
const file = join(import.meta.dir, 'results', `idle-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`)
writeFileSync(file, log.join('\n') + '\n')
console.log(`saved ${file}`)
process.exit(0)
