/**
 * Paragraph-length turns, checked by hand, as pairs of a Chinese piece and
 * the English that translates it (the English pieces joined with spaces are
 * the whole translation, as a translation engine would give it). Pieces are
 * clauses, so the expected English of any chunk is the English of the pieces
 * that end inside it. An English piece of "" means the translator folded that
 * Chinese into the piece before it.
 */
export interface ChunkCase {
  readonly name: string
  readonly pieces: readonly (readonly [zh: string, en: string])[]
}

export const PUNCTUATED: readonly ChunkCase[] = [
  {
    name: 'dinner offer',
    pieces: [
      ['我做了红烧肉，', 'I made braised pork,'],
      ['做多了，', 'I made too much,'],
      ['你要不要吃一点？', 'do you want some?'],
      ['米饭在电饭锅里，', 'The rice is in the rice cooker,'],
      ['你自己盛吧。', 'help yourself.'],
    ],
  },
  {
    name: 'milk',
    pieces: [
      ['对了，', 'By the way,'],
      ['冰箱里的牛奶好像过期了，', 'the milk in the fridge seems to have expired,'],
      ['你别喝了。', "don't drink it."],
      ['我明天去超市买新的。', "I'll go to the supermarket tomorrow to buy new milk."],
      ['你还要别的东西吗？', 'Do you need anything else?'],
    ],
  },
  {
    name: 'weekend plan',
    pieces: [
      ['我跟你说一下这个周末的安排。', 'Let me tell you about the plans for this weekend.'],
      ['星期六早上我要打扫厨房和客厅，', 'On Saturday morning I want to clean the kitchen and living room'],
      ['因为地板真的有点脏了。', 'because the floor is really a bit dirty.'],
      ['你能不能打扫一下卫生间？', 'Could you clean the bathroom?'],
    ],
  },
  {
    name: 'trash',
    pieces: [
      ['垃圾要分类，', 'Trash has to be sorted,'],
      ['厨余垃圾放绿色的桶，', 'food waste goes in the green bin,'],
      ['其他的放灰色的。', 'everything else in the grey one.'],
      ['每天晚上七点到九点，', 'Every evening from seven to nine,'],
      ['楼下有人检查。', 'someone checks downstairs.'],
    ],
  },
  {
    name: 'washing machine',
    pieces: [
      ['洗衣机最近有点问题，', 'The washing machine has had a problem recently,'],
      ['洗完衣服有味道。', 'the clothes smell after washing.'],
      ['我已经发微信给房东了，', 'I already sent the landlord a WeChat message,'],
      ['他说下个星期派人来修。', 'he said he would send someone to fix it next week.'],
    ],
  },
  {
    name: 'bills',
    pieces: [
      ['房租是四千，', 'The rent is four thousand,'],
      ['我们一人两千。', 'two thousand each.'],
      ['房东说十五号以前交。', 'The landlord said to pay before the fifteenth.'],
      ['电费三百二，', 'Electricity is three hundred twenty,'],
      ['水费八十，', 'water eighty,'],
      ['网费一百，', 'internet one hundred,'],
      ['一共五百。', 'five hundred in total.'],
    ],
  },
  {
    name: 'sister visit',
    pieces: [
      ['还有一件事，', 'One more thing,'],
      ['下个星期我妹妹要来住几天。', 'my younger sister is coming to stay for a few days next week.'],
      ['她睡我房间，', "She'll sleep in my room"],
      ['我睡沙发。', "and I'll sleep on the sofa."],
      ['她有点吵，', "She's a bit noisy,"],
      ['不好意思啊。', 'sorry about that.'],
    ],
  },
  {
    name: 'takeout',
    pieces: [
      ['我们叫外卖吧，', "Let's order takeout,"],
      ['我也不想做饭。', "I don't feel like cooking either."],
      ['我想吃饺子，', 'I want dumplings,'],
      ['或者面条也可以。', 'or noodles would be fine too.'],
      ['外卖大概四十分钟到，', 'The takeout will arrive in about forty minutes,'],
      ['我们先看个电影吧。', "let's watch a movie first."],
    ],
  },
  {
    name: 'air conditioner',
    pieces: [
      ['这个月的电费有点高，', "This month's electricity bill is a bit high,"],
      ['可能是空调开太久了。', 'maybe the air conditioner was on too long.'],
      ['晚上可以开睡眠模式，', 'At night you can use sleep mode,'],
      ['会省一点电。', 'it saves a bit of electricity.'],
    ],
  },
  {
    name: 'merged sentences',
    pieces: [
      ['你回来了。', "You're back,"],
      ['今天累不累？', 'are you tired today?'],
      ['我刚做好饭，', 'I just finished cooking,'],
      ['快来吃吧。', 'come and eat.'],
    ],
  },
  {
    name: 'split sentence',
    pieces: [
      ['我下班以后去超市买菜，', "I'll go to the supermarket to buy groceries after work."],
      ['大概七点到家。', 'I should be home around seven.'],
      ['你想吃什么就告诉我。', 'Tell me if you want anything.'],
    ],
  },
  {
    name: 'keys',
    pieces: [
      ['我出门的时候忘了带钥匙，', 'I forgot to bring my keys when I went out,'],
      ['你几点回来？', 'what time are you coming back?'],
      ['我在楼下的咖啡店等你。', "I'll wait for you at the coffee shop downstairs."],
    ],
  },
]

/** The same kind of speech with no punctuation from the recogniser. */
export const UNPUNCTUATED: readonly ChunkCase[] = [
  {
    name: 'dinner offer, bare',
    pieces: [
      ['我做了红烧肉做多了你要不要吃一点', 'I made braised pork and made too much, do you want some'],
      ['米饭在电饭锅里你自己盛吧', 'The rice is in the rice cooker, help yourself'],
    ],
  },
  {
    name: 'weekend, bare',
    pieces: [
      ['星期六早上我要打扫厨房和客厅', 'On Saturday morning I want to clean the kitchen and living room'],
      ['因为地板真的有点脏了', 'because the floor is really a bit dirty'],
    ],
  },
  {
    name: 'landlord, bare',
    pieces: [
      ['我已经发微信给房东了他说下个星期', 'I already messaged the landlord and he said next week'],
      ['派人来修洗衣机', "he'll send someone to fix the washing machine"],
    ],
  },
  {
    name: 'sister, bare',
    pieces: [
      ['下个星期我妹妹要来住几天她睡我房间', 'Next week my sister is coming to stay a few days, she will sleep in my room'],
      ['我睡沙发', 'and I will sleep on the sofa'],
    ],
  },
]
