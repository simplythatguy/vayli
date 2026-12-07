// Fetches a small sample of ASCEND (CAiRE/ASCEND on Hugging Face, CC BY-SA 4.0): spontaneous
// Mandarin–English conversation from Hong Kong, with speaker ids, where the same people speak both
// languages. Rows come from the public datasets-server API, one page of 100 at a time.
//
//   bun tools/speaker-probe/fetch-ascend.ts [--per-speaker-lang 60]
//
// Writes tools/speaker-probe/data/ascend/index.json and wav/<id>.wav (git-ignored).
import { mkdir, writeFile, exists } from 'node:fs/promises'
import { join } from 'node:path'

type Row = {
  id: string
  split: string
  speaker: number
  session: number
  language: 'zh' | 'en' | 'mixed'
  durationS: number
  text: string
  src: string
}

const root = join(import.meta.dir, 'data', 'ascend')
const perSpeakerLang = Number(process.argv[process.argv.indexOf('--per-speaker-lang') + 1]) || 60
const api = 'https://datasets-server.huggingface.co/rows?dataset=CAiRE/ASCEND&config=main'
const pages: Array<[string, number]> = [
  ...range(0, 1300, 100).map((o) => ['test', o] as [string, number]),
  ...range(0, 1200, 100).map((o) => ['validation', o] as [string, number]),
  ...range(0, 9900, 300).map((o) => ['train', o] as [string, number]),
]

function range(from: number, to: number, step: number): number[] {
  const out: number[] = []
  for (let i = from; i < to; i += step) out.push(i)
  return out
}

async function getJson(url: string): Promise<any> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(url)
    if (response.ok) return response.json()
    await Bun.sleep(2000 * 2 ** attempt)
  }
  throw new Error(`failed: ${url}`)
}

await mkdir(join(root, 'wav'), { recursive: true })
const rows: Row[] = []
for (const [split, offset] of pages) {
  const page = await getJson(`${api}&split=${split}&offset=${offset}&length=100`)
  for (const { row } of page.rows ?? []) {
    rows.push({
      id: `${split}-${row.id}`,
      split,
      speaker: row.original_speaker_id,
      session: row.session_id,
      language: row.language,
      durationS: row.duration,
      text: row.transcription,
      src: row.audio[0].src,
    })
  }
  await Bun.sleep(300)
}

// Keep a balanced sample: up to N utterances per speaker and language, spread over lengths.
const chosen: Row[] = []
const groups = new Map<string, Row[]>()
for (const row of rows) {
  if (row.language === 'mixed') continue
  const key = `${row.speaker}/${row.language}`
  groups.set(key, [...(groups.get(key) ?? []), row])
}
for (const group of groups.values()) {
  group.sort((a, b) => a.durationS - b.durationS)
  const step = Math.max(1, group.length / perSpeakerLang)
  for (let i = 0; i < group.length && chosen.length >= 0; i += step) chosen.push(group[Math.floor(i)]!)
}

let downloaded = 0
for (const row of chosen) {
  const path = join(root, 'wav', `${row.id}.wav`)
  if (await exists(path)) continue
  const response = await fetch(row.src)
  if (!response.ok) continue
  await writeFile(path, new Uint8Array(await response.arrayBuffer()))
  downloaded++
}
const index = chosen.map(({ src, ...rest }) => rest)
await writeFile(join(root, 'index.json'), JSON.stringify(index, null, 1))
console.log(`${rows.length} rows seen, ${chosen.length} chosen, ${downloaded} downloaded`)
