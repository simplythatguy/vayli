/**
 * Listening check: does an English voice reading the respelling sound like the
 * Chinese word?
 *
 * For each word, macOS `say -v Samantha` reads the respelling (and the v1
 * respelling, marks removed, for comparison) and `say -v Tingting` reads the
 * Chinese. whisper.cpp transcribes every clip as Mandarin, and the transcript's
 * toneless pinyin is compared with the word's. Tingting's row shows what the
 * transcriber gets from a native voice.
 *
 *   brew install whisper-cpp ffmpeg
 *   curl -L -o ggml-small.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
 *   WHISPER_MODEL=ggml-small.bin bun tools/respell-check/listen.ts
 *
 * Result on 2026-12-06 (ggml-small): Tingting 78% (whisper writes some words in
 * traditional characters, which the simplified dictionary does not read),
 * Samantha reading v2 15% (3/40 exact), v1 10% (2/40). whisper is not a
 * usable Mandarin ear for an English voice: it writes most of these clips in
 * Latin letters ("Hushway", "MAYSURE", "Megwanshi") or hallucinates filler. The
 * Latin transcripts do confirm the voice said what the spelling intends.
 * A prompt asking for simplified Mandarin lifts Tingting to 98% but makes
 * whisper echo the prompt on the English clips.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Analyzer, loadDictionary } from '../../src/core/index'

export const LISTEN_WORDS: readonly string[] = (
  '谢谢 你好 饺子 吃饭 冰箱 牛奶 过期 红烧肉 明天 在家 一起 打扫 周末 厨房 喝水 睡觉 没事 不用 对不起 再见 ' +
  '现在 中国 我们 什么 知道 可以 休息 舒服 学习 准备 快递 外卖 超市 好吃 喜欢 朋友 不客气 没关系 水果 鸡蛋'
).split(' ')

const V1_COMMIT = '7c0f17a'
const model = process.env.WHISPER_MODEL
if (model === undefined) throw new Error('Set WHISPER_MODEL to a whisper.cpp ggml model file')
const dir = mkdtempSync(join(tmpdir(), 'respell-listen-'))
const analyzer = new Analyzer(loadDictionary())

const run = async (cmd: string[]) => {
  const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' })
  const out = await new Response(proc.stdout).text()
  if ((await proc.exited) !== 0) throw new Error(`${cmd[0]} failed: ${await new Response(proc.stderr).text()}`)
  return out
}

async function transcribe(voice: string, text: string, name: string): Promise<string> {
  const aiff = join(dir, `${name}.aiff`)
  const wav = join(dir, `${name}.wav`)
  await run(['say', '-v', voice, '-o', aiff, text])
  await run(['ffmpeg', '-loglevel', 'error', '-y', '-i', aiff, '-ar', '16000', '-ac', '1', wav])
  const out = await run(['whisper-cli', '-m', model!, '-l', 'zh', '-nt', '-np', '-f', wav])
  return out.trim().replace(/[\s，。！？,.!?]/g, '')
}

const stripTone = (pinyin: string) => pinyin.normalize('NFD').replace(/[̀-̄̌]/g, '').normalize('NFC')
const bases = (text: string) => analyzer.syllables(text).filter((s) => s.tone !== 0).map((s) => stripTone(s.pinyin).toLowerCase())

/** Share of the word's syllables found, in order, in the transcript (longest common subsequence). */
function syllableScore(want: readonly string[], got: readonly string[]): number {
  const table = Array.from({ length: want.length + 1 }, () => new Array<number>(got.length + 1).fill(0))
  for (let i = 1; i <= want.length; i++)
    for (let j = 1; j <= got.length; j++)
      table[i]![j] = want[i - 1] === got[j - 1] ? table[i - 1]![j - 1]! + 1 : Math.max(table[i - 1]![j]!, table[i]![j - 1]!)
  return want.length === 0 ? 0 : table[want.length]![got.length]! / want.length
}

/** v1 respelling of a word with its marks removed, or undefined when the v1 source is not in git. */
async function v1Speller(): Promise<((word: string) => string) | undefined> {
  const source = await run(['git', 'show', `${V1_COMMIT}:src/core/respell.ts`]).catch(() => undefined)
  if (source === undefined) return undefined
  const file = join(dir, 'respell-v1.ts')
  await Bun.write(file, source.replace("import type { Tone } from './pinyin'", 'type Tone = number'))
  const v1 = (await import(file)) as { respellPlain: (base: string) => string }
  return (word) => bases(word).map((base) => v1.respellPlain(base)).join(' ')
}

const v1 = await v1Speller()
const totals = { native: 0, v2: 0, v1: 0, v2Exact: 0, v1Exact: 0 }
console.log(['word', 'pinyin', 'Tingting heard', 'v2 spelling', 'Samantha(v2) heard', 'v1 spelling', 'Samantha(v1) heard'].join('\t'))
for (const [i, word] of LISTEN_WORDS.entries()) {
  const want = bases(word)
  const v2Spelling = analyzer.respelling(word).replace(/-/g, ' ')
  const native = await transcribe('Tingting', word, `${i}-zh`)
  const heardV2 = await transcribe('Samantha', v2Spelling, `${i}-v2`)
  const v1Spelling = v1?.(word)
  const heardV1 = v1Spelling === undefined ? '' : await transcribe('Samantha', v1Spelling, `${i}-v1`)
  totals.native += syllableScore(want, bases(native))
  totals.v2 += syllableScore(want, bases(heardV2))
  totals.v1 += syllableScore(want, bases(heardV1))
  totals.v2Exact += heardV2 === word ? 1 : 0
  totals.v1Exact += heardV1 === word ? 1 : 0
  console.log([word, want.join(' '), native, v2Spelling, heardV2, v1Spelling ?? '-', heardV1].join('\t'))
}
const pct = (n: number) => `${((100 * n) / LISTEN_WORDS.length).toFixed(0)}%`
console.log(`\n${LISTEN_WORDS.length} words, syllables heard in order (toneless):`)
console.log(`  Tingting (native)      ${pct(totals.native)}`)
console.log(`  Samantha reading v2    ${pct(totals.v2)}   exact word ${totals.v2Exact}/${LISTEN_WORDS.length}`)
if (v1 !== undefined) console.log(`  Samantha reading v1    ${pct(totals.v1)}   exact word ${totals.v1Exact}/${LISTEN_WORDS.length}`)
