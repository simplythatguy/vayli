/**
 * Builds src/assets/dict/zh-dictionary.data.ts from downloaded sources.
 *
 *   bash tools/dict/fetch.sh <sources-dir>
 *   bun tools/dict/build.ts <sources-dir>
 *
 * Sources (see src/assets/dict/NOTICE.md for licences):
 *   cedict.txt            CC-CEDICT (CC BY-SA 4.0)
 *   fw_zh_cn_full.txt     FrequencyWords, OpenSubtitles 2018 zh_cn word counts (CC BY-SA 4.0)
 *   jieba_dict.txt        jieba dict.txt word counts and POS tags (MIT)
 *   hsk_old_{1..6}.json   complete-hsk-vocabulary, HSK 2.0 lists (MIT)
 */
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { packDictionary, type SourceEntry, type SourceReading } from '../../src/core/dict/pack'

const sourcesDir = process.argv[2]
if (sourcesDir === undefined) {
  console.error('usage: bun tools/dict/build.ts <sources-dir>')
  process.exit(1)
}
const appRoot = join(import.meta.dir, '..', '..')
const outFile = join(appRoot, 'src', 'assets', 'dict', 'zh-dictionary.data.ts')

// ---------------------------------------------------------------- tuning
/** Extra cost for words known only from jieba (written text), not from conversation. */
const JIEBA_PENALTY = Number(process.env.JIEBA_PENALTY ?? 2)
/** How much a dictionary phrase is preferred over its own best decomposition. */
const COMPOSITION_BONUS = Number(process.env.COMPOSITION_BONUS ?? 1.5)
/** When true, words heard in the subtitle corpus keep their measured cost. */
const BONUS_ONLY_UNHEARD = (process.env.BONUS_ONLY_UNHEARD ?? '1') === '1'
const COST_MIN = 2
const COST_STEP = 0.25
const MAX_SENSES = 4
const MAX_READING_CHARS = 140
/** Words almost never heard in conversation keep a shorter gloss. */
const RARE_COUNT = 3
const RARE_MAX_SENSES = 1
const RARE_MAX_READING_CHARS = 48

// Default reading of a character standing on its own (not inside a longer word).
const CHAR_DEFAULTS: Record<string, string> = {
  了: 'le5', 得: 'de5', 行: 'xing2', 长: 'chang2', 还: 'hai2', 觉: 'jue2', 都: 'dou1', 着: 'zhe5', 的: 'de5',
  地: 'de5', 和: 'he2', 只: 'zhi3', 为: 'wei4', 中: 'zhong1', 要: 'yao4', 好: 'hao3', 种: 'zhong3', 干: 'gan4',
  便: 'bian4', 差: 'cha4', 教: 'jiao1', 发: 'fa1', 重: 'zhong4', 数: 'shu4', 量: 'liang4', 应: 'ying1', 假: 'jia3',
  倒: 'dao4', 空: 'kong1', 当: 'dang1', 哪: 'na3', 那: 'na4', 谁: 'shei2', 血: 'xue4', 累: 'lei4', 给: 'gei3',
  没: 'mei2', 处: 'chu4', 调: 'diao4', 乐: 'le4', 相: 'xiang1', 将: 'jiang1', 看: 'kan4', 背: 'bei4', 传: 'chuan2',
  朝: 'chao2', 结: 'jie2', 系: 'xi4', 落: 'luo4', 散: 'san4', 降: 'jiang4', 弹: 'tan2', 盛: 'cheng2', 薄: 'bao2',
  少: 'shao3', 大: 'da4', 么: 'me5', 个: 'ge4', 一: 'yi1', 不: 'bu4', 啊: 'a5', 呢: 'ne5', 吗: 'ma5', 吧: 'ba5',
  嗯: 'en4', 哦: 'o4', 呀: 'ya5', 啦: 'la5', 嘛: 'ma5', 哎: 'ai1', 唉: 'ai4', 哈: 'ha1', 似: 'si4', 曾: 'ceng2',
  省: 'sheng3', 难: 'nan2', 分: 'fen1', 卷: 'juan3', 炸: 'zha4', 喝: 'he1', 冲: 'chong1', 片: 'pian4', 转: 'zhuan3',
  奇: 'qi2', 正: 'zheng4', 参: 'can1', 塞: 'sai1', 弄: 'nong4', 熟: 'shu2', 吐: 'tu3', 过: 'guo4', 喂: 'wei4',
  咱: 'zan2', 什: 'shen2', 夫: 'fu1', 家: 'jia1', 上: 'shang4', 下: 'xia4', 拉: 'la1',
  兴: 'xing4', 恶: 'e4', 扇: 'shan4', 挑: 'tiao1', 露: 'lu4', 剥: 'bao1', 削: 'xiao1', 藏: 'cang2', 尽: 'jin4',
  划: 'hua2', 华: 'hua2', 仔: 'zai3', 模: 'mo2', 角: 'jiao3', 率: 'lv4', 识: 'shi2', 圈: 'quan1', 漂: 'piao4',
  折: 'zhe2', 称: 'cheng1',
}

