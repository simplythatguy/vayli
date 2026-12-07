/**
 * A word's meaning in its sentence, short enough for one line: the sense the
 * sentence uses rather than the dictionary's first gloss (他 "he", 要 "to
 * want" or "will", 了 by where it sits). Offline: context rules for common
 * words with several uses, then the turn's English translation as evidence
 * (the sense whose words appear in it), then the dictionary's first usable
 * sense. See docs/learning-core.md, "Calm transcript".
 */
import type { AnnotatedToken } from './annotate'
import type { Dictionary } from './dict/dictionary'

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

/** Senses that are not a meaning a learner wants under a word in conversation. */
const UNUSABLE = /^(surname|variant of|old variant|abbr\.?|abbreviation|used in|see |cl:|taiwan pr|also pr|erhua variant|japanese|korean|\(tw\)|\(old\)|\(archaic\)|\(onom\.\))/i
const CLASSIFIER = /^classifier\b|^\(classifier\)/i
const BOUND = /^\((bound form|literary|dialect|archaic|old|tw|coll\.)\)/i

interface Alternative {
  /** Display text, e.g. "to want". */
  readonly text: string
  /** Content stems for matching against the translation. */
  readonly stems: readonly string[]
  /** True when only function words remain (给 "for"): weak evidence. */
  readonly weak: boolean
  /** From a bound, literary or dialect sense: used only on evidence. */
  readonly marked: boolean
  readonly classifier: boolean
}

