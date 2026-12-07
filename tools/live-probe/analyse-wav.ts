// Scans a 16-bit WAV for the signatures of choppy speech, per channel:
// - holes: runs of digital silence (|x| <= 2) longer than 10 ms with speech on both sides
//   (within 60 ms before and after) — what an underrun or an inserted silence sounds like;
// - abrupt cuts: a hole that starts or ends with the waveform far from zero (an audible click);
// - clicks: a sample-to-sample jump far above the local slope (16×, and over 25 % of full
//   scale); calibrated so the clean macOS TTS clips in clips/ score close to zero;
// - repeats: a non-silent 10 ms block identical to the one before it (a duplicated buffer).
//   bun tools/live-probe/analyse-wav.ts file.wav [file.wav …]
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

type Wav = { rate: number; channels: Int16Array[] }

function readChannels(path: string): Wav {
  const bytes = readFileSync(path)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => bytes.toString('ascii', at, at + 4)
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(`${path}: not a WAV file`)
  let offset = 12
  let count = 1
  let rate = 0
  while (offset + 8 <= bytes.length) {
    const id = tag(offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === 'fmt ') {
      count = view.getUint16(body + 2, true)
      rate = view.getUint32(body + 4, true)
      if (view.getUint16(body + 14, true) !== 16) throw new Error('16-bit PCM only')
    } else if (id === 'data') {
      const frames = Math.floor(Math.min(size, bytes.length - body) / 2 / count)
      const channels = Array.from({ length: count }, () => new Int16Array(frames))
      for (let frame = 0; frame < frames; frame++) {
        for (let channel = 0; channel < count; channel++) {
          channels[channel]![frame] = view.getInt16(body + (frame * count + channel) * 2, true)
        }
      }
      return { rate, channels }
    }
    offset = body + size + (size % 2)
  }
  throw new Error(`${path}: no data chunk`)
}

function rmsLevel(samples: Int16Array, from: number, to: number): number {
  const start = Math.max(0, from)
  const end = Math.min(samples.length, to)
  if (end <= start) return 0
  let sum = 0
  for (let index = start; index < end; index++) sum += samples[index]! * samples[index]!
  const rms = Math.sqrt(sum / (end - start)) / 32768
  return rms <= 0 ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60))
}

export type Findings = {
  seconds: number
  speechSeconds: number
  holes: { at: number; ms: number; abrupt: boolean }[]
  clicks: number[]
  repeats: number[]
}

export function analyse(samples: Int16Array, rate: number): Findings {
  const ms = (count: number) => (count / rate) * 1000
  const tenMs = Math.round(rate / 100)
  const context = Math.round(rate * 0.06)
  const isSpeech = (from: number, to: number) => rmsLevel(samples, from, to) >= 0.25
  let speechFrames = 0
  for (let start = 0; start + tenMs <= samples.length; start += tenMs) if (isSpeech(start, start + tenMs)) speechFrames++

  const holes: Findings['holes'] = []
  let run = 0
  for (let index = 0; index <= samples.length; index++) {
    const silent = index < samples.length && Math.abs(samples[index]!) <= 2
    if (silent) {
      run++
      continue
    }
    if (run > tenMs && isSpeech(index - run - context, index - run) && isSpeech(index, index + context)) {
      const before = Math.abs(samples[index - run - 1] ?? 0)
      const after = Math.abs(samples[index] ?? 0)
      holes.push({ at: (index - run) / rate, ms: ms(run), abrupt: before > 1500 || after > 1500 })
    }
    run = 0
  }

  const clicks: number[] = []
  const half = Math.max(2, Math.round(rate * 0.0025))
  let lastClick = -Infinity
  for (let index = half + 1; index < samples.length - half; index++) {
    const jump = Math.abs(samples[index]! - samples[index - 1]!)
    if (jump < 8192) continue
    let slope = 0
    for (let k = index - half; k < index + half; k++) if (k !== index) slope += Math.abs(samples[k]! - samples[k - 1]!)
    slope /= 2 * half - 1
    if (jump > 16 * slope && index - lastClick > tenMs) {
      clicks.push(index / rate)
      lastClick = index
    }
  }

  const repeats: number[] = []
  for (let start = tenMs; start + tenMs <= samples.length; start += tenMs) {
    if (!isSpeech(start, start + tenMs)) continue
    let same = true
    for (let k = 0; k < tenMs && same; k++) same = samples[start + k] === samples[start - tenMs + k]
    if (same) repeats.push(start / rate)
  }
  return { seconds: samples.length / rate, speechSeconds: (speechFrames * tenMs) / rate, holes, clicks, repeats }
}

if (import.meta.main) {
  for (const path of process.argv.slice(2)) {
    const { rate, channels } = readChannels(path)
    channels.forEach((samples, channel) => {
      const found = analyse(samples, rate)
      if (found.speechSeconds < 1) return
      const perMinute = (count: number) => ((count / found.speechSeconds) * 60).toFixed(1)
      const holeMs = found.holes.reduce((sum, hole) => sum + hole.ms, 0)
      console.log(`${basename(path)} ch${channel} (${rate} Hz): ${found.seconds.toFixed(1)} s, speech ${found.speechSeconds.toFixed(1)} s`)
      console.log(`  holes in speech: ${found.holes.length} (${perMinute(found.holes.length)}/speech-min, ${holeMs.toFixed(0)} ms total)  ${found.holes.slice(0, 12).map((h) => `${h.at.toFixed(2)}s:${h.ms.toFixed(0)}ms`).join(' ')}`)
      console.log(`  abrupt cuts (hole edge far from zero): ${found.holes.filter((hole) => hole.abrupt).length}`)
      console.log(`  clicks: ${found.clicks.length} (${perMinute(found.clicks.length)}/speech-min)  ${found.clicks.slice(0, 12).map((t) => t.toFixed(2)).join(' ')}`)
      console.log(`  repeated 10 ms blocks: ${found.repeats.length}  ${found.repeats.slice(0, 12).map((t) => t.toFixed(2)).join(' ')}`)
    })
  }
}
