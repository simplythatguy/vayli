// Minimal RIFF/WAVE reader: 16-bit PCM, any channel count and rate, returned as 16 kHz mono.
import { resampleLinear } from '../../src/live/pcm'

export type Pcm16 = { samples: Int16Array; sampleRate: number }

export function readWav(bytes: Uint8Array): Pcm16 {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a RIFF/WAVE file')
  let offset = 12
  let channels = 0
  let sampleRate = 0
  let bits = 0
  let data: Int16Array | undefined
  while (offset + 8 <= bytes.length) {
    const id = tag(offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === 'fmt ') {
      const format = view.getUint16(body, true)
      if (format !== 1 && format !== 0xfffe) throw new Error(`Unsupported WAV format ${format}`)
      channels = view.getUint16(body + 2, true)
      sampleRate = view.getUint32(body + 4, true)
      bits = view.getUint16(body + 14, true)
    } else if (id === 'data') {
      if (bits !== 16) throw new Error(`Only 16-bit PCM is supported, got ${bits}`)
      const frames = Math.floor(size / 2 / channels)
      const mono = new Int16Array(frames)
      for (let frame = 0; frame < frames; frame++) {
        let sum = 0
        for (let channel = 0; channel < channels; channel++) {
          sum += view.getInt16(body + (frame * channels + channel) * 2, true)
        }
        mono[frame] = Math.round(sum / channels)
      }
      data = mono
    }
    offset = body + size + (size % 2)
  }
  if (data === undefined) throw new Error('WAV has no data chunk')
  if (sampleRate === 16_000) return { samples: data, sampleRate }
  return { samples: resampleLinear(data, sampleRate, 16_000), sampleRate: 16_000 }
}
