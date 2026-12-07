/**
 * English-style respelling of Mandarin syllables, written the way a travel
 * phrasebook writes them for a reader with no phonetics training:
 * 谢谢 xièxie → "sheeyeh-sheeyeh", 你好 → "nee-how", 饺子 → "jeeyow-zuh",
 * 吃 → "chur", 水 → "shway", 六 → "leo".
 *
 * Plain letters a-z only: no tone marks (the UI draws the tone from
 * `SyllableReading.tone`), no capitals, no apostrophes. Every syllable has a
 * written vowel. No consonant + y onsets ("jy", "shy-"), no letter in its
 * pinyin-only sense (x q zh c, bare e for "uh", ui iu ian ü). Where a real
 * English word sounds right it is used (how, my, high, why, way, run, sun).
 * Sounds English lacks may share a spelling (x/sh, q/ch, j/zh); the audio
 * teaches the difference. docs/learning-core.md has the table, and
 * tools/respell-check/ checks every syllable against an English
 * text-to-phoneme reading.
 */

/** What to show above a word. `respelling` is the default. */
export type ReadingAid = 'respelling' | 'pinyin' | 'both' | 'none'
export const DEFAULT_READING_AID: ReadingAid = 'respelling'

/** Initial → English spelling. x q zh share sh ch j: English has none of them. */
export const INITIALS: Readonly<Record<string, string>> = {
  b: 'b', p: 'p', m: 'm', f: 'f', d: 'd', t: 't', n: 'n', l: 'l', g: 'g', k: 'k', h: 'h',
  j: 'j', q: 'ch', x: 'sh', zh: 'j', ch: 'ch', sh: 'sh', r: 'r', z: 'z', c: 'ts', s: 's', '': '',
}

/**
 * Final → English spelling. `alone` is used when the syllable has no initial
 * (after undoing the y/w spellings), `afterInitial` after a consonant if it
 * differs. Finals are in their full form (iou, uei, uen, ü…).
 */
export const FINALS: Readonly<Record<string, { readonly alone: string; readonly afterInitial?: string }>> = {
  a: { alone: 'ah' },
  o: { alone: 'oh', afterInitial: 'aw' },
  e: { alone: 'uh' },
  ê: { alone: 'eh' },
  ai: { alone: 'eye', afterInitial: 'ye' }, // as in bye, dye, rye. The owner read 'zai' as 'zay'; a speech tool reads 'zigh' as 'zig' but 'zye' right
  ei: { alone: 'eigh', afterInitial: 'ay' },
  ao: { alone: 'ao' },
  ou: { alone: 'oh' },
  an: { alone: 'ahn' },
  en: { alone: 'un' },
  ang: { alone: 'ahng' },
  eng: { alone: 'ung' },
  ong: { alone: 'oong' },
  er: { alone: 'ar' },
  i: { alone: 'ee' },
  ia: { alone: 'yah', afterInitial: 'eeyah' },
  io: { alone: 'yoh' },
  ie: { alone: 'yeh', afterInitial: 'eeyeh' },
  iao: { alone: 'yow', afterInitial: 'eeyow' },
  iou: { alone: 'yo', afterInitial: 'eo' },
  ian: { alone: 'yen', afterInitial: 'eeyen' },
  in: { alone: 'yin', afterInitial: 'in' },
  iang: { alone: 'yahng', afterInitial: 'eeyahng' },
  ing: { alone: 'ying', afterInitial: 'ing' },
  iong: { alone: 'yoong', afterInitial: 'eeyoong' },
  u: { alone: 'woo', afterInitial: 'oo' },
  ua: { alone: 'wah' },
  uo: { alone: 'woh' },
  uai: { alone: 'why', afterInitial: 'wye' },
  uei: { alone: 'way' },
  uan: { alone: 'wahn' },
  uen: { alone: 'wun' },
  uang: { alone: 'wahng' },
  ueng: { alone: 'wung' },
  ü: { alone: 'yoo', afterInitial: 'ue' },
  üe: { alone: 'yueh', afterInitial: 'weh' },
  üan: { alone: 'yuen', afterInitial: 'wen' },
  ün: { alone: 'yoon', afterInitial: 'oon' },
}

