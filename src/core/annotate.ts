import type { Dictionary } from './dict/dictionary'
import { markSyllable, parseNumbered, type Tone } from './pinyin'
import { joinRespelling, respellSyllable } from './respell'
import { COMMON_SURNAMES, nameParts, type Token } from './segment'

/** One spoken syllable, after the tone changes of its sentence. */
export interface SyllableReading {
  /** Pinyin with tone mark, e.g. "xiè". */
  readonly pinyin: string
  /** English-style respelling, plain letters, no tone mark, e.g. "sheeyeh". The UI draws `tone`. */
  readonly respelling: string
  /** Spoken tone: 1-4, 5 neutral, 0 for non-pinyin. */
  readonly tone: Tone
}

/** A token with its pronunciation in this sentence and a short meaning. */
export interface AnnotatedToken extends Token {
  /**
   * Spoken pinyin with tone marks, one syllable per Chinese character, after the
   * tone changes of this sentence (不 bú/bu, 一 yī/yí/yì/yi, third-tone pairs).
   * Empty for punctuation, Latin and digits.
   */
  readonly syllables: readonly string[]
  /** `syllables` joined without spaces, e.g. "níhǎo". */
  readonly pinyin: string
  /** Per syllable: pinyin, respelling and spoken tone. */
  readonly readings: readonly SyllableReading[]
  /** English-style respelling of the word, syllables hyphenated, e.g. "nee-how". */
  readonly respelling: string
  /** Dictionary (citation) pinyin of the reading used here, e.g. "nǐ hǎo". */
  readonly citation: string
  /** Numbered pinyin of the reading used here, e.g. "ni3 hao3". */
  readonly numbered: string
  /** Short English meaning of the reading used here, or "". */
  readonly gloss: string
  /** Function words (的 了 吗 …) and particle uses of 得 着 过 地. Never coloured or counted. */
  readonly particle: boolean
  /** True for Chinese words that get a knowledge state (not particles, numbers, punctuation, Latin). */
  readonly learnable: boolean
}

interface MutableSyllable {
  base: string
  tone: Tone
  char: string
}

