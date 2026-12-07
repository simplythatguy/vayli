import type { Tone } from './pinyin'

/**
 * English-style respelling of Mandarin syllables ("sound it out"), for a
 * reader who knows English spelling and no pinyin: 谢谢 xièxie → "shyèh-shyeh",
 * 你好 → "née-hǒw", 吃 chī → "chr̄".
 *
 * One rule set, built from initial + final (docs/learning-core.md has the
 * full table). No letter keeps a pinyin-only sound: x q zh c never appear,
 * "uh" is spelled out, and ui / iu / ian are written as they sound.
 */

/** What to show above a word. `respelling` is the default. */
export type ReadingAid = 'respelling' | 'pinyin' | 'both' | 'none'
export const DEFAULT_READING_AID: ReadingAid = 'respelling'

/** Initial → English spelling. */
export const INITIALS: Readonly<Record<string, string>> = {
  b: 'b', p: 'p', m: 'm', f: 'f', d: 'd', t: 't', n: 'n', l: 'l', g: 'g', k: 'k', h: 'h',
  j: 'j', q: 'ch', x: 'sh', zh: 'j', ch: 'ch', sh: 'sh', r: 'r', z: 'dz', c: 'ts', s: 's', '': '',
}

/**
 * Final → English spelling. `*` follows the letter that carries the tone mark.
 * `afterInitial` is used when the final follows a consonant, if it differs.
 * Finals are in their full form (iou, uei, uen, ü…), after undoing the y/w spellings.
 */
export const FINALS: Readonly<Record<string, { readonly alone: string; readonly afterInitial?: string }>> = {
  a: { alone: 'a*h' },
  o: { alone: 'a*w' },
  e: { alone: 'u*h' },
  ê: { alone: 'e*h' },
  ai: { alone: 'e*ye', afterInitial: 'y*e' },
  ei: { alone: 'a*y' },
  ao: { alone: 'o*w' },
  ou: { alone: 'o*h' },
  an: { alone: 'a*hn' },
  en: { alone: 'u*n' },
  ang: { alone: 'a*hng' },
  eng: { alone: 'u*ng' },
  ong: { alone: 'o*ong' },
  er: { alone: 'a*r' },
  i: { alone: 'e*e' },
  ia: { alone: 'ya*h' },
  io: { alone: 'ya*w' },
  ie: { alone: 'ye*h' },
  iao: { alone: 'yo*w' },
  iou: { alone: 'yo*h' },
  ian: { alone: 'ye*n' },
  in: { alone: 'e*en' },
  iang: { alone: 'ya*hng' },
  ing: { alone: 'e*eng' },
  iong: { alone: 'yo*ong' },
  u: { alone: 'wo*o', afterInitial: 'o*o' },
  ua: { alone: 'wa*h' },
  uo: { alone: 'wa*w' },
  uai: { alone: 'wy*e' },
  uei: { alone: 'wa*y' },
  uan: { alone: 'wa*hn' },
  uen: { alone: 'wu*n' },
  uang: { alone: 'wa*hng' },
  ueng: { alone: 'wu*ng' },
  ü: { alone: 'ye*w' },
  üe: { alone: 'ywe*h' },
  üan: { alone: 'ywe*n' },
  ün: { alone: 'ye*wn' },
}

/**
 * The "buzzing" vowel after zh ch sh r z c s has no English letter. It is
 * written as the consonant it sounds like (zhi "jr", ri "rr", si "ss", zi "dz",
 * ci "ts"), and the tone mark sits on the last letter.
 */
const BUZZ: Readonly<Record<string, string>> = { zh: 'r', ch: 'r', sh: 'r', r: 'r', z: '', c: '', s: 's' }

/** Interjections and suffixes that are not initial + final. */
const SPECIAL: Readonly<Record<string, string>> = { m: 'm*', n: 'n*', ng: 'ng*', hm: 'hm*', hng: 'hng*', r: 'r', er: 'a*r', ê: 'e*h' }

const Y_FORMS: Readonly<Record<string, string>> = {
  yi: 'i', ya: 'ia', yo: 'io', ye: 'ie', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing',
  yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün',
  wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ueng',
}

const SHORT_FINALS: Readonly<Record<string, string>> = { iu: 'iou', ui: 'uei', un: 'uen', ün: 'ün' }

const COMBINING: Readonly<Record<number, string>> = { 1: '̄', 2: '́', 3: '̌', 4: '̀' }

/**
 * Precomposed letters for tones 1-4, so no Unicode normalisation is needed at
 * runtime (String.prototype.normalize depends on Intl in some Hermes builds).
 * Letters missing here get a combining mark.
 */
const PRECOMPOSED: Readonly<Record<string, readonly [string, string, string, string]>> = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  y: ['ȳ', 'ý', 'y̌', 'ỳ'],
  r: ['r̄', 'ŕ', 'ř', 'r̀'],
  s: ['s̄', 'ś', 'š', 's̀'],
  z: ['z̄', 'ź', 'ž', 'z̀'],
  n: ['n̄', 'ń', 'ň', 'ǹ'],
  m: ['m̄', 'ḿ', 'm̌', 'm̀'],
  g: ['ḡ', 'ǵ', 'ǧ', 'g̀'],
}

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

function applyMark(template: string, tone: Tone): string {
  const star = template.indexOf('*')
  const plain = template.replace('*', '')
  if (tone < 1 || tone > 4) return plain
  const at = (star < 0 ? plain.length : star) - 1
  const letter = plain.charAt(at)
  const withMark = PRECOMPOSED[letter]?.[tone - 1] ?? letter + COMBINING[tone]
  return plain.slice(0, at) + withMark + plain.slice(at + 1)
}

function template(base: string): string | undefined {
  const lower = base.toLowerCase()
  if (SPECIAL[lower] !== undefined) return SPECIAL[lower]
  const parts = splitSyllable(base)
  if (parts === undefined) return undefined
  const initial = INITIALS[parts.initial]!
  if (parts.final === '-i') return initial + BUZZ[parts.initial]! + '*'
  const final = FINALS[parts.final]!
  return initial + (parts.initial === '' ? final.alone : (final.afterInitial ?? final.alone))
}

const cache = new Map<string, string>()

/**
 * Respelling of one syllable with its tone mark: ("xie", 4) → "shyèh".
 * Non-pinyin input (Latin letters, digits) comes back unchanged.
 */
export function respellSyllable(base: string, tone: Tone): string {
  const key = base + tone
  const cached = cache.get(key)
  if (cached !== undefined) return cached
  const shape = template(base)
  let out = shape === undefined ? base : applyMark(shape, tone)
  if (shape !== undefined && base.charAt(0) !== base.charAt(0).toLowerCase()) out = out.charAt(0).toUpperCase() + out.slice(1)
  cache.set(key, out)
  return out
}

/** Respelling without tone marks: "xie" → "shyeh". */
export function respellPlain(base: string): string {
  return respellSyllable(base, 5)
}

/** Joins the syllables of one word: hyphens between syllables, an erhua "r" attaches to the one before. */
export function joinRespelling(parts: readonly { readonly base: string; readonly respelling: string }[]): string {
  let out = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (i > 0) out += part.base === 'r' ? '' : '-'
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
