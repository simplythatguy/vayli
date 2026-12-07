/**
 * Proves Gemini text-to-speech for Ting's "play it out loud" button.
 *
 *   GEMINI_API_KEY=... bun tools/speech-probe/probe.ts <out-dir> [model] [voice...]
 *
 * For each voice it generates 冰箱 and one full sentence, saves the WAVs, and
 * prints the format, size, time to first byte and total time. It then asks a
 * Gemini text model to transcribe each clip with tone-marked pinyin, so the
 * pronunciation is checked by a listener other than the voice itself. It also
 * generates the sentence with a "slowly" style to compare against
 * time-stretching the normal clip. The key is read from the environment and
 * never printed.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const key = process.env.GEMINI_API_KEY?.trim()
if (!key) throw new Error('Set GEMINI_API_KEY')
const outDir = process.argv[2] ?? 'speech-probe-out'
const model = process.argv[3] ?? 'gemini-3.8-flash-tts'
const voices = process.argv.slice(4).length > 0 ? process.argv.slice(4) : ['zh-cn-techagent-1', 'zh-cn-concierge-1', 'Kore']
mkdirSync(outDir, { recursive: true })

const TEXTS = [
  { id: 'bingxiang', text: '冰箱', pinyin: 'bīngxiāng' },
  { id: 'sentence', text: '冰箱里还有饺子，你饿了就自己煮一点吧。', pinyin: 'bīngxiāng lǐ hái yǒu jiǎozi, nǐ è le jiù zìjǐ zhǔ yìdiǎn ba.' },
]

interface Clip {
  bytes: Uint8Array
  ttfbMs: number
  totalMs: number
  mime: string
}

async function synthesize(text: string, voice: string, style?: string): Promise<Clip> {
  const body = {
    model,
    input: [
      {
        type: 'user_input',
        content: [{ type: 'text', text, ...(style ? { annotations: [{ type: 'speech_metadata', style }] } : {}) }],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  }
  const start = performance.now()
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key! },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  })
  const reader = response.body!.getReader()
  const chunks: Uint8Array[] = []
  let ttfbMs = -1
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (ttfbMs < 0) ttfbMs = performance.now() - start
    chunks.push(value)
  }
  const totalMs = performance.now() - start
  const json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
    steps?: { type?: string; content?: { type?: string; data?: string; mime_type?: string }[] }[]
    error?: { message?: string }
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${json.error?.message ?? ''}`)
  const audio = (json.steps ?? [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? [])
    .filter((part) => part.type === 'audio')
    .at(-1)
  if (!audio?.data) throw new Error(`No audio in reply: ${JSON.stringify(json).slice(0, 300)}`)
  return { bytes: Buffer.from(audio.data, 'base64'), ttfbMs, totalMs, mime: audio.mime_type ?? '?' }
}

function wavInfo(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = String.fromCharCode(...bytes.subarray(0, 4))
  if (tag !== 'RIFF') return `not RIFF (${tag})`
  const rate = view.getUint32(24, true)
  const channels = view.getUint16(22, true)
  const bits = view.getUint16(34, true)
  const dataBytes = bytes.length - 44
  return `WAV ${rate} Hz ${channels} ch ${bits}-bit, ${(dataBytes / (rate * channels * (bits / 8))).toFixed(2)} s`
}

function durationSeconds(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return (bytes.length - 44) / (view.getUint32(24, true) * view.getUint16(22, true) * (view.getUint16(34, true) / 8))
}

async function transcribe(bytes: Uint8Array): Promise<string> {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
    method: 'POST',
    signal: AbortSignal.timeout(45_000),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key! },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'audio/wav', data: Buffer.from(bytes).toString('base64') } },
            {
              text: 'Transcribe this Mandarin audio exactly in simplified Chinese, then give the tone-marked pinyin of what you heard (the tones actually spoken), then rate how natural and clear the speech sounds for a learner from 1 to 10 and name any mispronounced syllable. One line each.',
            },
          ],
        },
      ],
    }),
  })
  const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  return json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim().replace(/\n+/g, ' / ') ?? `HTTP ${response.status}`
}

console.log(`model ${model}`)
for (const voice of voices) {
  for (const { id, text, pinyin } of TEXTS) {
    try {
      const clip = await synthesize(text, voice)
      const file = join(outDir, `${model}-${voice}-${id}.wav`)
      writeFileSync(file, clip.bytes)
      console.log(
        `${voice} ${id}: ${clip.mime}, ${wavInfo(clip.bytes)}, ${(clip.bytes.length / 1024).toFixed(1)} KB, first byte ${clip.ttfbMs.toFixed(0)} ms, total ${clip.totalMs.toFixed(0)} ms`,
      )
      console.log(`  expected ${pinyin}`)
      console.log(`  heard: ${await transcribe(clip.bytes).catch((error) => `check failed: ${(error as Error).message}`)}`)
    } catch (error) {
      console.log(`${voice} ${id}: FAILED ${(error as Error).message}`)
    }
  }
}

/** Streaming request: time until the first audio bytes arrive (raw 24 kHz PCM chunks over SSE). */
async function streamFirstAudio(text: string, voice: string): Promise<{ firstAudioMs: number; totalMs: number }> {
  const start = performance.now()
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key! },
    body: JSON.stringify({
      model,
      input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
      stream: true,
    }),
    signal: AbortSignal.timeout(45_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`)
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let firstAudioMs = -1
  let seen = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    seen += decoder.decode(value, { stream: true })
    if (firstAudioMs < 0 && /"data"\s*:\s*"[A-Za-z0-9+/]{16}/.test(seen)) firstAudioMs = performance.now() - start
  }
  return { firstAudioMs, totalMs: performance.now() - start }
}

for (const { id, text } of TEXTS) {
  try {
    const timing = await streamFirstAudio(text, voices[0]!)
    console.log(`stream ${voices[0]} ${id}: first audio ${timing.firstAudioMs.toFixed(0)} ms, done ${timing.totalMs.toFixed(0)} ms`)
  } catch (error) {
    console.log(`stream ${id}: FAILED ${(error as Error).message}`)
  }
}

// Slow: ask the voice to speak slowly, and compare the length with the normal clip.
const slowVoice = voices[0]!
const sentence = TEXTS[1]!
try {
  const normal = await synthesize(sentence.text, slowVoice)
  const slow = await synthesize(sentence.text, slowVoice, 'speaking slowly and clearly for a language learner')
  writeFileSync(join(outDir, `${model}-${slowVoice}-sentence-normal-2.wav`), normal.bytes)
  writeFileSync(join(outDir, `${model}-${slowVoice}-sentence-slow-style.wav`), slow.bytes)
  console.log(
    `slow style on ${slowVoice}: normal ${durationSeconds(normal.bytes).toFixed(2)} s, "slowly" ${durationSeconds(slow.bytes).toFixed(2)} s (ratio ${(durationSeconds(normal.bytes) / durationSeconds(slow.bytes)).toFixed(2)}×), first byte ${slow.ttfbMs.toFixed(0)} ms`,
  )
  console.log(`  heard (slow style): ${await transcribe(slow.bytes).catch((error) => `check failed: ${(error as Error).message}`)}`)
} catch (error) {
  console.log(`slow style: FAILED ${(error as Error).message}`)
}