const PRONOUNS = new Set(['我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '咱们', '咱', '您', '大家', '自己', '谁'])
const DEGREE = new Set(['很', '太', '挺', '真', '好', '多', '特别', '非常', '比较', '这么', '那么', '有点', '不'])
const NUMERAL_CHARS = '零〇一二三四五六七八九十百千万亿两几'
const NOT_BEFORE_PARTICLE_GUO = new Set(['不', '没', '要', '想', '能', '会', '可以', '得', '别', '先', '再', '就', '刚', '快', '难'])

type Context = {
  readonly prev: Token | undefined
  readonly next: Token | undefined
  /** The token before `prev`, when it is in the same clause. */
  readonly before?: Token | undefined
  /** Whether a token is something done: a verb, or a word that leads into one (先, 马上, 把). */
  readonly doing?: (token: Token | undefined) => boolean
  /** Whether a token names a thing or a quality, not an action (its everyday sense is not "to …"). */
  readonly thing?: (token: Token | undefined) => boolean
  /** The first word of the clause, when it is not this one. */
  readonly head?: Token | undefined
  /** The token after `next`. */
  readonly following?: Token | undefined
  /** Whether a word is a quality or a feeling (its everyday sense is "tired", "thirsty", "cold"): `isQuality`. */
  readonly quality?: (token: Token | undefined) => boolean
  /** Whether what starts at `next` is a reaction a manner 得 leads into: `isReaction`. */
  readonly reaction?: boolean
  /** Whether what starts at `next` is something done: `isDone`. */
  readonly done?: boolean
  /** Whether a token is only a name (a city, a person): the dictionary has it as proper only. */
  readonly proper?: (token: Token | undefined) => boolean
}

/** Words that point at a thing, so the word after them, or they themselves, are a subject (这个得修). */
const DEMONSTRATIVES = new Set(['这', '那', '这个', '那个', '这些', '那些', '这儿', '那儿', '这里', '那里'])
/** States and feelings that take the manner 得 before a reaction (气得扔东西, 急得哭, 累得睡着): never "have to" after them. */
const STATE_BEFORE_DE = new Set('气 急 吓 累 饿 困 忙 冷 热 疼 痛 乐 笑 哭 高兴 开心 难过 伤心 生气 着急 紧张 害怕 激动 感动 烦 慌 怕 渴 撑 晒 冻 胖 瘦'.split(' '))
/**
 * English words for a quality or a feeling. A Chinese word whose everyday sense is one of them is a state, which takes
 * the manner 得 (渴得要命 "so thirsty", 冷得发抖, 尴尬得说不出话), never a thing that something has to be done to (round 6:
 * the dictionary has no word classes, but its English does). Matched against each part of the first sense, brackets left
 * out: 渴 "thirsty", 冷 "cold", 疼 "(it) hurts; sore".
 */
const QUALITY = new Set(
  ('urgent pressing tired weary exhausted hungry thirsty full stuffed cold hot warm cool sore hurts happy glad sad unhappy upset nervous anxious tense ' +
    'worried afraid scared frightened angry furious mad annoyed irritated sleepy busy smelly stinky dirty filthy bored depressed sour sweet salty salted ' +
    'bitter spicy fat plump thin skinny excited wronged aggrieved indignant awkward embarrassed ashamed shy confused dizzy giddy beautiful pretty handsome ' +
    'cute adorable ugly poor rich far near noisy loud quiet foolish stupid silly crazy gluttonous greedy bright dark clean comfortable uncomfortable proud ' +
    'jealous lonely painful itchy numb drunk sick ill moved touched delighted pleased satisfied lazy heavy light wet dry crowded messy cheerful joyful ' +
    'grieved remorseful regretful worn headache stomachache toothache pain fear dread fearful amazed astonished surprised shocked disappointed ' +
    'gloomy jittery restless irritable irascible impatient pride sticky hard stiff soft beaten nausea nauseous happiness joy lively bustling ' +
    'boring frustrated terrified panicked guilty grateful thankful relieved content bland greasy swollen bloated sweaty freezing icy chilly ' +
    'damp humid moist slippery ' +
    // Round 7: said after 好 "so" at the start of a clause (妈呀，好可怕; 好麻烦啊), as of a subject.
    'awful dreadful terrible horrible scary frightening dangerous strange weird odd troublesome inconvenient annoying ' +
    'interesting fun delicious tasty expensive difficult convenient lovely pitiful pathetic disgusting unwell').split(' '),
)
/** English verbs for a reaction of the body or the feelings: after a state, the manner 得 leads into one (急得哭, 冷得发抖). */
const REACTION_ENGLISH = /^(\([^)]*\) )?to (cry|weep|sob|laugh|smile|giggle|jump|leap|tremble|shiver|shake|shudder|sweat|perspire|faint|pass out|blush|flush|scream|shout|yell|howl|wail|sigh|gasp|pant|stamp|choke|vomit|throw up|collapse|shed tears|burst|break down|go crazy|lose one's temper)\b/
/** Degrees a manner 得 leads into: 饿得要命, 累得不行, 疼得受不了. */
const DEGREE_AFTER_DE = new Set('要命 要死 不行 受不了 不得了 够呛 厉害 慌 直 一直 发慌 难受 半死 没法'.split(' '))

/** When something is to be done (碗得先洗, 碗得赶紧洗): never what a manner 得 leads into (好得多 is "much better"). */
const SOON = new Set(['先', '马上', '赶紧', '赶快', '早点', '尽快', '今天', '明天'])

/** Words that lead into what is to be done: 得先…, 得马上…, 得把…. */
const LEADS_INTO_ACTION = new Set(['先', '马上', '赶紧', '赶快', '快', '早点', '好好', '再', '去', '来', '把', '给', '跟', '自己', '多', '少', '重新'])

/** Verbs after which a clause-final 哪 asks where. */
const WHERE_VERBS = new Set('去 在 到 住 放 回 跑 走 搬 藏 坐 站 躺 买 停 丢 上 下 进 出 来 寄 送 带 拿 扔 挂 装 收'.split(' '))

const isNumeralText = (text: string | undefined) =>
  text !== undefined && text.length > 0 && [...text].every((ch) => NUMERAL_CHARS.includes(ch))
const isHanWord = (token: Token | undefined) => token !== undefined && (token.kind === 'word' || token.kind === 'unknown')
const isCounting = (token: Token | undefined) =>
  token !== undefined && (token.kind === 'number' || isNumeralText(token.text) || ['这', '那', '哪', '每', '几', '各', '一'].includes(token.text))

/**
 * Picks the reading of a one-character word from its neighbours. Returns
 * numbered pinyin, or undefined to use the dictionary default.
 */
function contextReading(char: string, { prev, next, before, doing = () => false, thing = () => false, head, following, quality = () => false, reaction = false, done = false, proper = () => false }: Context): string | undefined {
  const p = prev?.text
  const n = next?.text
  switch (char) {
    case '得':
      // 你得了多少分, 他得了感冒: dé "to get" + 了 + what was got. Not after a verb (吃得了 is can or cannot).
      if (n === '了' && following !== undefined && following.kind !== 'punct' && !['吧', '啊', '呢', '吗'].includes(following.text) && !doing(prev)) return 'de2'
      // 好得多, 贵得多, 好得很: "much (more)", "very" ending the clause, never "have to".
      if ((n === '多' || n === '很') && (following === undefined || following.kind === 'punct' || ['了', '啊', '呢', '吧'].includes(following.text))) return 'de5'
      if (p !== undefined && (PRONOUNS.has(p) || ['就', '还', '也', '都', '必须', '总', '可', '又'].includes(p)) && isHanWord(next)) return 'dei3'
      // "Have to" before what is to be done: opening its clause (得叫人来修) or after a subject that is plainly a thing
      // (这个得修, 这些碗得洗, 我的车得修). The manner 得 follows a verb or a quality (跑得快, 急得哭了), never these.
      if ((prev === undefined || prev.kind === 'punct' || DEMONSTRATIVES.has(p!) || before !== undefined && (isCounting(before) || DEMONSTRATIVES.has(before.text) || before.text === '的')) && doing(next)) return 'dei3'
      // A bare thing as the subject (碗得洗, 碗得消毒, 车得开走, 衣服得洗了, 房租得交): a thing cannot be so anything that it
      // does something, so after one 得 before anything done is děi (round 6; it was a hand list of chores). A state before
      // it (a feeling or a quality: 气, 渴, 尴尬, by `STATE_BEFORE_DE` or its English) takes the manner 得, and so does
      // whatever is plainly a reaction after it (`reaction`: 哭, 发抖, 睡不着, 扔了手机, 要命), whatever came before.
      if (p !== undefined && n !== undefined && thing(prev) && !STATE_BEFORE_DE.has(p) && !quality(prev) && (SOON.has(n) || (done && !reaction))) return 'dei3'
      // An amount after a thing, a person or nothing: 这得多少钱？, 做饭得两个小时, 得三天: "to need; to take".
      if (amount(next) && (prev === undefined || prev.kind === 'punct' || PRONOUNS.has(p!) || DEMONSTRATIVES.has(p!) || (thing(prev) && !STATE_BEFORE_DE.has(p!) && !quality(prev)))) return 'dei3'
      return 'de5'
    case '长':
      if (n !== undefined && ['得', '大', '高', '胖', '出', '成'].includes(n)) return 'zhang3'
      if (p !== undefined && DEGREE.has(p)) return 'chang2'
      if (n === '了' && p !== undefined && !DEGREE.has(p)) return 'zhang3'
      return 'chang2'
    case '还':
      if (n !== undefined && (['给', '钱', '书'].includes(n) || PRONOUNS.has(n))) return 'huan2'
      // hái "still" always leads into something said; 还 right before 了, 完 or 清, or ending its clause, is the verb
      // huán "to give back": 你借的书还了吗, 钱还完了, 什么时候还？
      if (n !== undefined && ['了', '完', '清'].includes(n)) return 'huan2'
      if (prev !== undefined && isHanWord(prev) && (next === undefined || next.kind === 'punct')) return 'huan2'
      return 'hai2'
    case '觉':
      if (p !== undefined && ['睡', '一', '个', '午', '着'].includes(p)) return 'jiao4'
      return 'jue2'
    case '只':
      return isCounting(prev) ? 'zhi1' : 'zhi3'
    case '行':
      // 一行字, 两行代码: a row or line counted (round 9). 那行 "that works" has nothing counted after it.
      return isCounting(prev) && thing(next) ? 'hang2' : undefined
    case '种':
      if (isCounting(prev)) return 'zhong3'
      if ((p !== undefined && PRONOUNS.has(p)) || (n !== undefined && ['花', '菜', '树', '地', '草'].includes(n))) return 'zhong4'
      // Planted: a result, a direction or an aspect right after it (种上菜, 种下树, 种了花, 种在阳台上, 种好了); the measure
      // 种 "kind" comes after a count or 这/那 (above), never before these.
      if (n !== undefined && ['上', '下', '了', '着', '过', '好', '完', '在', '到', '出', '满', '活'].includes(n)) return 'zhong4'
      return 'zhong3'
    case '干':
      if (p !== undefined && ['很', '太', '挺', '真', '特别', '非常', '比较'].includes(p)) return 'gan1'
      if (n === '了' && p !== undefined && isHanWord(prev) && !PRONOUNS.has(p) && !['在', '要', '想', '又', '都', '还'].includes(p)) return 'gan1'
      // Not yet dry, said of a thing (碗还没干, 衣服没干呢); 我还没干 and 活还没干 are not done yet.
      if ((p === '没' || p === '不') && (next === undefined || next.kind === 'punct' || ['呢', '啊', '吧', '吗'].includes(n!)) && head !== undefined && head !== prev && thing(head) && !DEMONSTRATIVES.has(head.text)) return 'gan1'
      return 'gan4'
    case '缝':
      // A crack or a gap after a measure or before 了/儿 (开个缝, 门上有一条缝): fèng; 缝衣服, 缝扣子: féng "to sew".
      if (p !== undefined && (['个', '条', '道', '一', '有', '没'].includes(p) || isCounting(prev))) return 'feng4'
      if (next === undefined || next.kind === 'punct' || n === '儿') return p !== undefined && ['把', '要', '帮', '在', '去', '给'].includes(p) ? 'feng2' : 'feng4'
      return 'feng2'
    case '地':
      // After 把 or 被 comes a thing (我刚把地拖了: the floor), never the adverb marker; nor does the marker open a clause
      // (地拖了吗？) or come before mopping or sweeping.
      if ((n !== undefined && ['了', '上', '下', '里', '板', '拖', '扫', '擦'].includes(n)) || (p !== undefined && ['扫', '拖', '擦', '在', '到', '一', '过', '满', '把', '被', '块', '片'].includes(p)) || prev === undefined || prev.kind === 'punct' || next === undefined || next.kind === 'punct')
        return 'di4'
      return 'de5'
    case '过':
      if (isHanWord(prev) && p !== undefined && !PRONOUNS.has(p) && !NOT_BEFORE_PARTICLE_GUO.has(p) && !isCounting(prev)) return 'guo5'
      return 'guo4'
    case '着':
      if (p !== undefined && ['睡', '找', '猜', '点', '打'].includes(p) && (n === '了' || n === '没')) return 'zhao2'
      // A result after can / cannot: 睡不着 "can't fall asleep", 找不着, 用得着, 睡得着. The aspect particle zhe follows
      // a verb, never 不 or 得.
      if (p === '不' || p === '得') return 'zhao2'
      return 'zhe5'
    case '数':
      if (n !== undefined && ['一下', '了', '到'].includes(n)) return 'shu3'
      return undefined
    case '量':
      if (n !== undefined && ['一下', '体温'].includes(n)) return 'liang2'
      return undefined
    case '倒':
      // Round 9 fixes (council A6): dǎo "to fall" when a thing that stands falls over (树倒了, 椅子倒了) or is knocked
      // over (推倒了, 撞倒了, 累倒了); what is poured (水倒了吗, 垃圾倒了吗) and whatever is done the wrong way up (字写倒了)
      // keep dào.
      if (p !== undefined && /^(推|撞|碰|绊|刮|吹|压|砍|踢|累|病|晕|冻|热)$/.test(p) && (next === undefined || next.kind === 'punct' || n === '了')) return 'dao3'
      // The thing is the clause's subject, right before it: 垃圾满了，该倒了 (该 "should") keeps dào.
      if (p !== undefined && head === prev && n === '了' && (following === undefined || following.kind === 'punct') && thing(prev) && !doing(prev) && !quality(prev) && !PRONOUNS.has(p) && !NOT_BEFORE_PARTICLE_GUO.has(p) && !/^(该|应该|都|也|还|已经|水|茶|汤|酒|垃圾|咖啡|牛奶|饮料|油|开水|热水|果汁|奶|啤酒)$/.test(p)) return 'dao3'
      return undefined
    case '调':
      // Round 9 fixes (council A3): at home 调 is tiáo "to adjust" (把空调调低, 声音调高一点, 闹钟调好了, 调成静音). It is
      // diào "to transfer" when someone is moved (被调到上海, 把他调走了, 调回北京: away, here, or to a named place) and the
      // noun diào "key; tune" after 的 or a count (这首歌的调太高了).
      if (p === '被' || (n !== undefined && ['走', '去', '来', '过去', '过来', '走了'].includes(n))) return 'diao4'
      if (n !== undefined && ['到', '回', '往'].includes(n) && following !== undefined && (proper(following) || ['公司', '总部', '部门', '外地', '国外', '老家'].includes(following.text))) return 'diao4'
      if (p !== undefined && (p === '的' || isCounting(prev) || DEMONSTRATIVES.has(p)) && (next === undefined || next.kind === 'punct' || !doing(next))) return 'diao4'
      return 'tiao2'
    case '中':
      if (n === '了' && p !== undefined && !['在', '从', '其'].includes(p)) return 'zhong4'
      return undefined
    case '教':
      if (n !== undefined && (PRONOUNS.has(n) || isHanWord(next))) return 'jiao1'
      return undefined
    case '哪':
      // Ending a clause after a verb of going or being it asks where (去哪？, 你在哪？, 放哪了): nǎ, as 哪儿.
      if ((next === undefined || next.kind === 'punct' || n === '了' || n === '呢' || n === '啊') && p !== undefined && WHERE_VERBS.has(p)) return 'na3'
      if ((next === undefined || next.kind === 'punct') && prev !== undefined && isHanWord(prev)) return 'na5'
      return undefined
    case '了':
      // 了 is "liǎo" inside words (了解, 受不了) and after a verb + 得, can or cannot (吃得了 "can finish it"); otherwise "le".
      if (p === '得' && before !== undefined && doing(before) && !LEADS_INTO_ACTION.has(before.text)) return 'liao3'
      return 'le5'
    default:
      return undefined
  }
}

/** An amount: a number, 多少, 几, 好几, 半 (这得多少钱, 得两个小时). */
const amount = (token: Token | undefined): boolean =>
  token !== undefined && (token.kind === 'number' || isNumeralText(token.text) || /^(多少|几|好几|半|一个|两个|几个|好久|很久|一会儿|一会)/.test(token.text))

/**
 * A quality or a feeling, by the English of its everyday sense (渴 "thirsty", 冷 "cold"): see `QUALITY`. A later sense
 * counts when it is wholly one (round 6B): 冰 "ice" is also "(of an object) to feel cold" (冰得手都麻了), 潮 "tide" also
 * "damp; moist; humid", 难堪 "hard to take" also "embarrassed".
 */
export function isQuality(dictionary: Dictionary, token: Token | undefined): boolean {
  if (token === undefined || token.kind !== 'word') return false
  const senses = dictionary.entry(token.entryId).readings[0]?.senses ?? []
  // One word, or a word and its degree: "thirsty", "scalding hot", "very hot" (not "hot pot", "old man"); "to feel cold".
  const isOne = (part: string) => {
    const words = part.replace(/\([^)]*\)/g, ' ').trim().toLowerCase().replace(/^to (feel|be|become|get) /, '').split(/\s+/)
    return words.length <= 2 && QUALITY.has(words[words.length - 1]!)
  }
  const parts = (sense: string) => sense.split(';').filter((part) => part.trim().length > 0)
  // A later sense of one English word that also names a thing (灯 "lamp; light") is not enough.
  const plainly = (sense: string) => parts(sense).length > 1 || /^\(of |^to (feel|be|become|get) /.test(sense.trim()) || !NAMES_TOO.has(sense.trim().toLowerCase())
  return parts(senses[0] ?? '').some(isOne) || senses.slice(1).some((sense) => parts(sense).length > 0 && parts(sense).every(isOne) && plainly(sense))
}
/** Quality words that are also things: a later sense of only one of them does not make a word a quality. */
const NAMES_TOO = new Set('light dark cold heat pain fear dread joy pride happiness nausea headache stomachache toothache content worn full hard poor rich'.split(' '))

/**
 * Something done, starting at `tokens[at]`, after 得 with a thing before it (碗得消毒, 书得还, 菜得热一下, 车得加油): a
 * word that is done (`doing`), a word that is a verb by its shape (热一下, 泡一泡: a verb + 一下, or said twice round 一),
 * a word with a "to …" sense among its first two (检查 "inspection; to examine", 喂 "hey; to feed", 加油), or 还 ending
 * its clause (huán, "to give back").
 */
function isDone(dictionary: Dictionary, tokens: readonly Token[], at: number, depth = 0): boolean {
  const next = tokens[at]
  if (doing(dictionary, next)) return true
  if (next === undefined || next.kind !== 'word' || dictionary.entry(next.entryId).particle) return false
  const following = tokens[at + 1]
  // When it is to be done, then the deed (round 6B): 药得饭后吃, 作业得明天交, 这个得晚上做. A time word, or a thing and
  // 后/前/以后 …, before something done.
  if (depth === 0 && isWhen(dictionary, next)) return isDone(dictionary, tokens, at + 1, 1)
  if (depth === 0 && following !== undefined && following.start === next.end && WHEN_AFTER.has(following.text) && isThing(dictionary, next)) return isDone(dictionary, tokens, at + 2, 1)
  if (following !== undefined && (following.text === '一下' || (following.text === '一' && tokens[at + 2]?.text === next.text))) return true
  // 盖好, 盖上, 拆开: a result right after it makes it something done.
  const senses = dictionary.entry(next.entryId).readings[0]?.senses ?? []
  if (following !== undefined && following.start === next.end && /^(好|完|掉|上|下|开|住|走|干净|起来|回去|回来|出来|进去)$/.test(following.text) && !DEGREE.has(next.text) && !['也', '都', '就', '还', '又', '才', '再', '没', '最', '更'].includes(next.text)) return true
  if (next.text === '还') return following === undefined || following.kind === 'punct' || following.text === '了'
  // Any sense that acts (round 6B: 冷藏 "refrigeration; cold storage; to keep (food) in cold storage", 鸡蛋得冷藏). The
  // word before 得 is a thing, so nothing here is a quality being described.
  return senses.some((sense) => /^to /.test(sense))
}

/** What comes after a thing to say when (饭后, 睡觉前, 下班以后): 药得饭后吃. */
const WHEN_AFTER = new Set(['后', '前', '以后', '以前', '之后', '之前', '时', '的时候'])
/** A word that says when: 明天, 晚上, 周末, 下午 (by its English). */
const WHEN_ENGLISH = /^(\([^)]*\) )?(today|tomorrow|tonight|yesterday|morning|afternoon|evening|night|noon|midnight|weekend|this week|next week|this month|next month|next year|day after tomorrow|now|later|right now|in the morning|in the evening|at night|(the )?(end|beginning|start|middle) of the (week|month|year))\b/i
const isWhen = (dictionary: Dictionary, token: Token): boolean => token.kind === 'word' && WHEN_ENGLISH.test(dictionary.entry(token.entryId).gloss)

/**
 * What starts at `tokens[at]` is a reaction the manner 得 leads into, not something to be done: a reaction of the body or
 * the feelings (哭, 发抖, 跳起来: its English), a degree (要命, 不行), can or cannot (睡不着, 走不动, 说不出话), or a deed
 * already done with more after it (扔了手机, 吃了三碗饭: 碗得洗了 is not one; 了 ends that clause).
 */
function isReaction(dictionary: Dictionary, tokens: readonly Token[], at: number): boolean {
  const next = tokens[at]
  if (next === undefined || next.kind !== 'word') return false
  if (DEGREE_AFTER_DE.has(next.text)) return true
  if (REACTION_ENGLISH.test(dictionary.entry(next.entryId).gloss)) return true
  if (next.text.length >= 3 && /不/.test(next.text.slice(1, -1))) return true
  const following = tokens[at + 1]
  if (following !== undefined && (following.text === '不' || following.text === '得')) return true
  // A clause of its own with what it did to someone (冰得手都麻了, 哭得眼睛都红了, 累得腿也软了, 冷得牙直打颤): a thing,
  // then 都/也/直, says how far it went. Something to be done never starts that way (碗得都洗了 has no thing first).
  if (following !== undefined && /^(都|也|直|一直|全)$/.test(following.text) && isThing(dictionary, next)) return true
  if (following?.text === '了') {
    const after = tokens[at + 2]
    return after !== undefined && after.kind !== 'punct' && !['再', '才', '就', '以后', '之后', '吗', '吧', '呢', '啊', '没'].includes(after.text)
  }
  return false
}

/** Something done: a word whose everyday sense is "to …" (叫, 修, 走), or one that leads into it (先, 马上, 把). */
function doing(dictionary: Dictionary, token: Token | undefined): boolean {
  if (token === undefined || token.kind !== 'word') return false
  if (LEADS_INTO_ACTION.has(token.text)) return true
  const entry = dictionary.entry(token.entryId)
  if (!entry.particle && entry.gloss.startsWith('to ')) return true
  // 多放 "add extra", 多穿, 少吃: more or less of something done.
  if (token.text.length === 2 && /^[多少先再]/.test(token.text)) return dictionary.lookup(token.text.charAt(1))?.gloss.startsWith('to ') === true
  return false
}

/** A word that names a thing or a quality: a learnable word whose everyday sense is not "to …", and not a pronoun. */
function isThing(dictionary: Dictionary, token: Token | undefined): boolean {
  if (token === undefined || token.kind !== 'word' || PRONOUNS.has(token.text)) return false
  // 地得拖了: the floor (the adverb marker 地 never comes before 得).
  if (token.text === '地') return true
  const entry = dictionary.entry(token.entryId)
  return !entry.particle && !entry.gloss.startsWith('to ') && !LEADS_INTO_ACTION.has(token.text) && !['就', '还', '也', '都', '必须', '总', '可', '又', '不', '没', '很', '太', '真', '只', '才', '刚', '先'].includes(token.text)
}

/**
 * A surname in a name reads as the surname (曾老师 Zēng, 小肖 Xiāo, 老任 Rén, 覃先生 Qín), not as the character's
 * everyday word (céng, xiào, rèn, tán). Undefined when the two sound the same.
 */
function surnameReading(dictionary: Dictionary, tokens: readonly Token[], index: number): string | undefined {
  const token = tokens[index]!
  if (token.text.length !== 1 || !COMMON_SURNAMES.has(token.text) || nameParts(dictionary, tokens, index)?.familyAt !== index) return undefined
  const entry = dictionary.entry(token.entryId)
  const reading = entry.readings.find((item) => /^[A-Z]/.test(item.numbered) && item.senses.some((sense) => sense.startsWith('surname ')))
  if (reading === undefined || reading.numbered.toLowerCase() === (entry.readings[0]?.numbered ?? '').toLowerCase()) return undefined
  return reading.numbered
}

function pickReading(dictionary: Dictionary, token: Token, context: Context): string {
  const readings = dictionary.numberedReadings(token.entryId)
  if (token.text.length === 1) {
    const wanted = contextReading(token.text, context)
    if (wanted !== undefined) {
      const match = readings.find((reading) => reading === wanted)
      if (match !== undefined) return match
    }
  }
  return readings[0] ?? ''
}

const parsedCache = new Map<string, { syllables: ReturnType<typeof parseNumbered>; citation: string }>()

/** Parsed syllables and citation pinyin of a numbered reading, cached. */
function parsed(numbered: string): { syllables: ReturnType<typeof parseNumbered>; citation: string } {
  let hit = parsedCache.get(numbered)
  if (hit === undefined) {
    const syllables = parseNumbered(numbered)
    hit = { syllables, citation: syllables.map((s) => markSyllable(s.base, s.tone)).join(' ') }
    if (parsedCache.size > 8192) parsedCache.clear()
    parsedCache.set(numbered, hit)
  }
  return hit
}

const markCache = new Map<string, string>()
function marked(base: string, tone: Tone): string {
  const key = base + tone
  let hit = markCache.get(key)
  if (hit === undefined) {
    hit = markSyllable(base, tone)
    markCache.set(key, hit)
  }
  return hit
}

function numberReading(dictionary: Dictionary, text: string): string {
  const out: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    const id = dictionary.idOf(ch)
    out.push(id < 0 ? ch : (dictionary.numberedReadings(id)[0] ?? ch))
  }
  return out.join(' ')
}