function display(text: string): string {
  let out = text.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  if (out.length === 0) {
    // The whole sense is a note in brackets: "(completed action marker)".
    const inner = text.replace(/^\s*\(|\)\s*$/g, '').trim()
    out = inner.length === 0 ? text.trim() : `(${inner})`
  }
  out = out.replace(/\bsb's\b/g, "someone's").replace(/\bsb\b/g, 'someone').replace(/\bsth\b/g, 'something')
  return shorten(out)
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
  for (const sense of senses) {
    const marked = BOUND.test(sense.trim())
    for (const raw of sense.split(';')) {
      const part = raw.trim()
      if (part.length === 0 || UNUSABLE.test(part) || UNUSABLE.test(sense.trim())) continue
      const text = display(part)
      if (text.length === 0) continue
      const words = englishWords(part.replace(/\([^)]*\)/g, ' '))
      const content = words.filter((word) => !FUNCTION_WORDS.has(word)).map(stem)
      const weak = content.length === 0
      out.push({ text, stems: weak ? words.map(stem) : content, weak, marked, classifier: CLASSIFIER.test(part) || CLASSIFIER.test(sense.trim()) })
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
  readonly translation: Translation
}

const isBreak = (token: AnnotatedToken | undefined) => token === undefined || token.kind === 'punct'
const SKIP_TO_OBJECT = new Set(['一下', '了', '个', '着', '过', '一个', '这个', '那个'])
const PRONOUNS = new Set(['我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '咱们', '您', '大家', '自己', '谁'])
const NUMERALS = /^[零〇一二三四五六七八九十百千万两几半\d]+$/

function contextOf(tokens: readonly AnnotatedToken[], index: number, translation: Translation): Context {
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
  const next = after[0]
  const object = after.find((t) => t.learnable && !SKIP_TO_OBJECT.has(t.text))
  return {
    tokens,
    index,
    token,
    prev: isBreak(prev) ? undefined : prev,
    next,
    object,
    clauseEnd: after.every((t) => t.particle),
    clauseStart: isBreak(prev),
    after,
    translation,
  }
}

type Rule = (c: Context) => string | undefined

/** Matches an "-ing" verb in the translation (not thing, morning, …). */
const PROGRESSIVE = /\b(?!(?:thing|something|nothing|anything|everything|morning|evening|ceiling|building|king|ring|sing|bring|spring|string|wing|darling|during|ping)\b)[a-z]{2,}ing\b/

const PARTICLES: Record<string, Rule> = {
  了: (c) => (c.clauseEnd ? '(change: now)' : '(completed action)'),
  的: (c) => (c.clauseEnd ? '(emphasis)' : "('s; of)"),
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

const RULES: Record<string, Rule> = {
  要: (c) => {
    if (c.token.numbered !== 'yao4') return undefined
    const t = c.translation
    if (t.has(/ (want|wants|wanted|would like|like) /)) return 'to want'
    if (t.has(/ (should|need|needs|must|have to|has to|got to|better) /)) return 'need to; should'
    if (t.has(/ (will|going to|about to|gonna) /)) return 'will; going to'
    if (c.after.some((t2) => t2.text === '了')) return 'about to'
    return 'to want'
  },
  会: (c) => {
    const t = c.translation
    if (t.has(/ (meeting|meetings) /)) return 'meeting'
    if (t.has(/ (can|could|able|know how|knows how) /)) return 'can; know how to'
    if (t.has(/ (will|would|going to|likely|probably|sure to) /)) return 'will (likely)'
    return 'can; will'
  },
  想: (c) => {
    const t = c.translation
    if (t.has(/ (miss|misses|missed|missing) /)) return 'to miss'
    if (t.has(/ (want|wants|wanted|would like|like to|feel like) /)) return 'to want to'
    if (t.has(/ (think|thinks|thought|thinking|guess|suppose|believe|wonder) /)) return 'to think'
    if (c.object !== undefined && PRONOUNS.has(c.object.text) && c.after.length === 1) return 'to miss'
    return 'to want to'
  },
  还: (c) => {
    if (c.token.numbered !== 'hai2') return undefined
    const t = c.translation
    if (t.has(/ (still|yet) /)) return 'still'
    if (t.has(/ (also|too|another|more|else|in addition|as well) /)) return 'also; more'
    return 'still'
  },
  就: (c) => {
    const t = c.translation
    if (t.has(/ (as soon as|right after|once) /)) return 'as soon as'
    if (t.has(/ (right away|right there|right now|right back|immediately|at once|soon) /) || c.prev?.text === '马上') return 'right away'
    if (t.has(/ (just|only|exactly|simply) /)) return 'just; only'
    return 'then'
  },
  点: (c) => {
    const t = c.translation
    if (t.has(/ (order|orders|ordered|ordering) /) || (c.object !== undefined && /^(菜|外卖|东西|饭|餐|单|一份)/.test(c.object.text))) return 'to order'
    if (c.prev !== undefined && NUMERALS.test(c.prev.text)) return "o'clock"
    if (t.has(/ (bit|little|some) /)) return 'a bit'
    return undefined
  },
  打: (c) => {
    const t = c.translation
    const object = c.object?.text ?? ''
    if (object.startsWith('电话') || t.has(/ (call|calls|called|calling|phone|ring) /)) return 'to make (a call)'
    if (PLAY_OBJECTS.test(object) || t.has(/ (play|plays|played|playing) /)) return 'to play'
    if (/^(车|的|出租车)/.test(object)) return 'to take (a taxi)'
    if (t.has(/ (hit|hits|beat|fight|fought|punch) /)) return 'to hit'
    return undefined
  },
  开: (c) => {
    const t = c.translation
    const object = c.object?.text ?? ''
    if (TURN_ON_OBJECTS.test(object) || t.has(/ (turn on|switch on|turned on|put on) /)) return 'to turn on'
    if (object === '车' || t.has(/ (drive|drives|drove|driving) /)) return 'to drive'
    if (object.startsWith('会') || t.has(/ (meeting) /)) return 'to hold (a meeting)'
    return 'to open'
  },
  好: (c) => {
    if (c.token.numbered !== 'hao3') return undefined
    const t = c.translation
    if (c.clauseStart && c.clauseEnd) return 'OK; good'
    if (c.next !== undefined && c.next.learnable && t.has(/ (so|very|really|such|quite) /)) return 'so; very'
    return 'good'
  },
  多: (c) => {
    const t = c.translation
    if (c.prev !== undefined && /^(很|太|好|这么|那么|特别|非常|挺|最)$/.test(c.prev.text)) return 'many; much'
    if (c.next !== undefined && c.next.learnable && t.has(/ (more|extra) /)) return 'more'
    if (t.has(/ how (much|many|old|long|far|big) /)) return 'how (much)'
    return 'many; much'
  },
  对: (c) => {
    const t = c.translation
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
    return 'at; in'
  },
  怎么: (c) => {
    const t = c.translation
    if (t.has(/ (why|how come) /)) return 'why; how come'
    if (t.has(/ how /)) return 'how'
    if (c.next !== undefined && /^(还|又|不|没|会|这么|那么)$/.test(c.next.text)) return 'why; how come'
    return 'how'
  },
  才: (c) => {
    const t = c.translation
    if (t.has(/ (until|not before|only then|only after) /)) return 'not until'
    if (t.has(/ just /)) return 'just (now)'
    if (t.has(/ only /)) return 'only'
    if (c.prev !== undefined && (c.prev.kind === 'number' || NUMERALS.test(c.prev.text))) return 'not until'
    return 'only then; just'
  },
  都: (c) => {
    if (c.token.numbered !== 'dou1') return undefined
    const t = c.translation
    if (t.has(/ already /)) return 'already'
    if (t.has(/ even /)) return 'even'
    return 'all; both'
  },
  把: (c) => (c.after.filter((t) => t.learnable).length >= 2 ? '(marks the object)' : undefined),
  别: (c) => (c.next !== undefined ? "don't" : undefined),
  再: (c) => {
    const t = c.translation
    if (t.has(/ (again|once more|another) /)) return 'again'
    const before = c.tokens.slice(0, c.index).map((t2) => t2.text).join('')
    if (/完|了|先/.test(before) || t.has(/ (then|after|first|until|later) /)) return 'then (after that)'
    return 'again'
  },
  挺: (c) => (c.next !== undefined && c.next.learnable ? 'quite; rather' : undefined),
  看: (c) => {
    if (c.token.numbered !== 'kan4') return undefined
    const t = c.translation
    const object = c.object?.text ?? ''
    if (WATCH_OBJECTS.test(object) || t.has(/ (watch|watches|watched|watching) /)) return 'to watch'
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
    if (t.has(/ (vegetable|vegetables|greens|veggies) /)) return 'vegetables'
    if (t.has(/ (grocery|groceries) /) || c.prev?.text === '买') return 'groceries'
    return 'dish (of food)'
  },
  回: (c) => {
    const t = c.translation
    if (t.has(/ (reply|replied|replies|answer|answered|respond|responded|text back|write back|wrote back) /) || /^(消息|信|微信|短信|邮件)/.test(c.object?.text ?? '')) return 'to reply'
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
  让: (c) => (c.translation.has(/ (make|makes|made) /) ? 'to make (someone)' : 'to let'),
  不要: (c) => {
    if (c.prev?.text === '要') return '(… or not?)'
    return c.translation.has(/ not want | (do not|don't) want /) ? "don't want" : "don't"
  },
  里: (c) => (c.prev !== undefined && c.prev.learnable ? 'in; inside' : undefined),
  上: (c) => (c.prev !== undefined && c.prev.learnable && c.clauseEnd ? 'on; above' : undefined),
  下: (c) => (c.prev !== undefined && c.prev.learnable && c.clauseEnd ? 'under; below' : undefined),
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
    if (t.has(/ (name|named|called) /)) return 'to be called'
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

function fallback(list: readonly Alternative[], classifierOk: boolean): string | undefined {
  const usable = list.filter((alternative) => (classifierOk || !alternative.classifier) && !alternative.marked)
  const pool = usable.length > 0 ? usable : list
  const first = pool[0]
  if (first === undefined) return undefined
  // Two short synonyms read better than one when they fit: "to buy; to purchase" stays one line.
  const second = pool[1]
  if (second !== undefined && first.text.length + second.text.length + 2 <= MAX_MEANING_LENGTH && first.text.length <= 12 && second.text.length <= 12) {
    return `${first.text}; ${second.text}`
  }
  return first.text
}

/**
 * The meaning of `tokens[index]` in this sentence. `translation` is the
 * turn's English from the engine (may be ""). Pure and cheap: rules, then
 * translation words, then the dictionary.
 */
export function meaningInSentence(dictionary: Dictionary, tokens: readonly AnnotatedToken[], index: number, translation = ''): SentenceMeaning {
  const token = tokens[index]
  if (token === undefined || (token.kind !== 'word' && token.kind !== 'number')) return { meaning: '', source: 'dictionary' }
  if (token.kind === 'number' || token.entryId < 0) {
    return { meaning: token.gloss, source: 'dictionary' }
  }
  const context = contextOf(tokens, index, translationOf(translation))
  if (token.particle) {
    const particle = PARTICLES[token.text]
    if (particle !== undefined) {
      const meaning = particle(context)
      if (meaning !== undefined) return { meaning, source: 'rule' }
    }
  }
  const rule = RULES[token.text]
  if (rule !== undefined) {
    const meaning = rule(context)
    if (meaning !== undefined) return { meaning: shorten(meaning), source: 'rule' }
  }
  const senses = readingSenses(dictionary, token)
  if (senses === undefined) return { meaning: token.gloss, source: 'dictionary' }
  const list = alternatives(senses.senses, senses.key)
  const classifierOk = context.prev !== undefined && (context.prev.kind === 'number' || NUMERALS.test(context.prev.text) || /^[这那哪每几]$/.test(context.prev.text))
  const matched = bestByTranslation(list, context.translation, classifierOk)
  if (matched !== undefined) return { meaning: matched.text, source: 'translation' }
  const first = fallback(list, classifierOk)
  return { meaning: first ?? token.gloss, source: 'dictionary' }
}

