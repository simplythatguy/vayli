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
  readonly set: 'design-en' | 'design-zh' | 'design-turns' | 'extra-ack' | 'extra-turn' | 'round1-turn' | 'round1-ack' | 'blind-turn' | 'blind-ack' | 'round2-echo' | 'round2-turn' | 'round2-unsure' | 'round3-turn' | 'round3-ack'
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

/**
 * Round 1 (2026-12-07), written before the question and content rules: short real questions and answers, said
 * mid-statement (the hardest place: behaviour alone takes them for reactions), and reactions in neither earlier
 * list. Measured, not tuned against.
 */
const ROUND1_TURNS: readonly [string, 'en' | 'zh'][] = [
  ['how much was it?', 'en'], ["who's coming?", 'en'], ['what time?', 'en'], ['where is it?', 'en'], ['which day?', 'en'], ['when?', 'en'],
  ['why?', 'en'], ['how long?', 'en'], ['is it far?', 'en'], ['can I come?', 'en'], ['you coming?', 'en'], ['did you pay?', 'en'],
  ['is he home?', 'en'], ['wait, which one?', 'en'], ['tonight?', 'en'], ['how many?', 'en'], ['what for?', 'en'], ['at the new place?', 'en'],
  ['should I call?', 'en'], ['do we need milk?', 'en'],
  ['at seven', 'en'], ['on Friday', 'en'], ["I'll pay", 'en'], ["it's mine", 'en'], ['not me', 'en'], ['next week', 'en'],
  ['in the fridge', 'en'], ['fifty bucks', 'en'], ['my mom called', 'en'], ['the red one', 'en'], ["I'm out tonight", 'en'], ["don't buy it", 'en'],
  ['什么时候？', 'zh'], ['在哪儿？', 'zh'], ['谁说的？', 'zh'], ['几个人？', 'zh'], ['为什么？', 'zh'], ['怎么了？', 'zh'],
  ['要多久？', 'zh'], ['远不远？', 'zh'], ['你去吗？', 'zh'], ['他在家吗？', 'zh'], ['今天吗？', 'zh'], ['哪个？', 'zh'],
  ['你付了吗？', 'zh'], ['要我帮你吗？', 'zh'], ['几号？', 'zh'], ['贵不贵？', 'zh'], ['跟谁？', 'zh'], ['去哪儿吃？', 'zh'],
  ['那你呢？', 'zh'], ['好不好？', 'zh'],
  ['七点', 'zh'], ['星期五', 'zh'], ['我来买', 'zh'], ['在冰箱里', 'zh'], ['下个星期', 'zh'], ['五十块', 'zh'],
  ['我妈打电话了', 'zh'], ['红色那个', 'zh'], ['我今晚不在', 'zh'], ['别吃了', 'zh'], ['我已经买了', 'zh'], ['放桌子上', 'zh'],
]
const ROUND1_ACKS: readonly [string, 'en' | 'zh'][] = [
  ['oh boy', 'en'], ['geez', 'en'], ['whoa', 'en'], ['oh snap', 'en'], ['amazing', 'en'], ['aw man', 'en'], ['ha', 'en'], ['oh totally', 'en'],
  ['uh oh', 'en'], ['wild', 'en'], ['mm, okay', 'en'], ['sure thing', 'en'], ['oh dang', 'en'], ['oh my gosh', 'en'], ['you serious?', 'en'], ['good lord', 'en'],
  ['哇塞', 'zh'], ['真的呀', 'zh'], ['这样子啊', 'zh'], ['太棒了', 'zh'], ['好厉害', 'zh'], ['我的天', 'zh'], ['可以啊', 'zh'], ['好吧好吧', 'zh'],
  ['没毛病', 'zh'], ['对对', 'zh'], ['嗯嗯嗯', 'zh'], ['不会吧？', 'zh'], ['哦，是吗', 'zh'], ['好惨', 'zh'], ['笑死', 'zh'], ['绝绝子', 'zh'],
]
for (const [text, language] of ROUND1_TURNS) cases.push({ text, language, context: 'D', expected: 'turn', set: 'round1-turn' })
for (const [text, language] of ROUND1_ACKS) cases.push({ text, language, context: 'D', expected: 'ack', set: 'round1-ack' })