/** Adds in-context pinyin, glosses and particle flags to a split sentence. */
export function annotate(dictionary: Dictionary, tokens: readonly Token[]): AnnotatedToken[] {
  const numberedList: string[] = []
  const particle: boolean[] = []
  const glosses: string[] = []
  const syllableOwner: number[] = []
  const syllables: MutableSyllable[] = []
  let clauseHead: Token | undefined
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!
    if (token.kind === 'punct') clauseHead = undefined
    else if (clauseHead === undefined && token.kind === 'word') clauseHead = token
    let numbered = ''
    let gloss = ''
    let isParticle = false
    if (token.kind === 'word') {
      const prev = tokens[t - 1]
      const context: Context = { prev, next: tokens[t + 1], before: prev === undefined || prev.kind === 'punct' ? undefined : tokens[t - 2], doing: (other) => doing(dictionary, other), thing: (other) => isThing(dictionary, other), head: clauseHead === token ? undefined : clauseHead, following: tokens[t + 2], quality: (other) => isQuality(dictionary, other), reaction: token.text === '得' && isReaction(dictionary, tokens, t + 1), done: token.text === '得' && isDone(dictionary, tokens, t + 1), proper: (other) => other !== undefined && other.kind === 'word' && other.entryId >= 0 && dictionary.entry(other.entryId).properOnly }
      numbered = surnameReading(dictionary, tokens, t) ?? pickReading(dictionary, token, context)
      const entry = dictionary.entry(token.entryId)
      const reading = entry.readings.find((item) => item.numbered === numbered) ?? entry.readings[0]
      const sense = reading?.senses[0] ?? ''
      gloss = reading === entry.readings[0] ? entry.gloss : shortSense(sense)
      if (entry.particle) isParticle = ['得', '着', '过', '地'].includes(token.text) ? numbered.endsWith('5') : true
    } else if (token.kind === 'number' && /^第?[零〇一二三四五六七八九十百千万亿两]+$/.test(token.text)) {
      numbered = numberReading(dictionary, token.text)
    }
    numberedList.push(numbered)
    particle.push(isParticle)
    glosses.push(gloss)
    if (numbered.length > 0) {
      const list = parsed(numbered).syllables
      const chars = token.text.length === list.length ? undefined : [...token.text]
      for (let k = 0; k < list.length; k++) {
        syllables.push({ base: list[k]!.base, tone: list[k]!.tone, char: (chars === undefined ? token.text.charAt(k) : chars[k]) ?? '' })
        syllableOwner.push(t)
      }
    }
  }
  applyToneChanges(tokens, syllables, syllableOwner)
  const out: AnnotatedToken[] = []
  let cursor = 0
  for (let t = 0; t < tokens.length; t++) {
    const token = tokens[t]!
    const mine: string[] = []
    const readings: SyllableReading[] = []
    const parts: { base: string; respelling: string }[] = []
    while (cursor < syllables.length && syllableOwner[cursor] === t) {
      const { base, tone } = syllables[cursor]!
      const pinyin = marked(base, tone)
      const respelling = respellSyllable(base)
      mine.push(pinyin)
      readings.push({ pinyin, respelling, tone })
      parts.push({ base, respelling })
      cursor++
    }
    const numbered = numberedList[t]!
    out.push({
      ...token,
      syllables: mine,
      pinyin: mine.join(''),
      readings,
      respelling: joinRespelling(parts),
      citation: numbered.length === 0 ? '' : parsed(numbered).citation,
      numbered,
      gloss: glosses[t]!,
      particle: particle[t]!,
      learnable: token.kind === 'word' && !particle[t]!,
    })
  }
  return out
}

