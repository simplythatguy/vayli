// Joins 16 kHz WAV clips with silence between them into one conversation clip.
//   bun tools/live-probe/concat.ts out.wav 1500 a.wav b.wav …
import { readFileSync, writeFileSync } from 'node:fs'
import { readWav } from './wav'

const [output, gapArgument, ...inputs] = process.argv.slice(2)
if (output === undefined || gapArgument === undefined || inputs.length === 0) {
  console.error('usage: concat.ts out.wav gapMs in.wav …')
  process.exit(2)
}
const gap = new Int16Array(Math.round(16 * Number(gapArgument)))
const parts = inputs.flatMap((file) => [readWav(readFileSync(file)).samples, gap])
const total = parts.reduce((sum, part) => sum + part.length, 0)
const samples = new Int16Array(total)
let offset = 0
for (const part of parts) {
  samples.set(part, offset)
  offset += part.length
}
const header = new DataView(new ArrayBuffer(44))
const tag = (at: number, text: string) => [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)))
tag(0, 'RIFF'); header.setUint32(4, 36 + total * 2, true); tag(8, 'WAVEfmt ')
header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true)
header.setUint32(24, 16_000, true); header.setUint32(28, 32_000, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true)
tag(36, 'data'); header.setUint32(40, total * 2, true)
writeFileSync(output, Buffer.concat([Buffer.from(header.buffer), Buffer.from(samples.buffer)]))
console.log(`${output}: ${(total / 16_000).toFixed(1)} s`)
