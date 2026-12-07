// Compares the recorded output of the same sound at normal and slow speed:
//   bun Modules/Platform/tests/tools/analyze-playback.ts <normal.wav> <slow.wav> [source.wav]
// Prints JSON: audible length and the slow/normal ratio, median pitch (autocorrelation) of each and
// their ratio, sample jumps (against the normal recording) and energy above 10 kHz (artefacts in a
// 48 kHz recording of a 16 kHz source). Reads 16-bit or float WAV.
import { readFileSync } from 'node:fs'

interface Audio {
  rate: number
  samples: Float32Array
}

function readWav(path: string): Audio {
  const bytes = readFileSync(path)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(`${path} is not a WAV file`)
  let format = 0
  let channels = 0
  let rate = 0
  let bits = 0
  let data: { offset: number; length: number } | undefined
  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const id = tag(offset)
    const size = view.getUint32(offset + 4, true)
    if (id === 'fmt ') {
      format = view.getUint16(offset + 8, true)
      channels = view.getUint16(offset + 10, true)
      rate = view.getUint32(offset + 12, true)
      bits = view.getUint16(offset + 22, true)
      if (format === 0xfffe) format = view.getUint16(offset + 32, true)
    } else if (id === 'data') {
      data = { offset: offset + 8, length: Math.min(size, bytes.length - offset - 8) }
    }
    offset += 8 + size + (size % 2)
  }
  if (data === undefined) throw new Error(`${path} has no data chunk`)
  const width = bits / 8
  const frames = Math.floor(data.length / (width * channels))
  const samples = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0
    for (let channel = 0; channel < channels; channel++) {
      const at = data.offset + (frame * channels + channel) * width
      sum += format === 3 ? view.getFloat32(at, true) : view.getInt16(at, true) / 32768
    }
    samples[frame] = sum / channels
  }
  return { rate, samples }
}

const rms = (x: Float32Array, start: number, length: number) => {
  let sum = 0
  for (let i = start; i < start + length && i < x.length; i++) sum += x[i]! * x[i]!
  return Math.sqrt(sum / length)
}

/** First to last 10 ms frame within 40 dB of the loudest frame. */
function audible(audio: Audio) {
  const hop = Math.round(audio.rate / 100)
  const levels: number[] = []
  for (let i = 0; i + hop <= audio.samples.length; i += hop) levels.push(rms(audio.samples, i, hop))
  const peak = Math.max(...levels)
  const threshold = peak * 0.01
  const first = levels.findIndex((level) => level > threshold)
  const last = levels.length - 1 - [...levels].reverse().findIndex((level) => level > threshold)
  return { startMs: first * 10, endMs: (last + 1) * 10, lengthMs: (last + 1 - first) * 10, peak: Math.max(...audio.samples.map(Math.abs)) }
}

/** Median F0 over voiced 40 ms frames, by normalised autocorrelation in 70–400 Hz. */
function pitch(audio: Audio) {
  const frame = Math.round(audio.rate * 0.04)
  const hop = Math.round(audio.rate * 0.01)
  const minLag = Math.floor(audio.rate / 400)
  const maxLag = Math.ceil(audio.rate / 70)
  const loudest = audible(audio).peak
  const f0: number[] = []
  for (let start = 0; start + frame + maxLag < audio.samples.length; start += hop) {
    if (rms(audio.samples, start, frame) < loudest * 0.05) continue
    let best = 0
    let bestLag = 0
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0
      let a = 0
      let b = 0
      for (let i = 0; i < frame; i++) {
        const x = audio.samples[start + i]!
        const y = audio.samples[start + i + lag]!
        num += x * y
        a += x * x
        b += y * y
      }
      const r = num / Math.sqrt(a * b + 1e-12)
      if (r > best) {
        best = r
        bestLag = lag
      }
    }
    if (best > 0.75) f0.push(audio.rate / bestLag)
  }
  f0.sort((x, y) => x - y)
  return { medianHz: f0[Math.floor(f0.length / 2)] ?? 0, voicedFrames: f0.length }
}

/**
 * Sample jumps far above the speech around them: the second difference more than 10 times its RMS over
 * the surrounding 40 ms, where the signal is not silent. Speech itself trips this now and then (sharp
 * glottal closures, plosives), so read it against the normal-speed recording of the same sound.
 */
function jumps(audio: Audio) {
  const x = audio.samples
  const d2 = new Float32Array(x.length)
  for (let i = 1; i + 1 < x.length; i++) d2[i] = x[i + 1]! - 2 * x[i]! + x[i - 1]!
  const half = Math.round(audio.rate * 0.02)
  const peak = audible(audio).peak
  const found: number[] = []
  let sum = 0
  for (let i = 0; i < Math.min(2 * half, x.length); i++) sum += d2[i]! * d2[i]!
  for (let i = half; i + half < x.length; i++) {
    const local = Math.sqrt(sum / (2 * half))
    if (Math.abs(d2[i]!) > 10 * local && rms(x, i - half, 2 * half) > peak * 0.02 && (found.length === 0 || i - found.at(-1)! > half)) found.push(i)
    sum += d2[i + half]! * d2[i + half]! - d2[i - half]! * d2[i - half]!
  }
  return { count: found.length, atMs: found.slice(0, 10).map((i) => Math.round((i / audio.rate) * 1000)) }
}

/**
 * Energy above 10 kHz in 2 ms windows, in dB relative to the loudest sample. A 16 kHz source has
 * nothing there, so in a 48 kHz recording of it anything above -50 dB is a discontinuity or glitch
 * made at output rate. Only for recordings at 32 kHz or more.
 */
function highBand(audio: Audio) {
  if (audio.rate < 32_000) return undefined
  const taps = 101
  const cutoff = 10_000 / audio.rate
  const h = new Float32Array(taps)
  for (let n = 0; n < taps; n++) {
    const m = n - (taps - 1) / 2
    const lowPass = m === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * m) / (Math.PI * m)
    h[n] = (m === 0 ? 1 : 0) - lowPass * (0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (taps - 1)))
  }
  const x = audio.samples
  const window = Math.round(audio.rate * 0.002)
  const peak = audible(audio).peak
  let worst = -Infinity
  let above = 0
  for (let start = taps; start + window < x.length; start += window) {
    let energy = 0
    for (let i = start; i < start + window; i++) {
      let y = 0
      for (let k = 0; k < taps; k++) y += h[k]! * x[i - k]!
      energy += y * y
    }
    const db = 20 * Math.log10(Math.sqrt(energy / window) / peak + 1e-12)
    if (db > worst) worst = db
    if (db > -50) above++
  }
  return { worstDb: Math.round(worst * 10) / 10, windowsAboveMinus50Db: above }
}

function describe(path: string) {
  const audio = readWav(path)
  return { path, rate: audio.rate, ...audible(audio), pitch: pitch(audio), jumps: jumps(audio), highBand: highBand(audio) }
}

const [normalPath, slowPath, sourcePath] = process.argv.slice(2)
if (normalPath === undefined || slowPath === undefined) {
  console.error('usage: analyze-playback.ts <normal.wav> <slow.wav> [source.wav]')
  process.exit(2)
}
const normal = describe(normalPath)
const slow = describe(slowPath)
const source = sourcePath === undefined ? undefined : describe(sourcePath)
console.log(JSON.stringify({
  normal,
  slow,
  source,
  lengthRatio: slow.lengthMs / normal.lengthMs,
  pitchRatio: slow.pitch.medianHz / normal.pitch.medianHz,
}, null, 1))
