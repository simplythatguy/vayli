// Reference PCM math for the live engine. The native engines (Swift, Kotlin)
// implement the same functions; tools/live-probe/tests pins their behaviour.

export type Ear = 'left' | 'right'

/** Samples in one upload chunk of `chunkMs` at `sampleRate`. */
export function chunkSamples(chunkMs: number, sampleRate: number): number {
  return Math.round((sampleRate * chunkMs) / 1000)
}

/** Splits a stream into fixed-size chunks; the last partial chunk is kept as `rest`. */
export function frameChunks(samples: Int16Array, size: number): { chunks: Int16Array[]; rest: Int16Array } {
  const chunks: Int16Array[] = []
  let offset = 0
  while (offset + size <= samples.length) {
    chunks.push(samples.subarray(offset, offset + size))
    offset += size
  }
  return { chunks, rest: samples.subarray(offset) }
}

/** Linear-interpolation resampler for already band-limited input (tests and the probe). */
export function resampleLinear(input: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate) return input.slice()
  const length = Math.floor((input.length * toRate) / fromRate)
  const output = new Int16Array(length)
  const step = fromRate / toRate
  for (let index = 0; index < length; index++) {
    const position = index * step
    const base = Math.floor(position)
    const fraction = position - base
    const a = input[base] ?? 0
    const b = input[Math.min(base + 1, input.length - 1)] ?? a
    output[index] = Math.round(a + (b - a) * fraction)
  }
  return output
}

/** Root-mean-square level mapped to 0…1 over a −60…0 dBFS range. */
export function level(samples: Int16Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const rms = Math.sqrt(sum / samples.length) / 32768
  if (rms <= 0) return 0
  const decibels = 20 * Math.log10(rms)
  return Math.min(1, Math.max(0, (decibels + 60) / 60))
}

/**
 * Places one mono translation stream into interleaved stereo.
 * `ear` gets the signal at `gain`; with `bothEars` the other ear gets it too.
 */
export function routeToStereo(mono: Int16Array, ear: Ear, gain: number, bothEars: boolean): Float32Array {
  const stereo = new Float32Array(mono.length * 2)
  const left = ear === 'left' || bothEars ? gain : 0
  const right = ear === 'right' || bothEars ? gain : 0
  for (let index = 0; index < mono.length; index++) {
    const value = mono[index]! / 32768
    stereo[index * 2] = value * left
    stereo[index * 2 + 1] = value * right
  }
  return stereo
}

/** Sums interleaved stereo buffers and clamps to −1…1 (what the output mixer does). */
export function mixStereo(a: Float32Array, b: Float32Array): Float32Array {
  const length = Math.max(a.length, b.length)
  const mixed = new Float32Array(length)
  for (let index = 0; index < length; index++) {
    const sum = (a[index] ?? 0) + (b[index] ?? 0)
    mixed[index] = Math.min(1, Math.max(-1, sum))
  }
  return mixed
}
