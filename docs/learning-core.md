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
  // word.respelling "sheeyeh-sheeyeh"   word.pinyin "xièxie"   word.gloss "to thank"
  // word.readings  [{ pinyin: 'xiè', respelling: 'sheeyeh', tone: 4 }, { pinyin: 'xie', respelling: 'sheeyeh', tone: 5 }]
  const above = readingAidLines(word, aid) // ['sheeyeh-sheeyeh'] by default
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

Long-press handlers call `learning.markKnown(word)` / `learning.unmarkKnown(word)`; "save" calls `learning.practise(word)` / `learning.stopPractising(word)`. `learning.isSaved(text)` says whether a word or phrase is in the review deck, whatever its state.

## Delete conversation lines

History's Delete really erases. It never only hides.

```ts
const { ids, clipPaths } = learning.log.remove(['u-17', 'u-18']) // or learning.log.clear() / learning.log.clear({ before: time })
for (const path of clipPaths) await clipFiles.delete(path) // the native side deletes the audio files
```

The call deletes the lines from durable storage and writes the deletion at once (no write-behind tick), then asks the store to compact. It also removes everything that came only from those lines, and returns the clip paths.

| What | After deleting |
| --- | --- |
| The lines (Chinese, translation, clip link) and their day, speaker and word index entries | Deleted. |
| Heard counts | Recomputed: each word loses one hearing per deleted line it was in, and its first and last heard times come from the lines that remain. A word heard only in deleted lines goes back to `new`, and its record is deleted when it has no other history. Live lines and `onWordStateChange` see the change. |
| Phrase bank counts | A phrase heard only in deleted lines is deleted, with its Gemini meaning unless it is saved. A phrase still heard elsewhere keeps the remaining count. |
| Marked known, practising, review cards, saved phrases | Kept. They are the owner's own choices, made separately from the lines. |

Why recompute instead of keeping the counts: the counts exist only because of the lines. If they stayed, a deleted conversation would still decide what is `heard`, and the words of a private conversation would stay in storage as heard words. The owner's own choices (known, saved) are not evidence from the lines, so they stay. Cost: deleting can return a word from `heard` to `new`.

Proof: `src/core/__tests__/delete.test.ts` deletes every line and then scans every key and value of the raw store for each line's text, translation, clip path, phrases and words: none is left.

