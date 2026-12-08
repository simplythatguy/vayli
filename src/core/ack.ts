/**
 * Acknowledgements (calm-transcript 11.11): a short reaction from the other
 * side while the speaker keeps the turn ("yeah", "no way", 对对对, 真的假的).
 * Recognised by behaviour first (signals S1–S5, on the device, from the
 * engine's timing), then confirmed or corrected by a background meaning check
 * (a fast Gemini text call), never from a list of words. The meaning check may
 * only turn an acknowledgement into a turn, never the reverse; one already
 * placed stays exactly where it is and the turn opens under it.
 */
import { geminiAvailable, recentGeminiCalls, requestJson, type GeminiOptions } from './gemini'
import type { LiveLine } from './live'
import type { Language } from './log'
import type { RecentSaid } from './readback'
import type { ReactionRun } from './reactions'
import type { KeyValueStorage } from './storage'

export const ACK_RULES = {
  /** S2: longest speech, ms. */
  maxSpeechMs: 1200,
  /** S2: most Han characters in Chinese. */
  maxZh: 4,
  /** S2: most words in English. */
  maxEn: 4,
  /** S3: starts at most this long after the turn-holder's last speech. */
  gapMs: 700,
  /** S4: the turn-holder resumes within this long after it ends. Also how long the decision may wait. */
  resumeMs: 1000,
  /** A reaction the meaning check confirmed this many times for a speaker (a language, today) is a habit… */
  habitAfter: 3,
  /** …and is accepted at up to this multiple of the S2 limits. */
  habitStretch: 1.5,
  /** What followed the reaction, sent to the meaning check: the turn-holder's text within this long after it began. */
  followMs: 2000,
  /** The meaning check turns an acknowledgement into a turn when it answers `content` with at least this confidence. */
  contentConfidence: 0.5,
} as const

/**
 * S1 other side · S2 short · S3 inside the other's speech · S4 the turn-holder keeps the turn · S5 not an answer to a
 * question · S6 the line itself neither asks nor tells anything (`lineForm`) · S7 it is a reaction by its form, or a
 * meaning check will judge it (when neither, it is a turn: a missed reaction costs a quiet extra line, a swallowed
 * turn loses what someone said).
 */
export type AckSignal = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7'

/**
 * One utterance as the detector takes it: the engine's transcript event for
 * the utterance (text, language) with its voice-activity span (change E5's
 * per-utterance segments; the 15 Hz level events can stand in until then).
 * All times on the engine's one monotonic clock.
 */
export interface AckUtterance {
  readonly id: string
  /** The script of what was said (the transcript event's `language`). */
  readonly language: Language
  /** A speaker id once speaker recognition exists; S1 then compares speakers instead of languages. */
  readonly speaker?: string
  /** What was said so far (the source transcript). */
  readonly text: string
  readonly final?: boolean
  /** Voice activity began (the transcript event's `speechStartMs`). */
  readonly speechStartMs: number
  /** Voice activity ended, once the engine has seen it. */
  readonly speechEndMs?: number
  /** When this update arrived. */
  readonly atMs: number
}

export type AckKind = 'turn' | 'pending' | 'ack'

export interface AckJudgement {
  readonly verdict: 'react' | 'content'
  readonly confidence: number
  /** Round trip of the meaning check. */
  readonly ms: number
}

export interface AckDecision {
  readonly id: string
  /** 'pending': hold it (do not draw it, hold its voice) until decided, at most `resumeMs` + 200 ms after it ends. */
  readonly kind: AckKind
  /** What behaviour alone decided (before the meaning check). */
  readonly behaviour: AckKind
  /** For a turn by behaviour: the first signal that failed; 'first' when nobody held the turn. null otherwise. */
  readonly failed: AckSignal | 'first' | null
  /** For an acknowledgement: the turn it fell in and that turn's chunk. */
  readonly holder?: string
  readonly chunk?: number
  /** It was shown as an acknowledgement line (its chunk closed) before any upgrade. */
  readonly placed: boolean
  /** Behaviour said acknowledgement; it is now a turn (it grew, or the meaning check said `content`). */
  readonly upgraded: boolean
  /** The meaning check's answer, once it came. */
  readonly judged?: AckJudgement
  /**
   * A run of the other language inside the turn-holder's own text (`reaction`), shown where it was said: a real turn
   * inside the utterance, or an embedded word (`embedded`: Costco, 酱油) that is part of the sentence. The screen opens
   * no turn for it.
   */
  readonly inline?: boolean
  readonly embedded?: boolean
  /**
   * A meaning check for it is in flight. A short line said as a line of its own (`reaction(…, { own: true })`) is not
   * placed while this is set: its answer decides it (react: a reaction; content, or a failure on a line that is no
   * reaction by its form: a turn). On a run inside the holder's text it means the same for the run's translated voice,
   * which the engine holds until the answer.
   */
  readonly checking?: boolean
}

/** The behaviour signals for one short utterance, as measured. `resumed`: undefined until S4 can be told. */
export interface AckFacts {
  readonly otherSide: boolean
  readonly language: Language
  readonly text: string
  readonly durationMs: number
  /** Still speaking: S2 can still fail, S4 cannot be told yet. */
  readonly speaking: boolean
  readonly startsInside: boolean
  readonly holderAsked: boolean
  readonly resumed: boolean | undefined
  /** S2 multiple for a household habit (1, or `habitStretch`). */
  readonly stretch?: number
  /** S7: a meaning check will judge it (a key, and the free-tier limit not hit). Default false: behaviour alone. */
  readonly checked?: boolean
}

/** Han characters in Chinese, words in English: S2's measure of length. */
export function ackSize(text: string, language: Language): number {
  if (language === 'zh') {
    let n = 0
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code >= 0x3400 && code <= 0x9fff) n++
    }
    return n
  }
  return text.split(/[\s,.;:!?…—–-]+/).filter((word) => /[A-Za-z0-9㐀-鿿]/.test(word)).length
}