function shortSense(sense: string): string {
  const semicolon = sense.indexOf(';')
  const text = (semicolon > 0 ? sense.slice(0, semicolon) : sense).trim()
  return text.length > 40 ? text.slice(0, 39) + '…' : text
}

/**
 * Applies the spoken tone changes across a sentence. Syllables in different
 * clauses (split by punctuation) never affect each other.
 */
function applyToneChanges(tokens: readonly Token[], syllables: MutableSyllable[], owner: number[]): void {
  const sameClause = (a: number, b: number) => {
    for (let t = Math.min(owner[a]!, owner[b]!) + 1; t < Math.max(owner[a]!, owner[b]!); t++) {
      const kind = tokens[t]!.kind
      if (kind === 'punct' || kind === 'latin' || kind === 'other') return false
    }
    return true
  }
  const nextTone = (i: number): Tone | undefined => (i + 1 < syllables.length && sameClause(i, i + 1) ? syllables[i + 1]!.tone : undefined)

  // 一 and 不 first, using the citation tone of the following syllable.
  for (let i = 0; i < syllables.length; i++) {
    const syllable = syllables[i]!
    const token = tokens[owner[i]!]!
    if (syllable.char === '不' && syllable.tone === 4) {
      const prevToken = tokens[owner[i]! - 1]
      const nextToken = tokens[owner[i]! + 1]
      // A-不-A questions: 好不好, 去不去, 喜不喜欢.
      if (token.text === '不' && prevToken !== undefined && nextToken !== undefined && nextToken.text.startsWith(prevToken.text.charAt(0)) && isHanWord(prevToken)) {
        syllable.tone = 5
      } else if (token.text === '不' && isHanWord(prevToken) && nextToken?.text === '着' && syllables[i + 1]?.base === 'zhao') {
        // Can / cannot between a verb and its result is unstressed: 睡不着 shuì bu zháo.
        syllable.tone = 5
      } else if (nextTone(i) === 4) syllable.tone = 2
    } else if (syllable.char === '一' && syllable.tone === 1) {
      syllable.tone = yiTone(tokens, syllables, owner, i, nextTone(i))
    }
  }

  // Third-tone pairs. Inside a word first (你好 → ní hǎo), then across a word
  // boundary only after a one-syllable word (很好 → hén hǎo, 我很好 → wǒ hén hǎo,
  // 只有我 → zhí yǒu wǒ).
  for (let i = syllables.length - 2; i >= 0; i--) {
    if (owner[i] === owner[i + 1] && syllables[i]!.tone === 3 && syllables[i + 1]!.tone === 3) syllables[i]!.tone = 2
  }
  for (let i = syllables.length - 2; i >= 0; i--) {
    if (owner[i] === owner[i + 1]) continue
    const monosyllabic = (i === 0 || owner[i - 1] !== owner[i]) && tokens[owner[i]!]!.text.length === 1
    if (monosyllabic && syllables[i]!.tone === 3 && nextTone(i) === 3) syllables[i]!.tone = 2
  }
}

