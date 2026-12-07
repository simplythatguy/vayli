// Builds the tone test sets for tools/tone-probe. Audio stays out of git (tools/tone-probe/.data/).
//
//   bun tools/tone-probe/dataset.ts synth         macOS Mandarin voices (`say`), isolated syllables and household words
//   bun tools/tone-probe/dataset.ts lingualibre   native speakers from Lingua Libre (Wikimedia Commons, CC BY-SA);
//                                                 `--offline` writes the manifest from files already downloaded
//   bun tools/tone-probe/dataset.ts ascend        native speakers in conversation: the short all-Chinese turns of the
//                                                 ASCEND sample (CAiRE/ASCEND, CC BY-SA 4.0) that tools/speaker-probe fetched
//
// Each writes `.data/<set>/manifest.tsv`: id, 16 kHz WAV, spoken tones (after tone changes, from the
// app's own Analyzer), speaker, word, source. Words whose characters have more than one reading are
// skipped, so every label is certain.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Analyzer, loadDictionary } from '../../src/core'

const ROOT = join(import.meta.dir, '.data')
const dictionary = loadDictionary()
const analyzer = new Analyzer(dictionary)

const HAN = /^[一-鿿]+$/

/** Spoken tones of `word`, or undefined when any character is ambiguous or not plain pinyin. */
export function spokenTones(word: string): number[] | undefined {
  if (!HAN.test(word)) return undefined
  const entry = dictionary.lookup(word)
  if (entry !== undefined) {
    const distinct = new Set(entry.readings.map((r) => r.numbered.toLowerCase()))
    if (distinct.size > 1) return undefined
  }
  for (const ch of word) {
    const e = dictionary.lookup(ch)
    if (e === undefined) return undefined
    if (word.length === 1 && new Set(e.readings.map((r) => r.numbered.toLowerCase())).size > 1) return undefined
  }
  const tones = analyzer.syllables(word).map((s) => s.tone as number)
  if (tones.length !== word.length || tones.some((t) => t < 1 || t > 5)) return undefined
  return tones
}

function run(cmd: string[]): void {
  const r = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(`${cmd.join(' ')}: ${r.stderr.toString()}`)
}

// ---------------------------------------------------------------------------------------------
// Synthetic: macOS voices. A weaker proxy than people: synthesised contours are clean and regular.

const VOICES = [
  'Tingting',
  'Eddy (Chinese (China mainland))',
  'Flo (Chinese (China mainland))',
  'Reed (Chinese (China mainland))',
  'Shelley (Chinese (China mainland))',
  'Sandy (Chinese (China mainland))',
  'Rocko (Chinese (China mainland))',
  'Meijia', // Taiwan Mandarin
]

/** Common single-reading characters for each toneless syllable and tone (HSK 1–6). */
function syllableTable(): Map<string, Map<number, string>> {
  const table = new Map<string, Map<number, string>>()
  const ids = dictionary.idsWithHsk([1, 2, 3, 4, 5, 6])
  for (const id of ids) {
    const entry = dictionary.entry(id)
    if ([...entry.word].length !== 1) continue
    const tones = spokenTones(entry.word)
    if (tones === undefined || tones[0] === 5) continue
    const base = entry.readings[0]!.numbered.toLowerCase().replace(/[0-9]/g, '').replace('u:', 'v')
    const row = table.get(base) ?? new Map<number, string>()
    if (!row.has(tones[0]!)) row.set(tones[0]!, entry.word)
    table.set(base, row)
  }
  return table
}

/** Household words and short phrases (the hand-checked list in docs/learning-core.md), 2–4 syllables. */
const PHRASES = [
  '谢谢', '你好', '饺子', '吃饭', '冰箱', '牛奶', '过期', '红烧肉', '明天', '在家', '一起', '打扫', '周末', '厨房', '喝水',
  '睡觉', '没事', '不用', '对不起', '再见', '现在', '洗碗', '做饭', '买菜', '垃圾', '客厅', '房租', '水果', '早上好', '晚安',
  '多少钱', '好吃', '太好了', '我很好', '你吃饭了吗', '今天很冷', '我们走吧', '不客气', '没关系', '鸡蛋', '米饭', '面条',
  '热水', '电视', '洗衣机', '空调', '钥匙', '超市', '外卖', '朋友', '老师', '学生', '中国', '英国', '美国', '喜欢', '知道',
  '可以', '当然', '东西', '时候', '晚饭', '午饭', '早饭', '一点', '有点', '很忙', '很累', '开门', '关灯', '下雨', '天气',
]