/**
 * What a short line's own grammar says (S6). No list of reactions: question words, question particles and marks,
 * auxiliaries, pronouns, response and truth words, numbers with a unit, time words, places, demonstratives and
 * possessives are closed grammatical classes.
 * - `asks`: it asks for something: a question word (what, 多少, 几…, with or without a mark), a choice (A-not-A 贵不贵,
 *   还是, "or"), or a yes/no question (a final ? ？ 吗 呢 么) that has content of its own (is it far? 你去吗？ 坏了吗？).
 * - `tells`: it names something: a number with a unit (六点, fifty bucks), a time (tomorrow, 今晚), a place (在冰箱里,
 *   in the fridge), a thing pointed at or owned (the blue one, 这个, mine, 我的), an aspect of an event (already,
 *   已经), a request (别买了, 我来付, I'll pay), or someone it is about (call him, not me).
 * - `echo`: a yes/no question with no content of its own, which only echoes or weighs what was just said: auxiliaries
 *   and pronouns alone (is it? did he? you did?), response and truth words (right? 是吗？ 对不对？ 真的假的？ 不会吧？),
 *   a stance adverb (really? seriously?), or an interjection before at most one word (oh really? no way?). Not a turn
 *   by form: a reaction candidate decided by behaviour and the meaning check (S4, S7). Said while the speaker goes
 *   on it is a reaction; said into a pause after they stop it is a turn (they may be waiting for an answer).
 * - `turn`: what S6 decides: it asks or tells.
 * The engine decides runs inside an utterance with the same rules (`LineForm` in FloorTracker.swift / .kt); both
 * read `fixtures/line-form.json`, so a change here that the engine does not share fails a test.
 */
export interface LineForm {
  readonly asks: boolean
  readonly tells: boolean
  readonly turn: boolean
  readonly echo: boolean
  /**
   * A reaction by form alone, with no meaning check needed: only interjections and response words (oh, wow, yeah,
   * okay, 嗯, 哦, 哈哈), a repetition (对对对, right, right, 可以可以), or a short line led by an interjection (oh no,
   * 哦，这样). Never true when `turn` is.
   */
  readonly reacts: boolean
}