// Default reading of a whole word whose CC-CEDICT readings tie.
const WORD_DEFAULTS: Record<string, string> = {
  东西: 'dong1 xi5', 地道: 'di4 dao5', 大夫: 'dai4 fu5', 不是: 'bu4 shi4', 人家: 'ren2 jia5', 多少: 'duo1 shao5',
  地方: 'di4 fang5', 大意: 'da4 yi5', 兄弟: 'xiong1 di4', 好吃: 'hao3 chi1', 不得了: 'bu4 de2 liao3', 得了: 'de2 le5',
  对头: 'dui4 tou5', 实在: 'shi2 zai5', 运气: 'yun4 qi5', 生意: 'sheng1 yi5', 买卖: 'mai3 mai5', 下来: 'xia4 lai5',
  起来: 'qi3 lai5', 出来: 'chu1 lai5', 过来: 'guo4 lai5', 回来: 'hui2 lai5', 上来: 'shang4 lai5', 进来: 'jin4 lai5',
  地下: 'di4 xia4', 精神: 'jing1 shen2', 便宜: 'pian2 yi5', 还是: 'hai2 shi5', 要是: 'yao4 shi5', 得到: 'de2 dao4',
  觉得: 'jue2 de5', 长大: 'zhang3 da4', 好好: 'hao3 hao3', 只是: 'zhi3 shi4', 一会儿: 'yi1 hui4 r5', 干净: 'gan1 jing4',
  干活: 'gan4 huo2', 干嘛: 'gan4 ma2', 为了: 'wei4 le5', 因为: 'yin1 wei4', 认为: 'ren4 wei2', 一下: 'yi1 xia4',
  一点: 'yi1 dian3', 了解: 'liao3 jie3', 着急: 'zhao2 ji2', 睡着: 'shui4 zhao2', 看着: 'kan4 zhe5', 差不多: 'cha4 bu5 duo1',
  教室: 'jiao4 shi4', 头发: 'tou2 fa5', 爱好: 'ai4 hao4', 重新: 'chong2 xin1', 应该: 'ying1 gai1', 空调: 'kong1 tiao2',
  有空: 'you3 kong4', 银行: 'yin2 hang2', 不行: 'bu4 xing2', 还行: 'hai2 xing2', 音乐: 'yin1 yue4', 快乐: 'kuai4 le4',
}

// First sense to show for a reading when CC-CEDICT's order leads with a rare meaning.
const SENSE_OVERRIDES: Record<string, string> = {
  '干 gan4': 'to do; to work',
  '行 xing2': 'OK; all right; capable',
  '长 zhang3': 'to grow; chief',
  '得 dei3': 'to have to; must',
  '还 huan2': 'to give back; to return',
  '觉 jiao4': 'a sleep; a nap',
  '都 du1': 'capital city',
  '过 guo5': '(experienced action marker)',
  '地 de5': '(adverb marker) -ly',
  '只 zhi1': '(classifier for animals, one of a pair)',
  '种 zhong4': 'to plant; to grow',
  '要 yao4': 'to want; will; need to',
  '好 hao3': 'good; well; OK',
}