/**
 * The buzzing vowel after zh ch sh r sounds like the "ur" of "church"; after
 * z c s it is closest to "uh". Each spelling has a written vowel.
 */
const BUZZ: Readonly<Record<string, string>> = { zh: 'jur', ch: 'chur', sh: 'shur', r: 'rur', z: 'zuh', c: 'tsuh', s: 'suh' }

/**
 * Real English words, or plainer spellings, that read better than the rule
 * gives for that syllable. Each one is checked by tools/respell-check.
 */
const WORDS: Readonly<Record<string, string>> = {
  hao: 'how', nao: 'now', chao: 'chow', pao: 'pow',
  bai: 'by', pai: 'pie', mai: 'my', dai: 'die', tai: 'tie', nai: 'nigh', lai: 'lie', gai: 'guy', hai: 'high', shai: 'shy', sai: 'sigh',
  qu: 'chew', xu: 'shoe', zheng: 'juhng',
}

/** Interjections that are not initial + final, and the erhua suffix. */
const SPECIAL: Readonly<Record<string, string>> = { m: 'um', n: 'un', ng: 'ung', hm: 'hum', hng: 'hung', r: 'r' }

const Y_FORMS: Readonly<Record<string, string>> = {
  yi: 'i', ya: 'ia', yo: 'io', ye: 'ie', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing',
  yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün',
  wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ueng',
}

const SHORT_FINALS: Readonly<Record<string, string>> = { iu: 'iou', ui: 'uei', un: 'uen' }

/** Splits a toneless pinyin syllable into initial and full final. Undefined if it is not pinyin. */
export function splitSyllable(base: string): { initial: string; final: string } | undefined {
  const lower = base.toLowerCase()
  if (Y_FORMS[lower] !== undefined) return { initial: '', final: Y_FORMS[lower]! }
  let initial = ''
  for (const candidate of ['zh', 'ch', 'sh']) if (lower.startsWith(candidate)) initial = candidate
  if (initial === '' && /^[bpmfdtnlgkhjqxrzcs]/.test(lower) && lower.length > 1) initial = lower.charAt(0)
  let final = lower.slice(initial.length)
  if ((initial === 'j' || initial === 'q' || initial === 'x') && final.startsWith('u')) final = 'ü' + final.slice(1)
  final = SHORT_FINALS[final] ?? final
  if (final === 'i' && BUZZ[initial] !== undefined) return { initial, final: '-i' }
  if (FINALS[final] === undefined) return undefined
  return { initial, final }
}

/**
 * English has no "lw", "nw" or "rw" at the start of a word, and a reader puts a
 * vowel between them ("luh-woh"). After l n r the w-glide is written "oo":
 * 乱 luàn → "loowahn", 软 ruǎn → "roowahn".
 */
const OO_BEFORE_W = new Set(['l', 'n', 'r'])

function spell(lower: string): string | undefined {
  const fixed = WORDS[lower] ?? SPECIAL[lower]
  if (fixed !== undefined) return fixed
  const parts = splitSyllable(lower)
  if (parts === undefined) return undefined
  if (parts.final === '-i') return BUZZ[parts.initial]!
  const final = FINALS[parts.final]!
  if (parts.initial === '') return final.alone
  const rest = final.afterInitial ?? final.alone
  return INITIALS[parts.initial]! + (OO_BEFORE_W.has(parts.initial) && rest.startsWith('w') ? 'oo' : '') + rest
}

const cache = new Map<string, string>()

/**
 * Respelling of one toneless pinyin syllable: "xie" → "sheeyeh", "Zhong" →
 * "joong". Non-pinyin input (Latin letters, digits) comes back unchanged.
 */
