// A bilingual exchange between the owner (English) and a roommate (Mandarin). The texts and
// translations are what gemini-4-live-translate returned for these sentences in tools/live-probe.
import type { LiveLanguage } from './types'

export type DemoLine = {
  speaker: 'owner' | 'roommate'
  language: LiveLanguage
  /** Source text as it arrives, about one piece per second of speech. */
  source: string[]
  /** Translation as it arrives. */
  translation: string[]
}

export const DEMO_SCRIPT: readonly DemoLine[] = [
  {
    speaker: 'roommate', language: 'zh-Hans',
    source: ['你好，', '今天', '晚上我们一起', '做饭吧，', '你想吃什么？'],
    translation: ['Hello,', ' tonight let\'s', ' cook together,', ' what', ' do you want to eat?'],
  },
  {
    speaker: 'owner', language: 'en',
    source: ['Sure, I can', ' cook tonight.', ' How about noodles', ' with some vegetables?'],
    translation: ['当然，', '我今晚可以做饭。', '来点蔬菜面', '怎么样？'],
  },
  {
    speaker: 'roommate', language: 'zh-Hans',
    source: ['好啊，', '我下班以后', '去超市买菜，', '大概七点到家。'],
    translation: ['Okay,', ' I\'ll go to the supermarket', ' after work to buy groceries', ' and should be home around seven.'],
  },
  {
    speaker: 'owner', language: 'en',
    source: ['Hey, did you', ' finish the', ' groceries? I bought', ' milk and eggs this', ' morning.'],
    translation: ['嘿，你', '买完', '菜了吗？', '我今天早上买了牛奶', '和鸡蛋。'],
  },
  {
    speaker: 'roommate', language: 'zh-Hans',
    source: ['我跟你说一下', '这个周末的安排。', '星期六早上', '我要打扫厨房和客厅，', '因为地板真的有点脏了。'],
    translation: ['Let me tell you', ' about the plans for this weekend.', ' On Saturday morning,', ' I want to clean the kitchen and living room', ' because the floor is really dirty.'],
  },
]