function synth(): void {
  const dir = join(ROOT, 'synth')
  mkdirSync(dir, { recursive: true })
  const lines: string[] = []
  const table = syllableTable()
  // Balanced over the four tones: syllables with at least three tones, up to 15 characters per tone.
  const perTone = new Map<number, string[]>()
  for (const [, row] of [...table.entries()].filter(([, r]) => r.size >= 3).sort((a, b) => hash(a[0]) - hash(b[0]))) {
    for (const [tone, ch] of row) {
      const list = perTone.get(tone) ?? []
      if (list.length < 15) list.push(ch)
      perTone.set(tone, list)
    }
  }
  let n = 0
  for (const [vi, voice] of VOICES.entries()) {
    const key = `say${vi}`
    const items: { word: string; tones: number[] }[] = []
    for (const [tone, chars] of perTone) for (const ch of chars) items.push({ word: ch, tones: [tone] })
    for (const phrase of PHRASES) {
      const tones = spokenTones(phrase)
      if (tones !== undefined && tones.length >= 2 && tones.length <= 5) items.push({ word: phrase, tones })
    }
    // Interleave so the speaker estimate warms up on a mix, as in the app.
    items.sort((a, b) => hash(a.word + voice) - hash(b.word + voice))
    for (const item of items) {
      const file = join(dir, `${key}-${item.word}.wav`)
      if (!existsSync(file)) run(['say', '-v', voice, '-o', file, '--data-format=LEI16@16000', item.word])
      lines.push([`${key}-${item.word}`, file, item.tones.join(','), key, item.word, `say -v ${voice}`].join('\t'))
      n++
    }
  }
  writeFileSync(join(dir, 'manifest.tsv'), lines.join('\n') + '\n')
  console.log(`synth: ${n} files, ${[...perTone].map(([t, l]) => `tone ${t}: ${l.length}`).join(', ')} isolated characters per voice, ${VOICES.length} voices`)
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

// ---------------------------------------------------------------------------------------------
// Lingua Libre: native speakers reading single words, CC BY-SA 4.0 (checked per file).

const API = 'https://commons.wikimedia.org/w/api.php'
const AGENT = { 'User-Agent': 'TingToneProbe/0.1 (offline tone evaluation)' }
const PER_SPEAKER = 70

async function api(params: Record<string, string>): Promise<any> {
  const body = new URLSearchParams({ format: 'json', ...params })
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(API, { method: 'POST', headers: { ...AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, body })
    if (r.ok) return r.json()
    await Bun.sleep(2000 * (attempt + 1))
  }
  throw new Error(`api failed: ${params.action}`)
}

async function lingualibre(): Promise<void> {
  const dir = join(ROOT, 'lingualibre')
  mkdirSync(join(dir, 'raw'), { recursive: true })
  const titlesFile = join(dir, 'titles.json')
  let titles: string[]
  if (existsSync(titlesFile)) {
    titles = JSON.parse(readFileSync(titlesFile, 'utf8'))
  } else {
    titles = []
    let cont: string | undefined
    do {
      const d = await api({ action: 'query', list: 'categorymembers', cmtitle: 'Category:Lingua Libre pronunciation-cmn', cmlimit: '500', cmtype: 'file', ...(cont ? { cmcontinue: cont } : {}) })
      for (const m of d.query.categorymembers) titles.push(m.title)
      cont = d.continue?.cmcontinue
    } while (cont !== undefined)
    writeFileSync(titlesFile, JSON.stringify(titles))
  }
  // Pick per speaker: words with certain labels, balanced over 1–4 syllables.
  const bySpeaker = new Map<string, { title: string; word: string; tones: number[] }[]>()
  for (const title of titles) {
    const m = /^File:LL-Q\d+ \(cmn\)-(.+?)-(.+)\.(wav|ogg|flac)$/.exec(title)
    if (m === null) continue
    const word = m[2]!
    if (word.length < 1 || word.length > 4) continue
    const tones = spokenTones(word)
    if (tones === undefined) continue
    const list = bySpeaker.get(m[1]!) ?? []
    list.push({ title, word, tones })
    bySpeaker.set(m[1]!, list)
  }
  const chosen: { title: string; word: string; tones: number[]; speaker: string }[] = []
  for (const [speaker, list] of bySpeaker) {
    if (list.length < 40) continue
    const byLength = [1, 2, 3, 4].map((len) => list.filter((x) => x.word.length === len).sort((a, b) => hash(a.word) - hash(b.word)))
    const pick: typeof list = []
    let round = 0
    while (pick.length < PER_SPEAKER && byLength.some((l) => l.length > round)) {
      for (const l of byLength) if (l[round] !== undefined && pick.length < PER_SPEAKER) pick.push(l[round]!)
      round++
    }
    for (const p of pick) chosen.push({ ...p, speaker })
  }
  // Licence and URL, 50 titles per request.
  const info = new Map<string, { url: string; licence: string; artist: string }>()
  for (let i = 0; i < chosen.length; i += 50) {
    const batch = chosen.slice(i, i + 50).map((c) => c.title)
    const d = await api({ action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', titles: batch.join('|') })
    for (const page of Object.values<any>(d.query.pages)) {
      const ii = page.imageinfo?.[0]
      if (ii === undefined) continue
      info.set(page.title, { url: ii.url, licence: ii.extmetadata?.LicenseShortName?.value ?? '?', artist: (ii.extmetadata?.Artist?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() })
    }
  }
  const lines: string[] = []
  const licences = new Map<string, number>()
  let downloaded = 0
  for (const [index, c] of chosen.entries()) {
    const meta = info.get(c.title.replace(/_/g, ' '))
    if (meta === undefined) continue
    licences.set(meta.licence, (licences.get(meta.licence) ?? 0) + 1)
    if (!/^CC BY-SA|^CC0|^CC BY /.test(meta.licence)) continue
    const id = `ll${index}`
    const url = meta.url.split('?')[0]!
    const raw = join(dir, 'raw', `${id}${url.slice(url.lastIndexOf('.'))}`)
    const wav = join(dir, `${id}.wav`)
    if (!existsSync(wav)) {
      if (process.argv.includes('--offline')) continue
      if (!existsSync(raw)) {
        // upload.wikimedia.org rate-limits scripts: one file every 3 s, waiting out a 429's Retry-After.
        let bytes: Uint8Array | undefined
        for (let attempt = 0; attempt < 6 && bytes === undefined; attempt++) {
          const r = await fetch(url, { headers: AGENT })
          if (r.ok) bytes = new Uint8Array(await r.arrayBuffer())
          else await Bun.sleep(r.status === 429 ? 1000 * Math.min(Number(r.headers.get('retry-after') ?? 60), 120) : 2000)
        }
        if (bytes === undefined) continue
        writeFileSync(raw, bytes)
        downloaded++
        await Bun.sleep(4000)
      }
      run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', raw, wav])
    }
    lines.push([id, wav, c.tones.join(','), `ll:${c.speaker}`, c.word, `${url} (${meta.licence}, ${meta.artist})`].join('\t'))
  }
  // Each speaker's files in a mixed order, as attempts would come.
  lines.sort((a, b) => {
    const sa = a.split('\t')[3]!, sb = b.split('\t')[3]!
    return sa === sb ? hash(a.split('\t')[4]!) - hash(b.split('\t')[4]!) : sa < sb ? -1 : 1
  })
  writeFileSync(join(dir, 'manifest.tsv'), lines.join('\n') + '\n')
  console.log(`lingualibre: ${lines.length} files (${downloaded} downloaded now), speakers ${[...new Set(chosen.map((c) => c.speaker))].length}, licences ${JSON.stringify([...licences])}`)
}

// ---------------------------------------------------------------------------------------------
// ASCEND: spontaneous conversation (Hong Kong university speakers), 16 kHz. Short turns that are
// all Chinese characters with certain labels. Interjections (嗯, 啊) have several readings and drop out.

function ascend(): void {
  const source = join(import.meta.dir, '../speaker-probe/data/ascend')
  const index = join(source, 'index.json')
  if (!existsSync(index)) throw new Error('run bun tools/speaker-probe/fetch-ascend.ts first')
  const rows = JSON.parse(readFileSync(index, 'utf8')) as { id: string; speaker: number; text: string }[]
  const dir = join(ROOT, 'ascend')
  mkdirSync(dir, { recursive: true })
  const lines: string[] = []
  for (const row of rows) {
    const word = row.text.trim().replace(/[。？！，]$/, '')
    if (word.length < 1 || word.length > 6) continue
    const tones = spokenTones(word)
    if (tones === undefined) continue
    const wav = join(source, 'wav', `${row.id}.wav`)
    if (!existsSync(wav)) continue
    lines.push([row.id, wav, tones.join(','), `ascend:${row.speaker}`, word, 'CAiRE/ASCEND (CC BY-SA 4.0)'].join('\t'))
  }
  lines.sort((a, b) => {
    const sa = a.split('\t')[3]!, sb = b.split('\t')[3]!
    return sa === sb ? hash(a) - hash(b) : sa < sb ? -1 : 1
  })
  writeFileSync(join(dir, 'manifest.tsv'), lines.join('\n') + '\n')
  console.log(`ascend: ${lines.length} turns, ${new Set(lines.map((l) => l.split('\t')[3])).size} speakers`)
}

const which = process.argv[2]
if (which === 'ascend') ascend()
else if (which === 'synth') synth()
else if (which === 'lingualibre') await lingualibre()
else console.error('usage: bun tools/tone-probe/dataset.ts synth | lingualibre | ascend')