export function respellSyllable(base: string): string {
  const cached = cache.get(base)
  if (cached !== undefined) return cached
  const out = spell(base.toLowerCase().replace(/v/g, 'ü')) ?? base
  cache.set(base, out)
  return out
}

/**
 * Joins the syllables of one word with hyphens. An erhua "r" attaches to the
 * syllable before it and replaces a final n (一点儿 → "ee-deeyer", 玩儿 → "wahr").
 */
export function joinRespelling(parts: readonly { readonly base: string; readonly respelling: string }[]): string {
  let out = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (i > 0 && part.base === 'r') {
      if (out.endsWith('n') && !out.endsWith('ng')) out = out.slice(0, -1)
      if (!out.endsWith('r')) out += 'r'
      continue
    }
    if (i > 0) out += '-'
    out += part.respelling
  }
  return out
}

/** Every syllable of standard Mandarin (toneless pinyin), plus erhua "r" and the interjections m n ng hm hng ê. */
export const MANDARIN_SYLLABLES: readonly string[] = (
  'a o e ê ai ei ao ou an en ang eng er ' +
  'yi ya yo ye yao you yan yin yang ying yong wu wa wo wai wei wan wen wang weng yu yue yuan yun ' +
  'ba bo bai bei bao ban ben bang beng bi bie biao bian bin bing bu ' +
  'pa po pai pei pao pou pan pen pang peng pi pie piao pian pin ping pu ' +
  'ma mo me mai mei mao mou man men mang meng mi mie miao miu mian min ming mu ' +
  'fa fo fei fou fan fen fang feng fu ' +
  'da de dai dei dao dou dan den dang deng dong di dia die diao diu dian ding du duo dui duan dun ' +
  'ta te tai tei tao tou tan tang teng tong ti tie tiao tian ting tu tuo tui tuan tun ' +
  'na ne nai nei nao nou nan nen nang neng nong ni nie niao niu nian nin niang ning nu nuo nuan nü nüe ' +
  'la lo le lai lei lao lou lan lang leng long li lia lie liao liu lian lin liang ling lu luo luan lun lü lüe ' +
  'ga ge gai gei gao gou gan gen gang geng gong gu gua guo guai gui guan gun guang ' +
  'ka ke kai kei kao kou kan ken kang keng kong ku kua kuo kuai kui kuan kun kuang ' +
  'ha he hai hei hao hou han hen hang heng hong hu hua huo huai hui huan hun huang ' +
  'ji jia jie jiao jiu jian jin jiang jing jiong ju jue juan jun ' +
  'qi qia qie qiao qiu qian qin qiang qing qiong qu que quan qun ' +
  'xi xia xie xiao xiu xian xin xiang xing xiong xu xue xuan xun ' +
  'zha zhe zhi zhai zhei zhao zhou zhan zhen zhang zheng zhong zhu zhua zhuo zhuai zhui zhuan zhun zhuang ' +
  'cha che chi chai chao chou chan chen chang cheng chong chu chua chuo chuai chui chuan chun chuang ' +
  'sha she shi shai shei shao shou shan shen shang sheng shu shua shuo shuai shui shuan shun shuang ' +
  're ri rao rou ran ren rang reng rong ru rua ruo rui ruan run ' +
  'za ze zi zai zei zao zou zan zen zang zeng zong zu zuo zui zuan zun ' +
  'ca ce ci cai cao cou can cen cang ceng cong cu cuo cui cuan cun ' +
  'sa se si sai sao sou san sen sang seng song su suo sui suan sun ' +
  'r m n ng hm hng'
).split(' ')

/**
 * The lines to draw above a word for a reading-aid setting, top first:
 * `both` gives the respelling with pinyin under it; `none` gives nothing.
 */
export function readingAidLines(word: { readonly respelling: string; readonly pinyin: string }, aid: ReadingAid): string[] {
  const lines =
    aid === 'respelling' ? [word.respelling] : aid === 'pinyin' ? [word.pinyin] : aid === 'both' ? [word.respelling, word.pinyin] : []
  return lines.filter((line) => line.length > 0)
}
