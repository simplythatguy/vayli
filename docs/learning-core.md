# Learning core

`src/core/` is Ting's learning logic: Chinese word splitting, pronunciation in context (pinyin and an English-style respelling), word knowledge, the conversation log, FSRS review, the phrase bank and reply suggestions. It is pure TypeScript with no UI and no Node APIs, and it runs in NitroUI's Hermes runtime. Import everything from `src/core/index.ts`.

## Set up once

```ts
import { MMKV } from 'nitro-mmkv'
import { createLearningCore, createMmkvStorage, loadDictionary } from './core'

export const learning = createLearningCore({
  dictionary: loadDictionary(),
  storage: createMmkvStorage(new MMKV({ id: 'ting-learning' })),
  gemini: { apiKey: () => settings.geminiKey }, // read on every call; omit for offline only
})

// First launch only (idempotent): HSK 1–2 words start as known so day one is not all new.
learning.seedFromHsk()
```

- `loadDictionary()` returns the bundled CC-CEDICT dictionary. It costs only the module load (see [Measured numbers](#measured-numbers)).
- Writes are batched and reach MMKV on the next timer tick, never inside a caption update. Call `learning.flush()` when the app goes to the background.
- `nitro-mmkv` is a native module: run `bun run nitro-ui prepare` and rebuild the native app once after installing.

## Show the live caption line

A screen gets "the current line split into words with their state, pinyin, respelling and gloss" from a `LiveLine`. Feed it every partial caption and the final text. It re-splits only the changed tail, and keeps the same `WordView` object for every word that did not change, so memoised word components skip re-rendering.

```tsx
import { memo, useEffect, useMemo, useSyncExternalStore } from 'react'
import { readingAidLines, type ReadingAid, type WordView } from './core'

function CaptionLine({ captions, aid }: { captions: CaptionSource; aid: ReadingAid }) {
  const line = useMemo(() => learning.createLiveLine(), [])
  useEffect(() => () => line.dispose(), [line])

  // Partial and final text from the live module.
  useEffect(() => captions.onText((text) => line.update(text)), [captions, line])
  useEffect(
    () =>
      captions.onFinal((utterance) =>
        learning.finalizeUtterance({ ...utterance, language: 'zh', line }), // logs it and counts its words once
      ),
    [captions, line],
  )

  const { words } = useSyncExternalStore(line.subscribe, line.getSnapshot)
  return words.map((word) => <Word key={word.start} word={word} aid={aid} />)
}

const Word = memo(function Word({ word, aid }: { word: WordView; aid: ReadingAid }) {
  // word.text      "谢谢"
  // word.state     'new' | 'heard' | 'practising' | 'known', or null (particle, number, Latin, punctuation)
  // word.respelling "shyèh-shyeh"   word.pinyin "xièxie"   word.gloss "to thank"
  // word.readings  [{ pinyin: 'xiè', respelling: 'shyèh', tone: 4 }, { pinyin: 'xie', respelling: 'shyeh', tone: 5 }]
  const above = readingAidLines(word, aid) // ['shyèh-shyeh'] by default
  ...
})
```

### When a word's state changes

States change when a final utterance is counted, when the owner marks or unmarks a word, saves it to practice, or reviews it. Every live line that shows a changed word publishes a new snapshot by itself: `useSyncExternalStore` re-renders, and only the changed `WordView` objects are new. For anything else (a word detail sheet, a counter):

```ts
const stop = learning.onWordStateChange((changes) => {
  for (const { word, from, to } of changes) {
    // e.g. { word: '饺子', from: 'new', to: 'heard' }
  }
})
```

Long-press handlers call `learning.markKnown(word)` / `learning.unmarkKnown(word)`; "save" calls `learning.practise(word)` / `learning.stopPractising(word)`.

## Types the UI uses

```ts
type WordState = 'new' | 'heard' | 'practising' | 'known'
type ReadingAid = 'respelling' | 'pinyin' | 'both' | 'none' // DEFAULT_READING_AID = 'respelling'

interface LineSnapshot { text: string; words: readonly WordView[]; version: number }

interface WordView {
  text: string
  start: number; end: number          // UTF-16 offsets into the line; tokens cover the line with no gaps
  kind: 'word' | 'unknown' | 'number' | 'latin' | 'punct' | 'space' | 'other'
  state: WordState | null             // null: never coloured (particles, numbers, Latin, punctuation)
  learnable: boolean                  // true when state !== null
  particle: boolean                   // 的 了 吗 呢 吧 啊 …, and particle uses of 得 着 过 地
  respelling: string                  // spoken, tone-changed, hyphenated: "née-hǒw"; "" for punctuation/Latin/digits
  pinyin: string                      // spoken, tone-changed, no spaces: "níhǎo"
  syllables: readonly string[]        // spoken pinyin per character: ["ní", "hǎo"]
  readings: readonly { pinyin: string; respelling: string; tone: 0|1|2|3|4|5 }[] // per syllable, spoken tone
  citation: string                    // dictionary pinyin of the reading used: "nǐ hǎo"
  numbered: string                    // "ni3 hao3"
  gloss: string                       // short English for the reading used: "hello"
  entryId: number                     // dictionary id, -1 when not a dictionary word
}
```

`learning.view(text)` returns the same `WordView[]` for a sentence that is not live (log rows, review cards, replies). `learning.split(text)` returns the tokens without states.

## Full API (`LearningCore`)

| Call | Returns | Notes |
| --- | --- | --- |
| `createLiveLine()` | `LiveLine` | `update(text)`, `getSnapshot()`, `subscribe(fn)`, `dispose()`. |
| `finalizeUtterance({ id, time, speaker, language, text, translation?, audioPath?, line? })` | `Utterance \| undefined` | Logs the utterance and counts its learnable words once. Returns `undefined` if the id was already logged (no double counting, also across restarts). Only this call changes counts: partial text never counts. |
| `view(text)` / `split(text)` | `WordView[]` / `AnnotatedToken[]` | One-shot analysis. |
| `getState(word)` | `WordState` | A Map lookup after the first call for a word. |
| `describeWord(word)` | `WordDetails` | Every reading (pinyin, respelling, senses), gloss, HSK level, times heard. |
| `markKnown(word)` / `unmarkKnown(word)` | | Unmarking returns the word to the state its history gives. |
| `practise(word)` / `stopPractising(word)` | | Adds/removes the word's two review cards. |
| `seedFromHsk({ levels = [1, 2], as = 'known' })` | number seeded | Skips particles and words with history; safe to call again. |
| `onWordStateChange(fn)` | unsubscribe | `fn(changes: { word, from, to }[])`. |
| `log.get(id)`, `log.byDay('2026-12-07' \| timestamp)`, `log.bySpeaker(id)`, `log.byWord('饺子')`, `log.days()` | `Utterance[]` | Oldest first. `log.days()` newest first. |
| `log.update(id, { translation?, audioPath? })` | `Utterance \| undefined` | For a translation or clip that arrives after the text. |
| `dueCards({ limit?, newLimit = 20 })` | `ReviewCard[]` | Due reviews (most overdue first), then new cards. |
| `review(cardId, rating)` | `ReviewCard` | Rating 1 again, 2 hard, 3 good, 4 easy. |
| `summary()` | `LearningSummary` | Due now / today, new cards, reviewed today, again today, retention today, total cards, word counts per state, new words heard today, utterances today. |
| `topPhrases(limit = 20)` | `PhraseEntry[]` | Ranked; saved phrases left out. |
| `savePhrase(text)` / `unsavePhrase(text)` | | Adds/removes the phrase's two review cards. |
| `phraseMeaning(text)` | `PhraseMeaning` | `{ literal, meaning, usage, replies, source }`. |
| `enrichPhrases(texts)` | `Promise<PhraseMeaning[]>` | Gemini batch after a conversation; never rejects. |
| `suggestRepliesOffline(lines)` | `Reply[]` (1–3) | Synchronous. |
| `suggestReplies(lines)` | `Promise<Reply[]>` (1–3) | Adds Gemini suggestions when a key is set; never rejects. |
| `flush()` | | Writes pending changes now. |

`Utterance = { id, time, speaker, language: 'zh' | 'en', text, translation, words: { word, start, end }[], audioPath? }`. `speaker` is the stable id from the live module ("S1"); display names live with the live module.

`ReviewCard = { id, kind: 'word' | 'phrase', direction: 'listen' | 'speak', text, due, stage: 'new' | 'learning' | 'review' | 'relearning', stability, difficulty, reps, lapses, lastReview, createdAt }`. `listen`: hear the Chinese, recall the meaning. `speak`: see the English, say the Chinese. Show the prompt with `learning.view(card.text)` and `learning.phraseMeaning(card.text)` / `learning.describeWord(card.text)`.

`Reply = { zh, pinyin, respelling, en, source: 'bank' | 'builtin' | 'gemini' }`. `ConversationLine = { text, language, speaker? }`; mark the owner's own lines with `speaker: OWNER_SPEAKER` (`'owner'`).

## Rules

### Word knowledge

| State | When |
| --- | --- |
| `new` | Heard in fewer than 3 separate final utterances (`HEARD_AFTER_UTTERANCES`), never saved. Unseen words are `new`. |
| `heard` | Heard in 3 or more separate final utterances, or seeded as heard. |
| `practising` | Saved to the review deck. |
| `known` | Marked known (long-press or HSK seed), or practising with a listening-card stability of 21 days or more (`KNOWN_STABILITY_DAYS`): FSRS expects 90% recall after three weeks. A lapse that drops stability below 21 days returns it to `practising`. |

A word counts once per utterance however often it repeats. Particles, punctuation, numbers, Latin words and English utterances are never counted or coloured.

### Word splitting

Chinese has no spaces. The splitter picks the most probable split (forward Viterbi over every dictionary word starting at each character, scored by −ln p from conversational word counts), not the longest match: 研究生命 → 研究 生命, not 研究生 命. Digits ("3.5", "10:30", "50%"), Latin words ("WiFi"), punctuation and whitespace are their own tokens. Runs of Chinese numerals with a unit join into one number (三百五十). Characters missing from the dictionary become single `unknown` tokens; surrogate pairs stay whole.

**Live revisions.** Tokens that end at least 4 characters (`STABLE_LOOKBACK`) before the first changed character are kept as they are; only the rest is re-split. Earlier words therefore never jump while a caption revises its last words.

**What counts as one word** (the guideline the test set follows): a CC-CEDICT headword a learner would look up as a unit (我们, 吃饭, 不客气, 一下, 下个月); aspect and sentence particles stand alone (了 着 过 的 地 得 吗 呢 吧 啊); 不/没 + verb split unless CC-CEDICT lists the pair (不要, 没有, 不舒服); number + classifier split except lexicalised 一 + classifier (一个, 一下, 一次). A short list of dictionary entries whose idiomatic sense is rare in speech is split by default (我去 "WTF" → 我 去; 坏了 "shoot!" → 坏 了; also 家的, 完了, 个人, 好多, 到家, 水下, 放进, 没了, 到了, 想睡, 得很).

### Pronunciation in context

- Multi-reading characters take the reading of the word they are in (银行 háng, 睡觉 jiào, 长大 zhǎng, 还是 hái). On their own they are resolved from neighbours: 得 děi after a pronoun or 就/还/也/都 and before a verb, else de; 长 zhǎng before 得/大/高 or in "…长了", else cháng; 还 huán before 给/钱 or a pronoun, else hái; 觉 jiào after 睡/一/个; 只 zhī after a number or 这/那; 干 gān after 很/太… or in "noun 干了", else gàn; 地 dì before 了/上/下/里 or after 扫/拖/在…, else de; 过 guo (particle) after a verb, else guò; 着 zháo in 睡着了-type phrases, else zhe; 了 le; 都 dōu.
- Tone changes, applied to both pinyin and respelling: 不 → bú before a fourth tone, bu in A-不-A questions (好不好); 一 → yí before a fourth tone (and before 个), yì before other tones, yī when counting, in ordinals and at the end, yi in 看一看; third tone → second before another third tone inside a word, and across words after a one-syllable word (你好 ní hǎo, 我很好 wǒ hén hǎo, 只有我 zhí yǒu wǒ). Punctuation separates clauses.
- `citation` keeps the dictionary tones for anyone who wants them.

### Reading aids: the respelling scheme

Pinyin letters mislead an English reader (x, q, zh, c, "e" for "uh", ui, iu, ian). The default reading aid is an English-style respelling an English speaker can sound out without learning anything: 谢谢 → **shyèh-shyeh**, 你好 → **née-hǒw**, 饺子 → **jyǒw-dz**, 去 → **chyèw**, 吃 → **chr̄**, 中国 → **Jōong-gwáw**, 人 → **rún**, 水 → **shwǎy**, 六 → **lyòh**, 钱 → **chyén**.

- One respelling per syllable = respelled initial + respelled final. Syllables of one word are joined with hyphens; an erhua 儿 "r" attaches to the syllable before it (一点儿 → èe-dyěnr). Words are separated by spaces.
- **Tones.** The tone mark (ˉ ˊ ˇ ˋ, as in pinyin) sits on the main vowel of the respelling, marked `*` in the table below. Neutral tone has no mark. The buzzing vowel after zh ch sh r z c s has no English letter, so those syllables are written as the sound itself (zhi **jr**, chi **chr**, shi **shr**, ri **rr**, zi **dz**, ci **ts**, si **ss**) and the tone mark goes on the **last letter** (chr̄ chŕ chř chr̀). Every syllable also carries its spoken tone as a number (`readings[i].tone`, 1–4, 5 neutral) so the UI can draw a tone contour instead.
- Spoken tone changes (不, 一, third-tone pairs) are applied to the respelling exactly as to pinyin.
- Proper nouns keep their capital (Jōong-gwáw).
- The 418 syllables below have 418 different respellings (no collisions). Known soft spots an English reader may misread: "ow" (ao) can be read as in "low" (always read it as in "how"); "-ye" (ai after a consonant: bye, dye, kye) is close to "-yeh" (ie: byeh, dyeh).

`ReadingAid` setting: `'respelling'` (default) shows `word.respelling`; `'pinyin'` shows `word.pinyin`; `'both'` shows the respelling with pinyin under it; `'none'` shows nothing. `readingAidLines(word, aid)` returns the lines to draw, top first.

#### Rule table

| Pinyin initial | Respelled | | Pinyin initial | Respelled |
| --- | --- | --- | --- | --- |
| b | b | | p | p |
| m | m | | f | f |
| d | d | | t | t |
| n | n | | l | l |
| g | g | | k | k |
| h | h | | j | j |
| q | ch | | x | sh |
| zh | j | | ch | ch |
| sh | sh | | r | r |
| z | dz | | c | ts |
| s | s | |  |  |

| Pinyin final | Respelled (`*` = tone mark goes on the letter before it) | After a consonant |
| --- | --- | --- |
| a | a*h | same |
| o | a*w | same |
| e | u*h | same |
| ê | e*h | same |
| ai | e*ye | y*e |
| ei | a*y | same |
| ao | o*w | same |
| ou | o*h | same |
| an | a*hn | same |
| en | u*n | same |
| ang | a*hng | same |
| eng | u*ng | same |
| ong | o*ong | same |
| er | a*r | same |
| i | e*e | same |
| ia | ya*h | same |
| io | ya*w | same |
| ie | ye*h | same |
| iao | yo*w | same |
| iou | yo*h | same |
| ian | ye*n | same |
| in | e*en | same |
| iang | ya*hng | same |
| ing | e*eng | same |
| iong | yo*ong | same |
| u | wo*o | o*o |
| ua | wa*h | same |
| uo | wa*w | same |
| uai | wy*e | same |
| uei | wa*y | same |
| uan | wa*hn | same |
| uen | wu*n | same |
| uang | wa*hng | same |
| ueng | wu*ng | same |
| ü | ye*w | same |
| üe | ywe*h | same |
| üan | ywe*n | same |
| ün | ye*wn | same |

Every syllable (toneless):

```
a ah · o aw · e uh · ê eh · ai eye · ei ay · ao ow · ou oh
an ahn · en un · ang ahng · eng ung · er ar · yi ee · ya yah · yo yaw
ye yeh · yao yow · you yoh · yan yen · yin een · yang yahng · ying eeng · yong yoong
wu woo · wa wah · wo waw · wai wye · wei way · wan wahn · wen wun · wang wahng
weng wung · yu yew · yue yweh · yuan ywen · yun yewn · ba bah · bo baw · bai bye
bei bay · bao bow · ban bahn · ben bun · bang bahng · beng bung · bi bee · bie byeh
biao byow · bian byen · bin been · bing beeng · bu boo · pa pah · po paw · pai pye
pei pay · pao pow · pou poh · pan pahn · pen pun · pang pahng · peng pung · pi pee
pie pyeh · piao pyow · pian pyen · pin peen · ping peeng · pu poo · ma mah · mo maw
me muh · mai mye · mei may · mao mow · mou moh · man mahn · men mun · mang mahng
meng mung · mi mee · mie myeh · miao myow · miu myoh · mian myen · min meen · ming meeng
mu moo · fa fah · fo faw · fei fay · fou foh · fan fahn · fen fun · fang fahng
feng fung · fu foo · da dah · de duh · dai dye · dei day · dao dow · dou doh
dan dahn · den dun · dang dahng · deng dung · dong doong · di dee · dia dyah · die dyeh
diao dyow · diu dyoh · dian dyen · ding deeng · du doo · duo dwaw · dui dway · duan dwahn
dun dwun · ta tah · te tuh · tai tye · tei tay · tao tow · tou toh · tan tahn
tang tahng · teng tung · tong toong · ti tee · tie tyeh · tiao tyow · tian tyen · ting teeng
tu too · tuo twaw · tui tway · tuan twahn · tun twun · na nah · ne nuh · nai nye
nei nay · nao now · nou noh · nan nahn · nen nun · nang nahng · neng nung · nong noong
ni nee · nie nyeh · niao nyow · niu nyoh · nian nyen · nin neen · niang nyahng · ning neeng
nu noo · nuo nwaw · nuan nwahn · nü nyew · nüe nyweh · la lah · lo law · le luh
lai lye · lei lay · lao low · lou loh · lan lahn · lang lahng · leng lung · long loong
li lee · lia lyah · lie lyeh · liao lyow · liu lyoh · lian lyen · lin leen · liang lyahng
ling leeng · lu loo · luo lwaw · luan lwahn · lun lwun · lü lyew · lüe lyweh · ga gah
ge guh · gai gye · gei gay · gao gow · gou goh · gan gahn · gen gun · gang gahng
geng gung · gong goong · gu goo · gua gwah · guo gwaw · guai gwye · gui gway · guan gwahn
gun gwun · guang gwahng · ka kah · ke kuh · kai kye · kei kay · kao kow · kou koh
kan kahn · ken kun · kang kahng · keng kung · kong koong · ku koo · kua kwah · kuo kwaw
kuai kwye · kui kway · kuan kwahn · kun kwun · kuang kwahng · ha hah · he huh · hai hye
hei hay · hao how · hou hoh · han hahn · hen hun · hang hahng · heng hung · hong hoong
hu hoo · hua hwah · huo hwaw · huai hwye · hui hway · huan hwahn · hun hwun · huang hwahng
ji jee · jia jyah · jie jyeh · jiao jyow · jiu jyoh · jian jyen · jin jeen · jiang jyahng
jing jeeng · jiong jyoong · ju jyew · jue jyweh · juan jywen · jun jyewn · qi chee · qia chyah
qie chyeh · qiao chyow · qiu chyoh · qian chyen · qin cheen · qiang chyahng · qing cheeng · qiong chyoong
qu chyew · que chyweh · quan chywen · qun chyewn · xi shee · xia shyah · xie shyeh · xiao shyow
xiu shyoh · xian shyen · xin sheen · xiang shyahng · xing sheeng · xiong shyoong · xu shyew · xue shyweh
xuan shywen · xun shyewn · zha jah · zhe juh · zhi jr · zhai jye · zhei jay · zhao jow
zhou joh · zhan jahn · zhen jun · zhang jahng · zheng jung · zhong joong · zhu joo · zhua jwah
zhuo jwaw · zhuai jwye · zhui jway · zhuan jwahn · zhun jwun · zhuang jwahng · cha chah · che chuh
chi chr · chai chye · chao chow · chou choh · chan chahn · chen chun · chang chahng · cheng chung
chong choong · chu choo · chua chwah · chuo chwaw · chuai chwye · chui chway · chuan chwahn · chun chwun
chuang chwahng · sha shah · she shuh · shi shr · shai shye · shei shay · shao show · shou shoh
shan shahn · shen shun · shang shahng · sheng shung · shu shoo · shua shwah · shuo shwaw · shuai shwye
shui shway · shuan shwahn · shun shwun · shuang shwahng · re ruh · ri rr · rao row · rou roh
ran rahn · ren run · rang rahng · reng rung · rong roong · ru roo · rua rwah · ruo rwaw
rui rway · ruan rwahn · run rwun · za dzah · ze dzuh · zi dz · zai dzye · zei dzay
zao dzow · zou dzoh · zan dzahn · zen dzun · zang dzahng · zeng dzung · zong dzoong · zu dzoo
zuo dzwaw · zui dzway · zuan dzwahn · zun dzwun · ca tsah · ce tsuh · ci ts · cai tsye
cao tsow · cou tsoh · can tsahn · cen tsun · cang tsahng · ceng tsung · cong tsoong · cu tsoo
cuo tswaw · cui tsway · cuan tswahn · cun tswun · sa sah · se suh · si ss · sai sye
sao sow · sou soh · san sahn · sen sun · sang sahng · seng sung · song soong · su soo
suo swaw · sui sway · suan swahn · sun swun · r r · m m · n n · ng ng
hm hm · hng hng
```

The buzzing vowel (`-i` after zh ch sh r z c s): zh+i **jr**, ch+i **chr**, sh+i **shr**, r+i **rr**, z+i **dz**, c+i **ts**, s+i **ss**; tone mark on the last letter. Interjections: m, n, ng, hm, hng are written as is, tone mark on the last letter.

Spelling rules that the table follows: y- and w- spellings are undone first (you = iou, wei = uei, wen = uen, yu = ü); after j, q, x the u is ü (ju, que, xuan, qun); iu, ui, un are their full finals iou, uei, uen.

### Phrase bank and replies

- Phrases come from final Chinese utterances: each clause between punctuation with 2–12 Chinese characters and at least one learnable word, plus long set expressions (3+ characters, e.g. 不好意思). Each utterance counts a phrase once.
- Rank: `score = log2(1 + times heard) × weight(unfamiliar words)`, where unfamiliar means `new` or `heard`, and weight is 0.35, 1, 0.75, 0.45, 0.25, 0.1 for 0, 1, 2, 3, 4, 5+ unfamiliar words.
- Meanings keep the literal and the real meaning apart: 你好 → literal "you good", meaning "hello". Offline, the literal meaning is word by word (character by character for a one-word phrase) from CC-CEDICT, and the meaning is the dictionary sense when the phrase is one dictionary word, otherwise the literal meaning. `enrichPhrases` asks Gemini (`DEFAULT_GEMINI_TEXT_MODEL = 'gemini-flash-latest'`, `generateContent` over `fetch`, JSON schema response, 8 s timeout) for literal, meaning, a usage note and 1–3 typical replies, and stores them. With no key, no network, an HTTP error, bad JSON or a timeout, it returns dictionary meanings instead.
- Replies: replies stored for phrases found in the last Chinese line from someone else (longest phrase first), then built-in household exchanges (谢谢 → 不客气, 你吃了吗 → 吃了 / 还没, …), then 好的 / 我听不懂 / 请再说一遍 when nothing matches. `suggestReplies` asks Gemini for the remaining slots when a key is set. Pinyin and respelling of every reply are computed offline.

## Storage layout

One `KeyValueStorage` (`getString`, `set`, `remove`, `keys(prefix)`), implemented by `createMmkvStorage(mmkv)` and `createMemoryStorage()`, wrapped by `WriteBehindStorage`. Keys: `k/w/<word>` word record; `l/u/<id>` utterance; `l/d/<day>`, `l/s/<speaker>`, `l/w/<word>` newline-separated utterance ids; `s/c/<cardId>` review card; `s/d/<day>` review counts; `p/c/<phrase>` phrase counts; `p/m/<phrase>` Gemini meaning; `p/s/<phrase>` saved flag.

## Dictionary asset

`src/assets/dict/zh-dictionary.data.ts` (generated; licence in `src/assets/dict/NOTICE.md`) holds 116,179 simplified headwords in a few strings: words grouped by length and sorted (fixed-stride binary search, no index to build at load), one ASCII cost and one metadata character per word, base-64 offsets, and an ASCII payload of numbered pinyin and English senses. Tone-mark pinyin and respellings are derived from the numbered pinyin when a word is shown. Rebuild with:

```sh
bash tools/dict/fetch.sh /tmp/ting-dict-sources
bun tools/dict/build.ts /tmp/ting-dict-sources
```

Word costs come from OpenSubtitles 2018 counts (conversation), then jieba counts + 2 (written text), and a dictionary phrase always costs 1.5 less than its own best split so set phrases (不客气) stay whole.

## Measured numbers

Apple M5 Pro, macOS 27.0, Bun 1.4.3 and Hermes built from the exact revision NitroUI 0.4.0 ships (`static_h` 26fbb82fad), bytecode from NitroUI's `hermesc -O`. Not measured on an iPhone yet.

| What | Result |
| --- | --- |
| Asset on disk | 7.24 MB source (3.17 MB gzipped), 7.07 MB as Hermes bytecode for the whole check bundle |
| Load (Hermes bytecode) | Dictionary usable 8–10 ms after script start (18–27 ms with the Mac under load average 33); first split builds the per-length lookup index in 2–6 ms |
| Memory (Hermes) | JS heap 1.8 MB allocated after load and first split, 3.3 MB after the full check; process peak RSS 29.9 MB vs 9.3 MB for an empty script |
| Memory (Bun) | JS heap +4.9 MB; RSS +26–30 MB (includes Bun transpiling the 7 MB source) |
| Split + annotate a 30-character sentence | Hermes 66–69 µs (214–322 µs under load average 33); Bun median 5.4 µs (13.6 µs under load) |
| Per caption update (incremental split, state, pinyin, respelling, gloss for every word of a ≤30-character line) | Hermes 19 µs mean (78–132 µs under load average 33); Bun median 3.8 µs, p99 13 µs (13.1 µs, p99 93 µs under load) |
| Splitter accuracy, 215 household sentences | Dev half (used for tuning) 105/105 exact; held-out half 109/110 sentences exact (99.1%), word F1 99.8% (95.5% exact before tuning) |

Run `bun test` for the accuracy and Bun timings, and `HERMES=<hermes binary> bash tools/dict/hermes-check.sh <dir>` for the Hermes numbers.