function yiTone(tokens: readonly Token[], syllables: MutableSyllable[], owner: number[], i: number, next: Tone | undefined): Tone {
  const token = tokens[owner[i]!]!
  const prevChar = syllables[i - 1]?.char
  const nextChar = syllables[i + 1]?.char
  // Ordinals and counting: 第一, 十一, 一二三, 一九九八.
  // An ordinal made one number (第一百, round 7) counts like a number after its 第: dì yìbǎi.
  const big = nextChar !== undefined && '百千万亿'.includes(nextChar) && owner[i + 1] === owner[i]
  if ((token.text.startsWith('第') && !big) || (prevChar !== undefined && owner[i - 1] === owner[i] && NUMERAL_CHARS.includes(prevChar))) return 1
  if (prevChar === '第' && !big) return 1
  // 一 ending a longer word keeps yī: weekdays (周一, 星期一), 统一, 唯一, 万一, 之一.
  if (token.kind === 'word' && token.text.length > 1 && token.text.endsWith('一') && owner[i + 1] !== owner[i]) return 1
  if (token.kind === 'number') {
    if (nextChar === '百' || nextChar === '千') return 4
    if (nextChar === '万' || nextChar === '亿') return 2
    return 1
  }
  if (nextChar !== undefined && '零〇一二三四五六七八九'.includes(nextChar)) return 1
  // 看一看: a verb repeated around 一.
  const prevToken = tokens[owner[i]! - 1]
  const nextToken = tokens[owner[i]! + 1]
  if (token.text === '一' && prevToken !== undefined && nextToken !== undefined && prevToken.text === nextToken.text && isHanWord(prevToken)) return 5
  if (prevChar !== undefined && prevChar === nextChar && owner[i - 1] === owner[i] && owner[i + 1] === owner[i]) return 5
  if (next === undefined) return 1
  if (next === 4) return 2
  if (next === 5) return nextChar === '个' ? 2 : 4
  return 4
}
