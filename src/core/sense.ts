/**
 * A word's meaning in its sentence, short enough for one line: the sense the
 * sentence uses rather than the dictionary's first gloss (他 "he", 要 "to
 * want" or "will", 了 by where it sits). Offline: context rules for common
 * words with several uses, then the turn's English translation as evidence
 * (the sense whose words appear in it), then the dictionary's first usable
 * sense. See docs/learning-core.md, "Calm transcript".
 */
import { isQuality, type AnnotatedToken } from './annotate'
import type { Dictionary } from './dict/dictionary'
import { COMMON_SURNAMES, isAddressWord, nameParts, numberValue } from './segment'

/** Where a meaning came from: Gemini's refinement, a context rule, the translation, or the dictionary's first sense. */
export type MeaningSource = 'gemini' | 'rule' | 'translation' | 'dictionary'

export interface SentenceMeaning {
  /** One line of English, e.g. "to want", "will; going to", "(completed action)". "" for punctuation, Latin and digits. */
  readonly meaning: string
  readonly source: MeaningSource
}

/** Longest meaning returned (characters); longer senses are cut at a word boundary. */
export const MAX_MEANING_LENGTH = 28

// ---------------------------------------------------------------------------
// English side: the translation as a set of word stems.

const IRREGULAR: Record<string, string> = {
  ate: 'eat', eaten: 'eat', went: 'go', gone: 'go', goes: 'go', bought: 'buy', made: 'make', did: 'do', does: 'do', done: 'do',
  said: 'say', came: 'come', took: 'take', taken: 'take', saw: 'see', seen: 'see', left: 'leave', got: 'get', gotten: 'get',
  gave: 'give', given: 'give', thought: 'think', told: 'tell', slept: 'sleep', ran: 'run', had: 'have', has: 'have',
  was: 'be', were: 'be', is: 'be', are: 'be', am: 'be', been: 'be', brought: 'bring', caught: 'catch', felt: 'feel',
  found: 'find', forgot: 'forget', forgotten: 'forget', heard: 'hear', kept: 'keep', knew: 'know', known: 'know', lost: 'lose',
  meant: 'mean', met: 'meet', paid: 'pay', sent: 'send', sat: 'sit', spent: 'spend', stood: 'stand', taught: 'teach',
  understood: 'understand', woke: 'wake', wore: 'wear', won: 'win', wrote: 'write', written: 'write', drank: 'drink', drunk: 'drink',
  children: 'child', people: 'person', men: 'man', women: 'woman', dishes: 'dish', clothes: 'clothes', gonna: 'going', wanna: 'want',
}

function stem(word: string): string {
  const w = word.toLowerCase()
  let base = IRREGULAR[w] ?? suffixless(w)
  if (base.length > 2 && base.endsWith('e')) base = base.slice(0, -1)
  return base
}