const EN_WH = /\b(what|what's|whats|who|who's|whom|whose|which|when|when's|where|where's|why|how|how's)\b/
const EN_TIME = /\b(today|tomorrow|tonight|yesterday|now|later|morning|afternoon|evening|night|noon|weekend|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|o'clock|am|pm)\b/
const EN_NUMBER = /\b(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand)\b(?!\s*(percent|%))/
const EN_TELLS = [
  /\b(the|a|an)\b/, // a thing pointed at: the blue one, a new one
  /(^|[^h]\W|^\W*)\b(my|your|his|our|their)\s+\w/, // owned: my room (the "oh my …!" exclamation is not)
  /\b(mine|yours|hers|ours|theirs)\b/,
  /\b(already|yet|never|still)\b/,
  /\b(i'll|i will|we'll|we will|let me|i can't|i won't|i don't|i didn't)\b/,
  /\b(don't|do not)\s+\w/,
  /\w+\s+(him|them|us)\b/,
  /\bnot\s+(me|you|him|her|us|them|this|that|now|today|tomorrow|yet)\b/,
  /\b(in|on|at|to|from|under|behind|near|into|until|before|after)\s+(the|my|your|his|her|our|their|this|that|a|an|\d|home|work|school)\b/,
  // Round 2: what a line is about, by closed classes. Someone it is about as an object (ask her, tell me; not "good for
  // her", "poor me"), a phrase led by a preposition of time, place or company (after dinner, with Lin; not "for real",
  // "of course"), a place or quantity word (upstairs, once, both), and someone named ("Lin's coming", "ask Lin").
  /\b(?!(?:for|of|to|oh|poor|lucky|good|bless|me|you)\b)[a-z']+\s+(him|her|them|us|me)\b/,
  /\b(after|before|until|till|since|with|without|in|on|at|under|behind|near|into|inside|outside|by|from|around)\s+(?!(?:it|you|me|that|this|real|sure|course|god|all)\b)[a-z0-9]/,
  /\b(upstairs|downstairs|inside|outside|home|nearby|abroad|somewhere|everywhere|elsewhere|once|twice|both|either|neither|none|half|everyone|everybody|someone|somebody|nobody|anyone|anybody)\b/,
  /\b(?!(?:it|that|this|there|here|he|she|what|who|where|how|let|god)'s\b)[a-z]+'s\b/,
]
/** Auxiliaries and modals, with their negations (closed class). */
const EN_AUX = /^(be|am|is|isn't|are|aren't|was|wasn't|were|weren't|do|does|doesn't|did|didn't|don't|have|has|hasn't|had|hadn't|haven't|can|can't|could|couldn't|will|won't|would|wouldn't|should|shouldn't|shall|may|might|must|not)$/
/** Personal and demonstrative pronouns (closed class). */
const EN_PRONOUN = /^(i|me|you|he|him|she|her|it|we|us|they|them|this|that|there|i'm|you're|he's|she's|it's|we're|they're|that's)$/
/** A stance adverb ("really", "seriously", "honestly"): how the listener takes what was said. */
const EN_STANCE = /^[a-z]{3,}ly$/
// 哪 at the end is the exclamation particle (天哪), not "which".
const ZH_WH = /什么|谁|哪(?!$)|几|多少|怎么|为什么|怎样|啥|咋|多久|多长|多大|多远|干嘛/
const ZH_PERSON = /[我你他她它咱]/
const ZH_TIME = /今天|明天|昨天|后天|前天|今晚|明晚|昨晚|今早|明早|晚上|早上|上午|下午|中午|周末|星期|礼拜|周[一二三四五六日天]|现在|待会|等会|一会儿|以后|刚才|下次|上次|下个|上个/
const ZH_NUMBER = /[零〇一二两三四五六七八九十百千万半\d]+(点|块|元|毛|号|天|次|分|岁|斤|个|楼|层|月|年|周|小时|钟头|分钟|百|千|万)/
const ZH_TELLS = [
  /(这|那|哪)(个|儿|里|边|件|些|位|次|种|张|本|家|间|天|瓶|杯|碗)/, // a thing pointed at: 这个, 红色那个
  /(我|你|他|她|它|我们|你们|他们|咱们)的(?!天)/, // owned: 我的 ("我的天" is an exclamation)
  /在[一-鿿]/, // a place: 在我房间
  /[一-鿿](上|里|下面|里面|上面|旁边|那儿|这儿)$/, // …桌子上, 冰箱里
  /已经|还没|刚/, // an event's aspect
  /^(别|不要|不用)[一-鿿]/, // a request not to
  /^(我|你|他|她|我们|咱们)(来|去)[一-鿿]/, // 我来付: who will do it
  // Round 2, by closed classes: someone it is about as an object (问她, 告诉他, 给我; not 笑死我了), company or direction
  // (跟小林, 给他, 从家里; not 对, which is also "right"), someone's family or circle (他哥哥, 我妈), an experience done (我付过了), someone else doing it
  // too (小林也来; not 我也是, 也对).
  /[一-鿿](?<![的是也都还就和跟死])(我|你|他|她)/,
  /^(跟|和|同|给|向|往|从|离|除了)[一-鿿]/,
  /^(我|你|他|她|我们|你们|他们|咱们)(妈|爸|哥|姐|弟|妹|爷|奶|姥|叔|姨|舅|儿子|女儿|老公|老婆|男朋友|女朋友|朋友|同事|老板|室友|同学|家)/,
  /[一-鿿]过了/,
  /[一-鿿]也(?!是|对|行|好|一样|这样|觉得)[一-鿿]/,
]
/**
 * Truth and response words, optionally negated, one or more (closed class): 是, 对, 真的, 不会, 不可能, and so the
 * truth tags 是不是, 对不对, 真的假的, 是真的. Consent words (好, 行) are not: 好吗？ 好不好？ ask for an answer.
 */
const ZH_TRUTH = /^(?:(?:不|没)?(?:真的?|假的?|是的?|对的?|可能|会))+$/
/** Sentence-final particles, stripped before the line's core is read. */
const ZH_FINAL = /[吗呢么吧啊呀嘛哦啦]+$/u
// Interjections and response words: closed classes of grammar (what a listener says to show they listen).
const EN_INTERJECTION = /^(oh|ohh|ah|ahh|aw|aww|wow|whoa|woah|ooh|oo|mm|mmm|hm|hmm|huh|uh|um|ugh|ew|eww|yikes|ha|haha|hahaha|heh|lol|lmao|mhm|mm-hm|mm-hmm|uh-huh|uh-oh|yeah|yea|yep|yup|yes|no|nope|nah|ok|okay|k|right|sure|alright|hey|oops|phew|gosh|geez|jeez|dang|damn|man|boy|dear)$/
const ZH_INTERJECTION = /^[嗯啊哦噢喔哇哈呀吧呢嘛啦哎唉诶欸哼嘿哟呦呐咯嘞呃喂]+$/
const ZH_LEAD = /^[嗯啊哦噢喔哇哎唉诶欸哟呦]/
// Response words ("right", "OK", "yes"), alone or with a particle: 对, 好的, 是啊, 行吧.
const ZH_RESPONSE = /^(对|好|行|成|是|嗯)[的啊呀吧哦嘛]?$/
const strip = (text: string) => text.trim().replace(/[\s」』”"’）)]+$/u, '')

/** The S6 reading of a short line's own grammar, in either language. */
export function lineForm(text: string, language: Language): LineForm {
  const trimmed = strip(text)
  const question = /[？?]$/.test(trimmed)
  if (language === 'zh') {
    const bare = trimmed.replace(/[。！!…，,？?]+$/u, '')
    const han = bare.replace(/[\s，,。.！!？?、…~～]+/gu, '')
    // The line's core: no final particles, no interjection before it (哦，是吗 → 是).
    const core = han.replace(ZH_FINAL, '').replace(/^[嗯啊哦噢喔哇哎唉诶欸哟呦]+/u, '')
    const truthTag = ZH_TRUTH.test(core)
    const wh = ZH_WH.test(bare)
    const choice = (/([一-鿿])[不没]\1/.test(bare) && !truthTag) || /还是/.test(bare)
    // A truth word with a final particle weighs what was said even without a mark (不会吧, 真的啊), and so does a
    // truth tag in A-not-A or 真…假 shape (是不是, 真的假的).
    const weighs = truthTag && (/[吗呢么吧啊呀嘛哦啦]$/.test(han) || /真的?假|([\u4e00-\u9fff])[不没]\1/.test(core))
    const yesNo = question || /[吗呢么]$/.test(bare) || weighs
    const tells = ZH_NUMBER.test(bare) || ZH_TIME.test(bare) || ZH_TELLS.some((pattern) => pattern.test(bare))
    const echo = yesNo && !wh && !choice && !tells && !ZH_PERSON.test(core) && (core.length === 0 || truthTag)
    const asks = wh || choice || (yesNo && !echo)
    const turn = asks || tells
    const reacts = !turn && han.length > 0 && (ZH_INTERJECTION.test(han) || ZH_RESPONSE.test(han) || /^(.{1,2})\1+$/u.test(han) || (ZH_LEAD.test(han) && han.length <= 4))
    return { asks, tells, turn, echo, reacts }
  }
  const lower = ` ${trimmed.toLowerCase().replace(/[’‘]/g, "'")} `
  const words = lower.split(/[^a-z0-9']+/).filter((word) => word.length > 0)
  const wh = EN_WH.test(lower)
  const choice = question && /\bor\b/.test(lower)
  const tells = EN_TIME.test(lower) || EN_NUMBER.test(lower) || EN_TELLS.some((pattern) => pattern.test(lower))
  const pronoun = words.some((word) => EN_PRONOUN.test(word))
  const free = words.filter((word) => !EN_AUX.test(word) && !EN_PRONOUN.test(word) && !EN_INTERJECTION.test(word) && !EN_STANCE.test(word))
  const bareEcho = free.length === 0 || (free.length === 1 && !pronoun && (EN_INTERJECTION.test(words[0]!) || words.some((word) => EN_STANCE.test(word))))
  const echo = question && !wh && !choice && !tells && words.length > 0 && words.length <= 3 && bareEcho
  const asks = wh || choice || (question && !echo)
  const turn = asks || tells
  const reacts =
    !turn &&
    words.length > 0 &&
    (words.every((word) => EN_INTERJECTION.test(word)) || (words.length >= 2 && words.every((word) => word === words[0])) || (EN_INTERJECTION.test(words[0]!) && words.length <= 3))
  return { asks, tells, turn, echo, reacts }
}

/** True when a turn's last sentence asks something: ends in ？ or ?, or (Chinese) in a final 吗 or 呢. */
export function endsWithQuestion(text: string): boolean {
  const trimmed = text.replace(/[\s」』”"’）)]+$/u, '')
  if (/[？?]$/.test(trimmed)) return true
  return /[吗呢]$/.test(trimmed.replace(/[。！!…]+$/, ''))
}

/** Behaviour alone (11.11): an acknowledgement when S1–S5 all hold; decided once S4 is known. */
export function decideByBehaviour(facts: AckFacts): { readonly kind: AckKind; readonly failed: AckSignal | null } {
  if (!facts.otherSide) return { kind: 'turn', failed: 'S1' }
  const stretch = facts.stretch ?? 1
  const limit = (facts.language === 'zh' ? ACK_RULES.maxZh : ACK_RULES.maxEn) * stretch
  if (ackSize(facts.text, facts.language) > limit || facts.durationMs > ACK_RULES.maxSpeechMs * stretch) return { kind: 'turn', failed: 'S2' }
  // A household habit (a line the meaning check confirmed as a reaction three times) is taken as it was confirmed.
  const habit = stretch !== 1
  const form = lineForm(facts.text, facts.language)
  if (!habit && form.turn) return { kind: 'turn', failed: 'S6' }
  if (!facts.startsInside) return { kind: 'turn', failed: 'S3' }
  if (facts.holderAsked) return { kind: 'turn', failed: 'S5' }
  if (facts.speaking) return { kind: 'pending', failed: null }
  // An echo question (really? 是吗？) is decided by S4 like a reaction by form: the speaker going on makes it one.
  if (!habit && !form.reacts && !form.echo && facts.checked !== true) return { kind: 'turn', failed: 'S7' }
  if (facts.resumed === undefined) return { kind: 'pending', failed: null }
  return facts.resumed ? { kind: 'ack', failed: null } : { kind: 'turn', failed: 'S4' }
}

/** Normalised text a habit is counted by. */
export const habitKey = (text: string) => text.toLowerCase().replace(/[\s\p{P}]+/gu, '')

interface Holder {
  readonly key: string
  readonly language: Language
  id: string
  /** Latest voice span of the turn-holder: start, and end once seen. */
  startMs: number
  endMs: number | undefined
  /** Speech spans of the turn-holder's utterances, for S4 and for what followed. */
  readonly spans: { id: string; startMs: number; endMs: number | undefined; text: string }[]
  line: LiveLine | undefined
  text: string
}

interface Candidate {
  readonly id: string
  readonly key: string
  readonly language: Language
  text: string
  readonly startMs: number
  endMs: number | undefined
  final: boolean
  readonly holder: Holder
  /** The turn-holder's last chunk (both lines) and whether it asked something, as of the reaction's start. */
  readonly holderChunk: { readonly said: string; readonly translation: string }
  readonly holderAsked: boolean
  readonly startsInside: boolean
  readonly chunk: number
  resumed: boolean | undefined
  decision: AckDecision
  /** The meaning check was asked (once per reaction), and is still in flight. */
  asked: boolean
  judging: boolean
}

export interface AckDetectorOptions {
  /** Gemini settings, read at each meaning check (no key: behaviour alone). */
  readonly gemini?: () => GeminiOptions
  /** Household habits are kept here (`a/h/<speaker or language>/<text>`). */
  readonly storage?: KeyValueStorage
  /** Turn the meaning check off (tests of behaviour alone). */
  readonly meaning?: boolean
  /** Every utterance's text is noted here, so a translation that reads it back can be found (read-back). */
  readonly heard?: RecentSaid
  /** Set by the first `reaction` call: the engine sends reaction events, so lines wait for their decisions. */
  readonly runs?: { seen: boolean }
}

/** Why the meaning check cannot judge short lines now (`AckDetector.meaningState`). */
export type MeaningState = 'no-key' | 'quota' | 'offline' | 'limited' | 'rejected'

const HABIT = 'a/h/'
/** A decided reaction is kept this long after it ends (it can still grow, and the meaning check can still answer). */
const KEEP_MS = 30_000

/**
 * Decides, per short utterance from the side not holding the turn, whether it
 * is an acknowledgement. Feed it every utterance update in time order
 * (`update`), the live line of each turn (`update(…, line)`), and the clock
 * (`tick`) so a decision that waits on S4 is made when `resumeMs` has passed.
 */
export class AckDetector {
  private holder: Holder | undefined
  private readonly candidates = new Map<string, Candidate>()
  private readonly decisions = new Map<string, AckDecision>()
  private readonly listeners = new Set<(decision: AckDecision) => void>()
  private readonly inFlight = new Set<Promise<void>>()
  private readonly options: AckDetectorOptions
  private readonly habitCache = new Map<string, number>()
  /** The meaning check of each run the engine reported, by run id: asked at its first report, answered once. */
  private readonly runChecks = new Map<string, 'asking' | 'answered' | 'failed'>()

  constructor(options: AckDetectorOptions = {}) {
    this.options = options
  }

  /** Called with each decision that changes (a pending one decided, an acknowledgement upgraded, a judgement arriving). */
  subscribe(listener: (decision: AckDecision) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The current decision for an utterance. */
  decision(id: string): AckDecision | undefined {
    return this.decisions.get(id)
  }

  /**
   * One utterance update. `line`: the live line showing it, once the screen
   * has made one (a turn); acknowledgements are placed in the turn-holder's.
   */
  update(utterance: AckUtterance, line?: LiveLine): AckDecision {
    this.options.heard?.noteText(`utterance:${utterance.id}`, utterance.text, utterance.atMs)
    const key = utterance.speaker ?? utterance.language
    const candidate = this.candidates.get(utterance.id)
    if (candidate !== undefined) return this.updateCandidate(candidate, utterance)
    const known = this.decisions.get(utterance.id)
    const holder = this.holder
    if (known !== undefined || holder === undefined || holder.key === key) {
      // The turn-holder (or a decided turn) going on.
      this.hold(utterance, key, line)
      return this.set(known ?? turn(utterance.id, holder === undefined ? 'first' : 'S1'))
    }
    return this.startCandidate(utterance, key, holder)
  }

  /**
   * The engine's decision about a short run of the other language said inside the turn-holder's utterance
   * (`ReactionEvent`, sent when the run appears and each time it changes). `line`: the turn-holder's live line, which
   * takes a reaction out of what was said and places it after the chunk it fell in. The engine's decision is the
   * behaviour; a `reaction` then goes to the meaning check, which may only turn it into a turn (before it is placed it
   * is never drawn; after, its line stays and the decision says `upgraded`).
   */
  reaction(event: ReactionRun, line?: LiveLine, options?: { readonly own?: boolean }): AckDecision {
    if (this.options.runs !== undefined) this.options.runs.seen = true
    this.options.heard?.noteText(`reaction:${event.reactionId}`, event.text, event.endMs)
    const id = event.reactionId
    const before = this.decisions.get(id)
    // A reaction the meaning check made a turn stays a turn.
    if (before !== undefined && before.upgraded) return before
    if (options?.own === true) return this.ownReaction(event, line, before)
    // The same form rules as a separate line (S6, S7): a run that asks or tells something, or that is neither a reaction
    // by its form nor an echo question while no meaning check can judge it, stays in what was said, where it was said.
    const language: Language = event.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    // Once kept as words of the turn, it stays (what is shown never changes).
    const kept = before !== undefined && before.kind === 'turn' && before.inline === true && before.embedded !== true
    const byForm = lineForm(event.text, language).turn
    // The meaning check is asked as soon as the engine reports the run (`pending`), so that its answer is usually in
    // before the run is placed: the engine decides only when the holder's next words arrive.
    if (event.decision === 'pending' && !byForm && !this.runChecks.has(id) && this.judgeRun({ ...event, decision: 'reaction' }, line)) this.asked(id)
    const content = before?.judged !== undefined && before.judged.verdict === 'content' && before.judged.confidence >= ACK_RULES.contentConfidence
    const noCheck = !this.meaningAvailable() || this.runChecks.get(id) === 'failed'
    const run: ReactionRun =
      event.decision === 'reaction' && (kept || byForm || content || (!this.reactionWithoutCheck(language, event.text, language) && noCheck)) ? { ...event, decision: 'turn' } : event
    line?.reaction(run)
    const base = { id, placed: false, upgraded: false, ...(before?.judged === undefined ? {} : { judged: before.judged }) }
    let decision: AckDecision
    if (run.decision === 'pending') decision = { ...base, kind: 'pending', behaviour: 'pending', failed: null }
    else if (run.decision === 'reaction') {
      const chunks = line?.getSnapshot().chunks ?? []
      const chunk = chunks.findIndex((item) => item.ack?.parts.some((part) => part.id === id))
      if (before?.kind !== 'ack' && !this.runChecks.has(id) && this.judgeRun(run, line)) this.asked(id)
      // While its meaning check is out, the check may still make it a turn: its voice waits (`checking`).
      const checking = this.runChecks.get(id) === 'asking' ? { checking: true } : {}
      decision = { ...base, kind: 'ack', behaviour: 'ack', failed: null, ...(line?.id === undefined ? {} : { holder: line.id }), ...(chunk < 0 ? {} : { chunk, placed: true }), ...checking }
    } else decision = { ...base, kind: 'turn', behaviour: 'turn', failed: null, inline: true, ...(run.decision === 'embedded' ? { embedded: true } : {}) }
    return this.set(decision)
  }

  /**
   * A run said as a line of its own (a reaction in a pause of its own, or told apart by a sure change of voice): the
   * engine's utterance is the run. The same rules as a run inside the holder's text (S6, S7, the meaning check), but
   * the core does not touch `line` (the turn-holder's, read only for the check's context): the screen places the line
   * once, as a turn or as an acknowledgement, when the decision no longer waits (`checking`).
   */
  private ownReaction(event: ReactionRun, line: LiveLine | undefined, before: AckDecision | undefined): AckDecision {
    const id = event.reactionId
    const language: Language = event.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    // Decided: a turn stays a turn; an acknowledgement changes only by the meaning check's answer or by growth (the
    // engine's later `turn`, or words that ask or tell).
    if (before !== undefined && before.kind === 'turn') return before
    const base = { id, placed: false, upgraded: false, ...(before?.judged === undefined ? {} : { judged: before.judged }), ...(line?.id === undefined ? {} : { holder: line.id }) }
    const isTurn = event.decision === 'turn' || event.decision === 'embedded' || lineForm(event.text, language).turn
    if (before?.kind === 'ack') {
      if (!isTurn) return before
      return this.set({ ...before, kind: 'turn', upgraded: true, checking: false })
    }
    if (isTurn) return this.set({ ...base, kind: 'turn', behaviour: 'turn', failed: null })
    // The check is asked as soon as the engine reports the line (its first `pending`), not after the holder went on:
    // the line's text waits for the answer, so every millisecond the check starts earlier is one the text waits less.
    const check = this.runChecks.get(id)
    if (check === undefined && this.judgeRun({ ...event, decision: 'reaction' }, line, true)) this.asked(id)
    // With no check to judge it (none available, or it failed), a line that is no reaction by its form is a turn whatever
    // the holder does next (S7): decided now, so its text and voice wait for nothing.
    const unjudged = !this.meaningAvailable() || this.runChecks.get(id) === 'failed'
    if (unjudged && before?.judged === undefined && !this.reactionWithoutCheck(language, event.text, language)) return this.set({ ...base, kind: 'turn', behaviour: 'turn', failed: 'S7' })
    if (event.decision !== 'reaction') return this.set({ ...base, kind: 'pending', behaviour: 'pending', failed: null })
    const judged = before?.judged
    if (judged !== undefined) {
      // Answered before the engine decided: the answer decides.
      if (judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) return this.set({ ...base, kind: 'turn', behaviour: 'ack', failed: null, upgraded: true })
      return this.set({ ...base, kind: 'ack', behaviour: 'ack', failed: null })
    }
    if (this.runChecks.get(id) === 'asking') return this.set({ ...base, kind: 'ack', behaviour: 'ack', failed: null, checking: true })
    // No check (none available, or it failed): a reaction only by its form (S7).
    if (!this.reactionWithoutCheck(language, event.text, language)) return this.set({ ...base, kind: 'turn', behaviour: 'turn', failed: 'S7' })
    return this.set({ ...base, kind: 'ack', behaviour: 'ack', failed: null })
  }

  private asked(id: string): void {
    this.runChecks.set(id, 'asking')
    if (this.runChecks.size > 256) this.runChecks.delete(this.runChecks.keys().next().value as string)
  }

  /**
   * The meaning check for a reaction inside the holder's utterance: the holder's last chunk, the reaction, and what the
   * holder said after it. `own`: the run is a line of its own; the answer only changes the decision (the screen places
   * it). Returns whether a check was sent.
   */
  private judgeRun(run: ReactionRun, line: LiveLine | undefined, own = false): boolean {
    if (!this.meaningAvailable()) return false
    const gemini = this.options.gemini!()
    const chunks = line?.getSnapshot().chunks ?? []
    const at = chunks.findIndex((chunk) => chunk.ack?.parts.some((part) => part.id === run.reactionId))
    const held = line?.heldAck(run.reactionId)
    const index = at >= 0 ? at : (held ?? chunks.length - 1)
    const chunk = chunks[index]
    const said = chunk === undefined ? '' : lineText(chunk.lead.said ? chunk.lead : chunk.secondary)
    const translation = chunk === undefined ? '' : lineText(chunk.lead.said ? chunk.secondary : chunk.lead)
    const followed = chunks
      .slice(index + 1)
      .map((item) => lineText(item.lead.said ? item.lead : item.secondary))
      .join(' ')
    const started = Date.now()
    const task = requestJson({ task: 'ack', prompt: ackPrompt({ holderSaid: said, holderTranslation: translation, line: run.text, followed }), schema: ACK_SCHEMA, parse: parseJudgement }, gemini).then((result) => {
      this.runChecks.set(run.reactionId, result.ok ? 'answered' : 'failed')
      const current = this.decisions.get(run.reactionId)
      if (current === undefined) return
      const { checking: _, ...answered } = current
      if (!result.ok) {
        // No meaning after all: a run that is not a reaction by its form is a turn (S7).
        const language: Language = run.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        if (current.kind === 'ack' && !this.reactionWithoutCheck(language, run.text, language)) {
          const placed = own ? false : (line?.upgradeAck(run.reactionId) ?? false)
          this.set({ ...answered, kind: 'turn', upgraded: true, placed: current.placed || placed })
        } else if (current.checking === true) this.set(answered)
        return
      }
      const judged: AckJudgement = { ...result.value, ms: Date.now() - started }
      if (judged.verdict === 'react') {
        const key = `${HABIT}${run.language}/${habitKey(run.text)}`
        const count = this.habitCount(run.language, run.text) + 1
        this.habitCache.set(key, count)
        this.options.storage?.set(key, String(count))
      }
      if (current.kind === 'ack' && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
        const placed = own ? false : (line?.upgradeAck(run.reactionId) ?? false)
        this.set({ ...answered, kind: 'turn', upgraded: true, placed: current.placed || placed, judged })
        return
      }
      // A line of its own the check says tells something: a turn now, whatever the holder does next (the screen places it
      // once; a turn is never made a reaction again). A `react` answer still waits for S4: the holder going on.
      if (own && current.kind === 'pending' && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
        this.set({ ...answered, kind: 'turn', behaviour: 'pending', failed: null, judged })
        return
      }
      this.set({ ...answered, judged })
    })
    const tracked = task.finally(() => this.inFlight.delete(tracked))
    this.inFlight.add(tracked)
    return true
  }

  /** Decides what has waited `resumeMs` after it ended. Call it on a timer (every 100–250 ms) or with the level events. */
  tick(nowMs: number): AckDecision[] {
    const changed: AckDecision[] = []
    for (const candidate of this.candidates.values()) {
      if (candidate.decision.kind !== 'pending' || candidate.endMs === undefined) continue
      if (nowMs - candidate.endMs < ACK_RULES.resumeMs) continue
      // The turn-holder did not resume (S4 failed): a turn.
      candidate.resumed = false
      changed.push(this.decide(candidate))
    }
    return changed
  }

  /** Waits for the meaning checks in flight (tests, and before logging a conversation). */
  async settle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight])
  }

  /** A reaction the meaning check confirmed, counted towards the household's habits. */
  habitCount(key: string, text: string): number {
    const id = `${HABIT}${key}/${habitKey(text)}`
    const cached = this.habitCache.get(id)
    if (cached !== undefined) return cached
    const stored = Number(this.options.storage?.getString(id) ?? '0')
    const count = Number.isFinite(stored) ? stored : 0
    this.habitCache.set(id, count)
    return count
  }

  private hold(utterance: AckUtterance, key: string, line: LiveLine | undefined): void {
    let holder = this.holder
    if (holder === undefined || holder.key !== key) {
      holder = { key, language: utterance.language, id: utterance.id, startMs: utterance.speechStartMs, endMs: utterance.speechEndMs, spans: [], line, text: utterance.text }
      this.holder = holder
    }
    holder.id = utterance.id
    holder.text = utterance.text
    if (line !== undefined) holder.line = line
    const span = holder.spans.find((item) => item.id === utterance.id)
    if (span === undefined) holder.spans.push({ id: utterance.id, startMs: utterance.speechStartMs, endMs: utterance.speechEndMs, text: utterance.text })
    else {
      span.endMs = utterance.speechEndMs
      span.text = utterance.text
    }
    if (holder.spans.length > 8) holder.spans.shift()
    holder.startMs = utterance.speechStartMs
    holder.endMs = utterance.speechEndMs
    // S4: the turn-holder resumed after a pending reaction, or never stopped.
    for (const candidate of this.candidates.values()) {
      // Long decided (growth and the meaning check are long over): forget it.
      if (candidate.decision.kind !== 'pending' && candidate.endMs !== undefined && candidate.endMs < utterance.speechStartMs - KEEP_MS && !candidate.judging) {
        this.candidates.delete(candidate.id)
        continue
      }
      if (candidate.holder !== holder || candidate.decision.kind !== 'pending') continue
      const resumedInTime = utterance.speechStartMs > candidate.startMs && (candidate.endMs === undefined || utterance.speechStartMs <= candidate.endMs + ACK_RULES.resumeMs)
      if (resumedInTime) {
        candidate.resumed = true
        if (candidate.endMs !== undefined) this.decide(candidate)
      }
    }
  }

  private startCandidate(utterance: AckUtterance, key: string, holder: Holder): AckDecision {
    const holderSpeaking = holder.endMs === undefined || holder.endMs >= utterance.speechStartMs
    const startsInside = holderSpeaking || utterance.speechStartMs - holder.endMs! <= ACK_RULES.gapMs
    const chunks = holder.line?.getSnapshot().chunks
    const last = chunks === undefined ? undefined : chunks[chunks.length - 1]
    const holderChunk = last === undefined ? { said: lastSentence(holder.text), translation: '' } : { said: lineText(last.lead.said ? last.lead : last.secondary), translation: lineText(last.lead.said ? last.secondary : last.lead) }
    const candidate: Candidate = {
      id: utterance.id,
      key,
      language: utterance.language,
      text: utterance.text,
      startMs: utterance.speechStartMs,
      endMs: utterance.speechEndMs,
      final: utterance.final === true,
      holder,
      holderChunk,
      holderAsked: endsWithQuestion(holderChunk.said.length > 0 ? holderChunk.said : holder.text),
      startsInside,
      chunk: holder.line?.currentChunk() ?? -1,
      // The turn-holder never stopped: they are still speaking past the reaction.
      resumed: holderSpeaking && holder.startMs < utterance.speechStartMs && utterance.speechEndMs !== undefined && holder.endMs === undefined ? true : undefined,
      decision: { id: utterance.id, kind: 'pending', behaviour: 'pending', failed: null, placed: false, upgraded: false },
      asked: false,
      judging: false,
    }
    this.candidates.set(utterance.id, candidate)
    return this.decide(candidate)
  }

  private updateCandidate(candidate: Candidate, utterance: AckUtterance): AckDecision {
    candidate.text = utterance.text
    candidate.endMs = utterance.speechEndMs
    candidate.final = utterance.final === true
    if (candidate.holder.endMs === undefined && candidate.holder.startMs < candidate.startMs && candidate.endMs !== undefined) candidate.resumed ??= true
    return this.decide(candidate)
  }

  /** Re-evaluates a candidate. A turn stays a turn; an acknowledgement can only grow into a turn. */
  private decide(candidate: Candidate): AckDecision {
    const before = candidate.decision
    if (before.kind === 'turn') return before
    const habit = this.habitCount(candidate.key, candidate.text) >= ACK_RULES.habitAfter ? ACK_RULES.habitStretch : 1
    const facts: AckFacts = {
      otherSide: true,
      language: candidate.language,
      text: candidate.text,
      durationMs: (candidate.endMs ?? Number.NEGATIVE_INFINITY) - candidate.startMs,
      speaking: candidate.endMs === undefined,
      startsInside: candidate.startsInside,
      holderAsked: candidate.holderAsked,
      resumed: candidate.resumed,
      stretch: habit,
      checked: this.meaningAvailable(),
    }
    const behaviour = decideByBehaviour(facts)
    if (before.kind === 'ack') {
      // Placed (or about to be): only growth past the limits changes it.
      // Placed (or about to be): only growth past the limits, or words that ask or tell, change it.
      if (behaviour.kind === 'turn' && (behaviour.failed === 'S2' || behaviour.failed === 'S6')) return this.upgrade(candidate)
      return before
    }
    if (behaviour.kind === 'pending') {
      if (candidate.endMs !== undefined) this.judge(candidate)
      return before
    }
    if (behaviour.kind === 'turn') {
      const decision: AckDecision = { ...before, kind: 'turn', behaviour: 'turn', failed: behaviour.failed }
      candidate.decision = decision
      this.candidates.delete(candidate.id)
      // A turn of the other side: it now holds the turn.
      this.holder = undefined
      this.hold({ id: candidate.id, language: candidate.language, text: candidate.text, speechStartMs: candidate.startMs, ...(candidate.endMs === undefined ? {} : { speechEndMs: candidate.endMs }), atMs: candidate.startMs }, candidate.key, undefined)
      return this.set(decision)
    }
    // An acknowledgement. The meaning check, if it already answered `content`, makes it a turn before it is ever drawn.
    const judged = before.judged
    if (judged !== undefined && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
      const decision: AckDecision = { ...before, kind: 'turn', behaviour: 'ack', failed: null, upgraded: true }
      candidate.decision = decision
      return this.set(decision)
    }
    const decision: AckDecision = { ...before, kind: 'ack', behaviour: 'ack', failed: null, holder: candidate.holder.id, chunk: candidate.chunk }
    candidate.decision = decision
    candidate.holder.line?.addAck({ id: candidate.id, text: candidate.text, language: candidate.language, chunk: Math.max(0, candidate.chunk) })
    this.judge(candidate)
    return this.set(decision)
  }

  private upgrade(candidate: Candidate): AckDecision {
    const placed = candidate.holder.line?.upgradeAck(candidate.id) ?? false
    const decision: AckDecision = { ...candidate.decision, kind: 'turn', upgraded: true, placed: candidate.decision.placed || placed }
    candidate.decision = decision
    return this.set(decision)
  }

  /**
   * Why the meaning check cannot judge short lines now, for the Latency page (undefined: it can). Without it a short line
   * is a reaction only by its form (S7). `no-key`: no key; `quota`: the day's quota is used up; `offline`: Google could
   * not be reached; `limited`: the per-minute limit; `rejected`: the key or the request was refused.
   */
  meaningState(): MeaningState | undefined {
    if (this.options.meaning === false) return undefined
    const gemini = this.options.gemini?.()
    if (gemini === undefined || (gemini.apiKey?.trim() ?? '') === '') return 'no-key'
    const last = [...recentGeminiCalls()].reverse().find((call) => call.task === 'ack')
    const kind = last?.ok === false ? last.error?.kind : undefined
    if (geminiAvailable('ack', gemini)) return kind === 'rejected' ? 'rejected' : undefined
    if (kind === 'network' || kind === 'timeout') return 'offline'
    if (kind === 'rate-limited') return 'limited'
    return 'quota'
  }

  /** A meaning check can be sent now: on, a key, and the free-tier limit not hit. */
  private meaningAvailable(): boolean {
    if (this.options.meaning === false || this.options.gemini === undefined) return false
    return geminiAvailable('ack', this.options.gemini())
  }

  /** The background meaning check. Never delays anything; may only upgrade. */
  private judge(candidate: Candidate): void {
    if (candidate.asked || this.options.meaning === false || this.options.gemini === undefined) return
    const gemini = this.options.gemini()
    if (gemini.apiKey === undefined || gemini.apiKey.trim().length === 0) return
    candidate.asked = true
    candidate.judging = true
    const followed = candidate.holder.spans
      .filter((span) => span.startMs > candidate.startMs && span.startMs <= candidate.startMs + ACK_RULES.followMs)
      .map((span) => span.text)
      .join(' ')
    const started = Date.now()
    const task = requestJson(
      {
        task: 'ack',
        prompt: ackPrompt({ holderSaid: candidate.holderChunk.said, holderTranslation: candidate.holderChunk.translation, line: candidate.text, followed }),
        schema: ACK_SCHEMA,
        parse: parseJudgement,
      },
      gemini,
    ).then((result) => {
      candidate.judging = false
      if (!result.ok) {
        // No meaning after all: a line that is not a reaction by its form is a turn (S7).
        if (candidate.decision.kind === 'ack' && !this.reactionWithoutCheck(candidate.key, candidate.text, candidate.language)) this.upgrade(candidate)
        return
      }
      const judged: AckJudgement = { ...result.value, ms: Date.now() - started }
      this.applyJudgement(candidate, judged)
    })
    const tracked = task.finally(() => this.inFlight.delete(tracked))
    this.inFlight.add(tracked)
  }

  /**
   * Behaviour may decide it as a reaction with no meaning check: a reaction by form, an echo question (the speaker
   * went on past it), or a household habit.
   */
  private reactionWithoutCheck(key: string, text: string, language: Language): boolean {
    const form = lineForm(text, language)
    return form.reacts || form.echo || this.habitCount(key, text) >= ACK_RULES.habitAfter
  }

  private applyJudgement(candidate: Candidate, judged: AckJudgement): void {
    const current = candidate.decision
    if (judged.verdict === 'react') {
      const id = `${HABIT}${candidate.key}/${habitKey(candidate.text)}`
      const count = this.habitCount(candidate.key, candidate.text) + 1
      this.habitCache.set(id, count)
      this.options.storage?.set(id, String(count))
    }
    if (current.kind === 'ack' && judged.verdict === 'content' && judged.confidence >= ACK_RULES.contentConfidence) {
      candidate.decision = { ...current, judged }
      this.upgrade(candidate)
      return
    }
    candidate.decision = { ...current, judged }
    this.set(candidate.decision)
  }

  private set(decision: AckDecision): AckDecision {
    const before = this.decisions.get(decision.id)
    this.decisions.set(decision.id, decision)
    if (this.decisions.size > 256) this.decisions.delete(this.decisions.keys().next().value as string)
    if (before !== decision) for (const listener of this.listeners) listener(decision)
    return decision
  }
}

const turn = (id: string, failed: AckSignal | 'first'): AckDecision => ({ id, kind: 'turn', behaviour: 'turn', failed, placed: false, upgraded: false })
const lineText = (line: { readonly text: string; readonly partial: string }) => `${line.text}${line.partial}`.trim()

/** The last sentence or clause of a text (when there is no live line to read the last chunk from). */
function lastSentence(text: string): string {
  const trimmed = text.trim()
  const cut = Math.max(trimmed.slice(0, -1).search(/[。？！?!.][^。？！?!.]*$/), -1)
  return cut < 0 ? trimmed : trimmed.slice(cut + 1).trim()
}

const ACK_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['react', 'content'] },
    confidence: { type: 'number' },
  },
  required: ['verdict', 'confidence'],
}

function parseJudgement(value: unknown): { verdict: 'react' | 'content'; confidence: number } | undefined {
  const raw = value as { verdict?: unknown; confidence?: unknown } | undefined
  if (raw?.verdict !== 'react' && raw?.verdict !== 'content') return undefined
  const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? Math.min(1, Math.max(0, raw.confidence)) : 0.5
  return { verdict: raw.verdict, confidence }
}

/** The meaning check's question. Sent: the turn-holder's last chunk in both languages, the short line, and what followed. No names, ids or times. */
export function ackPrompt(input: { readonly holderSaid: string; readonly holderTranslation: string; readonly line: string; readonly followed: string }): string {
  return [
    'Two housemates are talking, in English and Mandarin. Person A has the floor.',
    `A is saying: "${input.holderSaid}"${input.holderTranslation.length > 0 ? ` (translation: "${input.holderTranslation}")` : ''}`,
    `While A has the floor, person B says: "${input.line}"`,
    input.followed.length > 0 ? `Then A goes on: "${input.followed}"` : 'A has not gone on yet.',
    '',
    'Does B\'s line only react to what A is saying (agreeing, showing surprise, sympathy, amusement, or that B is listening), so that A simply carries on?',
    'Or does it add something new that A would answer or take into account (an answer, a real question, new information, a correction, a request, a disagreement with a reason)?',
    'Answer "react" or "content", and your confidence from 0 to 1.',
  ].join('\n')
}
