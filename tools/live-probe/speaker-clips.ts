// Two-voice clips for E2 (docs/live-engine.md §4i): real bilingual speakers from ASCEND (CC BY-SA 4.0,
// fetched by `bun tools/speaker-probe/fetch-ascend.ts` into tools/speaker-probe/data/ascend, not in git).
//   bun tools/live-probe/speaker-clips.ts [owner=24] [roommate=20] [unknown=16]
// Writes clips/speakers.wav (the test conversation) and clips/speakers.json: the teaching utterances
// (separate from the test ones) for each voice, and where every test part was placed.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readWav } from './wav'

type Utterance = { id: string; speaker: number; language: string; durationS: number; text: string }
const [owner = 24, roommate = 20, unknown = 16] = process.argv.slice(2).map(Number)
const ascend = join(import.meta.dir, '..', 'speaker-probe', 'data', 'ascend')
const index = JSON.parse(readFileSync(join(ascend, 'index.json'), 'utf8')) as Utterance[]
const pick = (speaker: number, language: string, count: number, skip = 0) =>
  index.filter((u) => u.speaker === speaker && u.language === language && u.durationS >= 3 && u.durationS <= 8)
    .sort((a, b) => a.id.localeCompare(b.id)).slice(skip, skip + count)
const wav = (u: Utterance) => join(ascend, 'wav', `${u.id}.wav`)

// Teaching: enough clean speech to confirm each voice (8 s over two or more segments) and to learn it
// in both languages. The test parts come after these in the same sorted lists, so none is reused.
const teach = {
  owner: [...pick(owner, 'en', 8), ...pick(owner, 'zh', 3)],
  roommate: [...pick(roommate, 'zh', 8), ...pick(roommate, 'en', 3)],
}
const test: { who: string; language: string; utterance: Utterance }[] = [
  ...pick(owner, 'zh', 2, 3).map((u) => ({ who: 'owner', language: 'zh', utterance: u })),
  ...pick(roommate, 'en', 2, 3).map((u) => ({ who: 'roommate', language: 'en', utterance: u })),
  ...pick(owner, 'en', 1, 8).map((u) => ({ who: 'owner', language: 'en', utterance: u })),
  ...pick(roommate, 'zh', 1, 8).map((u) => ({ who: 'roommate', language: 'zh', utterance: u })),
  ...pick(unknown, 'zh', 1).map((u) => ({ who: 'unknown', language: 'zh', utterance: u })),
  ...pick(unknown, 'en', 1).map((u) => ({ who: 'unknown', language: 'en', utterance: u })),
]
const gapMs = 4000
const gap = new Int16Array(16 * gapMs)
const pieces: Int16Array[] = [gap]
let cursor = gap.length
const parts = test.map(({ who, language, utterance }) => {
  const samples = readWav(readFileSync(wav(utterance))).samples
  const part = { who, language, id: utterance.id, text: utterance.text, startMs: cursor / 16, endMs: (cursor + samples.length) / 16 }
  pieces.push(samples, gap)
  cursor += samples.length + gap.length
  return part
})
const total = new Int16Array(cursor)
let offset = 0
for (const piece of pieces) { total.set(piece, offset); offset += piece.length }
const header = Buffer.alloc(44)
header.write('RIFF', 0); header.writeUInt32LE(36 + total.length * 2, 4); header.write('WAVEfmt ', 8)
header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(16_000, 24)
header.writeUInt32LE(32_000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(total.length * 2, 40)
const clips = join(import.meta.dir, 'clips')
writeFileSync(join(clips, 'speakers.wav'), Buffer.concat([header, Buffer.from(total.buffer)]))
const teachFiles = (list: Utterance[]) => list.map((u) => ({ path: wav(u), language: u.language, durationMs: Math.round(u.durationS * 1000) }))
writeFileSync(join(clips, 'speakers.json'), JSON.stringify({ speakers: { owner, roommate, unknown }, gapMs, teach: { owner: teachFiles(teach.owner), roommate: teachFiles(teach.roommate) }, parts }, null, 1))
console.log(`speakers.wav ${(total.length / 16000).toFixed(1)} s, ${parts.length} parts; teach ${teach.owner.length} + ${teach.roommate.length}`)
for (const p of parts) console.log(`  ${(p.startMs / 1000).toFixed(1)} s ${p.who} ${p.language}: ${p.text}`)
