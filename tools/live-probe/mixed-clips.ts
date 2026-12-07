// Builds the mixed-language and overlapping test clips with macOS `say`: words of one language
// inside the other, a turn that switches language, two people at once, and short reactions
// ("yeah", 嗯嗯) said inside the other person's speech. Each clip also gets a `.json` beside it with
// where every part was placed, so the replay tools know the truth.
//   bun tools/live-probe/mixed-clips.ts            (writes tools/live-probe/clips/mix-*.wav, ack-*.wav)
//   bun tools/live-probe/mixed-clips.ts ack-questions   (writes only the clips named)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readWav } from './wav'

const RATE = 16_000
const EN = 'Samantha'
const EN_MALE = 'Reed (English (US))'
const ZH = 'Tingting'
const ZH_MALE = 'Reed (Chinese (China mainland))'

const work = join(tmpdir(), `ting-mixed-${process.pid}`)
mkdirSync(work, { recursive: true })
const clipsDir = join(import.meta.dir, 'clips')
const only = process.argv.slice(2)
let counter = 0

/** Speech for `text` in `voice`, 16 kHz mono, with leading and trailing silence trimmed. */
function speak(voice: string, text: string): Int16Array {
  counter += 1
  const aiff = join(work, `${counter}.aiff`)
  const wav = join(work, `${counter}.wav`)
  run(['say', '-v', voice, '-o', aiff, text])
  run(['afconvert', '-f', 'WAVE', '-d', `LEI16@${RATE}`, '-c', '1', aiff, wav])
  return trim(readWav(readFileSync(wav)).samples)
}

function run(command: string[]) {
  const result = Bun.spawnSync(command)
  if (result.exitCode !== 0) throw new Error(`${command[0]} failed: ${result.stderr.toString()}`)
}

function trim(samples: Int16Array): Int16Array {
  const threshold = 300
  let start = 0
  while (start < samples.length && Math.abs(samples[start]!) < threshold) start++
  let end = samples.length
  while (end > start && Math.abs(samples[end - 1]!) < threshold) end--
  return samples.slice(Math.max(0, start - 160), Math.min(samples.length, end + 160))
}

const ms = (samples: Int16Array) => (samples.length / RATE) * 1000

type Part = { who: 'A' | 'B'; language: 'en' | 'zh'; text: string; startMs: number; endMs: number; kind: string }

/** A timeline: parts placed at absolute times and mixed (overlaps add). */
class Timeline {
  parts: { samples: Int16Array; at: number; gain: number; meta: Part }[] = []
  cursor = 600

  /** Places speech after the previous part ends plus `gapMs` (negative overlaps it). */
  then(voice: string, text: string, meta: { who: 'A' | 'B'; kind?: string; gapMs?: number; gain?: number }) {
    const samples = speak(voice, text)
    const at = this.cursor + (meta.gapMs ?? 250)
    return this.at(at, samples, voice, text, meta)
  }

  /** Places speech at an absolute time without moving the cursor past it unless it ends later. */
  over(atMs: number, voice: string, text: string, meta: { who: 'A' | 'B'; kind?: string; gain?: number }) {
    return this.at(atMs, speak(voice, text), voice, text, meta)
  }

  /** Places already-made speech at an absolute time. */
  place(atMs: number, samples: Int16Array, voice: string, text: string, meta: { who: 'A' | 'B'; kind?: string; gain?: number }) {
    return this.at(atMs, samples, voice, text, meta)
  }

  private at(atMs: number, samples: Int16Array, voice: string, text: string, meta: { who: 'A' | 'B'; kind?: string; gain?: number }) {
    const language = voice === ZH || voice === ZH_MALE ? 'zh' : 'en'
    const part: Part = { who: meta.who, language, text, startMs: Math.round(atMs), endMs: Math.round(atMs + ms(samples)), kind: meta.kind ?? 'speech' }
    this.parts.push({ samples, at: atMs, gain: meta.gain ?? 1, meta: part })
    this.cursor = Math.max(this.cursor, part.endMs)
    return part
  }

  write(name: string) {
    if (only.length > 0 && !only.includes(name)) return
    const total = Math.ceil(((this.cursor + 1500) / 1000) * RATE)
    const mix = new Float32Array(total)
    for (const part of this.parts) {
      const offset = Math.round((part.at / 1000) * RATE)
      part.samples.forEach((value, index) => { if (offset + index < total) mix[offset + index]! += value * part.gain })
    }
    const out = new Int16Array(total)
    mix.forEach((value, index) => { out[index] = Math.max(-32768, Math.min(32767, Math.round(value))) })
    writeFileSync(join(clipsDir, `${name}.wav`), wavBytes(out))
    writeFileSync(join(clipsDir, `${name}.json`), JSON.stringify({ name, durationMs: Math.round((total / RATE) * 1000), parts: this.parts.map((p) => p.meta) }, null, 1))
    console.log(`${name}.wav ${(total / RATE).toFixed(1)} s, ${this.parts.length} parts`)
  }
}