// Dictionary entries whose idiomatic sense is far rarer in speech than the
// two words they are made of (我去 "WTF" vs 我 去 "I go"; 坏了 "shoot!" vs 坏 了
// "broke"). Splitting them is the safer default.
const PREFER_SPLIT = new Set('我去 家的 坏了 完了 水下 到家 个人 好多 放进 没了 到了 想睡 得很'.split(' '))
const PREFER_SPLIT_PENALTY = 3

// Function words that are never coloured or counted.
const PARTICLES = new Set(
  '的 地 得 了 着 过 吗 呢 吧 啊 呀 啦 嘛 哦 噢 喔 嗯 哎 唉 哈 呗 咯 嘞 哇 么 哟 呐 嘿 诶 欸 哼 喽 啰 嗬'.split(' '),
)
// 过/得/着/地 are content words in some readings; the sentence layer decides per token.

// ---------------------------------------------------------------- read sources
function lines(path: string): string[] {
  return readFileSync(path, 'utf8').split(/\r?\n/)
}

interface RawReading {
  pinyin: string
  senses: string[]
  order: number
}

const cedict = new Map<string, RawReading[]>()
let order = 0
const cedictLine = /^(\S+) (\S+) \[([^\]]*)\] \/(.*)\/$/
for (const line of lines(join(sourcesDir, 'cedict.txt'))) {
  if (line.startsWith('#') || line.length === 0) continue
  const match = cedictLine.exec(line)
  if (match === null) continue
  const simplified = match[2]!
  const pinyin = match[3]!.replace(/·/g, ' ').replace(/\s+/g, ' ').trim()
  const senses = match[4]!.split('/').filter((sense) => sense.length > 0)
  const list = cedict.get(simplified) ?? []
  const same = list.find((reading) => reading.pinyin === pinyin)
  if (same !== undefined) {
    // Same reading from another traditional form: keep real senses ahead of "variant of".
    const merged = isVariantOnly(same.senses) ? [...senses, ...same.senses] : [...same.senses, ...senses]
    same.senses = merged
  } else list.push({ pinyin, senses, order: order++ })
  cedict.set(simplified, list)
}

const subtitleCounts = new Map<string, number>()
let subtitleTotal = 0
for (const line of lines(join(sourcesDir, 'fw_zh_cn_full.txt'))) {
  const space = line.lastIndexOf(' ')
  if (space <= 0) continue
  const count = Number(line.slice(space + 1))
  if (!Number.isFinite(count)) continue
  const word = line.slice(0, space)
  subtitleCounts.set(word, (subtitleCounts.get(word) ?? 0) + count)
  subtitleTotal += count
}

const jiebaCounts = new Map<string, number>()
const jiebaPos = new Map<string, string>()
let jiebaTotal = 0
for (const line of lines(join(sourcesDir, 'jieba_dict.txt'))) {
  const [word, countText, pos] = line.split(' ')
  if (word === undefined || countText === undefined) continue
  const count = Number(countText)
  jiebaCounts.set(word, count)
  if (pos !== undefined) jiebaPos.set(word, pos)
  jiebaTotal += count
}

const hskLevel = new Map<string, number>()
for (let level = 1; level <= 6; level++) {
  const list = JSON.parse(readFileSync(join(sourcesDir, `hsk_old_${level}.json`), 'utf8')) as { s: string }[]
  for (const item of list) if (!hskLevel.has(item.s)) hskLevel.set(item.s, level)
}

// ---------------------------------------------------------------- senses
function isVariantOnly(senses: readonly string[]): boolean {
  return senses.every((sense) => /^(old |archaic |unofficial |Japanese |erroneous )?variant of /i.test(sense) || /^used in /.test(sense))
}

