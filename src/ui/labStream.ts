// A realistic live-caption stream for the motion lab: Chinese words arrive as partial text, some are
// revised, they turn final two words behind the newest one, and the English follows word by word with a
// quiet partial tail. Pure (no native imports), so `bun test` can drive it.

import type { AidSyllable, LineWord, TranscriptLineData, WordMark } from './transcript/types'

export interface ScriptWord {
  readonly text: string
  readonly state: WordMark | null
  readonly aid?: readonly AidSyllable[]
  readonly trailing?: string
  /** The recogniser's first guess, revised to `text` one tick later. */
  readonly guess?: string
}

export interface ScriptTurn {
  readonly speaker?: string
  readonly words: readonly ScriptWord[]
  readonly english: string
}

const s = (respelling: string, pinyin: string, tone: number): AidSyllable => ({ respelling, pinyin, tone })

export const LAB_TURNS: readonly ScriptTurn[] = [
  {
    speaker: 'Lin',
    words: [
      { text: '周末', state: 'heard' },
      { text: '我们', state: 'known' },
      { text: '一起', state: 'practising' },
      { text: '打扫', state: 'new', aid: [s('dah', 'dǎ', 3), s('sao', 'sǎo', 3)], guess: '打' },
      { text: '一下', state: 'known' },
      { text: '厨房', state: 'new', aid: [s('choo', 'chú', 2), s('fahng', 'fáng', 2)] },
      { text: '吧', state: null, trailing: '。' },
    ],
    english: "This weekend let's clean the kitchen together.",
  },
  {
    words: [
      { text: '我', state: 'known' },
      { text: '做了', state: 'heard' },
      { text: '红烧肉', state: 'new', aid: [s('hoong', 'hóng', 2), s('shao', 'shāo', 1), s('roh', 'ròu', 4)], guess: '红烧', trailing: '，' },
      { text: '做', state: 'heard' },
      { text: '多', state: 'known' },
      { text: '了', state: null, trailing: '。' },
    ],
    english: 'I made braised pork, and made too much.',
  },
  {
    speaker: 'Speaker 2',
    words: [
      { text: '你', state: 'known' },
      { text: '今天', state: 'known' },
      { text: '晚上', state: 'new', aid: [s('wahn', 'wǎn', 3), s('shahng', 'shang', 5)] },
      { text: '在家', state: 'practising' },
      { text: '吃饭', state: 'heard' },
      { text: '吗', state: null, trailing: '？' },
    ],
    english: 'Are you eating at home tonight?',
  },
]

/** A long paragraph for the stress run: words many times a second, revisions included. */
export const LAB_PARAGRAPH: ScriptTurn = {
  speaker: 'Lin',
  words: [
    ...LAB_TURNS[0]!.words,
    ...LAB_TURNS[1]!.words,
    ...LAB_TURNS[2]!.words,
    { text: '冰箱', state: 'new', aid: [s('bing', 'bīng', 1), s('shyahng', 'xiāng', 1)] },
    { text: '里', state: null },
    { text: '还有', state: 'known' },
    { text: '牛奶', state: 'new', aid: [s('nyoh', 'niú', 2), s('nai', 'nǎi', 3)], guess: '牛', trailing: '，' },
    { text: '明天', state: 'heard' },
    { text: '就', state: 'known' },
    { text: '过期', state: 'new', aid: [s('gwoh', 'guò', 4), s('chee', 'qī', 1)] },
    { text: '了', state: null, trailing: '。' },
  ],
  english:
    "This weekend let's clean the kitchen together. I made braised pork, and made too much. Are you eating at home tonight? There's still milk in the fridge, and it expires tomorrow.",
}

/** One turn being spoken: call `step()` until `done`, reading `line()` after each. */
export class TurnStream {
  private words: LineWord[] = []
  private index = 0
  private revisedPending = -1
  private englishShown = 0
  private finished = false
  private readonly english: string[]

  constructor(
    private readonly id: string,
    private readonly turn: ScriptTurn,
    private readonly startedAt: number,
  ) {
    this.english = turn.english.split(' ')
  }

  get done(): boolean {
    return this.finished
  }

  /** Advance by one recogniser event. */
  step(): void {
    if (this.finished) return
    const words = this.words.slice()
    if (this.revisedPending >= 0) {
      // The recogniser rewrites its guess in place (same id, new text).
      const i = this.revisedPending
      const w = this.turn.words[i]!
      words[i] = { ...words[i]!, text: w.text, trailing: w.trailing }
      this.revisedPending = -1
    } else if (this.index < this.turn.words.length) {
      const i = this.index++
      const w = this.turn.words[i]!
      const guessed = w.guess !== undefined
      words.push({
        id: `${this.id}:${i}`,
        text: guessed ? w.guess! : w.text,
        state: w.state,
        aid: w.aid,
        isPartial: true,
        trailing: guessed ? undefined : w.trailing,
      })
      if (guessed) this.revisedPending = i
      // Earlier words turn final two behind the newest.
      for (let k = 0; k < words.length - 2; k++) if (words[k]!.isPartial) words[k] = { ...words[k]!, isPartial: false }
      // The English follows: about one word per Chinese word, a beat behind.
      this.englishShown = Math.min(this.english.length, Math.round((this.index / this.turn.words.length) * this.english.length) - 1)
    } else {
      for (let k = 0; k < words.length; k++) if (words[k]!.isPartial) words[k] = { ...words[k]!, isPartial: false }
      this.englishShown = this.english.length
      this.finished = true
    }
    this.words = words
  }

  line(): TranscriptLineData {
    const shown = Math.max(0, this.englishShown)
    const finalCount = this.finished ? shown : Math.max(0, shown - 2)
    return {
      id: this.id,
      source: 'roommate',
      speaker: this.turn.speaker,
      words: this.words,
      english: this.english.slice(0, finalCount).join(' '),
      englishPartial: this.finished ? undefined : this.english.slice(finalCount, shown).join(' ') || undefined,
      startedAt: this.startedAt,
      endedAt: this.finished ? this.startedAt + 1 : undefined,
    }
  }
}
