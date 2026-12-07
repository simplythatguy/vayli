// Development fixtures: an in-memory learning core holding one evening's conversation at home, so the
// coordinator can force every Learn, Phrases and Search state on the simulator without touching the
// owner's data. Screens read these only when a `fixture` route param is set in a __DEV__ build.

import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../core'
import { OWNER_SPEAKER } from '../../core/replies'
import { appDeps, type ScreenDeps } from './shared/deps'
import { speakerLabel } from './shared/when'
import type { SessionItem, SessionState, SessionSummary } from './session'
import { startReview } from './session'

const DAY = 86_400_000

const NAMES: Readonly<Record<string, string>> = { S1: 'Lin' }

/** [speaker, Chinese, English], said in this order two days ago. */
const CONVERSATION: readonly (readonly [string, string, string])[] = [
  ['S1', '你吃饭了吗？', 'Have you eaten?'],
  ['S2', '吃了，你呢？', 'I have. And you?'],
  ['S1', '我做了红烧肉，做多了。', 'I made braised pork, and made too much.'],
  ['S2', '冰箱里的牛奶快过期了。', 'The milk in the fridge is about to go off.'],
  ['S1', '周末一起打扫厨房吧。', "Let's clean the kitchen together this weekend."],
  [OWNER_SPEAKER, '好的。', 'OK.'],
  ['S2', '晚上谁在家？', "Who's home tonight?"],
  ['S1', '我在家，你慢慢来。', "I'm home, take your time."],
  ['S2', '辛苦了。', 'Thanks for all your work.'],
  ['S1', '你好，吃了吗？', 'Hi, how’s it going?'],
  ['S2', '我做多了，你吃一点。', 'I made too much, have some.'],
  ['S1', '牛奶快过期了。', 'The milk is about to go off.'],
]

const QUEUE_WORDS = ['你好', '吃饭', '晚上', '冰箱', '过期', '红烧肉', '一起', '打扫', '周末', '牛奶', '快', '谁', '在家', '一点', '厨房']
const QUEUE_PHRASES = ['做多了', '快过期了', '慢慢来']

function conversationCore(now: number): LearningCore {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), now: () => now })
  const start = now - 2 * DAY
  CONVERSATION.forEach(([speaker, text, translation], i) => {
    core.finalizeUtterance({ id: `fx${i}`, time: start + i * 40_000, speaker, language: 'zh', text, translation })
  })
  return core
}

function depsFor(core: LearningCore, now: number): ScreenDeps {
  return { ...appDeps, core, now: () => now, speakerName: (id) => speakerLabel(id, NAMES) }
}

/** A day of conversation and nothing saved: Learn has nothing due, Phrases has the bank. */
export function conversationDeps(): ScreenDeps {
  const now = Date.now()
  return depsFor(conversationCore(now), now)
}

/** Nothing due now, with reviews scheduled later (learn-02's "Next review on …"). */
export function scheduledDeps(): ScreenDeps {
  const deps = conversationDeps()
  const { core } = deps
  for (const w of ['冰箱', '过期', '红烧肉', '牛奶', '周末']) core.practise(w)
  for (const card of core.dueCards()) core.review(card.id, 4)
  return deps
}

/** Nothing heard at all: Phrases empty, Learn with nothing to practise. */
export function blankDeps(): ScreenDeps {
  const now = Date.now()
  return depsFor(createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), now: () => now }), now)
}

/** 15 words and 3 phrases due today, as in learn-01. */
export function queueDeps(): ScreenDeps {
  const now = Date.now()
  const core = conversationCore(now)
  for (const w of QUEUE_WORDS) core.practise(w)
  for (const p of QUEUE_PHRASES) core.savePhrase(p)
  return depsFor(core, now)
}

function moveTo(state: SessionState, item: SessionItem, index: number): SessionState {
  const items = state.items.filter((i) => i.card?.id !== item.card?.id || i.text !== item.text)
  items.splice(index, 0, item)
  return { ...state, items, index }
}

/** A session positioned on the card a mockup shows: 红烧肉 listening (4 of 18), 吃了，你呢？ speaking (9 of 18). */
export function sessionFixture(deps: ScreenDeps, kind: 'listen' | 'speak'): SessionState {
  const base = startReview(deps.core, deps.now())
  if (kind === 'listen') {
    const card = base.items.find((i) => i.text === '红烧肉' && i.direction === 'listen') ?? base.items[0]!
    return moveTo(base, card, 3)
  }
  const reply: SessionItem = { card: null, text: '吃了，你呢？', kind: 'phrase', direction: 'speak' }
  return moveTo(base, reply, 8)
}

export function doneFixture(now: number): SessionSummary {
  const tuesday = new Date(now)
  tuesday.setDate(tuesday.getDate() + ((2 - tuesday.getDay() + 7) % 7 || 7))
  tuesday.setHours(9, 0, 0, 0)
  return {
    mode: 'review',
    knownWords: [{ text: '红烧肉' }, { text: '冰箱' }, { text: '过期' }, { text: '在家' }],
    done: 18,
    next: { at: tuesday.getTime(), count: 9 },
  }
}