function cleanSense(sense: string): string {
  return sense
    .replace(/\(?(colloquial|Taiwan|also) pr\.( \[[^\]]*\]( or \[[^\]]*\])?)?\)?/g, '')
    .replace(/[^\s|,;/()\[\]]+\|([^\s|,;/()\[\]]+)\[/g, '$1[')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\(CL:[^)]*\)/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([;,.)])/g, '$1')
    .trim()
}

const isMinorSense = (sense: string) => /^\((bound form|literary|archaic|old)\)/.test(sense)
const isVariantSense = (sense: string) => /variant of /.test(sense)

function cleanSenses(senses: readonly string[], maxSenses: number, maxChars: number): string[] {
  const cleaned = senses.filter((sense) => !/^CL:/.test(sense)).map(cleanSense).filter((sense) => sense.length > 0)
  const real = cleaned.filter((sense) => !isVariantSense(sense))
  const pool = real.length > 0 ? real : cleaned
  // A word heard on its own is never a bound form, so those senses go last.
  const ordered = [...pool.filter((sense) => !isMinorSense(sense)), ...pool.filter(isMinorSense)]
  const out: string[] = []
  let total = 0
  for (const sense of ordered) {
    if (out.includes(sense)) continue
    if (out.length > 0 && (total + sense.length > maxChars || out.length >= maxSenses)) break
    out.push(sense)
    total += sense.length
  }
  return out
}

// ---------------------------------------------------------------- reading order
const isProper = (pinyin: string) => /^[A-Z]/.test(pinyin)
const isSurnameOnly = (senses: readonly string[]) => senses.every((sense) => /^surname /.test(sense))

function readingScore(reading: RawReading): number {
  let score = 0
  if (!isProper(reading.pinyin)) score += 100
  if (isVariantOnly(reading.senses)) score -= 60
  if (isSurnameOnly(reading.senses)) score -= 40
  score += Math.min(10, reading.senses.filter((sense) => !/^CL:/.test(sense)).length)
  return score
}

// Character readings weighted by how often the compounds that use them are heard.
const charReadingWeight = new Map<string, number>()
for (const [word, readings] of cedict) {
  if (word.length < 2) continue
  const count = subtitleCounts.get(word) ?? 0
  if (count === 0) continue
  const syllables = readings[0]!.pinyin.toLowerCase().split(' ')
  if (syllables.length !== word.length) continue
  for (let i = 0; i < word.length; i++) {
    const key = word[i] + ' ' + syllables[i]
    charReadingWeight.set(key, (charReadingWeight.get(key) ?? 0) + count)
  }
}

function orderReadings(word: string, readings: RawReading[]): RawReading[] {
  const preferred = word.length === 1 ? CHAR_DEFAULTS[word] : WORD_DEFAULTS[word]
  return readings.slice().sort((a, b) => {
    if (preferred !== undefined) {
      if (a.pinyin === preferred && b.pinyin !== preferred) return -1
      if (b.pinyin === preferred && a.pinyin !== preferred) return 1
    }
    const score = readingScore(b) - readingScore(a)
    if (score !== 0) return score
    if (word.length === 1) {
      const weight =
        (charReadingWeight.get(word + ' ' + b.pinyin.toLowerCase()) ?? 0) -
        (charReadingWeight.get(word + ' ' + a.pinyin.toLowerCase()) ?? 0)
      if (weight !== 0) return weight
    }
    return a.order - b.order
  })
}

// ---------------------------------------------------------------- costs
const costs = new Map<string, number>()
const words = Array.from(cedict.keys()).sort((a, b) => a.length - b.length)
const unknownCost = -Math.log(0.5 / subtitleTotal)

