/**
 * Runs the learning core inside Hermes (the engine NitroUI ships) and prints
 * load time, heap use and hot-path timings. Run with tools/dict/hermes-check.sh.
 */
import './hermes-start'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../src/core/index'

declare const print: (...values: unknown[]) => void
declare const HermesInternal: { getInstrumentedStats?: () => Record<string, number> } | undefined

const out: string[] = []
const log = (line: string) => out.push(line)
const start = (globalThis as { __start?: number }).__start ?? Date.now()
const heap = () => {
  const stats = typeof HermesInternal === 'object' ? HermesInternal?.getInstrumentedStats?.() : undefined
  return stats === undefined ? 'n/a' : `${((stats.js_allocatedBytes ?? 0) / 1048576).toFixed(1)} MB allocated, heap ${((stats.js_heapSize ?? 0) / 1048576).toFixed(1)} MB`
}

const dictionary = loadDictionary()
const firstLookup = dictionary.lookup('你好')
log(`dictionary ready ${Date.now() - start} ms after script start; ${dictionary.size} entries; 你好 = ${firstLookup?.readings[0]?.marked} ${firstLookup?.gloss}`)
log(`heap after load: ${heap()}`)

const core = createLearningCore({ dictionary, storage: createMemoryStorage(), writeScheduler: { schedule: () => {} }, srs: { enableFuzz: false } })
const sentence = '我们今天晚上七点半一起去超市买菜，然后回家一起包饺子吃好不好'
let first = Date.now()
const firstSplit = core.split(sentence)
log(`first split (builds the per-length lookup index): ${Date.now() - first} ms; heap ${heap()}`)
log(`split: ${firstSplit.map((token) => token.text).join(' ')}`)
log(`respelling: ${core.view('谢谢，你好！一起吃饭吧').map((word) => word.respelling).filter((text) => text.length > 0).join(' ')}`)

const rounds = 2000
let t = Date.now()
for (let i = 0; i < rounds; i++) core.split(sentence)
log(`split + annotate 30 chars: ${(((Date.now() - t) / rounds) * 1000).toFixed(1)} µs each`)

core.seedFromHsk()
const lines = 200
t = Date.now()
for (let i = 0; i < lines; i++) {
  const line = core.createLiveLine()
  for (let end = 1; end <= sentence.length; end++) line.update(sentence.slice(0, end))
  line.dispose()
}
log(`caption update (incremental split + state + pinyin + respelling): ${(((Date.now() - t) / (lines * sentence.length)) * 1000).toFixed(1)} µs each`)

core.finalizeUtterance({ id: 'h1', time: Date.now(), speaker: 'S1', language: 'zh', text: '你吃饺子吗？' })
core.practise('饺子')
const card = core.dueCards()[0]!
const reviewed = core.review(card.id, 3)
log(`fsrs: reviewed ${card.id}, stability ${reviewed.stability.toFixed(4)} (FSRS-6 w[2] = 2.3065)`)
log(`log byWord 饺子: ${core.log.byWord('饺子').length}; state 饺子: ${core.getState('饺子')}`)
log(`heap at end: ${heap()}`)
print(out.join('\n'))