/** Written after the S6 rules (`lineForm`) were finished, measured once and never tuned against. */
const BLIND_TURNS: readonly [string, 'en' | 'zh'][] = [
  ['who said that?', 'en'], ['for how long?', 'en'], ['the big one?', 'en'], ['is that today?', 'en'], ['you want some?', 'en'], ['can you grab it?', 'en'],
  ["my bad, it's yours", 'en'], ['around nine', 'en'], ['three of them', 'en'], ['upstairs', 'en'], ['just once', 'en'], ['his brother', 'en'],
  ['with Lin', 'en'], ['no, Thursday', 'en'], ['I paid already', 'en'], ["Lin's coming too", 'en'], ['after dinner', 'en'], ['ask her', 'en'],
  ['on the counter', 'en'], ['ten minutes', 'en'], ['which store?', 'en'], ['since when?', 'en'], ['how come?', 'en'], ['both', 'en'],
  ['谁的？', 'zh'], ['多大？', 'zh'], ['哪家？', 'zh'], ['你也去？', 'zh'], ['明早吗？', 'zh'], ['九点左右', 'zh'],
  ['三个', 'zh'], ['楼上', 'zh'], ['就一次', 'zh'], ['他哥哥', 'zh'], ['跟小林', 'zh'], ['不是，星期四', 'zh'],
  ['我付过了', 'zh'], ['小林也来', 'zh'], ['吃完饭以后', 'zh'], ['问她', 'zh'], ['在桌上', 'zh'], ['十分钟', 'zh'],
  ['坏了吗？', 'zh'], ['要钱吗？', 'zh'], ['能退吗？', 'zh'], ['怎么办？', 'zh'], ['谁买的？', 'zh'], ['用这个', 'zh'],
]
const BLIND_ACKS: readonly [string, 'en' | 'zh'][] = [
  ['aha', 'en'], ['ooh, nice', 'en'], ['oh gosh', 'en'], ['no!', 'en'], ['good', 'en'], ['perfect', 'en'], ['lovely', 'en'], ['awesome', 'en'],
  ['classic', 'en'], ['oh, yikes', 'en'], ['yeah yeah', 'en'], ['for real', 'en'], ['right?', 'en'], ['oh nice one', 'en'], ['mm hmm', 'en'], ['great', 'en'],
  ['ew', 'en'], ['oh my', 'en'], ['dang', 'en'], ['word', 'en'],
  ['哇哦', 'zh'], ['妈呀', 'zh'], ['啧啧', 'zh'], ['好好', 'zh'], ['厉害了', 'zh'], ['完了', 'zh'], ['可以的', 'zh'], ['牛啊', 'zh'],
  ['我晕', 'zh'], ['哎哟', 'zh'], ['唉', 'zh'], ['哦豁', 'zh'], ['确实确实', 'zh'], ['太好了吧', 'zh'], ['没想到', 'zh'], ['那可不', 'zh'],
  ['也是', 'zh'], ['对哦', 'zh'], ['好家伙啊', 'zh'], ['真的是', 'zh'],
]
for (const [text, language] of BLIND_TURNS) cases.push({ text, language, context: 'D', expected: 'turn', set: 'blind-turn' })
for (const [text, language] of BLIND_ACKS) cases.push({ text, language, context: 'D', expected: 'ack', set: 'blind-ack' })

/**
 * Round 2 (R2-PREP, 2026-12-07): echo questions against short real questions, written with the echo rule in view.
 * An echo question only echoes or weighs what was just said: mid-statement (the speaker goes on) it is a reaction,
 * and said into a pause where the speaker stops it is a turn. Real short questions, with or without a question mark,
 * are turns mid-statement. The unsure ones are questions whose form alone cannot say which they are ("can I?",
 * "are you okay?"); they are reported, not counted as right or wrong.
 */
const ROUND2_ECHO: readonly [string, 'en' | 'zh'][] = [
  ['really?', 'en'], ['seriously?', 'en'], ['is it?', 'en'], ['did he?', 'en'], ['you did?', 'en'], ['oh really?', 'en'], ['no way?', 'en'], ['is it really?', 'en'],
  ['honestly?', 'en'], ['oh yeah?', 'en'], ["can't be?", 'en'], ['no kidding?', 'en'], ['did she really?', 'en'], ['wait, seriously?', 'en'], ['are you sure?', 'en'], ['right?', 'en'],
  ['是吗？', 'zh'], ['真的吗？', 'zh'], ['真的假的？', 'zh'], ['不会吧？', 'zh'], ['对吗？', 'zh'], ['是不是？', 'zh'], ['哦，是吗？', 'zh'], ['真的？', 'zh'],
  ['不是吧？', 'zh'], ['啊？', 'zh'], ['对不对？', 'zh'], ['不可能吧？', 'zh'], ['是真的吗？', 'zh'], ['真的啊？', 'zh'], ['会吗？', 'zh'], ['是吧？', 'zh'],
]
const ROUND2_TURNS: readonly [string, 'en' | 'zh'][] = [
  ['how much', 'en'], ['what time', 'en'], ['where', 'en'], ['you hungry?', 'en'], ['is it far?', 'en'], ['tea or coffee?', 'en'], ['today or tomorrow?', 'en'], ['is he home?', 'en'],
  ['are you coming?', 'en'], ['the red one?', 'en'], ['is it broken?', 'en'], ['do we have rice?', 'en'], ['Costco?', 'en'], ['want some?', 'en'], ['broken?', 'en'], ['which', 'en'],
  ['多少钱', 'zh'], ['几点', 'zh'], ['谁啊', 'zh'], ['怎么了', 'zh'], ['你吃了吗？', 'zh'], ['好吗？', 'zh'], ['行不行？', 'zh'], ['要不要？', 'zh'],
  ['还是明天？', 'zh'], ['冰箱里？', 'zh'], ['明早？', 'zh'], ['他呢？', 'zh'], ['坏了吗？', 'zh'], ['是你的吗？', 'zh'], ['去不去？', 'zh'], ['有米吗？', 'zh'],
]
const ROUND2_UNSURE: readonly [string, 'en' | 'zh'][] = [
  ['can I?', 'en'], ['are you okay?', 'en'], ['you serious?', 'en'], ['for real?', 'en'], ['okay?', 'en'],
  ['能吗？', 'zh'], ['你确定吗？', 'zh'], ['好吧？', 'zh'], ['可以吗？', 'zh'], ['有吗？', 'zh'],
]
for (const [text, language] of ROUND2_ECHO) {
  cases.push({ text, language, context: 'D', expected: 'ack', set: 'round2-echo' })
  cases.push({ text, language, context: 'stops', expected: 'turn', set: 'round2-echo' })
}
for (const [text, language] of ROUND2_TURNS) cases.push({ text, language, context: 'D', expected: 'turn', set: 'round2-turn' })
for (const [text, language] of ROUND2_UNSURE) {
  cases.push({ text, language, context: 'D', expected: 'ack', set: 'round2-unsure' })
  cases.push({ text, language, context: 'stops', expected: 'turn', set: 'round2-unsure' })
}