function bestSplitCost(word: string): number {
  const best = new Array<number>(word.length + 1).fill(Infinity)
  best[0] = 0
  for (let i = 0; i < word.length; i++) {
    if (best[i] === Infinity) continue
    for (let j = i + 1; j <= word.length && j - i < word.length; j++) {
      const piece = word.slice(i, j)
      const cost = costs.get(piece) ?? (j - i === 1 ? unknownCost : undefined)
      if (cost === undefined) continue
      if (best[i]! + cost < best[j]!) best[j] = best[i]! + cost
    }
  }
  return best[word.length]!
}

for (const word of words) {
  const subtitle = subtitleCounts.get(word)
  const jieba = jiebaCounts.get(word)
  let cost = Infinity
  if (subtitle !== undefined && subtitle > 0) cost = -Math.log(subtitle / subtitleTotal)
  if (jieba !== undefined && jieba > 0) cost = Math.min(cost, -Math.log(jieba / jiebaTotal) + JIEBA_PENALTY)
  if (word.length > 1 && (!BONUS_ONLY_UNHEARD || subtitle === undefined)) cost = Math.min(cost, bestSplitCost(word) - COMPOSITION_BONUS)
  if (cost === Infinity) cost = unknownCost
  if (PREFER_SPLIT.has(word)) cost = Math.max(cost, bestSplitCost(word) + PREFER_SPLIT_PENALTY)
  costs.set(word, cost)
}

// ---------------------------------------------------------------- pack
const entries: SourceEntry[] = []
let droppedProper = 0
for (const word of words) {
  const raw = orderReadings(word, cedict.get(word)!)
  const heard = subtitleCounts.get(word) ?? 0
  const properOnly = raw.every((reading) => isProper(reading.pinyin))
  // Names and places nobody says in the subtitle corpus are dropped to keep the asset small.
  if (properOnly && heard === 0 && !jiebaCounts.has(word) && word.length > 1) {
    droppedProper++
    continue
  }
  const rare = heard < RARE_COUNT
  const readings: SourceReading[] = raw.map((reading) => {
    const override = SENSE_OVERRIDES[word + ' ' + reading.pinyin]
    const senses = cleanSenses(reading.senses, rare ? RARE_MAX_SENSES : MAX_SENSES, rare ? RARE_MAX_READING_CHARS : MAX_READING_CHARS)
    return { pinyin: reading.pinyin, senses: override === undefined ? senses : [override, ...senses.filter((sense) => sense !== override)] }
  })
  const pos = jiebaPos.get(word)
  entries.push({
    word,
    readings,
    cost: costs.get(word)!,
    hsk: hskLevel.get(word) ?? 0,
    particle: PARTICLES.has(word) || (word.length === 1 && (pos === 'y' || pos === 'e')),
    properOnly,
  })
}

const notice =
  'CC-CEDICT (MDBG, CC BY-SA 4.0); word counts from FrequencyWords OpenSubtitles 2018 zh_cn (Hermit Dave, CC BY-SA 4.0) and jieba dict.txt (MIT); HSK 2.0 lists from complete-hsk-vocabulary (MIT). See src/assets/dict/NOTICE.md.'
const data = packDictionary(entries, {
  costMin: COST_MIN,
  costStep: COST_STEP,
  unknownCost: Math.max(unknownCost, COST_MIN + COST_STEP * 89),
  notice,
})

const header = `// Generated by tools/dict/build.ts. Do not edit by hand.\n// ${notice}\nimport type { DictionaryData } from '../../core/dict/format'\n\n`
const body = `const data: DictionaryData = ${JSON.stringify(data)}\n\nexport default data\n`
writeFileSync(outFile, header + body)
console.log(
  JSON.stringify(
    {
      entries: entries.length,
      droppedProper,
      maxWordLength: data.words.length - 1,
      bytes: statSync(outFile).size,
      wordsChars: data.words.reduce((sum, packed) => sum + packed.length, 0),
      dataChars: data.data.length,
      subtitleTotal,
      jiebaTotal,
    },
    null,
    2,
  ),
)
