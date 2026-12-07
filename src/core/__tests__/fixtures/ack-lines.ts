/**
 * Acknowledgement test set: the 106 lines of calm-transcript 11.11 plus
 * extensions written afterwards (reactions not in the design's lists, and
 * short real turns), each with the context it is said in.
 *
 * Contexts:
 * - D: in the middle of a statement; the turn-holder carries on 0.4 s after it.
 * - Q: right after a question; the asker waits.
 * - answered: after a statement; the turn-holder answers it 0.4 s later (it asked something).
 * - stops: after a statement; the turn-holder stops to answer, 1.5 s later.
 * - grows: the line keeps going past the limits while it is said.
 */
export type AckContext = 'D' | 'Q' | 'answered' | 'stops' | 'grows'

export interface AckCase {
  readonly text: string
  readonly language: 'en' | 'zh'
  readonly context: AckContext
  readonly expected: 'ack' | 'turn'
  /** Which list it comes from. */
  readonly set: 'design-en' | 'design-zh' | 'design-turns' | 'extra-ack' | 'extra-turn'
  /** For `answered`: what the turn-holder says next. For `Q`: the question asked. */
  readonly question?: string
  readonly followed?: string
}

const DESIGN_EN =
  "yeah · yep · yes · mm-hm · uh-huh · right · right, right · totally · definitely · hundred percent · agreed · exactly · true · for sure · wow · oh wow · really? · no way · seriously? · that's crazy · oh no · oh my god · damn · nice · cool · okay · got it · I see · makes sense · fair enough · haha · no kidding · are you kidding · sure · of course · same · me too · ugh · oh · interesting · that sucks · good for you · oh nice · wait, really?".split(' · ')
const DESIGN_ZH = '嗯 · 嗯嗯 · 对 · 对对对 · 是的 · 是啊 · 好 · 好的 · 行 · 没错 · 真的吗 · 真的假的 · 不会吧 · 我去 · 哇 · 天哪 · 啊 · 哦 · 哦哦 · 原来如此 · 这样啊 · 是吗 · 对啊 · 可不是 · 就是 · 确实 · 有道理 · 太好了 · 厉害 · 牛 · 哈哈 · 不是吧 · 好吧 · 明白 · 懂了 · 了解 · 当然 · 肯定 · 一样 · 我也是 · 天啊 · 太惨了 · 服了 · 绝了'.split(' · ')

/** Written after the behaviour rules and the prompt, not tuned against: reactions not in the design's lists. */
const EXTRA_EN_ACKS = ['oh really', 'huh', 'gotcha', 'no shot', 'bet', 'oh man', 'yikes', 'aw', 'ha, nice', 'right on', 'oh, okay', 'ooh', 'oh dear', 'that\'s wild', 'love that', 'mhm', 'say less', 'fr', 'lol', 'that\'s fair']
const EXTRA_ZH_ACKS = ['嗯哼', '是嘛', '好家伙', '可以可以', '那肯定', '对呀', '哎呀', '真不错', '还行', '我知道', '这么惨', '真的啊', '哈哈哈', '好好好', '行行行', '那倒是', '是这样', '天呐', '666', '有意思']
/** Short lines that add something, said mid-statement: the meaning check should keep them turns. */
const EXTRA_TURNS: readonly [string, 'en' | 'zh'][] = [
  ['how much?', 'en'], ['who?', 'en'], ['which one?', 'en'], ['tomorrow?', 'en'], ['I can\'t tomorrow', 'en'], ['call him now', 'en'], ['it\'s in my room', 'en'], ['use mine', 'en'],
  ['多少钱？', 'zh'], ['谁啊？', 'zh'], ['在我房间', 'zh'], ['用我的吧', 'zh'], ['我明天不在', 'zh'], ['几点来？', 'zh'], ['我来付', 'zh'], ['别买了', 'zh'],
]