/**
 * Round 3 (R2-CORE, 2026-12-07): written after the round-2 content classes of `lineForm` (someone as an object, a
 * phrase led by a preposition, place and quantity words, someone named or related, an experience done, someone else
 * too), before they were run on it. Short real turns and reactions, said mid-statement. Measured once, not tuned against.
 */
const ROUND3_TURNS: readonly [string, 'en' | 'zh'][] = [
  ['by the door', 'en'], ['Mike did', 'en'], ['tell Sam', 'en'], ['not yet', 'en'], ['my turn', 'en'], ['the landlord', 'en'],
  ['take the bus', 'en'], ['next door', 'en'], ['a few', 'en'], ['twenty', 'en'], ['in an hour', 'en'], ['her phone died', 'en'],
  ['only two', 'en'], ["we're out of soap", 'en'], ['try the other key', 'en'], ['Sarah has it', 'en'], ['downstairs', 'en'], ['without sugar', 'en'],
  ['call the plumber', 'en'], ['nobody told me', 'en'], ['same time?', 'en'], ['the cheap one', 'en'], ['on Sunday', 'en'], ['he left early', 'en'],
  ['我没钱了', 'zh'], ['房东来过', 'zh'], ['他不在家', 'zh'], ['下周吧', 'zh'], ['放门口', 'zh'], ['用我的卡', 'zh'],
  ['打给他', 'zh'], ['小王知道', 'zh'], ['我男朋友', 'zh'], ['两个人', 'zh'], ['坐地铁', 'zh'], ['走路去', 'zh'],
  ['外卖到了', 'zh'], ['我买了牛奶', 'zh'], ['水不热', 'zh'], ['你室友呢', 'zh'], ['在楼下', 'zh'], ['叫他来', 'zh'],
  ['明天再说', 'zh'], ['没电了', 'zh'], ['我妈也说过', 'zh'], ['他们搬走了', 'zh'], ['别告诉她', 'zh'], ['要排队', 'zh'],
]
const ROUND3_ACKS: readonly [string, 'en' | 'zh'][] = [
  ['oh wow', 'en'], ['no way!', 'en'], ['yikes', 'en'], ['huh, okay', 'en'], ['ugh, seriously', 'en'], ["that's awful", 'en'], ['so cool', 'en'], ['nice!', 'en'],
  ['sweet', 'en'], ['oh no way', 'en'], ['hah', 'en'], ['mm yeah', 'en'], ['oh god', 'en'], ['right, right', 'en'], ['how nice', 'en'], ['brutal', 'en'],
  ['oof', 'en'], ['too funny', 'en'], ['neat', 'en'], ['oh shoot', 'en'],
  ['哇', 'zh'], ['天呐', 'zh'], ['真的', 'zh'], ['好棒', 'zh'], ['不错啊', 'zh'], ['可怜', 'zh'], ['惨了', 'zh'], ['哈哈哈哈', 'zh'],
  ['我靠', 'zh'], ['离谱', 'zh'], ['太扯了', 'zh'], ['好吧', 'zh'], ['是哦', 'zh'], ['这么厉害', 'zh'], ['哎呀呀', 'zh'], ['对的对的', 'zh'],
  ['有意思啊', 'zh'], ['真行', 'zh'], ['服气', 'zh'], ['吓人', 'zh'],
]
for (const [text, language] of ROUND3_TURNS) cases.push({ text, language, context: 'D', expected: 'turn', set: 'round3-turn' })
for (const [text, language] of ROUND3_ACKS) cases.push({ text, language, context: 'D', expected: 'ack', set: 'round3-ack' })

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