function wavBytes(samples: Int16Array): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0); header.writeUInt32LE(36 + samples.length * 2, 4); header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34)
  header.write('data', 36); header.writeUInt32LE(samples.length * 2, 40)
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)])
}

// ── E1 / E4: words of one language inside the other, and a switch inside a turn ──
{
  const t = new Timeline()
  t.then(ZH, '明天去Costco，你要什么吗？', { who: 'A', kind: 'zh-with-latin' })
  t.then(EN, 'Can you pass the', { who: 'B', kind: 'en-with-han', gapMs: 3000 })
  t.then(ZH, '酱油', { who: 'B', kind: 'en-with-han', gapMs: 60 })
  t.then(EN, 'please?', { who: 'B', kind: 'en-with-han', gapMs: 60 })
  t.then(ZH, 'Amy说她明天早上七点的航班，从JFK起飞。', { who: 'A', kind: 'zh-with-names', gapMs: 3000 })
  t.then(EN, 'I bought some', { who: 'B', kind: 'en-with-han', gapMs: 3000 })
  t.then(ZH, '饺子', { who: 'B', kind: 'en-with-han', gapMs: 60 })
  t.then(EN, 'for dinner tonight.', { who: 'B', kind: 'en-with-han', gapMs: 60 })
  t.then(ZH, '我刚下班，', { who: 'A', kind: 'switch', gapMs: 3000 })
  t.then(EN, 'so tired, man. I just want to sleep.', { who: 'A', kind: 'switch', gapMs: 120 })
  t.write('mix-words')
}

// ── Two people at once ──
{
  const t = new Timeline()
  const a = t.then(ZH, '我跟你说，今天下午洗衣机又坏了，衣服和水全在里面。', { who: 'A', kind: 'overlap' })
  t.over(a.startMs + 1500, EN_MALE, 'Wait, did you already call the landlord about it?', { who: 'B', kind: 'overlap', gain: 0.8 })
  t.write('mix-overlap')
}

// ── Acknowledgements inside a Chinese paragraph (the owner reacts in English) ──
{
  const t = new Timeline()
  t.then(ZH, '跟你说，今天下午洗衣机又坏了。', { who: 'A' })
  t.then(EN, 'oh no', { who: 'B', kind: 'ack-gap', gapMs: 150 })
  t.then(ZH, '我洗到一半它就停了，衣服和水全在里面。', { who: 'A', gapMs: 200 })
  const long = t.then(ZH, '我给房东打了三次电话，他一直没接。', { who: 'A', gapMs: 300 })
  t.over(long.startMs + 1200, EN, 'seriously?', { who: 'B', kind: 'ack-overlap', gain: 0.8 })
  t.then(ZH, '后来王先生发微信说明天上午十点找人来修。', { who: 'A', gapMs: 300 })
  t.then(EN, 'hundred percent', { who: 'B', kind: 'ack-gap', gapMs: 150 })
  t.then(ZH, '可是我明天上午要去公司开会，没办法在家等。', { who: 'A', gapMs: 200 })
  t.write('ack-zh-para')
}

// ── Acknowledgements inside an English paragraph (a roommate reacts in Chinese) ──
{
  const t = new Timeline()
  t.then(EN, 'So the washing machine broke again this afternoon.', { who: 'A' })
  t.then(ZH, '嗯嗯', { who: 'B', kind: 'ack-gap', gapMs: 150 })
  t.then(EN, 'It stopped halfway through, with all the clothes and water still inside.', { who: 'A', gapMs: 200 })
  const long = t.then(EN, 'I called the landlord three times and he never picked up.', { who: 'A', gapMs: 300 })
  t.over(long.startMs + 1200, ZH, '真的假的', { who: 'B', kind: 'ack-overlap', gain: 0.8 })
  t.then(EN, 'Then he texted that someone will come at ten tomorrow morning.', { who: 'A', gapMs: 300 })
  t.then(ZH, '对对对', { who: 'B', kind: 'ack-gap', gapMs: 150 })
  t.then(EN, 'But I have a meeting at work tomorrow, so I cannot wait at home.', { who: 'A', gapMs: 200 })
  t.write('ack-en-para')
}

// ── A reaction that grows into a turn, and one-word answers after questions ──
{
  const t = new Timeline()
  t.then(ZH, '我觉得我们应该先给房东打个电话。', { who: 'A' })
  t.then(EN, 'yeah, but I think we should call him again tomorrow morning, before he leaves for work.', { who: 'B', kind: 'grows', gapMs: 150 })
  t.then(ZH, '你明天上午在家吗？', { who: 'A', gapMs: 3500 })
  t.then(EN, 'No.', { who: 'B', kind: 'answer', gapMs: 600 })
  t.then(EN, 'Are you home tomorrow morning?', { who: 'A', gapMs: 4000 })
  t.then(ZH, '不在。', { who: 'B', kind: 'answer', gapMs: 600 })
  t.then(EN, 'Do you want some noodles?', { who: 'A', gapMs: 4000 })
  t.then(ZH, '好啊', { who: 'B', kind: 'answer', gapMs: 600 })
  t.write('ack-turns')
}