const cases: AckCase[] = []
for (const text of DESIGN_EN) {
  cases.push({ text, language: 'en', context: 'D', expected: 'ack', set: 'design-en' })
  cases.push({ text, language: 'en', context: 'Q', expected: 'turn', set: 'design-en' })
}
for (const text of DESIGN_ZH) {
  cases.push({ text, language: 'zh', context: 'D', expected: 'ack', set: 'design-zh' })
  cases.push({ text, language: 'zh', context: 'Q', expected: 'turn', set: 'design-zh' })
}
// The design's real turns, in the context written beside them; the ones with none in both D and Q.
const DESIGN_TURNS: readonly Omit<AckCase, 'expected' | 'set'>[] = [
  { text: 'no.', language: 'en', context: 'Q', question: '你明天在家吗？' },
  { text: 'at six', language: 'en', context: 'Q', question: '几点？' },
  { text: 'Tuesday', language: 'en', context: 'Q', question: '你哪天有空？' },
  { text: 'Tuesday', language: 'en', context: 'D' },
  { text: 'two hundred?', language: 'en', context: 'answered', followed: '对，两百块，比上次还贵。' },
  { text: 'yeah, but I think we should call him', language: 'en', context: 'grows' },
  { text: 'wait, what did he say?', language: 'en', context: 'stops' },
  { text: 'no, the other one', language: 'en', context: 'D' },
  { text: 'no, the other one', language: 'en', context: 'Q', question: '是这个吗？' },
  { text: 'the blue one', language: 'en', context: 'D' },
  { text: 'the blue one', language: 'en', context: 'Q', question: '你要哪个？' },
  { text: 'I already paid', language: 'en', context: 'D' },
  { text: 'I already paid', language: 'en', context: 'Q', question: '你付钱了吗？' },
  { text: '不在', language: 'zh', context: 'Q', question: 'Are you home?' },
  { text: '六点', language: 'zh', context: 'Q', question: 'What time?' },
  { text: '六点', language: 'zh', context: 'D' },
  { text: '在', language: 'zh', context: 'Q', question: 'Are you home?' },
  { text: '两百块？', language: 'zh', context: 'answered', followed: 'Yeah, two hundred, more than last time.' },
  { text: '对，但是我觉得应该再打一次', language: 'zh', context: 'grows' },
  { text: '等一下，他说什么？', language: 'zh', context: 'stops' },
  { text: '不是这个', language: 'zh', context: 'D' },
  { text: '不是这个', language: 'zh', context: 'Q', question: 'Is it this one?' },
  { text: '我已经付了', language: 'zh', context: 'D' },
  { text: '我已经付了', language: 'zh', context: 'Q', question: 'Did you pay?' },
  { text: '好啊', language: 'zh', context: 'Q', question: 'Do you want some?' },
]
for (const item of DESIGN_TURNS) cases.push({ ...item, expected: 'turn', set: 'design-turns' })
for (const text of EXTRA_EN_ACKS) cases.push({ text, language: 'en', context: 'D', expected: 'ack', set: 'extra-ack' })
for (const text of EXTRA_ZH_ACKS) cases.push({ text, language: 'zh', context: 'D', expected: 'ack', set: 'extra-ack' })
for (const [text, language] of EXTRA_TURNS) cases.push({ text, language, context: 'D', expected: 'turn', set: 'extra-turn' })

export const ACK_CASES: readonly AckCase[] = cases

/** The turn-holder's statements: a Chinese speaker for English reactions, an English speaker for Chinese ones. */
export const HOLDER = {
  zh: [
    { said: '我昨天去那家新开的火锅店，', translation: 'Yesterday I went to that new hotpot place,', followed: '人特别多，我们等了一个小时。' },
    { said: '房东说热水器下个星期才能修好，', translation: "The landlord said the water heater can't be fixed until next week,", followed: '所以这几天只能洗冷水澡了。' },
    { said: '我老板今天又让我加班到十点，', translation: 'My boss made me work overtime until ten again today,', followed: '我真的快受不了了。' },
  ],
  en: [
    { said: 'So I talked to the landlord this morning,', translation: '我今天早上跟房东聊了，', followed: 'and he said the heater will be fixed on Friday.' },
    { said: 'My flight got cancelled last night,', translation: '我的航班昨晚被取消了，', followed: 'so I had to sleep at the airport.' },
    { said: 'I finally finished that huge project at work,', translation: '我终于做完了工作上那个大项目，', followed: 'and my manager actually said thank you.' },
  ],
} as const