Storage: `createMmkvStorage` implements `compact()` with MMKV's `trim()`. MMKV appends writes to its file, so a removed value can stay in the file until it is rewritten; `trim()` rewrites it, but only when the file is larger than its expected size. Whether a small store leaves removed bytes in unused file space has not been checked on a device.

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
  respelling: string                  // plain letters, hyphenated: "nee-how"; tone is in readings[i].tone; "" for punctuation/Latin/digits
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
| `describeWord(word)` | `WordDetails` | Every reading (pinyin, respelling, senses), gloss, HSK level, times heard, `knownSource`. |
| `markKnown(word)` / `unmarkKnown(word)` | | Unmarking returns the word to the state its history gives. |
| `practise(word)` / `stopPractising(word)` | | Adds/removes the word's two review cards. |
| `isSaved(text)` | `boolean` | True when the text has word or phrase review cards, or is a saved phrase, whatever its state (a saved word that became `known` is still saved). Search uses it for `saved`. |
| `seedFromHsk({ levels = [1, 2], as = 'known' })` | number seeded | Skips particles and words with history; safe to call again. Records the source `'hsk'`. |
| `unseedFromHsk({ levels })` | number changed | Settings lowered the HSK level: words seeded at those levels lose their seeded `known` or `heard`; words the owner marked keep `known`; hearing and review history stay. |
| `onWordStateChange(fn)` | unsubscribe | `fn(changes: { word, from, to }[])`. |
| `log.get(id)`, `log.byDay('2026-12-07' \| timestamp)`, `log.bySpeaker(id)`, `log.byWord('饺子')`, `log.days()` | `Utterance[]` | Oldest first. `log.days()` newest first. |
| `log.words()` | `string[]` | Every word with at least one logged line. |
| `log.update(id, { translation?, audioPath? })` | `Utterance \| undefined` | For a translation or clip that arrives after the text. |
| `log.remove(ids)` / `log.clear({ before? })` | `RemovedLines` `{ ids, clipPaths }` | Deletes lines for good. See [Delete conversation lines](#delete-conversation-lines). |
| `heardWordsBySound(pinyin)` | `string[]` | Heard words whose pinyin is the query, ignoring tones, spaces and case (`jiaozi`, `jiǎo zi`, `jiao3 zi5` → 饺子; ü as `v` or `u:`), most heard first. For History's search by word: then `log.byWord(word)`. A map of the logged words, built on first use and dropped when lines are added or deleted. |
| `dueCards({ limit?, newLimit = 20 })` | `ReviewCard[]` | Due reviews (most overdue first), then new cards. |
| `review(cardId, rating)` | `ReviewCard` | Rating 1 again, 2 hard, 3 good, 4 easy. |
| `nextReview()` | `{ at, count } \| null` | The earliest due time after now, and how many cards are due from then until that local day ends ("Next review on Tuesday, 9 cards"). Counts cards: a new word has two. null when nothing is scheduled later. |
| `summary()` | `LearningSummary` | Due now / today, new cards, reviewed today, again today, retention today, total cards, word counts per state, new words heard today, utterances today. |
| `topPhrases(limit = 20)` | `PhraseEntry[]` | Ranked; saved phrases left out. |
| `savePhrase(text, meaning?)` / `unsavePhrase(text)` | | Adds/removes the phrase's two review cards and its saved flag. Pass `meaning` (`{ literal, meaning, usage?, replies? }`) when the caller already has it, such as a search translation: it is stored as the phrase's meaning and no Gemini request is needed. |
| `isPhraseSaved(text)` | `boolean` | Saved in the phrase bank (or has phrase cards). Durable. |
| `savedPhrases()` | `PhraseEntry[]` | Saved phrases, most recently saved first. Durable. |
| `deletePhrase(text)` | | Forgets a phrase: counts, meaning, saved flag and review cards. The lines it was heard in stay. It comes back only if it is heard again. |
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

`describeWord(word).knownSource` (also `WordRecord.knownSource`) says why a word is `known`: `'owner'` (long-press; also when the owner long-presses a seeded word), `'hsk'` (seeded), `'review'` (the scheduler), or `null`. Records written before this field existed count as `'hsk'` when they have no hearing and no review cards, otherwise `'owner'`.

A word counts once per utterance however often it repeats. Particles, punctuation, numbers, Latin words and English utterances are never counted or coloured.

### Word splitting

Chinese has no spaces. The splitter picks the most probable split (forward Viterbi over every dictionary word starting at each character, scored by −ln p from conversational word counts), not the longest match: 研究生命 → 研究 生命, not 研究生 命. Digits ("3.5", "10:30", "50%"), Latin words ("WiFi"), punctuation and whitespace are their own tokens. Runs of Chinese numerals with a unit join into one number (三百五十). Characters missing from the dictionary become single `unknown` tokens; surrogate pairs stay whole.

**Live revisions.** Tokens that end at least 4 characters (`STABLE_LOOKBACK`) before the first changed character are kept as they are; only the rest is re-split. Earlier words therefore never jump while a caption revises its last words.

**What counts as one word** (the guideline the test set follows): a CC-CEDICT headword a learner would look up as a unit (我们, 吃饭, 不客气, 一下, 下个月); aspect and sentence particles stand alone (了 着 过 的 地 得 吗 呢 吧 啊); 不/没 + verb split unless CC-CEDICT lists the pair (不要, 没有, 不舒服); number + classifier split except lexicalised 一 + classifier (一个, 一下, 一次). A short list of dictionary entries whose idiomatic sense is rare in speech is split by default (我去 "WTF" → 我 去; 坏了 "shoot!" → 坏 了; also 家的, 完了, 个人, 好多, 到家, 水下, 放进, 没了, 到了, 想睡, 得很).

### Pronunciation in context

- Multi-reading characters take the reading of the word they are in (银行 háng, 睡觉 jiào, 长大 zhǎng, 还是 hái). On their own they are resolved from neighbours: 得 děi after a pronoun or 就/还/也/都 and before a verb, else de; 长 zhǎng before 得/大/高 or in "…长了", else cháng; 还 huán before 给/钱 or a pronoun, else hái; 觉 jiào after 睡/一/个; 只 zhī after a number or 这/那; 干 gān after 很/太… or in "noun 干了", else gàn; 地 dì before 了/上/下/里 or after 扫/拖/在…, else de; 过 guo (particle) after a verb, else guò; 着 zháo in 睡着了-type phrases, else zhe; 了 le; 都 dōu.
- Tone changes, applied to both pinyin and respelling: 不 → bú before a fourth tone, bu in A-不-A questions (好不好); 一 → yí before a fourth tone (and before 个), yì before other tones, yī when counting, in ordinals and at the end, yi in 看一看; third tone → second before another third tone inside a word, and across words after a one-syllable word (你好 ní hǎo, 我很好 wǒ hén hǎo, 只有我 zhí yǒu wǒ). Punctuation separates clauses.
- `citation` keeps the dictionary tones for anyone who wants them.
- A character on its own (not inside a longer word) takes the dictionary's first reading. The build orders readings by kind (ordinary first, then literary-only, surname-only, variant-only, proper noun), then by how often the compounds that use each reading are heard, and only then by how many senses CC-CEDICT lists. Sense count used to come first, which gave 雨 the literary yù. A list of defaults in `tools/dict/build.ts` covers characters whose standalone reading differs from their compounds' (脏 zāng, not the zàng of 心脏) and context words (了 le, 长 cháng); the build fails if a default names no CC-CEDICT reading (two did: 率 `lv4`, 实在 `shi2 zai5`).

### Reading aids: the respelling scheme

The default reading aid is a phrasebook-style respelling: each Mandarin syllable written so an English speaker with no phonetics training says it close to right on first sight. 谢谢 → **sheeyeh-sheeyeh**, 你好 → **nee-how**, 饺子 → **jeeyow-zuh**, 吃饭 → **chur-fahn**, 去 → **chew**, 中国 → **joong-gwoh**, 人 → **run**, 水 → **shway**, 六 → **leo**, 钱 → **cheeyen**. Standard pinyin is the other option in Settings.

Rules:

- **Plain letters a–z only.** No accent marks, no apostrophes, no capitals (proper nouns too). Syllables of one word are joined with hyphens, words with spaces. An erhua 儿 attaches to the syllable before it and replaces its n (一点儿 → ee-deeyer, 玩儿 → wahr).
- **No tone in the spelling.** Every syllable carries its spoken tone as a number (`readings[i].tone`: 1–4, 5 neutral, 0 non-pinyin), after the tone changes (不, 一, third-tone pairs). The UI draws a small pitch line above each syllable from it. Pinyin keeps its tone marks.
- **Every syllable has a written vowel and looks like an English syllable.** Real words where they sound right (how, now, my, by, high, why, way, run, sun, chew, shoe); otherwise English chunks: ee, oo, ay, uh, ah, oh, aw, ur, "ai" and "ao" as in Thai and Mao, and a glide written "ee-y…" (sheeyeh, jeeyow, cheeyen) or "eo" as in Leo (leo, jeo).
- **Never:** a consonant + y onset ("jy", "shy-": read as an extra syllable, "jeyow"); a vowel-less syllable ("dz", "ts", "jr", "ss": read with an invented vowel, "diz"); a letter in its pinyin sense (x, q, zh, c, bare e for "uh", ui, iu, ian, ü); an English word that says something else (low, tow, bow, row, sow, show for ao; Jung for zheng).
- **Readability beats precision.** Sounds English lacks are written with the nearest English sound: x → sh, q → ch, j and zh → j, z → z, c → ts, ü → "ue" / "oo" / "w". The audio replay teaches the exact sound.

Why this replaced the first scheme (shyèh-shyeh, jyǒw-dz, chr̄): the owner reads only the French é, so tone marks were noise; "jy" was read "jey-"; "dz" was read "diz". espeak-ng confirms the last two: it reads "dz" as "dee-z" and "jeow" as "jee-oh".

#### How it is checked

`bun tools/respell-check/check.ts` (needs `brew install espeak-ng`) asks espeak-ng's US English voice to read every respelling, reduces the IPA to coarse English sounds, and compares that with each syllable's target written independently in the script (the Mandarin initial and final mapped to their nearest English sounds). It fails on any syllable whose reading is off (wrong initial, wrong vowel, extra syllable, extra or dropped consonant) unless `tools/respell-check/justified.ts` gives a reason, and on any shared spelling without a reason. Result on 2026-12-06: **417 syllables, 373 read cleanly, 44 justified, 0 unexplained.**

Justified exceptions:

- **Onsets espeak spells letter by letter** (38): hw (hua hwah, hui hway…), jw (zhui jway, jue jweh, juan jwen…), chw (chun chwun, que chweh…), shw (shui shway, xue shweh…), tsw (cuo tswoh…). espeak gives up on onsets that start no English word in its dictionary. The part from the w on is read separately and is right. shw is in schwa and Schwartz; ch, j and ts flow into w the way t does in "twin". The w is what tells 春 chūn from 陈 chén. After l n r, where a reader would put a vowel in ("luh-woh"), the glide is written "oo" instead: 乱 loowahn, 软 roowahn, 弱 roowoh.
- **ce, ci, cen, ceng** (tsuh, tsuh, tsun, tsung): espeak reads every "tsu-" as in "tsunami". The endings are the "uh", "un", "ung" of every other syllable (duh, fun, lung).
- **zheng** (juhng): espeak reads "uhng" as "oong". The plain options are worse: "jung" is read "yoong" (Carl Jung), "jeng" has the wrong vowel.
- **rua** (roowah): espeak weakens the final "ah" to "uh". rua is the rarest syllable in the table.

Shared spellings (7; every other syllable has its own): o / ou **oh** (哦 is said "oh"); en / n **un**, eng / ng **ung**, heng / hng **hung** (the hums 嗯 哼); ze / zi **zuh**, ce / ci **tsuh**, se / si **suh** (the buzzing vowel after z c s has no English letter, "uh" is the nearest). x/sh, q/ch and j/zh share initial letters but never a whole spelling, because their finals differ (xi shee / shi shur, xu shoe / shu shoo, ju jue / zhu joo).

Known soft spots: "aw" (bo baw, mo maw, 周末 joh-maw) is "ah" for American speakers who say "cot" and "caught" alike; "ao" (bao, dao, shao, zao) relies on the reader knowing Mao and Tao; "gay" is 给 gěi, the right sound. A listening test (`tools/respell-check/listen.ts`: macOS Samantha reads the respelling, Tingting reads the Chinese, whisper.cpp transcribes both as Mandarin) does not settle anything: whisper gets 78% of syllables from the native voice but writes most English-voice clips in Latin letters ("Hushway", "MAYSURE", "Megwanshi"). Those Latin transcripts do show the voice said what the spellings intend. Scores: v2 15% of syllables, v1 10%.

`ReadingAid` setting: `'respelling'` (default) shows `word.respelling`; `'pinyin'` shows `word.pinyin`; `'both'` shows the respelling with pinyin under it; `'none'` shows nothing. `readingAidLines(word, aid)` returns the lines to draw, top first.

#### Rule table

Respelling = initial + final, except the buzzing vowel, the real-word spellings and the hums below. y- and w- spellings are undone first (you = iou, wei = uei, wen = uen, yu = ü); after j, q, x the u is ü (ju, que, xuan, qun); iu, ui, un are iou, uei, uen.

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
| z | z | | c | ts |
| s | s | |  |  |

| Pinyin final | No initial | After an initial |
| --- | --- | --- |
| a | ah | same |
| o | oh | aw |
| e | uh | same |
| ê | eh | same |
| ai | eye | ai |
| ei | eigh | ay |
| ao | ao | same |
| ou | oh | same |
| an | ahn | same |
| en | un | same |
| ang | ahng | same |
| eng | ung | same |
| ong | oong | same |
| er | ar | same |
| i | ee | same |
| ia | yah | eeyah |
| io | yoh | same |
| ie | yeh | eeyeh |
| iao | yow | eeyow |
| iou | yo | eo |
| ian | yen | eeyen |
| in | yin | in |
| iang | yahng | eeyahng |
| ing | ying | ing |
| iong | yoong | eeyoong |
| u | woo | oo |
| ua | wah | same |
| uo | woh | same |
| uai | why | wai |
| uei | way | same |
| uan | wahn | same |
| uen | wun | same |
| uang | wahng | same |
| ueng | wung | same |
| ü | yoo | ue |
| üe | yueh | weh |
| üan | yuen | wen |
| ün | yoon | oon |

- After l, n, r a final written with a leading w gets "oo" before it: luo **loowoh**, nuan **noowahn**, rui **rooway**, lüe **looweh**.
- Buzzing vowel (-i after zh ch sh r z c s): zhi **jur**, chi **chur**, shi **shur**, ri **rur** (the "ur" of "church"); zi **zuh**, ci **tsuh**, si **suh**.
- Real words and plainer spellings: hao **how**, nao **now**, chao **chow**, pao **pow**, bai **by**, pai **pie**, mai **my**, dai **die**, tai **tie**, nai **nigh**, lai **lie**, gai **guy**, hai **high**, shai **shy**, sai **sigh**, qu **chew**, xu **shoe**, zheng **juhng**.
- Hums: m **um**, n **un**, ng **ung**, hm **hum**, hng **hung**.

Every syllable:

```
a ah · o oh · e uh · ê eh · ai eye · ei eigh · ao ao · ou oh
an ahn · en un · ang ahng · eng ung · er ar · yi ee · ya yah · yo yoh
ye yeh · yao yow · you yo · yan yen · yin yin · yang yahng · ying ying · yong yoong
wu woo · wa wah · wo woh · wai why · wei way · wan wahn · wen wun · wang wahng
weng wung · yu yoo · yue yueh · yuan yuen · yun yoon · ba bah · bo baw · bai by
bei bay · bao bao · ban bahn · ben bun · bang bahng · beng bung · bi bee · bie beeyeh
biao beeyow · bian beeyen · bin bin · bing bing · bu boo · pa pah · po paw · pai pie
pei pay · pao pow · pou poh · pan pahn · pen pun · pang pahng · peng pung · pi pee
pie peeyeh · piao peeyow · pian peeyen · pin pin · ping ping · pu poo · ma mah · mo maw
me muh · mai my · mei may · mao mao · mou moh · man mahn · men mun · mang mahng
meng mung · mi mee · mie meeyeh · miao meeyow · miu meo · mian meeyen · min min · ming ming
mu moo · fa fah · fo faw · fei fay · fou foh · fan fahn · fen fun · fang fahng
feng fung · fu foo · da dah · de duh · dai die · dei day · dao dao · dou doh
dan dahn · den dun · dang dahng · deng dung · dong doong · di dee · dia deeyah · die deeyeh
diao deeyow · diu deo · dian deeyen · ding ding · du doo · duo dwoh · dui dway · duan dwahn
dun dwun · ta tah · te tuh · tai tie · tei tay · tao tao · tou toh · tan tahn
tang tahng · teng tung · tong toong · ti tee · tie teeyeh · tiao teeyow · tian teeyen · ting ting
tu too · tuo twoh · tui tway · tuan twahn · tun twun · na nah · ne nuh · nai nigh
nei nay · nao now · nou noh · nan nahn · nen nun · nang nahng · neng nung · nong noong
ni nee · nie neeyeh · niao neeyow · niu neo · nian neeyen · nin nin · niang neeyahng · ning ning
nu noo · nuo noowoh · nuan noowahn · nü nue · nüe nooweh · la lah · lo law · le luh
lai lie · lei lay · lao lao · lou loh · lan lahn · lang lahng · leng lung · long loong
li lee · lia leeyah · lie leeyeh · liao leeyow · liu leo · lian leeyen · lin lin · liang leeyahng
ling ling · lu loo · luo loowoh · luan loowahn · lun loowun · lü lue · lüe looweh · ga gah
ge guh · gai guy · gei gay · gao gao · gou goh · gan gahn · gen gun · gang gahng
geng gung · gong goong · gu goo · gua gwah · guo gwoh · guai gwai · gui gway · guan gwahn
gun gwun · guang gwahng · ka kah · ke kuh · kai kai · kei kay · kao kao · kou koh
kan kahn · ken kun · kang kahng · keng kung · kong koong · ku koo · kua kwah · kuo kwoh
kuai kwye · kui kway · kuan kwahn · kun kwun · kuang kwahng · ha hah · he huh · hai high
hei hay · hao how · hou hoh · han hahn · hen hun · hang hahng · heng hung · hong hoong
hu hoo · hua hwah · huo hwoh · huai hwai · hui hway · huan hwahn · hun hwun · huang hwahng
ji jee · jia jeeyah · jie jeeyeh · jiao jeeyow · jiu jeo · jian jeeyen · jin jin · jiang jeeyahng
jing jing · jiong jeeyoong · ju jue · jue jweh · juan jwen · jun joon · qi chee · qia cheeyah
qie cheeyeh · qiao cheeyow · qiu cheo · qian cheeyen · qin chin · qiang cheeyahng · qing ching · qiong cheeyoong
qu chew · que chweh · quan chwen · qun choon · xi shee · xia sheeyah · xie sheeyeh · xiao sheeyow
xiu sheo · xian sheeyen · xin shin · xiang sheeyahng · xing shing · xiong sheeyoong · xu shoe · xue shweh
xuan shwen · xun shoon · zha jah · zhe juh · zhi jur · zhai jai · zhei jay · zhao jao
zhou joh · zhan jahn · zhen jun · zhang jahng · zheng juhng · zhong joong · zhu joo · zhua jwah
zhuo jwoh · zhuai jwai · zhui jway · zhuan jwahn · zhun jwun · zhuang jwahng · cha chah · che chuh
chi chur · chai chai · chao chow · chou choh · chan chahn · chen chun · chang chahng · cheng chung
chong choong · chu choo · chua chwah · chuo chwoh · chuai chwai · chui chway · chuan chwahn · chun chwun
chuang chwahng · sha shah · she shuh · shi shur · shai shy · shei shay · shao shao · shou shoh
shan shahn · shen shun · shang shahng · sheng shung · shu shoo · shua shwah · shuo shwoh · shuai shwai
shui shway · shuan shwahn · shun shwun · shuang shwahng · re ruh · ri rur · rao rao · rou roh
ran rahn · ren run · rang rahng · reng rung · rong roong · ru roo · rua roowah · ruo roowoh
rui rooway · ruan roowahn · run roowun · za zah · ze zuh · zi zuh · zye zai · zei zay
zao zao · zou zoh · zan zahn · zen zun · zang zahng · zeng zung · zong zoong · zu zoo
zuo zwoh · zui zway · zuan zwahn · zun zwun · ca tsah · ce tsuh · ci tsuh · cai tsai
cao tsao · cou tsoh · can tsahn · cen tsun · cang tsahng · ceng tsung · cong tsoong · cu tsoo
cuo tswoh · cui tsway · cuan tswahn · cun tswun · sa sah · se suh · si suh · sai sigh
sao sao · sou soh · san sahn · sen sun · sang sahng · seng sung · song soong · su soo
suo swoh · sui sway · suan swahn · sun swun · m um · n un · ng ung · hm hum
hng hung
```

#### Household words, checked by hand

175 words and phrases, the same list as `HOUSEHOLD` in `src/core/__tests__/respell.test.ts`. Pinyin is the spoken form after tone changes.

| Word | Pinyin | Respelling | | Word | Pinyin | Respelling |
| --- | --- | --- | --- | --- | --- | --- |
| 谢谢 | xièxie | **sheeyeh-sheeyeh** | | 你好 | níhǎo | **nee-how** |
| 饺子 | jiǎozi | **jeeyow-zuh** | | 吃饭 | chīfàn | **chur-fahn** |
| 冰箱 | bīngxiāng | **bing-sheeyahng** | | 牛奶 | niúnǎi | **neo-nigh** |
| 过期 | guòqī | **gwoh-chee** | | 红烧肉 | hóngshāoròu | **hoong-shao-roh** |
| 明天 | míngtiān | **ming-teeyen** | | 在家 | zàijiā | **zye-jeeyah** |
| 一起 | yìqǐ | **ee-chee** | | 打扫 | dásǎo | **dah-sao** |
| 周末 | zhōumò | **joh-maw** | | 厨房 | chúfáng | **choo-fahng** |
| 喝水 | hē shuǐ | **huh shway** | | 睡觉 | shuìjiào | **shway-jeeyow** |
| 没事 | méishì | **may-shur** | | 不用 | búyòng | **boo-yoong** |
| 对不起 | duìbuqǐ | **dway-boo-chee** | | 再见 | zàijiàn | **zye-jeeyen** |
| 现在 | xiànzài | **sheeyen-zye** | | 钱 | qián | **cheeyen** |
| 去 | qù | **chew** | | 人 | rén | **run** |
| 水 | shuǐ | **shway** | | 六 | liù | **leo** |
| 中国 | Zhōngguó | **joong-gwoh** | | 我们 | wǒmen | **woh-mun** |
| 你们 | nǐmen | **nee-mun** | | 他们 | tāmen | **tah-mun** |
| 什么 | shénme | **shun-muh** | | 怎么样 | zěnmeyàng | **zun-muh-yahng** |
| 为什么 | wèishénme | **way-shun-muh** | | 知道 | zhīdào | **jur-dao** |
| 可以 | kéyǐ | **kuh-ee** | | 需要 | xūyào | **shoe-yow** |
| 帮忙 | bāngmáng | **bahng-mahng** | | 休息 | xiūxi | **sheo-shee** |
| 收拾 | shōushi | **shoh-shur** | | 安静 | ānjìng | **ahn-jing** |
| 舒服 | shūfu | **shoo-foo** | | 感冒 | gǎnmào | **gahn-mao** |
| 医生 | yīshēng | **ee-shung** | | 电话 | diànhuà | **deeyen-hwah** |
| 手机 | shǒujī | **shoh-jee** | | 密码 | mìmǎ | **mee-mah** |
| 银行 | yínháng | **yin-hahng** | | 学习 | xuéxí | **shweh-shee** |
| 全部 | quánbù | **chwen-boo** | | 春天 | chūntiān | **chwun-teeyen** |
| 准备 | zhǔnbèi | **jwun-bay** | | 窗户 | chuānghu | **chwahng-hoo** |
| 快乐 | kuàilè | **kwye-luh** | | 自己 | zìjǐ | **zuh-jee** |
| 熊猫 | xióngmāo | **sheeyoong-mao** | | 儿子 | érzi | **ar-zuh** |
| 一点儿 | yìdiǎnr | **ee-deeyer** | | 月亮 | yuèliang | **yueh-leeyahng** |
| 女儿 | nǚér | **nue-ar** | | 绿色 | lǜsè | **lue-suh** |
| 房租 | fángzū | **fahng-zoo** | | 洗衣机 | xǐyījī | **shee-ee-jee** |
| 垃圾 | lājī | **lah-jee** | | 衣服 | yīfu | **ee-foo** |
| 洗澡 | xízǎo | **shee-zao** | | 厕所 | cèsuǒ | **tsuh-swoh** |
| 卫生间 | wèishēngjiān | **way-shung-jeeyen** | | 客厅 | kètīng | **kuh-ting** |
| 卧室 | wòshì | **woh-shur** | | 门 | mén | **mun** |
| 钥匙 | yàoshi | **yow-shur** | | 空调 | kōngtiáo | **koong-teeyow** |
| 热水 | rèshuǐ | **ruh-shway** | | 电费 | diànfèi | **deeyen-fay** |
| 快递 | kuàidì | **kwye-dee** | | 外卖 | wàimài | **why-my** |
| 超市 | chāoshì | **chow-shur** | | 买菜 | mǎicài | **my-tsye** |
| 做饭 | zuòfàn | **zwoh-fahn** | | 米饭 | mǐfàn | **mee-fahn** |
| 面条 | miàntiáo | **meeyen-teeyow** | | 鸡蛋 | jīdàn | **jee-dahn** |
| 水果 | shuíguǒ | **shway-gwoh** | | 好吃 | hǎochī | **how-chur** |
| 喜欢 | xǐhuan | **shee-hwahn** | | 今天 | jīntiān | **jin-teeyen** |
| 晚上 | wǎnshang | **wahn-shahng** | | 早上 | zǎoshang | **zao-shahng** |
| 朋友 | péngyou | **pung-yo** | | 不客气 | búkèqi | **boo-kuh-chee** |
| 没关系 | méiguānxi | **may-gwahn-shee** | | 不好意思 | bùhǎoyìsi | **boo-how-ee-suh** |
| 早饭 | zǎofàn | **zao-fahn** | | 晚饭 | wǎnfàn | **wahn-fahn** |
| 牛肉 | niúròu | **neo-roh** | | 猪肉 | zhūròu | **joo-roh** |
| 青菜 | qīngcài | **ching-tsye** | | 豆腐 | dòufu | **doh-foo** |
| 面包 | miànbāo | **meeyen-bao** | | 咖啡 | kāfēi | **kah-fay** |
| 茶 | chá | **chah** | | 啤酒 | píjiǔ | **pee-jeo** |
| 筷子 | kuàizi | **kwye-zuh** | | 碗 | wǎn | **wahn** |
| 锅 | guō | **gwoh** | | 冷 | lěng | **lung** |
| 累 | lèi | **lay** | | 饿 | è | **uh** |
| 困 | kùn | **kwun** | | 回家 | huíjiā | **hway-jeeyah** |
| 出去 | chūqù | **choo-chew** | | 上班 | shàngbān | **shahng-bahn** |
| 下班 | xiàbān | **sheeyah-bahn** | | 起床 | qǐchuáng | **chee-chwahng** |
| 洗碗 | xíwǎn | **shee-wahn** | | 拖地 | tuōdì | **twoh-dee** |
| 开门 | kāimén | **kye-mun** | | 声音 | shēngyīn | **shung-yin** |
| 一下 | yíxià | **ee-sheeyah** | | 等一下 | děngyíxià | **dung-ee-sheeyah** |
| 好的 | hǎo de | **how duh** | | 不是 | búshì | **boo-shur** |
| 对 | duì | **dway** | | 没有 | méiyǒu | **may-yo** |
| 有空 | yǒukòng | **yo-koong** | | 谁 | shéi | **shay** |
| 哪里 | nálǐ | **nah-lee** | | 多少 | duōshao | **dwoh-shao** |
| 几点 | jídiǎn | **jee-deeyen** | | 已经 | yǐjīng | **ee-jing** |
| 还没 | hái méi | **high may** | | 马上 | mǎshàng | **mah-shahng** |
| 一会儿 | yíhuìr | **ee-hwayr** | | 明白 | míngbai | **ming-by** |
| 听不懂 | tīngbudǒng | **ting-boo-doong** | | 玩儿 | wánr | **wahr** |
| 这儿 | zhèr | **juhr** | | 学校 | xuéxiào | **shweh-sheeyow** |
| 工作 | gōngzuò | **goong-zwoh** | | 生日 | shēngrì | **shung-rur** |
| 星期 | xīngqī | **shing-chee** | | 年 | nián | **neeyen** |
| 块 | kuài | **kwai** | | 便宜 | piányi | **peeyen-ee** |
| 贵 | guì | **gway** | | 漂亮 | piàoliang | **peeyow-leeyahng** |
| 厉害 | lìhai | **lee-high** | | 加油 | jiāyóu | **jeeyah-yo** |
| 晚安 | wǎnān | **wahn-ahn** | | 欢迎 | huānyíng | **hwahn-ying** |
| 请 | qǐng | **ching** | | 小心 | xiǎoxīn | **sheeyow-shin** |
| 别 | bié | **beeyeh** | | 说 | shuō | **shwoh** |
| 想 | xiǎng | **sheeyahng** | | 要 | yào | **yow** |
| 会 | huì | **hway** | | 给 | gěi | **gay** |
| 找 | zhǎo | **jao** | | 住 | zhù | **joo** |
| 穿 | chuān | **chwahn** | | 干净 | gānjìng | **gahn-jing** |
| 乱 | luàn | **loowahn** | | 软 | ruǎn | **roowahn** |
| 不错 | búcuò | **boo-tswoh** | | 选 | xuǎn | **shwen** |
| 学 | xué | **shweh** | | 熊 | xióng | **sheeyoong** |
| 女 | nǚ | **nue** | | 旅游 | lǚyóu | **lue-yo** |
| 去年 | qùnián | **chew-neeyen** | | 鱼 | yú | **yoo** |
| 院子 | yuànzi | **yuen-zuh** | | 运动 | yùndòng | **yoon-doong** |
| 军 | jūn | **joon** | |  | |  |

### Phrase bank and replies

- Phrases come from final Chinese utterances: each clause between punctuation with 2–12 Chinese characters and at least one learnable word, plus long set expressions (3+ characters, e.g. 不好意思). Each utterance counts a phrase once.
- Rank: `score = log2(1 + times heard) × weight(unfamiliar words)`, where unfamiliar means `new` or `heard`, and weight is 0.35, 1, 0.75, 0.45, 0.25, 0.1 for 0, 1, 2, 3, 4, 5+ unfamiliar words.
- Meanings keep the literal and the real meaning apart: 你好 → literal "you good", meaning "hello". Offline, the literal meaning is word by word (character by character for a one-word phrase) from CC-CEDICT, and the meaning is the dictionary sense when the phrase is one dictionary word, otherwise the literal meaning. `enrichPhrases` asks Gemini (`DEFAULT_GEMINI_TEXT_MODEL = 'gemini-flash-latest'`, `generateContent` over `fetch`, JSON schema response, 8 s timeout) for literal, meaning, a usage note and 1–3 typical replies, and stores them. With no key, no network, an HTTP error, bad JSON or a timeout, it returns dictionary meanings instead.
- Replies: replies stored for phrases found in the last Chinese line from someone else (longest phrase first), then built-in household exchanges (谢谢 → 不客气, 你吃了吗 → 吃了 / 还没, …), then 好的 / 我听不懂 / 请再说一遍 when nothing matches. `suggestReplies` asks Gemini for the remaining slots when a key is set. Pinyin and respelling of every reply are computed offline.

## Storage layout

One `KeyValueStorage` (`getString`, `set`, `remove`, `keys(prefix)`, optional `compact()`), implemented by `createMmkvStorage(mmkv)` and `createMemoryStorage()`, wrapped by `WriteBehindStorage`. Keys: `k/w/<word>` word record (`kh` says whether `known` came from HSK seeding); `l/u/<id>` utterance; `l/d/<day>`, `l/s/<speaker>`, `l/w/<word>` newline-separated utterance ids; `s/c/<cardId>` review card; `s/d/<day>` review counts; `p/c/<phrase>` phrase counts; `p/m/<phrase>` Gemini meaning; `p/s/<phrase>` saved, value = time saved (`"1"` from older builds).

## Dictionary asset

`src/assets/dict/zh-dictionary.data.ts` (generated; licence in `src/assets/dict/NOTICE.md`) holds 116,179 simplified headwords in a few strings: words grouped by length and sorted (fixed-stride binary search, no index to build at load), one ASCII cost and one metadata character per word, base-64 offsets, and an ASCII payload of numbered pinyin and English senses. Tone-mark pinyin and respellings are derived from the numbered pinyin when a word is shown. It also carries search's indexes (`search`, see [search-and-speech.md](search-and-speech.md#measured-numbers)): 11.13 MB in all, 3.9 MB of it the search indexes. Rebuild with:

```sh
bash tools/dict/fetch.sh <sources-dir>
bun tools/dict/build.ts <sources-dir>
```

Word costs come from OpenSubtitles 2018 counts (conversation), then jieba counts + 2 (written text), and a dictionary phrase always costs 1.5 less than its own best split so set phrases (不客气) stay whole. A single character's subtitle count is dropped when jieba counts it 10 times or fewer and it is in under 1% as many heard compounds: the corpus contains Big5 subtitles decoded as GBK (是 comes out as 琌; 笵 "bamboo mold" was counted 4,209 times, more than 饭) and Cantonese-only characters (佢 嘅 冇 咗). 3,571 characters lose their count this way.

### Reading audit

```sh
bun tools/dict/audit-readings.ts <sources-dir> <Unihan_Readings.txt> <large_pinyin.txt>
```

It compares the first reading of the 2,000 most heard characters with Unicode Unihan `kMandarin` (https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip) and of the 5,000 most heard words with mozillazg/phrase-pinyin-data `large_pinyin.txt` (MIT). Tones must agree unless one side is neutral; the references' written tone changes of 一 and 不 and their erhua "er" count as agreeing. Run on 2026-12-07, before → after the fix:

| | Before | After |
| --- | --- | --- |
| Characters whose default is another of their readings | 56 | 32, every one checked by hand and kept on purpose (listed below) |
| Characters whose readings all differ from the reference | 12 | 12 (proper-noun readings, Cantonese characters, CC-CEDICT differences) |
| Words whose default is another of their readings | 7 | 4, kept |
| Words whose readings all differ | 12 | 12 (CC-CEDICT lacks the reading) |

Fixed (wrong before): 雨 yǔ, 南 nán, 衣 yī, 卡 kǎ, 吓 xià, 症 zhèng, 趟 tàng, 壳 ké, 娩 miǎn, 钉 dīng, 供 gōng, 喷 pēn, 溜 liū, 菲 fēi, 杆 gān, 搂 lǒu, 逮 dǎi, 荷 hé, 涨 zhǎng, 扛 káng, 率 lǜ, 咯 lo, 诶 éi, 咋 zǎ, 蛤 há, 哗 huā, 喔 ō, 哩 li, 贾 Jiǎ, 冯 Féng, 凹 āo, 膏 gāo, 淋 lín, 笼 lóng, 仆 pú, 镐 gǎo, 芯 xīn, 姥 lǎo, 桔 jú, 槛 kǎn, 琢 zhuó; words 疏散 shūsàn, 当天 dàngtiān, 当晚 dàngwǎn; 穿着 now splits as 穿 着 (chuān zhe), not chuānzhuó "attire". 88 entries changed default reading in all; the full list was reviewed against the old asset.

Kept on purpose (the reference gives the other reading): 咯 lo (the particle; Unihan gives gē), 长 cháng, 教 jiāo, 尽 jìn, 剥 bāo, 弹 tán, 仔 zǎi, 划 huá, 哦 ò, 唉 ài (context defaults chosen for speech), 挨, 挣, 缝, 晃, 曲, 咳, 拧, 泊, 耙, 爪, 呛, 勒, 靡, 坻, 町, 欸, 耶 (both readings common, or the reference's reading is the literary one), 柏 bǎi and 冠 guān, 子 zǐ, 喽 lou, 脏 zāng, 幢 zhuàng, 哄 hǒng, 忒 tēi, 藉 jiè, 咽 yàn, 刨 páo, 轧 yà (pinned, because a compound's reading would otherwise win). Words: 大夫 dàifu (doctor, as said), 看好, 背着, 正当 (both readings in use). Data differences listed but not changed: 那些 nèixiē, 照片 zhàopiān, 怎么着 zěnmezhe, 落下 làxia, 夹克 jiákè (spoken variants CC-CEDICT does not list).

## Measured numbers

Apple M5 Pro, macOS 27.0, Bun 1.4.3 and Hermes built from the exact revision NitroUI 0.4.0 ships (`static_h` 26fbb82fad), bytecode from NitroUI's `hermesc -O`. Not measured on an iPhone yet.

| What | Result |
| --- | --- |
| Asset on disk | 11.13 MB source with the search indexes (7.24 MB before them), 10.97 MB as Hermes bytecode for the search check bundle (7.12 MB before) |
| Load (Hermes bytecode) | Dictionary usable 8–10 ms after script start (18–27 ms with the Mac under load average 33); first split builds the per-length lookup index in 2–6 ms |
| Memory (Hermes) | JS heap 1.8 MB allocated after load and first split, 3.3 MB after the full check; process peak RSS 29.9 MB vs 9.3 MB for an empty script. With the search indexes in the asset (2026-12-07): 36.4 MB peak RSS for the core alone, against 28.5 MB for the asset without them, measured the same way in the same session |
| Memory (Bun) | JS heap +4.9 MB; RSS +26–30 MB (includes Bun transpiling the 7 MB source) |
| Split + annotate a 30-character sentence | Hermes 66–69 µs (214–322 µs under load average 33); Bun median 5.4 µs (13.6 µs under load) |
| Per caption update (incremental split, state, pinyin, respelling, gloss for every word of a ≤30-character line) | Hermes 19 µs mean (78–132 µs under load average 33); Bun median 3.8 µs, p99 13 µs (13.1 µs, p99 93 µs under load) |
| Splitter accuracy, 215 household sentences | Dev half (used for tuning) 105/105 exact; held-out half 109/110 sentences exact (99.1%), word F1 99.8% (95.5% exact before tuning) |

Run `bun test` for the accuracy and Bun timings, and `HERMES=<hermes binary> bash tools/dict/hermes-check.sh <dir>` for the Hermes numbers.