function suffixless(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && w.endsWith('ing')) return undouble(w.slice(0, -3))
  if (w.length > 3 && w.endsWith('ed')) return undouble(w.slice(0, -2))
  if (w.length > 3 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -2)
  if (w.length > 2 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

function undouble(base: string): string {
  const n = base.length
  if (n > 2 && base.charCodeAt(n - 1) === base.charCodeAt(n - 2) && !'aeiouls'.includes(base.charAt(n - 1))) return base.slice(0, -1)
  return base
}

/** Lower-case words of an English sentence with contractions opened ("he'll" → he will). */
function englishWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/n't\b/g, ' not')
    .replace(/'ll\b/g, ' will')
    .replace(/'re\b/g, ' are')
    .replace(/'m\b/g, ' am')
    .replace(/'d\b/g, ' would')
    .replace(/'ve\b/g, ' have')
    .replace(/'s\b/g, ' is')
    .split(/[^a-z]+/)
    .filter((word) => word.length > 0)
}

/** Translation stems, cached for the last few translations (a finger slides along one line). */
class Translation {
  readonly text: string
  readonly lower: string
  readonly stems: ReadonlySet<string>
  constructor(text: string) {
    this.text = text
    this.lower = ' ' + englishWords(text).join(' ') + ' '
    this.stems = new Set(englishWords(text).map(stem))
  }
  /** Whole-word (or phrase) test on the opened-up lower-case text. */
  has(pattern: RegExp): boolean {
    return pattern.test(this.lower)
  }
}

const translations = new Map<string, Translation>()
function translationOf(text: string): Translation {
  let hit = translations.get(text)
  if (hit === undefined) {
    hit = new Translation(text)
    if (translations.size > 32) translations.clear()
    translations.set(text, hit)
  }
  return hit
}

// ---------------------------------------------------------------------------
// Dictionary side: senses cleaned for one line.

const FUNCTION_WORDS = new Set([
  'to', 'a', 'an', 'the', 'of', 'sb', 'sth', 'someone', 'something', 'one', 'oneself', 'etc', 'and', 'or', 'be', 'in', 'on', 'at',
  'for', 'with', 'by', 'from', 'up', 'out', 'as', 'that', 'this', 'it', 'used', 'usu', 'esp', 'e', 'g', 'i', 's', 'certain', 'some',
])

/** Content-word stems of an English gloss, brackets left out: "to eat one's fill" → eat, fill. For comparing glosses. */
export function contentStems(text: string): string[] {
  return englishWords(text.replace(/\([^)]*\)/g, ' '))
    .filter((word) => !FUNCTION_WORDS.has(word))
    .map(stem)
    .filter((word) => !FUNCTION_WORDS.has(word))
}

/** CC-CEDICT's own mark on a vulgar sense: "to fuck (vulgar)", "(vulgar, offensive) …", "(taboo curse) …". */
export const VULGAR_MARK = /\s*\((?:[^()]*\b)?(?:vulgar|taboo)\b[^()]*\)\s*/i
/**
 * English obscenities CC-CEDICT does not always mark: 鸡巴 "dick", 法克 "fuck (loanword)", 屁话 "bullshit". Lower case
 * only, so names stay ("Moby Dick", 迪克 "Dick"); "bitching" in an explanation (真香) and "pussy willow" are not.
 */
const OBSCENE = /\b([Ff]uck\w*|[Mm]otherfuck\w*|cunt|twat|wank\w*|dick|dickhead|pussy(?! willow)|shit|shits|shitty|bullshit|bitch|bitches|asshole|slut|sluts|whore|whores|schlong)\b/
/** The first sense the dictionary build gives a reading whose every sense is vulgar (肏, 草 cào). */
export const VULGAR_WORD = '(vulgar word)'
/**
 * A sense, or one part of it between ";", not to show under a word: marked vulgar, or using an obscenity. The build
 * puts them last and marks them "(vulgar)" (tools/dict/build.ts, `markVulgar`); the line never shows one (the app is
 * for all audiences). A mark covers its whole sense; an obscenity only its part (拉屎 "to defecate; to shit").
 */
export const isVulgar = (sense: string): boolean => VULGAR_MARK.test(sense) || OBSCENE.test(sense)

/** A sense's parts that may be shown, and the vulgar rest: "to defecate; to shit; to crap" → "to defecate", "to shit". */
export function splitVulgar(sense: string): { readonly clean: string | undefined; readonly vulgar: string | undefined } {
  if (VULGAR_MARK.test(sense)) return { clean: undefined, vulgar: sense.replace(VULGAR_MARK, ' ').replace(/\s+/g, ' ').trim() }
  if (!OBSCENE.test(sense)) return { clean: sense, vulgar: undefined }
  const parts = sense.split('; ')
  const clean = parts.filter((part) => !OBSCENE.test(part))
  const vulgar = parts.filter((part) => OBSCENE.test(part))
  return { clean: clean.length === 0 ? undefined : clean.join('; '), vulgar: vulgar.join('; ') }
}

/** Senses that are not a meaning a learner wants under a word in conversation. */
const UNUSABLE = /^(surname|variant of|old variant|abbr\.?|abbreviation|used in|see |cl:|taiwan pr|also pr|erhua variant|japanese|korean|\(tw\)|\(old\)|\(archaic\)|\(onom\.\))/i
const CLASSIFIER = /^\(?classifier\b/i
const BOUND = /^\((bound form|literary|dialect|archaic|old|tw|coll\.)\)/i
/** A sense that lives only inside set words: "to swim (used mostly in 会水 and 水性)". */
const RESTRICTED = /\bused (mostly|only|chiefly|mainly) in\b/i

interface Alternative {
  /** Display text, e.g. "to want". */
  readonly text: string
  /** Content stems for matching against the translation. */
  readonly stems: readonly string[]
  /** True when only function words remain (给 "for"): weak evidence. */
  readonly weak: boolean
  /** From a bound, literary or dialect sense, or one used only in set words ("to swim (used mostly in 会水)"): used only on evidence. */
  readonly marked: boolean
  readonly classifier: boolean
  /** Which dictionary sense it came from: alternatives of one sense are synonyms ("to buy; to purchase"). */
  readonly sense: number
}

function display(text: string): string {
  return shorten(plainMeaning(text))
}

/** A bracket inside a sense that holds only whose it is: "to be (sb's or sth's) turn" keeps "sb's", not "to be turn". */
const POSSESSIVE_BRACKET = /(?<=\w)\s*\(((?:sb|sth|one|someone|something)'s)(?: (?:or|and) (?:sb|sth|one|someone|something)'s)?( own)?\)\s*(?=\w)/g

/**
 * One sense as it is shown under a word, before any cut: brackets left out (a bracket of only whose it is is kept
 * unbracketed), "sb" and "sth" spelled out. The dictionary build uses it to keep every shown sense within one line
 * (tools/dict/build.ts, `shortHead`).
 */
export function plainMeaning(text: string): string {
  let out = text.replace(POSSESSIVE_BRACKET, ' $1$2 ').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  if (out.length === 0) {
    // The whole sense is a note in brackets: "(completed action marker)".
    const inner = text.replace(/^\s*\(|\)\s*$/g, '').trim()
    out = inner.length === 0 ? text.trim() : `(${inner})`
  }
  return out.replace(/\bsb's\b/g, "someone's").replace(/\bsb\b/g, 'someone').replace(/\bsth\b/g, 'something')
}

function shorten(text: string): string {
  if (text.length <= MAX_MEANING_LENGTH) return text
  const cut = text.lastIndexOf(' ', MAX_MEANING_LENGTH - 1)
  return (cut > 8 ? text.slice(0, cut) : text.slice(0, MAX_MEANING_LENGTH - 1)).replace(/[,;:]$/, '') + '…'
}

const alternativesCache = new Map<string, readonly Alternative[]>()

/** Every sense alternative of one reading ("to want; will" → "to want", "will"), cleaned. */
function alternatives(senses: readonly string[], key: string): readonly Alternative[] {
  const cached = alternativesCache.get(key)
  if (cached !== undefined) return cached
  const out: Alternative[] = []
  for (const [index, sense] of senses.entries()) {
    const marked = BOUND.test(sense.trim()) || RESTRICTED.test(sense)
    for (const raw of sense.split(';')) {
      const part = raw.trim()
      if (part.length === 0 || UNUSABLE.test(part) || UNUSABLE.test(sense.trim()) || (sense !== VULGAR_WORD && (VULGAR_MARK.test(sense) || isVulgar(part)))) continue
      const text = display(part)
      // "(used in place names) River" leaves "... River": not a meaning.
      if (text.length === 0 || /^(\.\.\.|…)/.test(text) || out.some((alternative) => alternative.text === text)) continue
      const words = englishWords(part.replace(/\([^)]*\)/g, ' '))
      const content = words.filter((word) => !FUNCTION_WORDS.has(word)).map(stem)
      const weak = content.length === 0
      out.push({ text, stems: weak ? words.map(stem) : content, weak, marked, classifier: CLASSIFIER.test(part) || CLASSIFIER.test(sense.trim()), sense: index })
    }
  }
  if (alternativesCache.size > 4096) alternativesCache.clear()
  alternativesCache.set(key, out)
  return out
}

// ---------------------------------------------------------------------------
// Context.

interface Context {
  readonly tokens: readonly AnnotatedToken[]
  readonly index: number
  readonly token: AnnotatedToken
  readonly prev: AnnotatedToken | undefined
  readonly next: AnnotatedToken | undefined
  /** The next learnable word in the clause, skipping 一下 了 个 着 过. */
  readonly object: AnnotatedToken | undefined
  /** No word follows in the clause. */
  readonly clauseEnd: boolean
  /** No word precedes in the clause. */
  readonly clauseStart: boolean
  /** Words after this one in the clause. */
  readonly after: readonly AnnotatedToken[]
  /** Words before this one in the clause, in order. */
  readonly before: readonly AnnotatedToken[]
  /** The previous word touches this one (no space): a verb + complement pair (吃完, 关上). */
  readonly attached: boolean
  readonly translation: Translation
  readonly dictionary: Dictionary
}

const isBreak = (token: AnnotatedToken | undefined) => token === undefined || token.kind === 'punct'
const SKIP_TO_OBJECT = new Set(['一下', '了', '个', '着', '过', '一个', '这个', '那个'])
const PRONOUNS = new Set(['我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '咱们', '您', '大家', '自己', '谁'])
const NUMERALS = /^[零〇一二三四五六七八九十百千万两几半\d]+$/
const NEGATION = /^(不|没|没有|别|不要|不用|不会|不能|不想)$/
/** Helping and mental verbs: what follows them is a second verb, never a complement (要来 "want to come"). */
const AUXILIARY = new Set('要 想 会 能 可以 应该 应 该 得 打算 准备 喜欢 爱 敢 愿意 需要 必须 让 叫 请 帮 给 开始 继续 觉得 知道 说 告诉 希望 记得 忘 忘了 是 有 在 去 来 别 不 没 也 都 就 还 又 再 才'.split(' '))
/** A verb (its everyday sense is "to …") that can take a result or direction after it. */
const isVerb = (token: AnnotatedToken | undefined): token is AnnotatedToken =>
  token !== undefined && token.learnable && !AUXILIARY.has(token.text) && token.gloss.startsWith('to ')
/** Verbs of moving or carrying, which take 来 去 回 进 出 起 after them (拿来, 带回, 搬进). */
const MOTION = /^(拿|带|送|寄|搬|跑|走|回|进|出|上|下|过|买|借|传|递|扔|放|叫|接|拉|推|抱|开|飞|爬|跳|站|坐|穿|找|取|捡|提|收|端|抬|扛|运|捎|退|发|还|交)/
/** What a word means right after a verb (a result or direction complement): 吃完, 做好, 买到, 关上, 坐下, 拿来. */
/** What is poured (倒水, 垃圾倒了吗), and where pouring sends it (倒进碗里, 倒在杯子里, 倒掉): see the 倒 rule. */
const POURED = /^(水|茶|汤|酒|垃圾|咖啡|牛奶|饮料|油|开水|热水|冷水|果汁|奶|啤酒|可乐)$/
const POURED_TO = /^(进|出|在|到|上|下|掉|满|完|好|回|入|给|出来|进去|下去)$/
const RESULT: Record<string, string> = {
  完: '(finished)',
  好: '(done; ready)',
  到: '(reached; managed to)',
  见: '(see; hear)',
  懂: '(understood)',
  掉: '(away; off)',
  住: '(firmly; to hold)',
  错: '(wrongly)',
  对: '(correctly)',
  光: '(all gone)',
  坏: '(broken)',
  满: '(full)',
  开: '(open; apart)',
  上: '(on; closed; up)',
  下: '(down)',
  走: '(away)',
  清楚: '(clearly)',
  干净: '(clean)',
  饱: '(full)',
  碎: '(to pieces)',
  醒: '(awake)',
  湿: '(wet; soaked)',
  脏: '(dirty)',
  破: '(broken; torn)',
  熟: '(cooked; done)',
  // Round 9 fixes (council A6): 开不动, 搬不动, 走不动: can't move it, or can't go on (too heavy, too tired, broken).
  不动: "(can't; too heavy or tired)",
}
const DIRECTION: Record<string, string> = { 来: '(here; this way)', 去: '(there; away)', 回: '(back)', 进: '(in)', 出: '(out)', 起: '(up)', 回来: '(back here)', 回去: '(back there)', 过来: '(over here)', 过去: '(over there)', 起来: '(up; start to)', 出来: '(out)', 下来: '(down)', 下去: '(down; on)', 上来: '(up here)', 进来: '(in here)', 进去: '(in there)' }
/** Time words that put 再 "then": 等一下我们再吃, 吃完再走. */
const LATER = /等|一会|待会|以后|之后|回头|明天|晚点|下次|先|完|了/
const PERIOD = /^(个|次|周|星期|礼拜|月|回|年|半年|辈子)/

function contextOf(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number, translation: Translation): Context {
  const token = tokens[index]!
  let prev: AnnotatedToken | undefined
  for (let i = index - 1; i >= 0; i--) {
    if (tokens[i]!.kind === 'space') continue
    prev = tokens[i]
    break
  }
  const after: AnnotatedToken[] = []
  for (let i = index + 1; i < tokens.length; i++) {
    const t = tokens[i]!
    if (t.kind === 'space') continue
    if (t.kind === 'punct') break
    after.push(t)
  }
  const before: AnnotatedToken[] = []
  for (let i = index - 1; i >= 0; i--) {
    const t = tokens[i]!
    if (t.kind === 'space') continue
    if (t.kind === 'punct') break
    before.unshift(t)
  }
  const next = after[0]
  const object = after.find((t) => t.learnable && !SKIP_TO_OBJECT.has(t.text))
  const previous = isBreak(prev) ? undefined : prev
  return {
    tokens,
    index,
    token,
    prev: previous,
    next,
    object,
    clauseEnd: after.every((t) => t.particle),
    clauseStart: isBreak(prev),
    after,
    before,
    attached: previous !== undefined && previous.end === token.start,
    translation,
    dictionary,
  }
}

type Rule = (c: Context) => string | undefined

/** Matches an "-ing" verb in the translation (not thing, morning, …). */
const PROGRESSIVE = /\b(?!(?:thing|something|nothing|anything|everything|morning|evening|ceiling|building|king|ring|sing|bring|spring|string|wing|darling|during|ping)\b)[a-z]{2,}ing\b/

const PARTICLES: Record<string, Rule> = {
  了: (c) => {
    // 吃得了, 去得了: can manage it (liǎo, after a verb and 得).
    if (c.token.numbered === 'liao3') return '(can; manage to)'
    if (!c.clauseEnd) return '(completed action)'
    // 你吃了吗？ 你吃了没？ asks whether it was done.
    if (c.next !== undefined && /^(吗|没|没有|么)$/.test(c.next.text)) return '(completed action)'
    const before = c.before.map((t) => t.text)
    if (before.includes('太')) return '(so…!)'
    // 快过期了, 要下雨了: about to. Not 要 inside "what you want" (你要的东西我买到了: 要 + 的).
    // 马上就好了, 马上就到了: right away, so about to.
    if (c.before.some((t, i) => (/^(快|快要|就要|要)$/.test(t.text) && c.before[i + 1]?.text !== '的') || (t.text === '马上' && c.before[i + 1]?.text === '就'))) return '(about to happen)'
    // 我得走了, 该睡觉了: what has to happen now, not done.
    if (c.before.some((t) => (t.text === '得' && t.numbered === 'dei3') || /^(该|应该|必须)$/.test(t.text))) return '(change: now)'
    if (c.prev !== undefined && c.attached && (/^(完|好|到|掉|光|走)$/.test(c.prev.text) || isVerbResult(c.dictionary, c.prev.text))) return '(completed action)'
    // After a result said right after its verb (洗干净了, 擦干了, 摔坏了): the action is done, not a change of state.
    const verb = c.before[c.before.length - 2]
    // 走不动了, 开不动了: "can't … any more" is a change, not something done (round 9 fixes).
    if (c.prev !== undefined && c.attached && RESULT[c.prev.text] !== undefined && !c.prev.text.startsWith('不') && isVerb(verb) && verb.end === c.prev.start) return '(completed action)'
    return '(change: now)'
  },
  // At a clause end after a pronoun it names whose (这是我的 "mine", 是你的吗 "yours"); after anything else it is emphasis.
  // Right after 谁 it asks whose (是谁的？, 谁的手机).
  的: (c) =>
    c.prev?.text === '谁' && c.attached
      ? "(whose: 's)"
      : !c.clauseEnd
        ? "('s; of)"
        : c.prev !== undefined && c.attached && PRONOUN.test(c.prev.text)
          ? "('s: mine, yours…)"
          : '(emphasis)',
  吗: () => '(yes/no question)',
  呢: (c) => (c.clauseEnd && c.after.length === 0 && c.prev !== undefined && c.index <= 2 ? '(and…? what about…?)' : '(and…?; still)'),
  吧: () => "(suggestion: let's; OK?)",
  啊: () => '(softens the sentence)',
  呀: () => '(softens the sentence)',
  啦: () => '(softens; done)',
  嘛: () => '(obviously)',
  着: () => '(ongoing state, -ing)',
  过: () => '(have done before)',
  得: () => '(links verb to how)',
  地: () => '(-ly)',
  哦: () => '(oh; I see)',
  嗯: () => '(mm; yeah)',
}

const PLAY_OBJECTS = /^(球|篮球|足球|网球|羽毛球|乒乓球|麻将|牌|游戏|扑克)/
const TURN_ON_OBJECTS = /^(空调|灯|电视|电脑|暖气|火|风扇|机|热水器|洗衣机|手机|电)/
const WATCH_OBJECTS = /^(电影|电视|视频|节目|比赛|剧|新闻)/

const PRONOUN = /^(我|你|您|他|她|它|我们|你们|他们|她们|它们|咱们|自己|大家|别人)$/

/** Verbs of feeling, which take a degree word as adjectives do: 好想你 "miss you so much", 太喜欢了. */
const FEELING = /^(想|喜欢|爱|怕|害怕|担心|讨厌|羡慕|希望|期待|佩服|心疼|紧张|后悔|感动|生气)$/
/** Before these 好 is "good" (是好东西, 一个好地方, 不好吃): they make what follows a thing, not something said of the subject. */
const ATTRIBUTIVE = /^(是|有|个|一个|这个|那个|这|那|的|很|最|不|没|多|太|真|要|找|买|当)$/

/**
 * 好 as a degree word, "so; very": it stands before what is said of the subject (这个菜好咸, 你好厉害, 今天好热, 我好想你),
 * not before a thing (是好东西, 一个好地方). Said of the subject means: the word after 好 ends the clause (or is a verb of
 * feeling), it describes rather than acts (its sense is not "to …", except "to be …" and "to feel …"), and before 好 is a
 * subject, not a verb or a measure. With nothing before it, only a one-character word counts (好咸！ but 好主意！).
 */
function isDegree(c: Context): boolean {
  const next = c.next
  if (next === undefined || !next.learnable || next.particle || next.start !== c.token.end) return false
  const feeling = FEELING.test(next.text)
  if (!feeling && !c.after.slice(1).every((t) => t.particle)) return false
  if (!feeling && next.gloss.startsWith('to ') && !/^to (be|feel)\b/.test(next.gloss)) return false
  const prev = c.prev
  // Round 7: 好可怕, 好麻烦啊 (a quality by its English, annotate.ts `isQuality`); 好主意！ 好消息 stay "good".
  if (prev === undefined) return next.text.length === 1 || isQuality(c.dictionary, next)
  return !ATTRIBUTIVE.test(prev.text) && prev.kind !== 'number' && !NUMERALS.test(prev.text) && !isVerb(prev)
}

/** A verb + result word the dictionary keeps whole (用完, 打碎, 吃饱, 收到): a verb, then a result. Not 放不下 (can or cannot). */
function isVerbResult(dictionary: Dictionary, text: string): boolean {
  if (text.length !== 2 || RESULT[text.charAt(1)] === undefined) return false
  return dictionary.lookup(text.charAt(0))?.gloss.startsWith('to ') === true
}

/**
 * 好吗 ending a clause after something proposed asks "OK?" (我们走好吗, 你帮我拿一下好吗), even right after its verb, where
 * 好 would otherwise complete it. Not after can or will (你能做好吗 "can you do it well?") or 了 (做好了吗).
 */
function asksOk(c: Context): boolean {
  if (c.token.text !== '好' || c.next?.text !== '吗' || c.after.length !== 1) return false
  return c.before.some((t2) => acts(t2)) && !c.before.some((t2) => /^(能|可以|会|能够|要|得|想|了)$/.test(t2.text))
}

/** Food that burns in a pot: 饭糊了. */
const FOOD = /^(饭|米饭|菜|粥|锅|肉|饼|面|面条|鸡蛋|汤|饺子|包子|鱼|锅底)$/
/** 有股味儿, 一股味道, 闻到一股味: a smell (CC-CEDICT gives 味儿 only "taste"). */
function smellOrTaste(c: Context): string | undefined {
  if ((c.prev !== undefined && /^(股|一股|有股)$/.test(c.prev.text)) || c.before.some((t2) => /^(闻|闻到|臭|难闻|香)$/.test(t2.text)) || c.translation.has(/ (smell|smells|smelled|smelt|stink|stinks|odor|odour) /)) return 'smell; odor'
  return undefined
}

/** Money talk in the clause: 再便宜一块吧, 贵了一块, 差一块. */
const PRICE = /^(便宜|贵|钱|多少钱|差|找|付|给|涨|降|少|多|一共|总共|块|毛)$/
function togetherOrPiece(c: Context): string | undefined {
  if (c.next !== undefined && (c.next.text === '钱' || /^(毛|角|多|半)$/.test(c.next.text) || c.next.kind === 'number' || /^[零〇一二三四五六七八九两\d]/.test(c.next.text))) return 'one yuan; a dollar'
  if (c.clauseEnd && c.before.some((t2) => PRICE.test(t2.text))) return 'one yuan; a dollar'
  if (acts(c.next) || (c.clauseEnd && c.prev !== undefined)) return 'together'
  return undefined
}

/** 等会儿, 等一会儿: "in a moment; later" before what will be done, "wait a moment" ending its clause or before 吧/啊. */
function laterOrWait(c: Context): string {
  if (c.after.every((t) => t.particle) || (c.next !== undefined && /^(我|你|他|她)$/.test(c.next.text) && c.after.length === 1)) return 'wait a moment'
  return 'in a moment; later'
}

/** A word that acts (its sense is "to …"), helping verbs included: 刚回来, 来帮你, 晚睡. */
const acts = (token: AnnotatedToken | undefined): boolean => token !== undefined && token.learnable && !token.particle && token.gloss.startsWith('to ')
/** Words that make the next one a quality said of something (很晚, 太晚, 不晚). */
const DEGREE_BEFORE = /^(很|太|好|这么|那么|挺|真|有点|有些|比较|更|最|不|多|特别|非常|这样|那样)$/

// ---------------------------------------------------------------------------
// Names: 小 or 老 + a surname is how housemates call each other (小林, 老王, 小李).

const NAME_PREFIX: Record<string, string> = { 小: 'Xiao', 老: 'Lao' }
/**
 * "Lin" from the dictionary's "surname Lin" reading of a common surname. When the build's sense limit dropped that
 * sense (韩 keeps only "Han, one of the Seven Hero States…" and "Korea…"), the proper-noun reading's syllable is the
 * name: Han2 → "Han".
 */
function surname(dictionary: Dictionary, char: string): string | undefined {
  if (!COMMON_SURNAMES.has(char)) return undefined
  const readings = dictionary.lookup(char)?.readings ?? []
  for (const reading of readings) {
    for (const sense of reading.senses) {
      const match = /^surname ([A-Z][a-zü:]*)/.exec(sense)
      if (match !== undefined && match !== null) return match[1]
    }
  }
  const proper = readings.find((reading) => /^[A-Z][a-z:]*[1-5]$/.test(reading.numbered))
  return proper === undefined ? undefined : proper.numbered.slice(0, -1).replace('u:', 'ü')
}

/** What a title means after a surname (谭先生 "Mr.", 王太太 "Mrs."); others keep their own meaning there. */
const TITLE_MEANING: Record<string, string> = {
  先生: 'Mr.',
  太太: 'Mrs.',
  小姐: 'Miss; Ms.',
  女士: 'Ms.',
  阿姨: 'auntie (polite address)',
  叔叔: 'uncle (polite address)',
  师傅: 'master (polite address)',
  大爷: 'uncle (polite address)',
  大妈: 'auntie (polite address)',
  哥: 'brother (friendly address)',
  姐: 'sister (friendly address)',
  大哥: 'brother (friendly address)',
  大姐: 'sister (friendly address)',
}

/**
 * The name this word is part of, "Lao Wang (a name)", or undefined (`nameParts` in segment.ts decides). One word (小林,
 * which the dictionary has only as the Japanese surname Kobayashi; 小黄, 小马 said of a person), 小/老 and a
 * one-character surname split in two (both halves show the name), or a surname before a title (谭先生: 谭 shows "Tan (a
 * name)"; the title shows what it means there, `titleMeaning`).
 */
export function nameAt(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number): string | undefined {
  const parts = nameParts(dictionary, tokens, index)
  if (parts === undefined || parts.titleAt === index) return undefined
  const family = tokens[parts.familyAt]!
  const char = family.text.charAt(family.text.length - 1)
  const name = surname(dictionary, char)
  if (name === undefined) return undefined
  if (parts.prefixAt === undefined) return `${name} (a name)`
  return `${NAME_PREFIX[tokens[parts.prefixAt]!.text.charAt(0)]} ${name} (a name)`
}

/** A title right after a surname: 先生 in 谭先生 is "Mr.". */
function titleMeaning(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number): string | undefined {
  const parts = nameParts(dictionary, tokens, index)
  return parts !== undefined && parts.titleAt === index ? TITLE_MEANING[tokens[index]!.text] : undefined
}

/**
 * A verb + 死 word before 了 is an exaggeration, "starving" not "starved to death" (饿死了, 累死了, 笑死了): the sense
 * without death in it, when the dictionary has one.
 */
function exaggeration(c: Context, list: readonly Alternative[]): string | undefined {
  if (c.token.text.length < 2 || !c.token.text.endsWith('死') || !c.after.some((t) => t.text === '了')) return undefined
  return list.find((alternative) => !/\b(death|die|dies|died|dead|kill|killed)\b/.test(alternative.text))?.text
}

/** Words that say something of what comes before them, never a thing a measure counts: 很, 太, 不, 也, 多少 … */
const SAID_OF = /^(很|太|真|挺|好|不|没|没有|别|也|都|就|还|又|才|再|是|在|有|多少|几|怎么|怎么样|什么|哪|谁|最|更|比较|特别|非常|有点|有些|这么|那么|不能|不会|可以|能|会|要|已经|一直|快|马上|刚|跟|和|给|被|把|比)$/
/** Words that name a unit of something: the measure sense of a measure word (那双鞋 "pair", 一杯水 "cup"). */
const UNIT = /^(a )?(pair|couple|cup|glass|bottle|bowl|plate|box|case|bag|pouch|sack|pack|packet|piece|slice|lump|chunk|sheet|strip|item|set|suit|kind|type|sort|layer|floor|story|row|portion|share|bunch|bundle|handful|mouthful|drop|head|meal|round|trip|page|copy|volume|section|stick|bar|loaf|pot|basket|bucket|spoonful|tablet|pill|grain|year|day|month|week|hour|minute|night|meter|metre|kilometer|kilogram|gram|liter|litre)(e?s)?( of [a-z ]+)?$/
/**
 * A measure word after a number, 这/那/哪/每/几: what one of it is (那双鞋 "pair", 一件衣服 "item", 两瓶啤酒 "bottle"), or
 * what it counts when the dictionary has only "classifier for …" (这本书 "(measure: books)").
 */
function measureMeaning(c: Context, list: readonly Alternative[]): string | undefined {
  if (c.token.text.length !== 1 || c.prev === undefined || !c.attached) return undefined
  if (!(c.prev.kind === 'number' || NUMERALS.test(c.prev.text) || /^[这那哪每几]$/.test(c.prev.text))) return undefined
  const next = c.next
  // After 这/那 a measure counts the thing named next (这间房, 那管牙膏); before what is said of it, the word is that
  // thing itself (这水太烫了, 这床很舒服, 这票多少钱: round 6, once measure senses were kept through the sense limit).
  // Round 9 fixes (council A7): a measure that is no thing at home on its own stands for "this one" there (我住这间,
  // 就这间吧, 那间更大, 那张是谁的): 间 alone is "between", never a room.
  const saidOf = /^[这那]$/.test(c.prev.text) && (next === undefined || next.particle || SAID_OF.test(next.text) || PRONOUNS.has(next.text) || /^(是|有)$/.test(next.text))
  if (saidOf && STANDS_FOR_ONE.test(c.token.text)) return MEASURE[c.token.text] ?? measureOf(list)
  if (next !== undefined && !(next.learnable && !next.particle && !acts(next))) return undefined
  if (saidOf) return undefined
  return MEASURE[c.token.text] ?? measureOf(list)
}

/** A measure word's own line: a unit it names ("pair", "piece"), else what it counts ("(measure: rooms)"). */
function measureOf(list: readonly Alternative[]): string | undefined {
  const unit = list.find((alternative) => !alternative.marked && UNIT.test(alternative.text))
  if (unit !== undefined) return unit.text
  const counted = list.find((alternative) => alternative.classifier && /^\(?classifier for /i.test(alternative.text))
  return counted === undefined ? undefined : measureLine(counted.text.replace(/^\(?classifier for /i, '').replace(/\)$/, ''))
}

/** Measures that after 这/那 with nothing counted are "this one": 这间, 那件, 这辆, 那张 (their own first senses are no household thing). */
const STANDS_FOR_ONE = /^(间|件|辆|位|张|条|本|台|套|双|份|支|根|只|篇|首|部|座|栋|所|颗|粒|片|节|盏|扇|匹|头|枝)$/

/**
 * What the commonest measure words count, where CC-CEDICT's own words run past one line or lead with a rare use (round 9,
 * M1-CORE: 这家店 showed "(measure: families or…)", 两只猫 "grain that has begun", 那张桌子 "sheet of paper").
 */
const MEASURE: Readonly<Record<string, string>> = {
  家: '(measure: shops, families)',
  只: '(measure: animals)',
  口: '(measure: people; mouthfuls)',
  台: '(measure: machines)',
  场: '(measure: events; games)',
  座: '(measure: buildings, hills)',
  张: '(measure: flat things)',
  根: '(measure: long thin things)',
  节: '(measure: lessons; parts)',
  阵: '(measure: spells; bursts)',
  遍: '(measure: times through)',
  篇: '(measure: articles)',
  刻: '(measure: quarter hours)',
  刀: '(measure: 100 sheets)',
  挂: '(measure: strings, sets)',
  火: '(measure: military units)',
  届: '(measure: terms; years)',
  窝: '(measure: litters; broods)',
  卷: '(measure: rolls)',
  听: '(measure: cans)',
  枚: '(measure: small objects)',
  幅: '(measure: pictures, cloth)',
  栋: '(measure: buildings)',
  株: '(measure: trees, plants)',
}

/**
 * "(measure: …)" on one line: a list too long for it keeps as many of its items as fit (", ", " or ", " and ") rather
 * than ending inside one ("(measure: families or…)").
 */
function measureLine(counted: string): string {
  const line = (text: string) => `(measure: ${text})`
  if (line(counted).length <= MAX_MEANING_LENGTH) return line(counted)
  let best: string | undefined
  for (const match of counted.matchAll(/,\s+|\s+(or|and)\s+|\s+\(|:\s*/g)) {
    const head = counted.slice(0, match.index).trim()
    if (head.length > 0 && line(head).length <= MAX_MEANING_LENGTH) best = head
  }
  return best === undefined ? shorten(line(counted)) : line(best)
}

// ---------------------------------------------------------------------------
// Round 6: money, counts and greetings.

/** Right after a number, 几, 多少 or 好几: 三块, 几毛, 多少次. */
const afterCount = (c: Context): boolean =>
  c.prev !== undefined && c.attached && (c.prev.kind === 'number' || NUMERALS.test(c.prev.text) || /^(多少|好几|第[一二三四五六七八九十百千万两零几]+)$/.test(c.prev.text))
/** After a count or 这/那/哪/每: a measure word's place (这道题, 那块蛋糕). */
const afterMeasureLead = (c: Context): boolean => afterCount(c) || (c.prev !== undefined && c.attached && /^[这那哪每]$/.test(c.prev.text))
/** Money in the English: "five yuan", "three bucks", "how much". */
const MONEY_ENGLISH = / (yuan|kuai|rmb|buck|bucks|dollar|dollars|cent|cents|jiao|mao|price|cost|costs|pay|paid|change|cheap|expensive|how much) /
/** Words that make 块 a piece, not money, in the clause before it: 切成三块, 分成两块, 掰了一块. */
const INTO_PIECES = /^(切|切成|分|分成|掰|碎|摔|成|吃了|拿了)$/

/**
 * 块 after a count is money (三块钱, 五块三毛, 两块五, 三块多, 多少钱？三块。) or a piece of something (三块蛋糕, 切成三块).
 * Money when 钱, a number, a smaller unit, 多/半 or nothing follows; a piece when a thing follows or the clause cuts or
 * breaks something. After 这/那 it is a piece (这块表), unless 钱 follows.
 */
function pieceOrMoney(c: Context): string | undefined {
  if (!afterMeasureLead(c)) return undefined
  const next = c.next
  const t = c.translation
  if (next?.text === '钱' || (afterCount(c) && t.has(MONEY_ENGLISH))) return 'yuan; kuai (money)'
  if (t.has(/ (piece|pieces|slice|slices|chunk|chunks|lump|lumps|bar|bars|cube|cubes|block|blocks) /)) return 'piece'
  // 这块蛋糕, 那块地, 那块给他: a piece (of land, cloth, cake).
  if (!afterCount(c)) return 'piece'
  if (c.before.some((t2) => INTO_PIECES.test(t2.text))) return 'piece'
  if (next === undefined || next.particle || /^(毛|角|分|多|半|左右|一个|一斤|一份|一位)$/.test(next.text) || next.kind === 'number' || NUMERALS.test(next.text) || /^[一二两三四五六七八九十]+(毛|角|分)$/.test(next.text)) return 'yuan; kuai (money)'
  return next.learnable && !acts(next) ? 'piece' : 'yuan; kuai (money)'
}

/** What 道 counts, by the thing after it: 这道题 "questions", 一道菜 "dishes", 一道门 "doors". 一道 is a word too. */
function dishOrQuestion(c: Context): string | undefined {
  if (c.token.text === '道' && !afterMeasureLead(c)) return undefined
  const thing = c.next !== undefined && c.next.learnable && !c.next.particle && !acts(c.next) ? c.next : undefined
  // 一道 before what is done is "together" (我们一道去); before a thing it counts it.
  if (c.token.text === '一道' && thing === undefined) return undefined
  const text = thing?.text ?? ''
  const gloss = thing?.gloss ?? ''
  if (/题/.test(text) || /\b(question|problem|exercise)\b/.test(gloss)) return '(measure: questions)'
  if (/(菜|汤|甜点|点心|饭)/.test(text) || /\b(dish|soup|dessert|course)\b/.test(gloss)) return '(measure: dishes; courses)'
  if (/(门|墙|关|坎|栏)/.test(text)) return '(measure: doors; walls)'
  if (/(光|闪电|彩虹|伤|疤|口子|缝|痕)/.test(text)) return '(measure: streaks; cuts)'
  if (/(命令|手续|工序|程序)/.test(text)) return '(measure: orders; steps)'
  return thing === undefined ? '(measure: questions, dishes…)' : undefined
}

/** The twelve animals of the years: 我属狗, 他属小龙 (the snake), 你属什么？ */
const ZODIAC = /^(鼠|老鼠|牛|虎|老虎|兔|兔子|龙|小龙|大龙|蛇|马|羊|猴|猴子|鸡|狗|猪|什么|啥)$/

/**
 * 早点 before what is to be done is "a bit earlier" (早点回来, 你早点睡吧: the build's first sense); as a thing it is the
 * meal: after a verb (买早点, 我给你买了早点), a thing-marker (今天的早点) or before what is said of it, not an action
 * (早点在桌上, 早点好了, 早点是包子). 晚点 before what is to be done is "a bit later"; otherwise the dictionary's "late;
 * delayed" (火车晚点了).
 */
const actsInSomeSense = (c: Context): boolean => {
  const next = c.next
  if (next === undefined || !next.learnable) return false
  if (acts(next)) return true
  const senses = readingSenses(c.dictionary, next)?.senses ?? []
  return senses.some((sense) => sense.split(/;\s*/).some((part) => part.startsWith('to ')))
}
function earlierOrLater(c: Context, early: boolean): string | undefined {
  if (early) {
    const content = c.before.filter((t2) => !t2.particle)
    const last = content[content.length - 1]
    const eaten = last !== undefined && (/^(的|个|份|这|那|这个|那个|些|顿)$/.test(last.text) || isVerb(last))
    // Round 7: something done in any sense (休息 "rest; to rest": 早点休息 is "rest early", not breakfast).
    const said = c.next !== undefined && !c.next.particle && (!actsInSomeSense(c) || /^(是|在|有)$/.test(c.next.text))
    return c.translation.has(/ breakfast /) || eaten || said ? 'breakfast' : undefined
  }
  // 火车晚点了: the dictionary's "late; delayed". 我晚点回来, 晚点再说: a bit later.
  if (acts(c.next) || (c.next !== undefined && /^(再|就|去|来|回|到|走|睡|吃)/.test(c.next.text))) return 'a bit later; later'
  return undefined
}

/**
 * Everything before this word in its clause calls someone (王老师, 大家, 叔叔阿姨, 你), or ends with a word that does
 * after words that only say which one (保安叔叔, 房东阿姨, 快递小哥: no pronoun, no 的, nothing done), and something is
 * before it.
 */
function addressed(c: Context): boolean {
  return callsSomeone(c, c.before, c.index - c.before.length)
}
function callsSomeone(c: Context, words: readonly AnnotatedToken[], from: number): boolean {
  if (words.length === 0) return false
  const calls = (t2: AnnotatedToken, i: number) => isAddressWord(t2.text) || nameParts(c.dictionary, c.tokens, from + i) !== undefined
  if (words.every(calls)) return true
  return calls(words[words.length - 1]!, words.length - 1) && words.every((t2) => t2.learnable && !PRONOUNS.has(t2.text) && t2.text !== '的' && !acts(t2) && t2.kind !== 'number' && !NUMERALS.test(t2.text))
}
/** The rest of the clause is forms of address and then a greeting: 阿姨 in 阿姨你好, 叔叔阿姨好, 姐早. */
function greetedAfter(c: Context): boolean {
  const at = c.after.findIndex((t2) => /^(你好|您好|好|早)$/.test(t2.text))
  if (at < 0 || !c.after.slice(at + 1).every((t2) => /^(啊|呀|哈|哇|喔|哦)$/.test(t2.text))) return false
  const caller = [...c.before, c.token, ...c.after.slice(0, at)]
  return callsSomeone(c, caller, c.index - c.before.length) || caller.slice(c.before.length).every((t2) => isAddressWord(t2.text)) && callsSomeone(c, [...c.before, c.token], c.index - c.before.length)
}
/** Nothing but a softener after it: 早！, 大家好啊, 老师早呀. Not a question or a change (你好吗, 都好了). */
const greetingEnd = (c: Context): boolean => c.after.every((t2) => /^(啊|呀|哈|哇|喔|哦)$/.test(t2.text))

/** Illnesses one catches: 得了感冒 "caught a cold". */
const ILLNESS = /\b(cold|flu|influenza|fever|disease|illness|sickness|ill|sick|cancer|infection|pneumonia|cough|covid|allergy|allergies)\b/

// ---------------------------------------------------------------------------
// Round 7 (council round 7, A-3): the families behind the reviewer's meanings.

/**
 * Verbs whose result 好 says the thing is made or done (饭做好了, 衣服洗好了, 你能写好吗). After any other verb it says the
 * deed went well (没睡好 "didn't sleep well", 吃好了, 坐好, 门锁好了, 听好了), and after a verb of saying or deciding it
 * is settled (说好了 "agreed", 想好了 "decided").
 */
const MAKING = /^(做|弄|搞|修|修理|写|洗|煮|烧|炒|蒸|烤|炖|煲|包|装|安装|收拾|准备|整理|打扫|办|买|订|定|安排|画|剪|切|热|叠|铺|搭|缝|补|填|换|充|泡|晾|晒|擦|刷|拖|扫|打包|打印|签|处理|解决|布置|设置|下载|配|调|化|梳|拌|腌|揉|擀|印|拍|录|存|算|改|翻译|做饭|洗碗)$/
/** 好点了, 好一点, 好多了, 好些了: better (than before). */
function better(c: Context): boolean {
  const next = c.next
  if (next === undefined) return false
  if (/^(点|一点|些|一些|点儿|一点儿)$/.test(next.text)) return c.after.slice(1).every((t2) => t2.particle || /^(没|没有|吗|儿)$/.test(t2.text)) || c.after[1]?.text === '的'
  // 好多了, 好很多 (not 好多人 "so many people").
  return (/^(多|很多|得多)$/.test(next.text) && c.after.slice(1).length > 0 && c.after.slice(1).every((t2) => t2.particle)) || next.text === '多了'
}
function goodAsResult(c: Context, verb: AnnotatedToken): string {
  if (better(c)) return 'better'
  if (/^(说|讲|商量|约|谈|想)$/.test(verb.text)) return '(settled; agreed)'
  return MAKING.test(verb.text) ? RESULT['好']! : '(well; properly)'
}
/** 很好找, 不好买, 挺好做: a degree word + 好 + something done, ending its clause, says how easy it is (segment.ts, `splitEasyTo`). */
const EASE_DEGREE = /^(很|挺|真|太|不|蛮|特别|非常|比较|还|超|好|不太|不大|有点|更)$/
function easyTo(c: Context): boolean {
  return c.prev !== undefined && c.attached && EASE_DEGREE.test(c.prev.text) && acts(c.next) && c.after.slice(1).every((t2) => t2.particle)
}
/** Food, drink and takeout one orders: 宫保鸡丁, 外卖, 奶茶, 两个菜. */
const FOOD_ENGLISH = /\b(dish|dishes|chicken|pork|beef|lamb|mutton|fish|noodle|noodles|rice|soup|tofu|dumpling|dumplings|takeout|takeaway|tea|coffee|drink|drinks|beer|meal|food|snack|snacks|pizza|hamburger|burger|stir-fried|stew|hot pot|hotpot|barbecue|kebab|duck|shrimp|eggs?|salad|dessert|cake|porridge|bun|buns|pancake|spicy)\b/i
const isFood = (t2: AnnotatedToken | undefined): boolean =>
  t2 !== undefined && t2.learnable && (FOOD.test(t2.text) || /(菜|饭|面|汤|茶|奶茶|咖啡|饮料|外卖|酒|肉|鸡|鸭|鱼|虾|饺子|包子)$/.test(t2.text) || FOOD_ENGLISH.test(t2.gloss))
/** What 点 orders, past a count or a measure (点个外卖, 点几个菜, 点两份饺子). */
function orderedThing(c: Context): AnnotatedToken | undefined {
  return c.after.find((t2) => t2.learnable && !/^(个|一个|几个|两个|三个|份|一份|两份|几份|些|一些|一下|杯|一杯|碗|一碗|盘|一盘)$/.test(t2.text) && !NUMERALS.test(t2.text))
}
/** 点 with nothing after it orders when the one before only says who or how (随便点, 你点吧, 你们点了吗, 我们先点). */
const ORDERS_ALONE = /^(随便|想|再|先|要|你|您|我|你们|我们|他|她|他们|大家|来|帮|都|还|没|一起|自己|已经|刚|就|多|赶紧|快)$/
/** A money unit after a count: 三块, 五毛. */
const MONEY_UNIT: Readonly<Record<string, number>> = { 块: 1, 元: 1, 毛: 0.1, 角: 0.1, 分: 0.01 }
const countOf = (t2: AnnotatedToken | undefined): number | undefined => {
  if (t2 === undefined) return undefined
  if (/^\d+(\.\d+)?$/.test(t2.text)) return Number(t2.text)
  const value = numberValue(t2.text)
  return value !== undefined && value.low === value.high ? value.low : undefined
}
/** 1,234 and 12.5: digits with a comma every three. */
function grouped(n: number): string {
  const [whole, part] = String(Math.round(n * 100) / 100).split('.')
  return whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (part === undefined ? '' : `.${part}`)
}
const ordinalSuffix = (n: number): string => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th')
/** A number written out (两百八十 "280", 三千五 "3,500", 五六十 "50–60", 第二十一 "21st"); digits show as they are. */
function numberMeaning(token: AnnotatedToken): string {
  const ordinal = token.text.startsWith('第')
  const value = numberValue(ordinal ? token.text.slice(1) : token.text)
  if (value === undefined) return token.gloss
  if (ordinal) return `${grouped(value.low)}${ordinalSuffix(value.low)}`
  return value.low === value.high ? grouped(value.low) : `${grouped(value.low)}–${grouped(value.high)}`
}
/**
 * The number after a money unit with nothing after it is the next unit down, as it is said (三块五 ¥3.50, 四十八块五,
 * 十块零五 ¥10.05, 五毛五): "50 cents (¥3.50)". The amount is read back through the clause's counts and units.
 */
function moneyTail(c: Context): string | undefined {
  const tail = countOf(c.token)
  // Nothing after it, or a price per unit (三块五一个, 两块五一斤).
  const perUnit = c.next !== undefined && /^一(个|斤|份|碗|杯|瓶|盒|袋|包|次|位|天|晚|月|个月|年|公斤|块|张|件|双|把|本|条|只|根|盘|箱|桶|束|朵|颗|片|节|两)?$/.test(c.next.text)
  if (tail === undefined || tail >= 10 || !Number.isInteger(tail) || !(c.next === undefined || c.next.particle || c.next.text === '钱' || perUnit)) return undefined
  let at = c.before.length - 1
  let zero = false
  if (c.before[at]?.text === '零') {
    zero = true
    at--
  }
  // 一块五: the dictionary keeps 一块 as one word; its count is inside it.
  const unitWord = c.before[at]?.text ?? ''
  const unit = MONEY_UNIT[unitWord.slice(-1)]
  const inside = unitWord.length > 1 ? countOf({ ...c.before[at]!, text: unitWord.slice(0, -1) }) : undefined
  if (unit === undefined || unit === 0.01 || (unitWord.length === 1 ? countOf(c.before[at - 1]) : inside) === undefined) return undefined
  if (inside !== undefined) {
    const amount = inside * unit + tail * (unit / 10)
    return `${Math.round(tail * (unit / 10) * 100)} cents (¥${amount.toFixed(2)})`
  }
  const scale = zero || unit < 1 ? unit / (zero && unit === 1 ? 100 : 10) : unit / 10
  let total = tail * scale
  for (let k = at; k >= 1; k -= 2) {
    const u = MONEY_UNIT[c.before[k]!.text]
    const n = countOf(c.before[k - 1])
    if (u === undefined || n === undefined) break
    total += n * u
    if (c.before[k - 2]?.text === '零') k--
  }
  const cents = Math.round(tail * scale * 100)
  return `${cents} cents (¥${total.toFixed(2)})`
}
/** A time unit right after a count: 两年, 三天, 五个月, 两个小时. */
const TIME_AFTER_COUNT = /^(年|天|月|周|日|夜|晚|小时|分钟|秒|秒钟|星期|礼拜|个月|个星期|个礼拜|个小时)$/
const timeCounted = (c: Context): boolean => {
  const unit = c.prev
  if (unit === undefined || !c.attached) return false
  // 半年前, 几天前, 一会儿后: a length of time said as one word.
  if (/^(半|几|好几|一|两|多)(年|天|月|周|个月|星期|礼拜|小时|分钟|会儿|阵子)$/.test(unit.text)) return true
  let at = c.before.length - 2
  if (c.before[at]?.text === '个' || c.before[at]?.text === '多') at--
  const count = c.before[at]
  return TIME_AFTER_COUNT.test(unit.text) && count !== undefined && (count.kind === 'number' || NUMERALS.test(count.text) || /^(几|半|多|好几|两个|几个|一个|三个)$/.test(count.text) || /^(两|几|一|三|四|五|六|七|八|九|十)个$/.test(count.text))
}
/** What a bill or a fee is for: 网费, 水电费 are words (the build); any other thing + 费 says the fee for it. */
const USES_UP = /^(电|水|油|钱|时间|力气|劲|脑子|口舌|事|功夫|心|神)$/
/** Money, a bill or a payment app in the clause: 微信转你了, 我转你五十, 房租转给房东. */
const MONEY_WORDS = /^(钱|块|元|毛|账|红包|微信|支付宝|房租|押金|工资|定金|零钱|现金|转账|话费|网费|电费|水费)$/
const talksMoney = (c: Context): boolean => [...c.before, ...c.after].some((t2) => MONEY_WORDS.test(t2.text) || /费$/.test(t2.text) || t2.kind === 'number' || (t2 !== c.next && NUMERALS.test(t2.text) && t2.text.length > 1))
/** Means of getting somewhere: 坐车来 is coming by car, not bringing a car. */
const TRAVELS = /^(坐|骑|开|走|打|乘|搭)$/
const VEHICLE = /^(车|飞机|地铁|公交|公交车|出租车|高铁|火车|自行车|电动车|船|的|滴滴)$/
/**
 * 来 or 去 ending a clause after something carried (拿杯水来, 端上菜来, 买瓶酱油去): which way it is brought, not "to
 * come". Not after a person (叫他来 "tell him to come") or a vehicle (坐车来 "come by car").
 */
function broughtHither(c: Context): boolean {
  if (!c.after.every((t2) => t2.particle) || c.prev === undefined || !c.attached || !c.prev.learnable || acts(c.prev) || PRONOUNS.has(c.prev.text) || VEHICLE.test(c.prev.text)) return false
  const verbAt = c.before.findIndex((t2) => isVerb(t2) && MOTION.test(t2.text) && !TRAVELS.test(t2.text))
  return verbAt >= 0 && verbAt < c.before.length - 1 && !c.before.slice(verbAt + 1).some((t2) => /^(来|去)$/.test(t2.text))
}

// Round 8 (council round 8): the reviewers' everyday neighbours.
/** Electricity or a device that is charged: 手机充好电了. */
const CHARGED = /^(电|手机|电池|电脑|平板|充电宝|耳机|手表|电动车|电车|车)$/
/** What is booked: a ticket, a room, a table or an order (订好票, 订个房间, 订餐). */
const BOOKED = /^(票|机票|车票|火车票|高铁票|电影票|门票|房|房间|酒店|宾馆|民宿|桌|桌子|位|位子|座|座位|餐|外卖|单|订单|蛋糕)$/
/** What 条 counts as an item rather than a long, thin thing: 那条消息. */
const MESSAGE = /^(消息|短信|信息|新闻|微信|评论|留言|建议|意见|规定|理由|好消息|坏消息|语音)$/
/** A car or a parking space: 停 is parking with one in its clause. */
const PARKED = /^(车|汽车|电动车|自行车|摩托车|车位|停车位|停车场|车库)$/
/** Weather that is going to happen (明天要下雨). */
const WEATHER = /^(下雨|下雪|刮风|打雷|降温|升温|变天|起风|雨|雪|大雨|小雨|暴雨|大雪|下大雨|下小雨|下暴雨|下大雪)$/
/** A time ahead (明天, 下周): 要 after it, with no person, is "going to". */
const AHEAD = /^(明天|后天|大后天|今晚|明早|明晚|下午|晚上|待会|待会儿|等会|等会儿|一会儿|下周|下星期|下个月|下个星期|明年|周末|这周末|以后|将来|过几天|下次)$/
/** What a verb said twice around 了 means: 想了想 is thinking, 试了试 trying. */
const BRIEF_SENSE: Record<string, string> = { 想: 'to think', 试: 'to try', 看: 'to look at' }

/**
 * Verb 了 verb (看了看, 想了想, 试了试, 点了点头): one brief action. Both one-character verbs show the verb and
 * "(briefly)"; a longer second word (点头 in 点了点头) keeps its own meaning and gives the first one its sense.
 */
function briefAction(c: Context): string | undefined {
  const { tokens, index, token } = c
  if (token.text.length !== 1) return undefined
  const next = tokens[index + 1]
  const after = tokens[index + 2]
  const prev = tokens[index - 1]
  const before = tokens[index - 2]
  let sense: string | undefined
  // 走了走了 "let's go, let's go" says it twice; it is not one brief action.
  if (next?.text === '了' && next.start === token.end && after !== undefined && after.start === next.end && after.learnable && after.text.startsWith(token.text) && tokens[index + 3]?.text !== '了') {
    sense = after.text.length > 1 ? after.gloss : (BRIEF_SENSE[token.text] ?? token.gloss)
  } else if (prev?.text === '了' && prev.end === token.start && before !== undefined && before.end === prev.start && before.text === token.text && next?.text !== '了') {
    sense = BRIEF_SENSE[token.text] ?? token.gloss
  }
  if (sense === undefined || !sense.startsWith('to ') || (AUXILIARY.has(token.text) && BRIEF_SENSE[token.text] === undefined)) return undefined
  const shown = `${sense} (briefly)`
  return shown.length <= MAX_MEANING_LENGTH ? shown : sense
}

const RULES: Record<string, Rule> = {
  块: (c) => pieceOrMoney(c),
  // Round 7: 划算 is a quality (the build leads with "worth it"); 挤 after a degree word is crowded (地铁里好挤).
  挤: (c) => (c.prev !== undefined && c.attached && DEGREE_BEFORE.test(c.prev.text) && c.prev.text !== '多' ? 'crowded; packed' : undefined),
  // 我转你五十, 微信转你了, 转钱: sending money; 往左转, 转一圈 stay "to turn".
  转给: (c) => (talksMoney(c) || c.translation.has(/ (transfer|transferred|pay|paid|send|sent) /) ? 'to transfer (money) to' : undefined),
  // 房租交了吗, 网费该交了, 交水电费: paying a bill (交作业 hands in homework).
  交: (c) => ([...c.before, ...c.after].some((t2) => /(费|租|税|钱|押金|罚款|账单)$/.test(t2.text)) || c.translation.has(/ (pay|pays|paid|paying) /) ? 'to pay (a bill)' : undefined),
  // 扫一下这个码, 扫码: scanning a code (CC-CEDICT leads with sweeping).
  扫: (c) => (c.after.some((t2) => /码$/.test(t2.text)) || c.translation.has(/ (scan|scans|scanned|scanning) /) ? 'to scan' : undefined),
  // 网费 and 水电费 are words; any other thing + 费 is the fee for it. 很费电, 费时间: uses a lot of.
  费: (c) => {
    if (c.token.numbered !== 'fei4') return undefined
    if ((c.object !== undefined && USES_UP.test(c.object.text)) || (c.prev !== undefined && c.attached && DEGREE_BEFORE.test(c.prev.text))) return 'to use (a lot of); to cost'
    return c.prev !== undefined && c.attached && c.prev.learnable && !acts(c.prev) && !PRONOUNS.has(c.prev.text) ? 'fee; bill' : undefined
  },
  // 两年前, 三天前: ago. 三天后, 两个月后: later.
  前: (c) => (timeCounted(c) ? 'ago; before' : undefined),
  内: (c) => (timeCounted(c) ? 'within' : undefined),
  // The round-7 blind set, scored once, then fixed. 包水电, 包吃住: included (CC-CEDICT leads with "to cover").
  包: (c) => ([...c.after].some((t2) => /^(水电|吃|住|吃住|饭|早餐|早饭|邮|税|物业|网|网费|水电费)$/.test(t2.text)) || c.translation.has(/ (include|includes|included|including) /) ? 'to include' : undefined),
  // 衣服收了, 收被子: bringing laundry in (收快递 still receives).
  收: (c) => ([...c.before, ...c.after].some((t2) => /^(衣服|被子|床单|被单|毛巾|袜子|裤子|晾的)$/.test(t2.text)) && !c.after.some((t2) => /^(快递|钱|到)$/.test(t2.text)) ? 'to bring in; to put away' : undefined),
  // 没事, 没事的, 没事儿: it's OK (said on its own).
  没事: (c) => (c.after.every((t2) => t2.particle || t2.text === '儿') && (c.clauseStart || c.before.every((t2) => /^(我|你|他|她|都|也|真|就|应该)$/.test(t2.text))) ? "it's OK; it's nothing" : undefined),
  // 超好吃, 超便宜: super (CC-CEDICT leads with "to exceed").
  超: (c) => (c.next !== undefined && c.next.start === c.token.end && (isQuality(c.dictionary, c.next) || /^好./.test(c.next.text) || /^(好|便宜|贵|大|小|快|慢|多|少|热|冷|累|忙|难|帅|美|可爱|喜欢|爱)$/.test(c.next.text)) ? 'super; very' : undefined),
  // 好些了, 好些没有: a bit better (好些 "a good deal of" before a thing).
  好些: (c) => (c.after.every((t2) => t2.particle || /^(没|没有)$/.test(t2.text)) && c.after.length > 0 ? 'a bit better' : undefined),
  后: (c) => (timeCounted(c) ? 'later; after' : undefined),
  // 我排在第二十位, 第三位: a place in a line or a ranking.
  位: (c) => (c.prev !== undefined && c.attached && c.prev.text.startsWith('第') ? 'place (in a line or ranking)' : undefined),
  // 五块三毛, 几毛钱: a tenth of a yuan.
  毛: (c) => (c.token.numbered === 'mao2' && afterCount(c) ? 'ten cents (0.1 yuan)' : undefined),
  角: (c) => (c.token.numbered === 'jiao3' && afterCount(c) && !/^(形|度)/.test(c.next?.text ?? '') ? 'ten cents (0.1 yuan)' : undefined),
  道: (c) => dishOrQuestion(c),
  一道: (c) => dishOrQuestion(c),
  // The round-6 blind set, scored once, then fixed. 一岁, 三岁: years old.
  岁: (c) => (afterCount(c) ? 'years old' : undefined),
  // 三号楼, 今天几号？: a number or the day of the month (its measure sense, kept in round 6, reads "numbered people or items").
  号: (c) => (c.token.numbered === 'hao4' && afterCount(c) ? 'number; day of the month' : undefined),
  // 就差一块钱, 还差三毛: short of an amount.
  差: (c) => (c.token.numbered === 'cha4' && c.next !== undefined && (c.next.kind === 'number' || NUMERALS.test(c.next.text) || /^[一二两三四五六七八九十几半]/.test(c.next.text) || /^(点|一点|多少)$/.test(c.next.text)) ? 'to be short (of); to lack' : undefined),
  // 急得要命, 饿得要死: terribly.
  要命: (c) => (c.prev?.text === '得' || c.clauseEnd ? 'terribly; extremely' : undefined),
  // Round 6B. 我急得要命, 别急, 你急什么: said of a person, anxious or in a hurry; 这事很急 keeps "urgent".
  急: (c) => (c.next?.text === '得' || c.prev?.text === '别' || c.before.some((t2) => PRONOUNS.has(t2.text) || isAddressWord(t2.text)) || c.translation.has(/ (anxious|worried|hurry|rush|rushing|impatient) /) ? 'anxious; in a hurry' : undefined),
  // 冰得手都麻了: ice-cold to the touch (a manner 得 after it). 冰 on its own is ice.
  冰: (c) => (c.next?.text === '得' && c.next.numbered === 'de5' ? 'ice-cold; to feel cold' : undefined),
  // 妈呀！, 我的妈呀: an exclamation, "oh my!".
  妈: (c) => (c.next !== undefined && /^(呀|啊)$/.test(c.next.text) && c.after.length === 1 && (c.clauseStart || c.before.every((t2) => /^(我|的)$/.test(t2.text))) ? 'oh my! (exclamation)' : undefined),
  // 我奶, 你奶奶: grandma (the build leads 奶 with "milk": 喝奶, 奶凉了).
  奶: (c) => (c.prev !== undefined && c.attached && /^(我|你|他|她|您|我们|你们|他们|咱|咱们)$/.test(c.prev.text) ? 'grandma (奶奶)' : undefined),
  // The round-6B blind set, scored once, then fixed. 饭糊了: burnt (CC-CEDICT leads 糊 hú with "to paste").
  糊: (c) => (c.token.numbered === 'hu2' && (c.before.some((t2) => FOOD.test(t2.text)) || c.translation.has(/ (burnt|burned|burn|scorched) /)) ? 'burnt; scorched' : undefined),
  // 太油了, 很油: oily (the dictionary keeps only the noun senses).
  油: (c) => (c.prev !== undefined && c.attached && DEGREE_BEFORE.test(c.prev.text) && c.prev.text !== '多' ? 'oily; greasy' : undefined),
  // 押金退了吗, 退钱, 退货: given back.
  退: (c) => ([...c.before, ...c.after].some((t2) => /^(押金|钱|票|货|款|定金|房|衣服|快递|订单|会员|东西)$/.test(t2.text)) || c.translation.has(/ (refund|refunded|return|returned) /) ? 'to return; to refund' : undefined),
  // 我的卡, 这张卡, 卡里: a card. 网太卡了, 手机很卡: slow (a phone or the internet).
  卡: (c) => {
    if (c.token.numbered !== 'ka3') return undefined
    if (c.next?.text === '住') return 'stuck'
    if ((c.prev !== undefined && /^(的|张|一张|这张|那张|银行|信用|会员|饭|公交|电话|门)$/.test(c.prev.text)) || (c.next !== undefined && /^(里|上|里面|号)$/.test(c.next.text))) return 'card'
    if ((c.prev !== undefined && c.attached && DEGREE_BEFORE.test(c.prev.text)) || (c.clauseEnd && [...c.before].some((t2) => /^(网|网络|手机|电脑|视频|游戏|系统)$/.test(t2.text)))) return 'laggy; slow'
    return undefined
  },
  // 他找了我二十块钱, 找钱: giving change.
  找: (c) => {
    if (c.token.numbered !== 'zhao3') return undefined
    // 我找钱先生 looks for Mr. Qian: a surname before a title is a name.
    if (/^(钱|零钱)$/.test(c.next?.text ?? '') && nameParts(c.dictionary, c.tokens, c.tokens.indexOf(c.next!)) === undefined) return 'to give change'
    const first = c.after.find((t2) => t2.text !== '了' && !PRONOUNS.has(t2.text))
    const money = c.after.some((t2) => /^(块|钱|元|毛)$/.test(t2.text))
    return money && first !== undefined && (first.kind === 'number' || NUMERALS.test(first.text)) ? 'to give change' : undefined
  },
  // 花了我两千, 钱花完了, 花时间: spending.
  花: (c) => (c.token.numbered === 'hua1' && ((c.next !== undefined && (/^(了|钱|多少|时间|不少|太多|完|光|掉|这么|那么)$/.test(c.next.text) || c.next.kind === 'number' || NUMERALS.test(c.next.text))) || c.before.some((t2) => t2.text === '钱')) ? 'to spend' : undefined),
  // 充钱, 充电, 充值, 去充一下: topping up, charging.
  // Round 9 (M1-CORE): 充 on its own is topping up or charging (充上电了吗, 我在手机上充了一百块, 去充一下); CC-CEDICT leads
  // with the literary "sufficient; full". Filling, acting as or posing as come from the English.
  充: (c) => (c.translation.has(/ (fill|fills|filled|act as|acts as|acted as|serve as|pose as|poses as|posed as|pretend|pretends|pretended) /) ? undefined : 'to top up; to charge'),
  // Round 8 (council round 8): 我手机充好电了, 请把电充好: 充 + 好 (done), which the dictionary keeps as 充好 "to
  // substitute shoddy goods", is charging finished when electricity or a device is in the clause.
  // Round 9: with no device named either (充好了吗？ "is it charged?"): the idiom "to substitute shoddy goods" is for when
  // the English says so.
  充好: (c) => (c.translation.has(/ (shoddy|substitute|substituted|pass off|passed off|fake|inferior) /) ? undefined : 'to charge fully'),
  // 手机电充满了, 充满电: fully charged with electricity or a device in the clause (CC-CEDICT: "full of; brimming with").
  充满: (c) => ([...c.before, ...c.after].some((t2) => CHARGED.test(t2.text)) || c.translation.has(/ (charge|charged|charging|battery) /) ? 'to charge fully' : undefined),
  // 我已经订好票了, 订个房间, 订餐: booking a ticket, a room, a table or an order (CC-CEDICT leads 订 with "to agree").
  订: (c) => ([...c.before, ...c.after].some((t2) => BOOKED.test(t2.text)) || c.translation.has(/ (book|books|booked|booking|reserve|reserved|reservation) /) ? 'to book; to order' : undefined),
  // 这家店的菜很好吃, 那家店, 店的东西: a shop or a restaurant (CC-CEDICT leads 店 with "inn; old-style hotel").
  // Round 9 (M1-CORE): 店 on its own is a shop in everyday speech (我去店里, 店开到几点, 水果店); CC-CEDICT leads with
  // "inn; old-style hotel" and marks the shop sense bound. An English inn or hotel keeps the dictionary's.
  店: (c) => {
    if (c.translation.has(/ (inn|inns|hotel|hotels|lodge|lodging) /)) return undefined
    return (c.prev !== undefined && c.attached && /家$/.test(c.prev.text)) || (c.next?.text === '的' && /^(菜|东西|饭|面|衣服|老板|服务)$/.test(c.after[1]?.text ?? '')) ? 'shop; restaurant' : 'shop; store'
  },
  // Places a household names whose CC-CEDICT sense leads with an older or rarer use.
  酒店: (c) => (c.translation.has(/ (wine|liquor|pub|bar) /) ? undefined : 'hotel'),
  前台: (c) => (c.translation.has(/ (stage|proscenium|foreground) /) ? undefined : 'front desk; reception'),
  物业: (c) => (c.translation.has(/ (real estate|properties) /) ? undefined : 'property management'),
  驿站: () => 'parcel pickup point',
  // 快递站, 公交站, 下一站, 到站了: a station or stop (a place, a count or arriving before it); 站在门口, 站着 stay "to stand".
  站: (c) => {
    if (c.token.numbered !== 'zhan4' || c.prev === undefined || !c.attached) return undefined
    if (c.next !== undefined && /^(着|在|起|起来|住|稳|直|好|出来|一会儿|一下|过来|过去)$/.test(c.next.text)) return undefined
    const prev = c.prev
    const place = prev.learnable && !prev.particle && !acts(prev) && !PRONOUNS.has(prev.text) && !SAID_OF.test(prev.text)
    return place || NUMERALS.test(prev.text) || /^(一|下|到|过|这|那|每|几|上|前|后)$/.test(prev.text) ? 'station; stop' : undefined
  },
  // 那条消息, 一条短信: the measure word for messages; 一条鱼, 这条路, 那条裤子: for long, thin things (its "strip" sense
  // matched the unit list).
  条: (c) => (afterMeasureLead(c) ? (MESSAGE.test(c.next?.text ?? '') ? '(measure: messages, items)' : '(measure: long, thin things)') : undefined),
  // 车停在楼下, 车停好了, 你车停哪了: parking (a car or a parking space in the clause). 雨停了 and 车停了 stay "to stop".
  停: (c) => {
    if (c.translation.has(/ (park|parks|parked|parking) /)) return 'to park (a car)'
    // Round 9 (M1-CORE): 你停哪儿了, 停这儿吧: asked or told where, with no car named, it is parking (rain stops, it is not
    // put somewhere).
    if (c.next !== undefined && /^(哪|哪儿|哪里|这儿|那儿|这里|那里|这边|那边|门口|楼下|外面|路边)$/.test(c.next.text)) return 'to park (a car)'
    if (![...c.before, ...c.after].some((t2) => PARKED.test(t2.text))) return undefined
    return c.after.every((t2) => t2.particle) && !c.before.some((t2) => t2.text === '把') ? undefined : 'to park (a car)'
  },
  // 你的爱好是什么, 我没什么爱好: a hobby. 他爱好音乐 (a thing right after it, a person before): to like.
  爱好: (c) => (c.next !== undefined && c.next.learnable && !c.next.particle && !SAID_OF.test(c.next.text) && c.prev !== undefined && !/^(的|个|一个|有|没有|没|什么|些|这个|那个|新)$/.test(c.prev.text) ? undefined : 'hobby; interest'),
  // 有股味儿, 一股味道: a smell.
  味儿: (c) => smellOrTaste(c),
  味: (c) => smellOrTaste(c),
  味道: (c) => smellOrTaste(c),
  // 取快递, 取包裹: collecting; 取钱: withdrawing money.
  取: (c) => {
    const object = c.object?.text ?? ''
    if (/^(钱|现金)/.test(object)) return 'to withdraw (money)'
    return /^(快递|包裹|件|票|东西|衣服|行李|外卖|车|药|报告|证)/.test(object) ? 'to pick up; to collect' : undefined
  },
  // 地铁站离这儿不远: a distance from.
  离: (c) => (c.token.numbered === 'li2' && c.after.some((t2) => /^(远|近|不远|很近|很远|多远|太远|有点远)$/.test(t2.text)) ? 'from (distance)' : undefined),
  // 三十八度, 零下五度: degrees; 一度电, 两百度: kilowatt-hours of electricity.
  度: (c) => {
    if (c.token.numbered !== 'du4' || !afterCount(c)) return undefined
    return c.next?.text === '电' || c.before.some((t2) => /^(电|电费)$/.test(t2.text)) || c.translation.has(/ (kwh|kilowatt|kilowatts|units) /) ? 'kWh (of electricity)' : 'degree(s)'
  },
  // 拍照, 拍个X光, 拍视频: taking a picture or a scan (CC-CEDICT leads with "to pat").
  拍: (c) => (/^(照|照片|相|片|X光|视频|电影|戏|CT|全家福|合照)/i.test(c.object?.text ?? '') || c.translation.has(/ (photo|photos|picture|pictures|film|filmed|shoot|shot|scan|x ray|video) /) ? 'to take (a photo); to film' : undefined),
  // 拍个照, 拍张照: a photo (CC-CEDICT leads with "according to").
  照: (c) => (c.token.numbered === 'zhao4' && c.before.some((t2) => t2.text === '拍') && c.clauseEnd ? 'photo; picture' : undefined),
  // 他气得扔了手机, 别气了: angry (CC-CEDICT leads with "gas; air").
  气: (c) => (c.next?.text === '得' && c.next.numbered === 'de5') || (c.prev !== undefined && /^(别|生|很|太|真|好)$/.test(c.prev.text) && c.clauseEnd) ? 'angry; to get angry' : undefined,
  // 小一号, 大一号: a size (not "first day of the month").
  一号: (c) => (c.prev !== undefined && c.attached && /^(大|小|加)$/.test(c.prev.text) ? '(one) size' : undefined),
  // 你比我大一岁, 他比我小两岁: older, younger.
  大: (c) => (c.before.some((t2) => t2.text === '比') && c.after.some((t2) => t2.text === '岁') ? 'older' : undefined),
  小: (c) => (c.before.some((t2) => t2.text === '比') && c.after.some((t2) => t2.text === '岁') ? 'younger' : undefined),
  // 尝一口, 喝一口, 咬一口: a mouthful, a bite (CC-CEDICT leads with "readily").
  一口: (c) => (c.prev !== undefined && isVerb(c.prev) && /^(吃|喝|尝|咬|抽|吸|喂|来)/.test(c.prev.text) ? 'a mouthful; a bite' : undefined),
  // 打完折, 打了八折: 打折 said in two parts. 折 alone after 打 is the discount.
  折: (c) => (c.before.some((t2, i) => t2.text === '打' && i >= c.before.length - 3) || /^[一二三四五六七八九几]$/.test(c.prev?.text ?? '') ? 'discount (打折)' : undefined),
  // 我给你转了五十块, 转钱, 转账: sending money.
  // Round 7: with WeChat or Alipay or an amount (我转你五十, 微信转你了). Round 8: a person right after it is not enough
  // (你转你那边的开关 turns a switch); without money in the clause it is "to turn".
  // Round 9 (M1-CORE): 我转你吧, 你转我 with nothing named: the English decides ("turn" keeps "to turn"); without it, a person
  // after 转 and nothing else is the household reading, sending money (你转你那边的开关 names a thing: turning it).
  转: (c) => {
    if (c.token.numbered !== 'zhuan3') return undefined
    if (talksMoney(c) || c.translation.has(/ (transfer|transferred|sent|send|pay|paid) /)) return 'to transfer (money)'
    if (c.translation.has(/ (turn|turns|turned|turning|rotate|rotated|spin|spun|twist|twisted) /)) return undefined
    const rest = c.after.slice(1)
    return c.next !== undefined && PRONOUNS.has(c.next.text) && c.next.text !== '自己' && rest.every((t2) => t2.particle || /^(一下|下)$/.test(t2.text)) ? 'to transfer (money)' : undefined
  },
  // 我把车开走了: driving off (CC-CEDICT's "to go (of car, train etc)" loses its bracket on one line).
  开走: () => 'to drive off; to leave',
  // 这次我来, 三次, 每次: a time (the build's first sense; CC-CEDICT's measure sense reads "enumerated events: time").
  次: (c) => (afterMeasureLead(c) ? 'time; occasion' : undefined),
  // 我属狗, 你属什么？: the year one was born in (the build's first sense); before anything else, belonging.
  属: (c) => (c.token.numbered === 'shu3' && c.object !== undefined && !ZODIAC.test(c.object.text) ? 'to belong to; to be' : undefined),
  早点: (c) => earlierOrLater(c, true),
  晚点: (c) => earlierOrLater(c, false),
  // 王老师早, 大家早, 早！, 你早: good morning.
  早: (c) => ((c.clauseStart || addressed(c)) && greetingEnd(c) ? 'good morning' : undefined),
  // 你得了多少分, 他得了第一名: dé "to get" (the reading is chosen in annotate.ts); an illness is caught (他得了感冒).
  得: (c) => {
    if (c.token.numbered !== 'de2') return undefined
    const object = c.after.find((t2) => t2.learnable && !SKIP_TO_OBJECT.has(t2.text) && !NUMERALS.test(t2.text) && !/^(多少|几)$/.test(t2.text))
    return (object !== undefined && (/^(病|感冒|发烧)/.test(object.text) || ILLNESS.test(object.gloss))) || c.translation.has(/ (caught|catch|catches|got sick|came down with) /) ? 'to catch (an illness)' : 'to get; to obtain'
  },
  // After a number, 多少 or 几: points in a score (考了一百分, 你得了多少分), minutes after o'clock (三点十分, 几点几分),
  // fen after a money unit (三毛二分). 十分 "very" and 分钟 "minute" are words of their own.
  分: (c) => {
    const prev = c.prev
    if (c.token.numbered !== 'fen1' || prev === undefined || !c.attached) return undefined
    if (!(prev.kind === 'number' || NUMERALS.test(prev.text) || /^(多少|几)$/.test(prev.text) || /(点|毛|块|角|元)$/.test(prev.text))) return undefined
    const t = c.translation
    if (t.has(/ (minute|minutes|past|after) /) || /点$/.test(prev.text) || c.before.some((t2) => /^(点|几点|现在)$/.test(t2.text))) return 'minute'
    if (t.has(/ (cent|cents|fen) /) || c.next?.text === '钱' || c.before.some((t2) => /^(毛|块|角|元|钱)$/.test(t2.text)) || /(毛|块|角|元)$/.test(prev.text)) return 'fen (0.01 yuan)'
    return 'points; marks'
  },
  // 考了一百分, 明天考数学, 考得怎么样: an exam (CC-CEDICT's four kept senses start "to check"). "Check" in the English keeps it.
  考: (c) => (c.translation.has(/ (check|checks|checked|verify|verified) /) ? undefined : 'to take (an exam); to test'),
  // 第一名, 第三名: a place in a ranking.
  名: (c) => (c.prev !== undefined && c.attached && c.prev.text.startsWith('第') ? 'place (in a ranking)' : undefined),
  // 长 zhǎng on its own (长得很快, 长高了, 草长了): to grow. 长 cháng "long" keeps the dictionary.
  长: (c) => (c.token.numbered === 'zhang3' ? 'to grow' : undefined),
  // 睡不着, 找不着, 用得着, 睡着了: zháo, a result that is or is not reached.
  着: (c) => (c.token.numbered === 'zhao2' ? '(manage to; succeed)' : undefined),
  // A moment, or in a moment, whatever the English says ("just now" once matched its rare "now...now..." sense).
  一会儿: () => 'a moment; in a moment',
  // 一块儿 is the erhua 一块: before a verb or ending its clause it is "together" (我们一块儿去吧, 跟我一块儿), before a
  // thing "a piece" (一块儿肉), before 钱 "one yuan".
  一块儿: (c) => togetherOrPiece(c),
  一块: (c) => togetherOrPiece(c),
  一会: () => 'a moment; in a moment',
  // Before what will be done it says when (我等会儿再洗, 等一会儿我们吃饭); ending its clause it asks to wait (你等一会儿。).
  等会儿: (c) => laterOrWait(c),
  等会: (c) => laterOrWait(c),
  等一会儿: (c) => laterOrWait(c),
  等一会: (c) => laterOrWait(c),
  // 把菜热一下, 热热饭, 我去热饭: warming food up. 今天好热, 天热了 stay "hot".
  热: (c) => {
    const next = c.next
    if (next !== undefined && (/^(一下|一热|热|好|了一下|一会儿)$/.test(next.text) || (next.learnable && !next.particle && /^(饭|菜|汤|奶|牛奶|水|一下)/.test(next.text)))) return 'to heat up; to warm up'
    if (c.before.some((t2) => t2.text === '把') && !c.before.some((t2) => DEGREE_BEFORE.test(t2.text))) return 'to heat up; to warm up'
    return c.translation.has(/ (heat|heats|heated|heating|warm up|warms up|warmed up|reheat|reheated|microwave) /) ? 'to heat up; to warm up' : undefined
  },
  // 帮 is "to help" in 你帮我拿一下 even when the English says "for me".
  帮: () => 'to help',
  // Round 9 fixes (council A6): 要不 opening what is offered (你要不先洗澡？, 要不我们叫外卖吧, 要不改天吧) is "how about;
  // maybe". After a clause it says what happens if not (快点，要不就迟到了; 早点睡，要不明天起不来), and so it does before
  // 就, 会, 还 or 也. A suggestion asks (？) or proposes (吧), so a line that does either keeps it.
  要不: (c) => {
    const t = c.translation
    if (t.has(/ (otherwise|or else) /)) return 'otherwise'
    if (t.has(/ (how about|why not|why don't|maybe|perhaps|shall we|should we|what if|let us|let's) /)) return 'how about; maybe'
    if (c.next !== undefined && /^(就|会|还|也|又|不然)$/.test(c.next.text)) return 'otherwise'
    const asks = c.tokens.slice(c.index + 1).some((t2) => /^[？?]$/.test(t2.text)) || c.after.some((t2) => t2.text === '吧')
    const opens = c.prev === undefined && c.index > 0 && /^[，,；;]$/.test(c.tokens[c.index - 1]?.text ?? '')
    return opens && !asks ? 'otherwise' : 'how about; maybe'
  },
  // Round 9 fixes (council A3): tiáo "to adjust" (把空调调低), diào "to transfer" (被调到上海), or the noun diào "key;
  // tune" (这首歌的调太高了); annotate.ts picks the reading. CC-CEDICT's tiáo leads with "to harmonize".
  调: (c) => {
    if (c.token.numbered === 'tiao2') return 'to adjust; to set'
    if (c.token.numbered !== 'diao4') return undefined
    return c.prev !== undefined && (c.prev.text === '的' || NUMERALS.test(c.prev.text) || /^(这|那|个|这个|那个)$/.test(c.prev.text)) ? 'key; tune (music)' : 'to transfer'
  },
  // 倒垃圾, 倒水, 倒杯茶: pouring or emptying something out. Before a verb, or before a word that starts as a degree
  // word or a negation does (这个倒不错, 倒挺好, 我倒觉得), it is "actually; though". Round 9 fixes (council A6): turned
  // over (把杯子倒过来, 手机倒过来拿) or done the wrong way up (字写倒了, 照片挂倒了), unless a liquid is poured
  // (把水倒过来); and where it goes after it (倒进碗里, 倒在杯子里) is pouring, not "actually". annotate.ts reads
  // 树倒了 as dǎo "to fall".
  倒: (c) => {
    if (c.token.numbered !== 'dao4') return undefined
    const next = c.next
    const poured = [...c.before, ...c.after].some((t2) => POURED.test(t2.text))
    if (!poured && next !== undefined && /^(过来|过去)$/.test(next.text)) return 'to turn upside down'
    if (!poured && c.attached && isVerb(c.prev) && c.after.every((t2) => t2.particle)) return 'upside down; reversed'
    if (next !== undefined && next.learnable && !next.particle && !POURED_TO.test(next.text) && (acts(next) || /^(是|不|没|也|还|挺|很|真|蛮|有点|太)/.test(next.text))) return 'actually; though'
    return c.object !== undefined || (next !== undefined && POURED_TO.test(next.text)) ? 'to pour out; to empty' : undefined
  },
  // 我来洗碗, 我来吧: taking a job on, said right after 我. 我来了, 我马上就来, 我们下次再来, 他来洗碗 stay "to come".
  来: (c) => {
    const t = c.translation
    if (broughtHither(c)) return DIRECTION['来']
    if (t.has(/ (come|comes|came|coming) /)) return 'to come'
    const subject = c.prev?.text
    if (subject === undefined || !/^(我|我们|咱|咱们)$/.test(subject)) return undefined
    const onItsOwn = c.after.every((t2) => t2.particle && !/^(了|过|着)$/.test(t2.text))
    if (!onItsOwn && !(c.next !== undefined && (acts(c.next) || c.next.text === '点') && !/^(来|去|到|回)/.test(c.next.text))) return undefined
    return subject === '我' || subject === '咱' ? "let me; I'll (do it)" : "let's; we'll (do it)"
  },
  // 饭 is the meal (饭好了, 做饭); rice only with rice in the line: a bowl of it (一碗饭, 两碗饭), or "rice" in the English.
  饭: (c) => (c.translation.has(/ rice /) || (c.prev !== undefined && /^(碗|一碗|锅|粒)$/.test(c.prev.text)) ? 'cooked rice' : undefined),
  // 烫 is scalding hot (水太烫了, 小心烫); before clothes it irons them, before hair it perms it.
  烫: (c) => {
    const object = c.object?.text ?? ''
    if (/^(衣服|衬衫|裤子|裙子|西装)/.test(object) || c.translation.has(/ (iron|irons|ironed|ironing) /)) return 'to iron'
    if (/^(头发|头)/.test(object) || c.translation.has(/ (perm|permed) /)) return 'to perm (hair)'
    if (c.object !== undefined && c.translation.has(/ (scald|scalded|burn|burned|burnt) /)) return 'to scald; to burn'
    return undefined
  },
  // 哪 nǎ ending a clause after a verb of going or being asks where (去哪？, 你在哪？, 放哪了): the reading is chosen in annotate.ts.
  哪: (c) => (c.token.numbered === 'na3' && c.prev !== undefined && c.after.every((t2) => t2.particle) && !NUMERALS.test(c.prev.text) ? 'where' : undefined),
  // 我刚回来, 他刚出去: just now. Before a number it is "only just" (刚十点).
  刚: (c) => {
    if (acts(c.next) || (c.next !== undefined && /^(来|去|到|在|买|吃|走)$/.test(c.next.text))) return 'just (now)'
    if (c.next !== undefined && (c.next.kind === 'number' || NUMERALS.test(c.next.text))) return 'only just; barely'
    return c.translation.has(/ just /) ? 'just (now)' : undefined
  },
  // 来晚了, 很晚回家, 太晚了, 起晚了, 晚睡: late. Otherwise the evening (住一晚).
  晚: (c) => {
    if (c.attached && c.prev !== undefined && (/^(来|去|到|起|睡|回|走)$/.test(c.prev.text) || isVerb(c.prev))) return 'late'
    if (c.prev !== undefined && DEGREE_BEFORE.test(c.prev.text)) return 'late'
    if (c.next !== undefined && (/^(了|点|一点|些)$/.test(c.next.text) || acts(c.next))) return 'late'
    return c.translation.has(/ late /) ? 'late' : undefined
  },
  // The dictionary keeps only 老's prefix sense. Before a verb it is "always" (他老迟到, 老不回家); otherwise "old".
  老: (c) => (acts(c.next) || (c.next !== undefined && /^(不|没|是|在|跟|这样|那样)$/.test(c.next.text)) ? 'always; keep (doing)' : 'old'),
  // 还有衣服, 还有饭吗: there is still some. At the start of a clause, or with "also" in the English, it adds: and also.
  还有: (c) => {
    if (c.translation.has(/ (also|another|in addition|as well|besides) /) && !c.translation.has(/ (still|left) /)) return 'and also; also have'
    if (c.after.some((t) => t.learnable && !t.particle)) return "still have; there's still"
    // Round 9 (M1-CORE): 还有吗？, 还有没有？, 应该还有吧: asking or saying there is some left (还有呢？ "what else?" adds).
    if (c.after.length > 0 && c.after.every((t) => (t.particle && t.text !== '呢') || /^(没有|没)$/.test(t.text))) return "still have; there's still"
    return c.clauseStart ? 'and also; in addition' : undefined
  },
  要: (c) => {
    if (c.token.numbered !== 'yao4') return undefined
    // 你要的东西, 我要的: what someone wants.
    if (c.next?.text === '的') return 'to want'
    const t = c.translation
    if (t.has(/ (want|wants|wanted|would like|like) /)) return 'to want'
    if (t.has(/ (should|need|needs|must|have to|has to|got to|better) /)) return 'need to; should'
    if (t.has(/ about to /)) return 'about to'
    if (t.has(/ (will|going to|gonna) /)) return 'will; going to'
    if (c.prev !== undefined && /^(快|就)$/.test(c.prev.text)) return 'about to'
    // 你要早点睡, 要小心: advice.
    // Round 9: an amount asked after a thing or nothing is what it costs or takes (这个要多少钱, 要多久？); after a person,
    // how many they want (你要几个？).
    if (c.next !== undefined && (/^(多少|几|多久|多长)/.test(c.next.text) || (c.next.text === '多' && /^(长|久|少)/.test(c.after[1]?.text ?? '')))) return c.prev === undefined || isThingSaid(c.dictionary, c.tokens, c.prev) ? 'to cost; to take' : 'to want'
    if (c.next !== undefined && /^(早|早点|多|少|小心|注意|记得|好好)/.test(c.next.text)) return 'need to; should'
    if (c.after.some((t2) => t2.text === '了')) return 'about to'
    // Round 8: 明天要下雨, 快递明天要到: what is going to happen, weather, or a time ahead.
    if (c.after.slice(0, 2).some((t2) => WEATHER.test(t2.text))) return 'going to; will'
    // Round 9 (M1-CORE): a time ahead before 要 and a deed after it is a plan, whoever says it (我明天要去, 他下个月要搬家,
    // 我今晚要加班): round 8 kept "to want" after a person. The English says so too when it puts the deed in that time
    // ("I'm going tomorrow", "He's moving next month") and wants nothing.
    if (acts(c.next) && c.before.some((t2) => AHEAD.test(t2.text) || /^(下|下个|这|这个)?(礼拜|星期|周)[一二三四五六日天]$/.test(t2.text))) return 'going to; will'
    if (t.has(/ (tomorrow|tonight|next week|next month|next year|this weekend|this afternoon|this evening|later|in a bit|in a minute) /) && acts(c.next)) return 'going to; will'
    // Round 9: a thing that 要 something done to it needs it (牛奶要冷藏, 这个要冷藏吗, 电脑要修): a thing wants nothing.
    if ((acts(c.next) || (c.next !== undefined && toBeDoneWord(c, c.next))) && c.prev !== undefined && c.attached && isThingSaid(c.dictionary, c.tokens, c.prev)) return 'need to; should'
    return 'to want'
  },
  会: (c) => {
    const t = c.translation
    if (t.has(/ (meeting|meetings) /)) return 'meeting'
    if (t.has(/ (can|could|able|know how|knows how) /)) return 'can; know how to'
    if (t.has(/ (will|would|going to|likely|probably|sure to) /)) return 'will (likely)'
    // 会好的, 会来吧: a prediction.
    if (c.after.length > 0 && /^(的|吧)$/.test(c.after[c.after.length - 1]!.text)) return 'will (likely)'
    return 'can; will'
  },
  想: (c) => {
    const t = c.translation
    if (t.has(/ (miss|misses|missed|missing) /)) return 'to miss'
    if (t.has(/ (want|wants|wanted|would like|like to|feel like) /)) return 'to want to'
    if (t.has(/ (think|thinks|thought|thinking|guess|suppose|believe|wonder) /)) return 'to think'
    if (c.prev !== undefined && /^(在|正在)$/.test(c.prev.text)) return 'to think'
    if (c.object !== undefined && PRONOUNS.has(c.object.text) && c.after.length === 1) return 'to miss'
    // 我想他已经睡了: a whole clause follows.
    if (c.next !== undefined && PRONOUNS.has(c.next.text) && c.after.filter((t2) => t2.learnable).length >= 2) return 'to think'
    if (c.next !== undefined && /^(一下|想|办法|清楚|好)$/.test(c.next.text)) return 'to think (about)'
    return 'to want to'
  },
  还: (c) => {
    if (c.token.numbered !== 'hai2') return undefined
    const t = c.translation
    // 还行, 还可以, 还不错, 还挺好: only fairly.
    if (c.next !== undefined && /^(行|好|可以|不错|挺|算|蛮|凑合|过得去|成)$/.test(c.next.text)) return 'fairly; pretty'
    // 比昨天还冷: even more.
    if (c.before.some((t2) => t2.text === '比')) return 'even (more)'
    if (t.has(/ (still|yet) /)) return 'still'
    if (c.next !== undefined && NEGATION.test(c.next.text)) return 'still; yet'
    if (t.has(/ (also|too|another|more|else|in addition|as well) /)) return 'also; more'
    if (c.next !== undefined && /^(要|有)$/.test(c.next.text)) return 'also; more'
    return 'still'
  },
  就: (c) => {
    const t = c.translation
    if (t.has(/ (as soon as|right after|once) /)) return 'as soon as'
    if (t.has(/ (right away|right there|right now|right back|immediately|at once|soon) /) || c.prev?.text === '马上') return 'right away'
    if (t.has(/ (just|only|exactly|simply) /)) return 'just; only'
    // 你说就行: that alone is enough.
    if (c.next !== undefined && /^(行|好|可以|够)$/.test(c.next.text) && c.after.length <= 2) return 'just; only'
    if (c.next !== undefined && /^(在|是)$/.test(c.next.text)) return 'right; exactly'
    return 'then'
  },
  点: (c) => {
    const t = c.translation
    // 买点菜, 喝点水, 多穿点: after a verb it is "a little" (去点菜 "go and order": 去 takes a verb).
    if (c.attached && isVerb(c.prev) && !t.has(/ (order|orders|ordered|ordering) /)) return 'a little; some'
    if (t.has(/ (order|orders|ordered|ordering) /) || c.after.some((t2) => /^(菜|外卖|东西|饭|餐|单|一份)/.test(t2.text))) return 'to order'
    // Round 7: 三点五米, 一点五倍: a decimal point between two numbers and before a unit.
    // Only before a unit of measure: 七点半, 七点十五见 are times.
    if (c.prev !== undefined && c.attached && NUMERALS.test(c.prev.text) && c.next !== undefined && /^[零一二两三四五六七八九]+$/.test(c.next.text) && /^(米|公斤|斤|公里|度|倍|万|亿|元|升|克|千克|厘米|毫米|公分|寸|尺|折|个百分点)$/.test(c.after[1]?.text ?? '')) return 'point (decimal)'
    if (c.prev !== undefined && NUMERALS.test(c.prev.text)) return "o'clock"
    // Round 7: what is ordered (想点个宫保鸡丁, 点两杯奶茶, 你想点什么), or nothing after one who orders (随便点, 你们点了吗).
    const thing = orderedThing(c)
    // 点一下这个按钮, 你点一下: tapping (not food).
    if (c.next !== undefined && /^(一下|下)$/.test(c.next.text) && !isFood(thing)) return 'to tap; to click'
    if (isFood(thing) || (thing !== undefined && /^(什么|啥|哪个|哪些)$/.test(thing.text))) return 'to order'
    if (thing === undefined && c.prev !== undefined && ORDERS_ALONE.test(c.prev.text) && !c.after.some((t2) => t2.text === '儿')) return 'to order'
    // 好点了, 快点, 便宜点, 小声点: a bit (more so).
    if (c.prev !== undefined && c.attached && (c.prev.text === '好' || DEGREE_BEFORE.test(c.prev.text) || isQuality(c.dictionary, c.prev) || /^(快|慢|早|晚|大|小|便宜|贵|轻|重|近|远|高|低|小声|大声|安静|干净|认真|仔细|小心|多|少)$/.test(c.prev.text))) return 'a bit'
    // 想点办法, 再加点盐: some (of a thing).
    if (thing !== undefined) return 'a little; some'
    if (t.has(/ (bit|little|some) /)) return 'a bit'
    return undefined
  },
  打: (c) => {
    const t = c.translation
    const object = c.object?.text ?? ''
    // 打完折, 打了八折: a discount said in two parts.
    if (c.after.slice(0, 3).some((t2) => t2.text === '折')) return 'to give (a discount)'
    if (object.startsWith('电话') || t.has(/ (call|calls|called|calling|phone|ring) /)) return 'to make (a call)'
    if (PLAY_OBJECTS.test(object) || t.has(/ (play|plays|played|playing) /)) return 'to play'
    if (/^(车|的|出租车)/.test(object)) return 'to take (a taxi)'
    // 打不开, 打得开: 打开 "to open" with can / cannot inside.
    if (c.next !== undefined && /^(不|得)$/.test(c.next.text) && c.after[1]?.text === '开') return 'to open (打开)'
    if (t.has(/ (hit|hits|beat|fight|fought|punch) /)) return 'to hit'
    return undefined
  },
  开: (c) => {
    const t = c.translation
    const object = c.object?.text ?? ''
    if (TURN_ON_OBJECTS.test(object) || t.has(/ (turn on|switch on|turned on|put on) /)) return 'to turn on'
    // The thing named first (这个灯怎么开, 空调开了吗): the topic is what is turned on.
    if (c.object === undefined && c.before.some((t2) => TURN_ON_OBJECTS.test(t2.text) && t2.text !== '火')) return 'to turn on'
    if (object === '车' || t.has(/ (drive|drives|drove|driving) /)) return 'to drive'
    // Round 9 fixes (council A6): the vehicle named first (这辆车开不动了, 车开得很快, 滴滴开到楼下了).
    if ((c.object === undefined || acts(c.object) || c.object.text.startsWith('不')) && c.before.some((t2) => VEHICLE.test(t2.text))) return 'to drive'
    if (object.startsWith('会') || t.has(/ (meeting) /)) return 'to hold (a meeting)'
    if (t.has(/ (boil|boils|boiled|boiling) /)) return 'to boil'
    // 水开了, 水快开了, 汤还没开: what is on the stove comes to the boil (adverbs may stand between).
    if (c.object === undefined && c.before.some((t2) => /^(水|汤|锅|粥|开水)$/.test(t2.text))) return 'to boil'
    if (object.startsWith('玩笑')) return 'to make (a joke)'
    if (c.attached && isVerb(c.prev)) return RESULT['开']
    return 'to open'
  },
  好: (c) => {
    if (c.token.numbered !== 'hao3') return undefined
    const t = c.translation
    // …，好吗？ after something proposed, or 好吗？ on its own: OK?
    if (c.clauseStart && c.next?.text === '吗' && c.after.length === 1) return 'OK?'
    if (c.clauseStart && c.clauseEnd) return 'OK; good'
    // 阿姨好, 大家好, 李姐好, 老师们好: hello (not 你好吗, 都好了).
    if (addressed(c) && greetingEnd(c)) return 'hello (greeting)'
    // 你妈妈好吗, 你身体好吗, 最近好吗: asks how someone is; only after something asked for (我们明天去好吗) is it "OK?".
    if (c.next?.text === '吗' && c.after.length === 1 && c.before.length > 0) {
      if (asksOk(c) || c.before.some((t2) => acts(t2))) return 'OK?'
      if (c.before.some((t2, i) => PRONOUNS.has(t2.text) || isAddressWord(t2.text) || nameParts(c.dictionary, c.tokens, c.index - c.before.length + i) !== undefined || /^(身体|最近|一切|家里|家人)$/.test(t2.text))) return 'well; fine'
      if (c.before.length >= 2) return 'OK?'
    }
    // Round 7: 你好点了没, 我感冒好点了, 吃了药好多了: better. 很好找, 不好买: easy to.
    if (better(c)) return 'better'
    if (easyTo(c)) return 'easy to'
    // 想好了吗, 我们说好了: decided, agreed (想 and 说 take a verb after them, so they are not counted as verbs).
    if (c.prev !== undefined && c.attached && /^(想|说)$/.test(c.prev.text) && c.next?.text === '了') return '(settled; agreed)'
    if (c.attached && isVerb(c.prev)) return goodAsResult(c, c.prev)
    // 饭好了, 衣服好了: what was being made or waited for is ready (the round-4 blind set's 好 "good"). Only with the
    // thing alone before it: 今天天气好了 stays "good".
    // 饭快好了, 饭马上就好了, 饭还没好: with "about to", "soon" or "not yet" between them it is still being made.
    const subject = c.before.filter((t2) => !/^(快|快要|就|马上|都|已经|早就|还|还没|没|没有|也)$/.test(t2.text))
    const waiting = c.before.length > subject.length
    // A person too (我快好了 "I'm almost ready"), but not on their own (你好了吗 is the rule below).
    const thing = subject.length === 1 && subject[0]!.learnable && !acts(subject[0]) && !DEGREE_BEFORE.test(subject[0]!.text) && (waiting || !PRONOUNS.has(subject[0]!.text))
    // 饭好了没有？ asks the same with a tag.
    const ended = c.after.every((t2, i) => t2.particle || (i > 0 && i === c.after.length - 1 && /^(没|没有)$/.test(t2.text)))
    if (thing && ended && (c.next?.text === '了' || (waiting && c.before.some((t2) => /^(没|还没|没有)$/.test(t2.text))))) return 'ready; done'
    if (c.before.length === 1 && c.prev !== undefined && c.prev.learnable && !acts(c.prev) && !DEGREE_BEFORE.test(c.prev.text) && c.next?.text === '了' && c.after.every((t2) => t2.particle)) return 'ready; done'
    // 好多人, 好少: "so many", "so few".
    if (c.next !== undefined && /^(多|少)$/.test(c.next.text)) return 'so (many; much)'
    // Round 8: 他好能吃啊, 你好会说话, 我好想去: 好 before can, know how or want to and a verb is "so".
    if (c.next !== undefined && c.next.start === c.token.end && /^(能|会|想)$/.test(c.next.text) && acts(c.after[1]) && (c.prev === undefined || (!ATTRIBUTIVE.test(c.prev.text) && !isVerb(c.prev)))) return 'so; very'
    if (isDegree(c)) return 'so; very'
    if (c.next !== undefined && c.next.learnable && t.has(/ (so|very|really|such|quite) /)) return 'so; very'
    // 好漂亮的花！, 好大的雨: an exclamation about a thing.
    if (c.clauseStart && c.after[1]?.text === '的' && c.next !== undefined && c.next.start === c.token.end && (c.next.text.length === 1 || isQuality(c.dictionary, c.next)) && !acts(c.next)) return 'so; very'
    // 好冷啊, 好累呀: an exclamation.
    if (c.next !== undefined && c.next.learnable && c.after.length === 2 && /^(啊|呀|哦|哇|了)$/.test(c.after[1]!.text)) return 'so; very'
    return 'good'
  },
  多: (c) => {
    const t = c.translation
    // Round 7 (the round-7 blind set): 一个多小时, 十多个人, 两百多, 五十多岁, 一年多: more than (a count).
    const prev = c.prev
    if (prev !== undefined && c.attached && (prev.kind === 'number' || (NUMERALS.test(prev.text) && prev.text !== '半') || /^[一二两三四五六七八九十几]+个$/.test(prev.text) || (/^(年|天|月|岁|斤|块|米|公斤|公里|周|倍|分钟|小时|次)$/.test(prev.text) && c.before.length >= 2 && (c.before[c.before.length - 2]!.kind === 'number' || NUMERALS.test(c.before[c.before.length - 2]!.text))))) return 'more than; over'
    if (c.prev !== undefined && /^(很|太|好|这么|那么|特别|非常|挺|最)$/.test(c.prev.text)) return 'many; much'
    if (c.next !== undefined && c.next.learnable && t.has(/ (more|extra) /)) return 'more'
    // 多吃一点, 多穿点: do more of it.
    if ((c.clauseStart || (c.prev !== undefined && PRONOUNS.has(c.prev.text))) && isVerb(c.next)) return 'more'
    if (t.has(/ how (much|many|old|long|far|big) /)) return 'how (much)'
    return 'many; much'
  },
  对: (c) => {
    const t = c.translation
    if (c.attached && isVerb(c.prev)) return RESULT['对']
    if (c.clauseEnd || c.clauseStart && c.after.length === 0) return 'right; correct'
    if (c.next !== undefined && (PRONOUNS.has(c.next.text) || c.next.learnable) && c.after.length >= 2) return 'to; towards'
    if (t.has(/ (right|correct|exactly|yes) /)) return 'right; correct'
    return 'to; towards'
  },
  给: (c) => {
    if (c.token.numbered !== 'gei3') return undefined
    const t = c.translation
    if (c.prev !== undefined && /^(送|寄|还|交|借|打|发|递|卖|传|拿|带)$/.test(c.prev.text)) return 'to'
    if (t.has(/ (give|gives|gave|giving|hand|pass) /)) return 'to give'
    const rest = c.after.slice(1)
    const thenVerb = rest.length > 0 && !NUMERALS.test(rest[0]!.text) && !/^(一个|个|这个|那个|一|点|一点)/.test(rest[0]!.text)
    if (t.has(/ let (me|him|her|us|them) /)) return 'to let'
    if (thenVerb) return 'for; to'
    if (t.has(/ for /)) return 'for'
    return 'to give'
  },
  在: (c) => {
    if (c.clauseEnd) return 'to be there'
    const t = c.translation
    if (c.next !== undefined && t.has(PROGRESSIVE) && !t.has(/ (at|in|on) (the|my|your|his|her|our|their|home) /)) return '(doing: -ing)'
    // 他在睡觉, 我在想: a verb right after it, not a place.
    const next = c.next
    if (next !== undefined && next.learnable && next.gloss.startsWith('to ') && !next.gloss.startsWith('to be') && !isVerb(c.prev) && !t.has(/ (at|in|on|inside) /)) return '(doing: -ing)'
    return 'at; in'
  },
  怎么: (c) => {
    const t = c.translation
    if (t.has(/ (why|how come) /)) return 'why; how come'
    if (t.has(/ how /)) return 'how'
    if (c.next !== undefined && /^(还|又|不|没|会|这么|那么)$/.test(c.next.text)) return 'why; how come'
    // 你怎么回来这么早: what was done "so early" asks why.
    if (c.after.some((t2) => /^(这么|那么)$/.test(t2.text))) return 'why; how come'
    return 'how'
  },
  才: (c) => {
    const t = c.translation
    if (t.has(/ (until|not before|only then|only after) /)) return 'not until'
    if (t.has(/ just /)) return 'just (now)'
    if (t.has(/ only /)) return 'only'
    if (c.prev !== undefined && (c.prev.kind === 'number' || NUMERALS.test(c.prev.text) || /(点|号|天|月|年|晚上|早上|明天|昨天|今天|后|以后|现在)$/.test(c.prev.text))) return 'not until'
    if (c.next !== undefined && (c.next.kind === 'number' || NUMERALS.test(c.next.text))) return 'only'
    return 'only then; just'
  },
  都: (c) => {
    if (c.token.numbered !== 'dou1') return undefined
    const t = c.translation
    if (t.has(/ already /)) return 'already'
    if (t.has(/ even /)) return 'even'
    // 冻得手都红了, 哭得眼睛都肿了: so much that … even (after a manner 得).
    if (c.before.some((t2) => t2.text === '得' && t2.numbered === 'de5') && c.prev !== undefined && !c.prev.particle) return 'even; so much that'
    // 一点都不, 什么都没, 谁都不: (not) at all.
    const before = c.before.map((t2) => t2.text).join('')
    if (c.next !== undefined && NEGATION.test(c.next.text) && /(一点|一下|一个|一次|一口|什么|谁|哪|怎么)/.test(before)) return '(not) at all'
    if (/(什么|谁|哪|怎么|多少)/.test(before)) return 'all; any (at all)'
    // 都十点了: already.
    if (c.after.some((t2) => t2.kind === 'number' || NUMERALS.test(t2.text) || /^(这么|那么)/.test(t2.text)) && c.after[c.after.length - 1]?.text === '了') return 'already'
    return 'all; both'
  },
  把: (c) => {
    if (c.prev !== undefined && (c.prev.kind === 'number' || NUMERALS.test(c.prev.text) || /^[这那哪每几]$/.test(c.prev.text))) return '(measure: handful; chair)'
    return c.after.some((t) => t.learnable) ? '(marks the object)' : undefined
  },
  被: (c) => (c.after.some((t) => t.learnable) ? '(passive) by' : undefined),
  别: (c) => (c.next !== undefined ? "don't" : undefined),
  再: (c) => {
    const t = c.translation
    if (t.has(/ (again|once more|another) /)) return 'again'
    if (c.next !== undefined && c.next.text === '也') return '(never) again'
    // 再说吧: we'll see later.
    if (c.next !== undefined && c.next.text === '说' && c.after.slice(1).every((t2) => t2.particle)) return 'later (then)'
    const before = c.tokens.slice(0, c.index).map((t2) => t2.text).join('')
    if (LATER.test(before) || t.has(/ (then|after|first|until|later|in a bit|in a minute|in a moment|in a while|soon) /)) return 'then (after that)'
    return 'again'
  },
  挺: (c) => (c.next !== undefined && c.next.learnable ? 'quite; rather' : undefined),
  看: (c) => {
    if (c.token.numbered !== 'kan4') return undefined
    const t = c.translation
    const object = c.object?.text ?? ''
    if (WATCH_OBJECTS.test(object) || t.has(/ (watch|watches|watched|watching) /)) return 'to watch'
    if (/^(病|医生|牙)/.test(object)) return 'to see (a doctor)'
    // 来看我, 去看奶奶: visiting someone.
    if (c.prev !== undefined && /^(来|去|回来|回去|过来)$/.test(c.prev.text) && c.object !== undefined && (PRONOUNS.has(c.object.text) || isAddressWord(c.object.text) || /\b(mother|father|grandmother|grandfather|grandma|grandpa|aunt|uncle|friend|parents|child|baby|teacher)\b/.test(c.object.gloss))) return 'to visit; to see'
    // 试试看, 尝尝看: try and see.
    const b = c.before
    if (c.clauseEnd && c.prev !== undefined && ((c.prev.text.length === 2 && c.prev.text.charAt(0) === c.prev.text.charAt(1)) || (b.length >= 2 && b[b.length - 2]!.text === c.prev.text))) return '(try and see)'
    if (t.has(/ (read|reads|reading) /) || /^(书|报)/.test(object)) return 'to read'
    if (t.has(/ (think|thinks|seem|seems|looks like|guess|reckon) /)) return 'to think; to judge'
    if (t.has(/ (see|saw|seen) /) && !t.has(/ look /)) return 'to see'
    return 'to look at'
  },
  用: (c) => {
    const t = c.translation
    if (c.after.filter((t2) => t2.learnable).length >= 2 && t.has(/ (with|using) /)) return 'with; using'
    if (c.prev?.text === '不' || t.has(/ (no need|need not|not need) /)) return 'to need'
    return 'to use'
  },
  菜: (c) => {
    const t = c.translation
    // 种菜, 种上菜, 种了点菜: what is grown.
    if (c.before.some((t2) => t2.text === '种' && t2.numbered === 'zhong4')) return 'vegetables'
    if (t.has(/ (vegetable|vegetables|greens|veggies) /)) return 'vegetables'
    if (t.has(/ (grocery|groceries) /) || c.prev?.text === '买' || (c.prev?.text === '点' && c.before.some((t2) => t2.text === '买'))) return 'groceries'
    return 'dish (of food)'
  },
  回: (c) => {
    // 这回我请客, 下回, 三回: a time, as 次 is (这次, 下次).
    if (afterMeasureLead(c) || (c.prev !== undefined && c.attached && /^(上|下)$/.test(c.prev.text))) return 'time; occasion'
    const t = c.translation
    if (t.has(/ (reply|replied|replies|answer|answered|respond|responded|text back|write back|wrote back) /) || c.after.some((t2) => /^(消息|信|微信|短信|邮件|电话)/.test(t2.text))) return 'to reply'
    return undefined
  },
  没: (c) => {
    if (c.token.numbered !== 'mei2') return undefined
    const t = c.translation
    if (t.has(/ (out of|no|without|have no|has no|there is no|there are no) /) && !t.has(/ not /)) return "not have; no"
    return "not; didn't"
  },
  行: (c) => (c.clauseStart && c.clauseEnd ? 'OK; all right' : undefined),
  带: (c) => (c.object !== undefined || c.translation.has(/ (bring|brought|take|took|carry|carried) /) ? 'to bring; to take' : undefined),
  让: (c) => {
    const t = c.translation
    if (t.has(/ (make|makes|made) /)) return 'to make (someone)'
    if (t.has(/ (ask|asks|asked|tell|told|tells) /)) return 'to ask (someone to)'
    return 'to let'
  },
  不要: (c) => {
    if (c.prev?.text === '要') return '(… or not?)'
    return c.translation.has(/ not want | (do not|don't) want /) ? "don't want" : "don't"
  },
  里: (c) => (c.prev !== undefined && c.prev.learnable ? 'in; inside' : undefined),
  上: (c) => {
    if (c.next !== undefined && PERIOD.test(c.next.text)) return 'last; previous'
    if (c.attached && isVerb(c.prev)) return RESULT['上']
    if (c.prev !== undefined && c.prev.learnable && !isVerb(c.prev)) return 'on; above'
    if (c.next !== undefined && /^(班|课|学|网|楼|车|床|厕所|街|山)/.test(c.next.text)) return 'to go to; to get on'
    return undefined
  },
  下: (c) => {
    if (c.next !== undefined && PERIOD.test(c.next.text)) return 'next'
    // The round-6B blind set: 下了地铁 "got off the subway", 下菜, 下饺子 "put the dumplings in" (into the pot).
    const object = c.object?.text ?? ''
    if (/^(地铁|公交|公交车|车|飞机|火车|高铁|动车|船|出租车|大巴|电梯)$/.test(object)) return 'to get off'
    // 下碗面, 下两包饺子: past a measure (the round-7 blind set).
    const food = c.after.find((t2) => t2.learnable && !/^(碗|一碗|两碗|包|一包|袋|一袋|盘|一盘|锅|点|一点|些|一些|个|一个|了)$/.test(t2.text) && !NUMERALS.test(t2.text))?.text ?? ''
    if (/^(菜|饺子|面|面条|馄饨|汤圆|米|米饭|粉|肉|鱼|虾|丸子|青菜|锅)$/.test(object) || /^(饺子|面|面条|馄饨|汤圆|粉|米线)$/.test(food)) return 'to put in (to cook)'
    // 水下不去, 放得下: a direction, can or cannot.
    if (c.next !== undefined && /^(不|得)$/.test(c.next.text) && /^(去|来)/.test(c.after[1]?.text ?? '')) return '(down)'
    if (c.after.slice(0, 2).some((t2) => /^(雨|雪|大雨|小雨|大雪)$/.test(t2.text))) return 'to fall (rain, snow)'
    if (c.attached && isVerb(c.prev)) return RESULT['下']
    if (c.prev !== undefined && c.prev.learnable && !isVerb(c.prev)) return 'under; below'
    if (c.next !== undefined && /^(班|课|楼|车|床)/.test(c.next.text)) return 'to finish; to get off'
    return undefined
  },
  快: (c) => {
    const t = c.translation
    if (c.next !== undefined && /^(点|一点|些|一些)$/.test(c.next.text)) return 'quick; hurry'
    if (c.prev !== undefined && (c.prev.text === '得' || c.prev.text === '很' || c.prev.text === '太' || isVerb(c.prev))) return 'fast'
    // Before a verb with no 了 or 要 to say "about to", a command: 饭好了，快来吃 "hurry", 快去睡觉, 快走吧.
    if (acts(c.next) && !c.after.some((t2) => /^(了|要|快要)$/.test(t2.text))) return 'hurry; quickly'
    if (t.has(/ (almost|nearly|about to|soon|close to|running out|any minute) /)) return 'about to; almost'
    // 快过期了, 快到了, 快好了: nearly there.
    if (c.next !== undefined && c.after.some((t2) => t2.text === '了')) return 'about to; almost'
    if (c.next !== undefined && c.next.text === '要') return 'about to'
    if (t.has(/ (quick|quickly|fast|hurry) /)) return 'fast; quick'
    return 'fast; quick'
  },
  一直: (c) => {
    const t = c.translation
    if (c.next !== undefined && NEGATION.test(c.next.text)) return 'never; all along'
    if (t.has(/ (never) /)) return 'never; all along'
    if (t.has(/ straight /)) return 'straight on'
    return 'all along; always'
  },
  也: (c) => {
    const before = c.before.map((t2) => t2.text).join('')
    if (c.next !== undefined && NEGATION.test(c.next.text) && /(一点|一下|一个|一次|一口|什么|谁|哪|怎么)/.test(before)) return '(not) at all'
    return undefined
  },
  又: (c) => {
    if (c.after.some((t2) => t2.text === '又') || c.before.some((t2) => t2.text === '又')) return 'both… and…'
    return 'again'
  },
  那: (c) => {
    if (c.token.numbered !== 'na4') return undefined
    // 那我们走吧, 那你呢: then; so.
    if (c.clauseStart && c.next !== undefined && (PRONOUNS.has(c.next.text) || /^(就|还|先|再|也|要|算|好|行)$/.test(c.next.text))) return 'then; so'
    // 那，你明天来吗？: on its own before more is said, "well then".
    if (c.clauseStart && c.after.length === 0 && c.tokens.slice(c.index + 1).some((t2) => t2.learnable)) return 'well then; so'
    return undefined
  },
  可: (c) => {
    if (c.clauseStart && c.after.length > 0) return 'but'
    if (c.after.length > 0 && c.after[c.after.length - 1]!.text === '了') return 'really; so'
    return undefined
  },
  到: (c) => {
    const t = c.translation
    // 买到, 搬到客厅: after a one-character verb (外卖到了 is the takeout arriving).
    if (c.attached && isVerb(c.prev) && c.prev.text.length === 1) return c.next !== undefined && c.next.learnable && !c.next.particle ? 'to (a place); up to' : RESULT['到']
    if (c.next !== undefined && (c.next.kind === 'number' || NUMERALS.test(c.next.text) || /^(几点|明天|晚上|现在|什么时候|周末)/.test(c.next.text))) return 'until; up to'
    if (t.has(/ until /)) return 'until; up to'
    return 'to arrive; to reach'
  },
  关: (c) => {
    const object = c.object?.text ?? ''
    if (/^(门|窗|窗户|冰箱|柜)/.test(object) || c.translation.has(/ (close|closed|shut) /)) return 'to close'
    if (TURN_ON_OBJECTS.test(object) || c.translation.has(/ (turn off|switch off|turned off) /)) return 'to turn off'
    return undefined
  },
  过: (c) => {
    if (c.token.numbered !== 'guo4') return undefined
    const object = c.object?.text ?? ''
    if (/^(马路|路|桥|河|街|红绿灯)/.test(object)) return 'to cross'
    if (/^(生日|年|节|春节|圣诞|周末)/.test(object)) return 'to celebrate; to spend'
    if (/^(日子)/.test(object)) return 'to live (life)'
    if (c.next !== undefined && (c.next.kind === 'number' || NUMERALS.test(c.next.text) || /^(一会|几天|两天)/.test(c.next.text))) return 'after (some time)'
    return undefined
  },
  等: (c) => {
    if (c.clauseEnd && c.prev !== undefined && c.before.length >= 2 && !PRONOUNS.has(c.prev.text)) return 'and so on'
    // 等你回来再说: once; when.
    if (c.clauseStart && c.after.some((t2) => /^(再|就)/.test(t2.text)) && !/^(一下|一会|会儿|着)/.test(c.next?.text ?? '')) return 'once; when'
    return 'to wait (for)'
  },
  不想: () => "don't want to",
  去: (c) => (broughtHither(c) ? DIRECTION['去'] : undefined),
  // 疼得厉害, 雨下得好厉害: how badly; otherwise 你好厉害 "amazing" (the first sense).
  厉害: (c) => (c.before.some((t2) => t2.text === '得') || c.translation.has(/ (badly|severe|severely|terrible|terribly|a lot|so much|heavily|hard) /) ? 'badly; severely' : undefined),
  // At home 加油 is "come on!" (the first sense); with a car or fuel in the line it is filling up.
  加油: (c) => (c.tokens.some((t2) => /^(车|油|汽油|油箱|加油站|开车)$/.test(t2.text)) || c.translation.has(/ (gas|fuel|petrol|refuel|refuelling|refueling|tank) /) ? 'to refuel' : undefined),
  // 我不好意思问他: someone is too shy to do something; said to someone (不好意思，我来晚了; 不好意思打扰一下) it is "sorry".
  不好意思: (c) => (c.before.some((t2) => t2.learnable) && isVerb(c.next) ? 'too embarrassed to' : undefined),
  // 辛苦了, 你辛苦了, 大家辛苦了: thanks for the work; 工作很辛苦 is "hard".
  辛苦: (c) => {
    const rest = c.after.filter((t2) => !t2.particle)
    const thanks = c.after.some((t2) => t2.text === '了') && rest.every((t2) => PRONOUN.test(t2.text)) && !c.before.some((t2) => /^(很|好|太|真|挺|非常|这么|那么|特别|多)$/.test(t2.text))
    return thanks ? 'thanks for your hard work' : undefined
  },
  // 地 dì on its own at home is the floor (拖地, 我刚把地拖了, 地上): the reading is chosen in annotate.ts.
  地: (c) => (c.token.numbered === 'di4' ? 'floor; ground' : undefined),
  // 拖 with the floor in its clause is mopping (我刚把地拖了, 地拖了吗); otherwise "to drag" (拖箱子) or "to delay" (拖了很久).
  拖: (c) => (c.before.some((t2) => t2.text === '地' && t2.numbered === 'di4') || c.next?.text === '地' ? 'to mop' : undefined),
  喂: (c) => (c.clauseStart && c.clauseEnd ? 'hello? hey' : c.after.length > 0 ? 'to feed' : undefined),
  // 再说吧 "we'll see later"; 你再说一遍 "say it again".
  再说: (c) => (c.after.some((t2) => t2.learnable) || c.translation.has(/ again /) ? 'to say again' : 'later (we will see)'),
  还是: (c) => {
    const t = c.translation
    if (t.has(/ or /) || (c.before.some((t2) => t2.learnable) && /[？?]/.test(c.tokens.slice(c.index).find((t2) => t2.kind === 'punct')?.text ?? ''))) return 'or'
    if (t.has(/ (better|should) /)) return 'had better'
    return 'still; had better'
  },
  到底: (c) => (c.after.some((t2) => /^(什么|怎么|谁|哪|为什么|多少|几|是不是|吗)/.test(t2.text)) || c.translation.has(/ (on earth|exactly|actually) /) ? 'exactly; on earth' : undefined),
  死: (c) => (c.prev !== undefined && c.attached && c.next?.text === '了' ? 'extremely; to death' : undefined),
  跟: (c) => {
    const t = c.translation
    if (c.after.some((t2) => /^(说|讲|聊|道歉|商量)/.test(t2.text)) && !c.after.some((t2) => t2.text === '一起')) return 'to; with'
    if (t.has(/ (follow|follows|followed) /)) return 'to follow'
    return 'with'
  },
  叫: (c) => {
    const t = c.translation
    const object = c.object?.text ?? ''
    if (/^(外卖|车|出租车|快递)/.test(object) || t.has(/ (order|orders|ordered) /)) return 'to order'
    if (t.has(/ (name|named|called) /) || (c.prev !== undefined && /^(这|那|这个|那个|它)$/.test(c.prev.text))) return 'to be called'
    if (t.has(/ (shout|yell|scream) /)) return 'to shout'
    if (t.has(/ (ask|asked|tell|told) /)) return 'to ask (someone to)'
    return 'to call'
  },
}

// ---------------------------------------------------------------------------

function readingSenses(dictionary: Dictionary, token: AnnotatedToken): { senses: readonly string[]; key: string } | undefined {
  if (token.entryId < 0) return undefined
  const entry = dictionary.entry(token.entryId)
  const reading = entry.readings.find((item) => item.numbered === token.numbered) ?? entry.readings[0]
  if (reading === undefined) return undefined
  return { senses: reading.senses, key: `${token.entryId}|${reading.numbered}` }
}

function bestByTranslation(list: readonly Alternative[], translation: Translation, classifierOk: boolean): Alternative | undefined {
  if (translation.stems.size === 0) return undefined
  let best: Alternative | undefined
  let bestScore = 0
  for (const alternative of list) {
    if (alternative.classifier && !classifierOk) continue
    let matched = 0
    for (const s of alternative.stems) if (translation.stems.has(s)) matched++
    if (matched === 0) continue
    // Full coverage of a sense's words beats a partial match; function-word senses are weak evidence.
    const score = (matched / alternative.stems.length) * (alternative.weak ? 0.3 : 1) * (alternative.marked ? 0.6 : 1)
    if (score > bestScore) {
      best = alternative
      bestScore = score
    }
  }
  return best
}

/** English that describes rather than acts or names: "slippery", "loose", "smooth", "tight". */
const DESCRIBING = /^(\w+(y|ous|ful|ive|ish|ant|ent|al|ic|ible|able|less)|slow|fast|loose|tight|smooth|soft|hard|wet|dry|hot|cold|warm|cool|quiet|clean|full|thin|thick|sharp|blunt|dull|weak|strong|old|new|cheap|dear|high|low|deep|shallow|light|dark|tired|fresh|stale|raw|ripe)$/
/**
 * After a degree word (太滑了, 很滑, 有点松) a word is said as a quality: when its first sense acts ("to slip; to slide")
 * and a later one describes ("slippery; smooth"), the later one (round 6B, the round-6B blind set). Verbs of feeling
 * keep theirs (很喜欢 "to like").
 */
function describedAfterDegree(c: Context, list: readonly Alternative[]): string | undefined {
  if (c.prev === undefined || !c.attached || !/^(很|太|好|挺|真|有点|有些|比较|更|最|特别|非常|这么|那么)$/.test(c.prev.text) || FEELING.test(c.token.text)) return undefined
  const usable = list.filter((alternative) => !alternative.marked && !alternative.classifier)
  // "to be willing", "to feel cold": already said of the subject (很乐意 is not "content").
  if (!usable[0]?.text.startsWith('to ') || /^to (be|feel|get|become) /.test(usable[0].text)) return undefined
  return usable.find((alternative) => !alternative.text.startsWith('to ') && DESCRIBING.test(alternative.text))?.text
}

/** Two senses name one idea when content words share a root (one starts the other, or the first four letters match): "to move; movement", "to analyze; analysis". */
const sharesRoot = (a: Alternative, b: Alternative) =>
  !a.weak && !b.weak && a.stems.some((x) => b.stems.some((y) => sameRoot(x, y)))
const sameRoot = (x: string, y: string) =>
  x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x))) || (x.length >= 4 && y.length >= 4 && x.slice(0, 4) === y.slice(0, 4))

function fallback(list: readonly Alternative[], classifierOk: boolean): string | undefined {
  const usable = list.filter((alternative) => (classifierOk || !alternative.classifier) && !alternative.marked)
  const pool = usable.length > 0 ? usable : list
  const first = pool[0]
  if (first === undefined) return undefined
  // Two short synonyms read better than one when they fit: "to buy; to purchase" stays one line. The second is shown
  // only when CC-CEDICT gives both as one sense or they share a word root ("to analyze; analysis"). A separate sense is
  // too often another meaning (火 "fire; urgent", 外面 "outside; surface", 水 "water; to swim"), and no offline test
  // told synonyms from other meanings well enough (round 4: docs/learning-core.md, "The short gloss").
  const second = pool.find((alternative) => alternative.text !== first.text)
  const related = second !== undefined && (second.sense === first.sense || sharesRoot(first, second))
  if (second !== undefined && related && first.text.length + second.text.length + 2 <= MAX_MEANING_LENGTH && first.text.length <= 12 && second.text.length <= 12) {
    return `${first.text}; ${second.text}`
  }
  return first.text
}

/** A word that names a person: never a thing that needs something done to it. */
const PERSON_ENGLISH = /\b(child|children|kid|son|daughter|girl|boy|man|woman|person|people|baby|friend|wife|husband|mother|mom|mum|father|dad|sister|brother|aunt|uncle|teacher|roommate|everybody|everyone|someone|somebody|cat|dog)\b/i
/** A time, not a thing: 礼拜二要出差, 晚上要加班. */
const TIME_ENGLISH = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|tonight|tomorrow|today|yesterday|week|month|year|weekend|noon|now|later|moment|time)\b/i
/** The subject right before 要 is a thing: 这个, 牛奶, 电脑 (not 我, 妈, 小林, 大家). */
function isThingSaid(dictionary: Dictionary, tokens: readonly AnnotatedToken[], token: AnnotatedToken): boolean {
  if (/^(这个|那个|这|那|这些|那些)$/.test(token.text)) return true
  if (!token.learnable || token.particle || acts(token) || PRONOUNS.has(token.text) || isAddressWord(token.text) || SAID_OF.test(token.text) || AHEAD.test(token.text)) return false
  if (PERSON_ENGLISH.test(token.gloss) || TIME_ENGLISH.test(token.gloss) || nameAt(dictionary, tokens, tokens.indexOf(token)) !== undefined) return false
  return true
}
/** A word the dictionary leads with as a noun but that is a deed here (冷藏 "refrigeration"). */
const toBeDoneWord = (c: Context, word: AnnotatedToken): boolean =>
  word.text.length >= 2 && !word.gloss.startsWith('to ') && (/^\w+$/.test(word.gloss) || /(tion|sion|ment|ance|ence|ing|age|ure|sis|ness)$/.test(word.gloss)) && (readingSenses(c.dictionary, word)?.senses ?? []).some((sense) => /(^|; )to /.test(sense))

/** Words after which comes something to be done: must, should, need to, don't. */
const TO_BE_DONE_AFTER = /^(要|该|应该|应当|需要|必须|别|不用|不要|不必|记得|得要|还得|也得|都得|赶紧|赶快|好好)$/
/** 鸡蛋得冷藏, 你该理发了, 这个得冷藏起来: the word is a deed (round 9). 得 counts only as děi "have to". */
function toBeDone(c: Context): boolean {
  // Only where the dictionary leads with a noun: one word, or a last word that names a thing done ("refrigeration",
  // "physical examination"); 快点 "hurry up; faster" already says the deed.
  if (c.token.text.length < 2 || c.token.gloss.startsWith('to ') || !(/^\w+$/.test(c.token.gloss) || /(tion|sion|ment|ance|ence|ing|age|ure|sis|ness)$/.test(c.token.gloss))) return false
  const prev = c.prev
  if (prev !== undefined && (TO_BE_DONE_AFTER.test(prev.text) || (prev.text === '得' && prev.numbered === 'dei3'))) return true
  return c.next !== undefined && c.next.start === c.token.end && /^(起来|一下|一下儿)$/.test(c.next.text)
}

/**
 * A word that is something done in this sentence by its own rule, whatever its dictionary gloss (round 9: 热 "hot" is
 * "to heat up" in 菜热好了, so 好 after it is the result "done", not "good").
 */
function actsHere(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number, translation: string): boolean {
  const token = tokens[index]
  if (token === undefined || token.kind !== 'word' || AUXILIARY.has(token.text) || RULES[token.text] === undefined) return false
  return RULES[token.text]!(contextOf(dictionary, tokens, index, translationOf(translation)))?.startsWith('to ') ?? false
}

/** English words too light to tell one sense from another: see `translationOverRule`. */
const LIGHT_ENGLISH: ReadonlySet<string> = new Set(['get', 'take', 'make', 'do', 'have', 'run', 'go', 'come', 'put', 'set', 'give', 'keep', 'hold', 'dead'].map(stem))
/**
 * A word's own rule against what the translation says (round 9 fixes, council A6): the rule reads the words around it,
 * the translation says what was meant, and when they disagree the translation wins. They disagree when no word of the
 * rule's meaning is in the translation and one of the word's own senses is there whole (车停在楼下 "The car stopped
 * downstairs": 停 is "to stop", not the rule's "to park (a car)"; 我明天要去 "I want to go tomorrow": 要 is "to want").
 * Words of the translation that another word of the line says are not evidence for this one: "go" in "I want to go"
 * is 去's, so it does not hold up 要's "going to; will", and "car" is 车's. A sense that is one light English word
 * (`LIGHT_ENGLISH`: "get", "run", "dead") is no evidence on its own: English says "get some cash" for 取钱 "to withdraw",
 * "the meeting runs until three" for 开会, "dead tired" for 困死了.
 */
function translationOverRule(c: Context, meaning: string): string | undefined {
  const translation = c.translation
  if (translation.stems.size === 0) return undefined
  const claimed = new Set<string>()
  for (const other of c.tokens) if (other !== c.token && other.learnable && !other.particle) for (const s of contentStems(other.gloss)) claimed.add(s)
  const heard = (s: string) => translation.stems.has(s) && !claimed.has(s)
  const said = contentStems(meaning.replace(/[()]/g, ' '))
  if (said.some(heard)) return undefined
  const senses = readingSenses(c.dictionary, c.token)
  if (senses === undefined) return undefined
  const found = alternatives(senses.senses, senses.key).find(
    (alternative) =>
      !alternative.weak && !alternative.marked && !alternative.classifier && alternative.stems.every(heard) && !(alternative.stems.length === 1 && LIGHT_ENGLISH.has(alternative.stems[0]!)) && !alternative.stems.some((s) => said.some((x) => sameRoot(s, x))),
  )
  return found?.text
}

/**
 * The meaning of `tokens[index]` in this sentence. `translation` is the
 * turn's English from the engine (may be ""). Pure and cheap: rules, then
 * translation words, then the dictionary.
 */
export function meaningInSentence(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number, translation = ''): SentenceMeaning {
  const token = tokens[index]
  if (token === undefined || (token.kind !== 'word' && token.kind !== 'number')) return { meaning: '', source: 'dictionary' }
  if (token.kind === 'number') return { meaning: numberMeaning(token), source: 'rule' }
  if (token.entryId < 0) return { meaning: token.gloss, source: 'dictionary' }
  const name = nameAt(dictionary, tokens, index)
  if (name !== undefined) return { meaning: name, source: 'rule' }
  const title = titleMeaning(dictionary, tokens, index)
  if (title !== undefined) return { meaning: title, source: 'rule' }
  const context = contextOf(dictionary, tokens, index, translationOf(translation))
  // 阿姨你好, 叔叔好, 姐早: a title said to someone before a greeting is how they are called.
  if (TITLE_MEANING[token.text] !== undefined && greetedAfter(context)) return { meaning: TITLE_MEANING[token.text]!, source: 'rule' }
  // Round 9 fixes (council A7): a verb said twice before its verb + object word, "do it a little": 散散步, 聊聊天, 通通风.
  const following = context.next
  if (token.text.length === 1 && following !== undefined && following.start === token.end && following.text.length >= 2 && following.text.charAt(0) === token.text && (acts(following) || toBeDoneWord(context, following))) return { meaning: '(briefly; a little)', source: 'rule' }
  if (token.particle) {
    const particle = PARTICLES[token.text]
    if (particle !== undefined) {
      const meaning = particle(context)
      if (meaning !== undefined) return { meaning, source: 'rule' }
    }
  }
  // Right after a verb, a result or direction (吃完, 做好, 关上, 拿来) — unless the word has its own rule.
  const verb = context.prev !== undefined && (isVerb(context.prev) || actsHere(dictionary, tokens, tokens.indexOf(context.prev), translation)) ? context.prev : undefined
  if (context.attached && verb !== undefined && token.text !== '到' && token.text !== '开' && !asksOk(context)) {
    // 坐车来, 开车去, 打车回来: how one comes or goes, not a direction after carrying (round 7, seen while attacking 拿杯水来).
    const travels = /^(坐|骑|开|打|乘|搭)(车|飞机|地铁|公交|出租|的|船|高铁|火车)/.test(verb.text)
    const result = token.text === '好' ? goodAsResult(context, verb) : (RESULT[token.text] ?? (MOTION.test(verb.text) && !travels ? DIRECTION[token.text] : undefined))
    if (result !== undefined) return { meaning: result, source: 'rule' }
  }
  // 三块五, 十块零五: the next unit down after a money unit.
  const tail = NUMERALS.test(token.text) ? moneyTail(context) : undefined
  if (tail !== undefined) return { meaning: tail, source: 'rule' }
  const brief = briefAction(context)
  if (brief !== undefined) return { meaning: brief, source: 'rule' }
  const rule = RULES[token.text]
  if (rule !== undefined) {
    const meaning = rule(context)
    if (meaning !== undefined) {
      const heard = translationOverRule(context, meaning)
      if (heard !== undefined) return { meaning: heard, source: 'translation' }
      return { meaning: shorten(meaning), source: 'rule' }
    }
  }
  const senses = readingSenses(dictionary, token)
  if (senses === undefined) return { meaning: token.gloss, source: 'dictionary' }
  const list = alternatives(senses.senses, senses.key)
  const exaggerated = exaggeration(context, list)
  if (exaggerated !== undefined) return { meaning: exaggerated, source: 'rule' }
  const measure = measureMeaning(context, list)
  if (measure !== undefined) return { meaning: measure, source: 'rule' }
  // Round 9 fixes (council A7): after the verb said twice (通通风, 晒晒太阳) the verb + object word is the deed: 通风 "to
  // ventilate", where CC-CEDICT leads with "airy".
  const doubledBefore = context.prev !== undefined && context.attached && token.text.length >= 2 && context.prev.text === token.text.charAt(0)
  const deed = doubledBefore ? list.find((alternative) => alternative.text.startsWith('to ') && !alternative.marked && !alternative.classifier) : undefined
  if (deed !== undefined) return { meaning: deed.text, source: 'rule' }
  const classifierOk = context.prev !== undefined && (context.prev.kind === 'number' || NUMERALS.test(context.prev.text) || /^[这那哪每几]$/.test(context.prev.text))
  // Round 9 (M1-CORE): after "must", "should" or "need to" a word is something to be done (鸡蛋得冷藏, 牛奶要冷藏, 这件事得
  // 调查, 你得休息): its "to …" sense, where CC-CEDICT leads with the noun ("refrigeration", "investigation", "rest").
  const deeds = toBeDone(context) ? list.filter((alternative) => alternative.text.startsWith('to ') && !alternative.marked && !alternative.classifier) : []
  if (deeds.length > 0) return { meaning: bestByTranslation(deeds, context.translation, false)?.text ?? deeds[0]!.text, source: 'rule' }
  const matched = bestByTranslation(list, context.translation, classifierOk)
  if (matched !== undefined) return { meaning: matched.text, source: 'translation' }
  const described = describedAfterDegree(context, list)
  if (described !== undefined) return { meaning: described, source: 'rule' }
  const first = fallback(list, classifierOk)
  return { meaning: first ?? token.gloss, source: 'dictionary' }
}