// ── Reactions with clear pauses around them (more likely to be translated on their own) ──
{
  const t = new Timeline()
  t.then(ZH, '我跟你说，房东今天又没来修洗衣机。', { who: 'A' })
  t.then(EN, 'yeah.', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(ZH, '他说明天上午十点一定会来。', { who: 'A', gapMs: 600 })
  t.then(EN, 'no way.', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(ZH, '可是我明天上午要去公司开会，没办法在家等他。', { who: 'A', gapMs: 600 })
  t.then(EN, 'definitely.', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(ZH, '所以你能不能帮我开一下门？', { who: 'A', gapMs: 600 })
  t.then(EN, 'Sure, I will be home all morning.', { who: 'B', kind: 'answer', gapMs: 700 })
  t.write('ack-zh-spaced')
}

{
  const t = new Timeline()
  t.then(EN, 'So the landlord still has not fixed the washing machine.', { who: 'A' })
  t.then(ZH, '嗯。', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(EN, 'He says someone will come at ten tomorrow morning.', { who: 'A', gapMs: 600 })
  t.then(ZH, '真的吗？', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(EN, 'But I have a meeting at work, so I cannot wait for him.', { who: 'A', gapMs: 600 })
  t.then(ZH, '没错。', { who: 'B', kind: 'ack-spaced', gapMs: 700 })
  t.then(EN, 'Could you let him in for me?', { who: 'A', gapMs: 600 })
  t.then(ZH, '可以，我明天上午都在家。', { who: 'B', kind: 'answer', gapMs: 700 })
  t.write('ack-en-spaced')
}

// ── Short real turns that are not answers to a question: nobody goes on after them ──
{
  const t = new Timeline()
  t.then(ZH, '我明天要去机场接我妈妈。', { who: 'A' })
  t.then(EN, 'What time?', { who: 'B', kind: 'short-turn', gapMs: 300 })
  t.then(ZH, '早上八点。', { who: 'A', gapMs: 2500 })
  t.then(EN, 'Okay, sure.', { who: 'B', kind: 'short-turn', gapMs: 300 })
  t.then(EN, 'I am going to the airport tomorrow to pick up my mom.', { who: 'A', gapMs: 4000 })
  t.then(ZH, '几点？', { who: 'B', kind: 'short-turn', gapMs: 300 })
  t.then(EN, 'Eight in the morning.', { who: 'A', gapMs: 2500 })
  t.then(ZH, '好的。', { who: 'B', kind: 'short-turn', gapMs: 300 })
  t.write('ack-short')
}

// ── Short questions asked in a pause, with the speaker going straight on (R1-ENGINE item 6): each is
// a turn by its own form, never a reaction. Both directions; "Really?" / 真的吗？ included. ──
{
  const t = new Timeline()
  t.then(ZH, '我跟你说，楼下新开了一家火锅店。', { who: 'A' })
  t.then(EN, 'How much?', { who: 'B', kind: 'question', gapMs: 700 })
  t.then(ZH, '我还没去过，听说挺便宜的。', { who: 'A', gapMs: 600 })
  t.then(EN, 'When?', { who: 'B', kind: 'question', gapMs: 700 })
  t.then(ZH, '这个星期六开业，会有很多人。', { who: 'A', gapMs: 600 })
  t.then(EN, 'Really?', { who: 'B', kind: 'question', gapMs: 700 })
  t.then(ZH, '我们可以周日晚上一起去。', { who: 'A', gapMs: 600 })
  t.then(EN, 'My cousin is coming to visit this weekend.', { who: 'B', gapMs: 4000 })
  t.then(ZH, '谁啊？', { who: 'A', kind: 'question', gapMs: 700 })
  t.then(EN, 'She is staying with us for two nights.', { who: 'B', gapMs: 600 })
  t.then(ZH, '几点来？', { who: 'A', kind: 'question', gapMs: 700 })
  t.then(EN, 'Her train gets in on Friday evening.', { who: 'B', gapMs: 600 })
  t.then(ZH, '多少钱？', { who: 'A', kind: 'question', gapMs: 700 })
  t.then(EN, 'The ticket was only twenty dollars.', { who: 'B', gapMs: 600 })
  t.write('ack-questions')
}

// ── Ting's own playback: the words alone (played by the Platform player) and the microphone's view
// of them (silence, the Chinese phrase at 3 s, the English one 3 s after it) ──
{
  const zh = speak(ZH, '你好，今天晚上我们一起做饭吧。')
  const en = speak(EN, 'Hey, did you finish the groceries?')
  writeFileSync(join(clipsDir, 'platform-zh.wav'), wavBytes(zh))
  writeFileSync(join(clipsDir, 'platform-en.wav'), wavBytes(en))
  const t = new Timeline()
  t.cursor = 0
  const first = t.place(3000, zh, ZH, '你好，今天晚上我们一起做饭吧。', { who: 'A', kind: 'own-playback' })
  t.place(first.endMs + 3000, en, EN, 'Hey, did you finish the groceries?', { who: 'A', kind: 'own-playback' })
  t.write('platform-echo')
}

rmSync(work, { recursive: true, force: true })
