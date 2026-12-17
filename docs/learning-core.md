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
| Heard counts | Recomputed: each word loses one hearing per deleted line it was in (a line the participation rule still held gave none, so it takes none back), and its first and last heard times come from the counted lines that remain. A word heard only in deleted lines goes back to `new`, and its record is deleted when it has no other history. Live lines and `onWordStateChange` see the change. |
| "You said it" times | A word's `saidAt` comes from the owner's lines that remain; none left, and it is cleared. The review cards it moved keep their schedule (see [You said it](#you-said-it)). |
| Phrase bank counts | A phrase heard only in deleted lines is deleted, with its Gemini meaning unless it is saved. A phrase still heard elsewhere keeps the remaining count. |
| Marked known, practising, review cards, saved phrases | Kept. They are the owner's own choices, made separately from the lines. |
| Spotlight history (`c/s/<word>`), chunks, Gemini meanings | The deleted lines' entries are removed; the chunks and meanings were stored on the lines themselves. |

Why recompute instead of keeping the counts: the counts exist only because of the lines. If they stayed, a deleted conversation would still decide what is `heard`, and the words of a private conversation would stay in storage as heard words. The owner's own choices (known, saved) are not evidence from the lines, so they stay. Cost: deleting can return a word from `heard` to `new`.

Proof: `src/core/__tests__/delete.test.ts` deletes every line and then scans every key and value of the raw store for each line's text, translation, clip path, phrases and words: none is left.

Storage: `createMmkvStorage` implements `compact()` with MMKV's `trim()`. MMKV appends writes to its file, so a removed value can stay in the file until it is rewritten; `trim()` rewrites it, but only when the file is larger than its expected size. Whether a small store leaves removed bytes in unused file space has not been checked on a device.

## Types the UI uses

```ts
type WordState = 'new' | 'heard' | 'practising' | 'known'
type ReadingAid = 'respelling' | 'pinyin' | 'both' | 'none' // DEFAULT_READING_AID = 'respelling'

interface LineSnapshot { text: string; words: readonly WordView[]; chunks: readonly Chunk[]; englishWaiting: string; version: number; side: TurnSide | null }
// Chunk, ChunkLine, ChunkTiming, AckLine: see Calm transcript › Lead line and secondary line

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
  spotlight: boolean                  // the turn's spotlight word (see Calm transcript)
  dots: boolean                       // practising, and first appearance in the conversation
  chunk: number                       // index into the line's chunks
}
```

`learning.view(text)` returns the same `WordView[]` for a sentence that is not live (log rows, review cards, replies). `learning.split(text)` returns the tokens without states.

## Full API (`LearningCore`)

| Call | Returns | Notes |
| --- | --- | --- |
| `createLiveLine()` | `LiveLine` | `update(text)`, `getSnapshot()`, `subscribe(fn)`, `dispose()`. |
| `finalizeUtterance({ id, time, speaker, language, text, translation?, audioPath?, line? })` | `Utterance \| undefined` | Logs the utterance and counts its learnable words once, unless the [participation rule](#participation) holds it back. An owner's line (`speaker: OWNER_SPEAKER`) is also a [You said it](#you-said-it) event. Returns `undefined` if the id was already logged (no double counting, also across restarts). Only this call and `log.update` change counts: partial text never counts. |
| `view(text)` / `split(text)` | `WordView[]` / `AnnotatedToken[]` | One-shot analysis. |
| `getState(word)` | `WordState` | A Map lookup after the first call for a word. |
| `describeWord(word)` | `WordDetails` | Every reading (pinyin, respelling, senses), gloss, HSK level, times heard, `knownSource`, `saidAt` (when the owner last said it; null when never). |
| `markKnown(word)` / `unmarkKnown(word)` | | Unmarking returns the word to the state its history gives. |
| `practise(word)` / `stopPractising(word)` | | Adds/removes the word's two review cards. |
| `isSaved(text)` | `boolean` | True when the text has word or phrase review cards, or is a saved phrase, whatever its state (a saved word that became `known` is still saved). Search uses it for `saved`. |
| `seedFromHsk({ levels = [1, 2], as = 'known' })` | number seeded | Skips particles and words with history; safe to call again. Records the source `'hsk'`. |
| `unseedFromHsk({ levels })` | number changed | Settings lowered the HSK level: words seeded at those levels lose their seeded `known` or `heard`; words the owner marked keep `known`; hearing and review history stay. |
| `onWordStateChange(fn)` | unsubscribe | `fn(changes: { word, from, to }[])`. |
| `log.get(id)`, `log.byDay('2026-12-07' \| timestamp)`, `log.bySpeaker(id)`, `log.byWord('饺子')`, `log.days()` | `Utterance[]` | Oldest first. `log.days()` newest first. |
| `log.words()` | `string[]` | Every word with at least one logged line. |
| `log.update(id, { translation?, audioPath?, speaker? })` | `Utterance \| undefined` | For a translation or clip that arrives after the text, or a corrected speaker (a voice decided after the line was logged, or "This is me"): the line moves to that speaker's index, in time order. The live feed sends it from `relabel`. A speaker corrected to the owner is a You said it event and counts the held lines around it; corrected away from the owner, the line's words lose its `saidAt`. Reactions (`acks`) that include an English one count the held lines around the line. |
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
| `spotlight(turn)`, `explainSpotlight(turn)`, `turnGloss(id)`, `wordInLine(line, start)`, `understanding()`, `viewConversation(lines)`, `refineLines(ids?)` | | See [Calm transcript](#calm-transcript). |

`Utterance = { id, time, speaker, language: 'zh' | 'en', text, translation, words: { word, start, end }[], audioPath?, spotlight?, chunks?, meanings? }` (the last three: see [Calm transcript](#calm-transcript)). `speaker` is the stable id from the live module ("S1"); display names live with the live module.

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

### You said it

Calm transcript 11.6. Each Chinese word the owner says is a successful recall of that word. The words are those of an owner's Chinese line, or the Chinese words inside an owner's English line ("Can you get me some 酱油?", 11.4). A word counts once per line.

- **In the review deck**, each of the word's cards (listen and speak) is rated Good when the line is first the owner's (`ReviewScheduler.recall`). This is FSRS's ordinary update, so the next review moves further out: a new card goes to its first learning step, and a card reviewed long ago gains more stability than one reviewed today. The listen card's stability still decides `known`. It is not a review, so the day's review counts in `summary()` do not change. A word not in the deck has no review to move.
- **The word remembers when** (`describeWord(word).saidAt`, the latest such line's start time). The word sheet's fact line reads "You said it, 9:42 PM" (`formatClock`), or "You said it, yesterday" or "You said it, Tuesday" before today. The fact line is not shown when the sheet's own sentence is that line of the owner's. There is no colour, badge, count, sound or haptic.
- **When it fires.** An owner's line is one logged with `speaker: OWNER_SPEAKER`. Today the live feed logs English turns as the owner's and Chinese turns as a roommate's (the side follows the language), so the owner's Chinese fires only once speaker recognition knows the owner's voice. The Chinese words inside the owner's English already fire. A line first logged as someone else's and corrected to the owner (`log.update(id, { speaker })`, from `relabel`) fires on the correction.
- **One credit per line and word** (round 9). The first time a line is the owner's, each word's cards are kept just before and just after the credit (`ReviewScheduler.snapshot`, stored with the line as `k/c/<id>`). A word with no cards then is recorded as credited with nothing, and stays so if it joins the deck later. However often the line's speaker changes, it never gives a second credit on top of the first.
- **Taken back with the line.** When a line stops being the owner's (corrected to someone else, or deleted), each word's cards go back to the state they had before its credit, if they are still exactly as the credit left them. If anything changed them since (a review, another line's credit, removing and re-adding the word), they keep the later state, and the credit stays inside it. Why: FSRS has no undo. The later state was computed from the credited one, so taking the credit out would mean replaying every later change, and a review the owner did is real evidence that must not be lost. Keeping the later state errs toward a review coming a little late, never toward losing one. The time also leaves `saidAt`, and `known` follows the listen card back.
- **Given back to the owner.** If the cards are still as the credit found them, the same credit is put back, so toggling a line between the owner and a roommate any number of times ends at one of two exact states. If they changed while the line was not the owner's, it gives one new credit on top. So a line's credit is in the cards at most once at any time.
- **Two lines.** When two owner lines credit the same word and the earlier one is corrected away, the later credit sits on top of it, so the earlier credit stays. The later one corrected away comes out.
- **Cost.** On a 3,000-line day, logging an owner line took a median of 24–25 µs (20–21 µs before the credit record) and a p99 under 0.2 ms; a correction away and back about 3 ms, before and after (scratch bench, Bun, this Mac).

Tests: `src/core/__tests__/said.test.ts` covers saying a word once, twice, in a long line, a roommate saying it, a correction to the owner and back, a Chinese word inside English, deletion, and the fact line. Round 9 adds the reviewers' sequences (owner ↔ roommate five times from either side, delete, correcting the only owner line away), a review between the credit and the correction, a review while the line was away, two lines, a word that joined the deck later, the credit that made a word known, and a restart.

### Participation

Calm transcript 11.9. Speech the owner took no part in does not count toward `heard`. A Chinese line counts only when an owner line, or a reaction of the owner's recorded on a line (`acks`), started within 2 minutes of it, either side (`PARTICIPATION_WINDOW_MS`). The owner's own lines always count.

- **Why 2 minutes.** In a real exchange the owner speaks or reacts at least every minute or so, and a roommate's long story runs a minute or two between reactions. A drama, a TV or a call in the next room runs for many minutes with no owner line. Two minutes either side keeps a story whole, and keeps the start of a talk the owner joins late, while dropping a long stretch the owner was not in.
- **Either side.** A line with no owner line before it is held (`k/x/<id>` = `"1"`), not dropped. When an owner line or reaction arrives, the held lines within 2 minutes of it are counted with their own times. A line still held when the app closes stays held, and is counted if the owner speaks within its window after the restart. Held lines stay in the log: History shows them, Search finds them, the owner can save and delete them.
- **Taken back** (round 9). A roommate line counted because the owner was near it (when it was logged, or released later) is marked so (`k/x/<id>` = `"c"`). When an owner line is corrected to someone else or deleted, or the owner's reaction leaves the line it was recorded on, every such line within 2 minutes of it is reconsidered: with no other owner line or reaction near it now, it is held again and gives its hearing back (count, first and last heard). It is counted again if the owner turns up near it later, so toggling the owner line five times gives 1, 0, 1, 0 …, never 2. An owner's Chinese line corrected away is a roommate's line from then on: counted only with the owner near it. Lines counted for another reason are never reconsidered: the owner's own lines, lines logged before speaker recognition knew the owner, and lines counted by builds before this mark.
- **Only once speaker recognition knows the owner** (`LearningCoreOptions.ownerKnown`; the app passes `voices.active && !voices.ownerUnknown()`). Before that, the owner's Chinese is logged as a roommate's, so a talk held all in Chinese would look like one the owner took no part in. Until speaker recognition knows the owner, every line counts, as before, and nothing is taken back.
- **The owner's reactions**, in either language, are recorded on the line they fell in, not as lines of their own. Each carries the speaker the live feed would have logged for it (`LoggedAck.speaker`, from `LiveFeed.loggedSpeaker`): `OWNER_SPEAKER` when speaker recognition is sure the voice is the owner's (or it is the owner's known voice), else that voice's id; without speaker recognition, the side its language gives (English is the owner's). So "嗯" or "对对对" counts as taking part when recognition knows it is the owner's voice, and another roommate's "OK" does not. A short reaction is often too short for a sure voice; then it is not the owner's. Reactions recorded before 2026-12-16 carry no speaker and keep the old rule: English is the owner's, Chinese is not. A reaction inside the speaker's own utterance (a run of the other language, "Reactions inside a turn") is not recorded in the log and does not count.
- **Not covered.** The rule applies to `heard` counts only. Phrase bank counts, the spotlight (11.9 also asks that such speech gives no spotlight candidates) and `understanding()` still use every line. The spotlight is chosen while the line is live, before the 2 minutes after it are known. A reaction's speaker decided by speaker recognition after it was recorded does not follow it into the log.
- **Cost.** The core keeps each day's start times in memory, read once per day, so finding the lines around a time is a binary search. On a day of 3,000 lines, logging a roommate line took a median of 14 µs and a p99 under 0.11 ms, before and after round 9 (scratch bench, Bun, this Mac; an earlier bench measured 18 µs / 56 µs). Reading the whole day index per line took a median of 1.9 ms, so it was replaced. Taking evidence back reads the lines within 2 minutes of it and, for each marked one, the lines within 2 minutes of that, only on a correction or a deletion.

Tests: `src/core/__tests__/said.test.ts` ("participation", round 9 "taken back" and "the owner's reactions in Chinese") and `src/app/__tests__/reaction-owner.test.ts` (the feed records the reaction's speaker from speaker recognition, and the roommate line it fell in counts, or stays held for another roommate's voice).

### Word splitting

Chinese has no spaces. The splitter picks the most probable split (forward Viterbi over every dictionary word starting at each character, scored by −ln p from conversational word counts), not the longest match: 研究生命 → 研究 生命, not 研究生 命. Digits ("3.5", "10:30", "50%"), Latin words ("WiFi"), punctuation and whitespace are their own tokens. Runs of Chinese numerals with a unit join into one number (三百五十). Characters missing from the dictionary become single `unknown` tokens; surrogate pairs stay whole.

**Live revisions.** Tokens that end at least 4 characters (`STABLE_LOOKBACK`) before the first changed character are kept as they are; only the rest is re-split. Earlier words therefore never jump while a caption revises its last words. ZH's Chinese for the owner's English also keeps a token as soon as no text still to come can re-split it (round 6, `certainEnd` in `live.ts`; calm-transcript 10.4), and the snapshot's `stableEnd` says where that is. Round 6B, after a coordinator's check found one streamed text whose words differed from the whole text's (你好吗 streamed showed 你好 "hello", which 你好吗洗发水 splits as 你 好 吗): `certainEnd` compared only where words end under each text that could still come, and a rule after the split can keep an end and change the word before it; it now compares the words themselves. And a word that a rule reading the rest of its clause decides is final only once that clause has ended (a mark, a Latin word or a number after it, or the line is final), on both sides, the four-character lookback included (`Segmenter.clauseOpenFrom`): words only as a clause of their own (你好, 好的, 知道了, 对了, 有了, 那是, 是的: the clause still arriving is split both as if it holds nothing else and as if it holds more, and its words are held from the first place the two differ, since more of the clause can add a word or turn one into such a word, 你好好的有 + 了), 最好 + 好X, 得了, 几分/十分 ending a clause, 妈的, 长得, and everything after 把. The other rules read only the word before, the word itself or the next one, which the continuations cover. A split resumed inside a clause now reads the clause's kept words too (小王你好 resumed at 你 had split the greeting a form of address keeps; 青菜四百八十你好 did not count the number). `segment.test.ts` streams every Chinese string in the fixtures, 1,874 runs of two fixture clauses and 1,874 of three with nothing between them, and 600 with those clause-decided words at the joins, 1, 2, 3 and 5 characters at a time and with a wrong last character revised at every step, on both sides: 32,200 runs a side, none differing (the rule before this change: 50 and 21). Random runs of two to four clauses with those words at the joins, batches of 1 to 5 characters and revisions by 了, 好 or 吃 (five seeds, 24,000 runs a side each, scratch probe): none differing. The cost: over the fixture strings streamed a character at a time on the owner's side, the edge of what is final sits 1.25 characters behind the arriving text on average (1.20 without the hold), p95 3 (2), p99 4 (3), max 10 (4); over the runs with their marks taken out, mean 1.69 (1.42), p99 10 (4), max 24 (4). `bun tools/reveal-check/align.ts --variations 20` prints the same as before the change: owner direction settle wait p50 395, p95 1,235, max 4,308 ms (its owner set holds two such words, 对了 and 十分). Round 7 adds four holds to `clauseOpenFrom`: a degree word + 好, from the first degree word before it (很好, 挺 + 好说话, 不 + 太 + 好: `splitEasyTo` reads to the end of the clause); a run of numerals still arriving, with a 第 or a money unit right before it (两三 + 百 becomes 两三百, 三千五 + 一个 is no longer one number); a decimal still arriving (三十七点五 + 度); and a number ending in 十 or 几 before 分 (借我一十分点钱: 一十 + 分 came from the best split's 十分, so a split resumed after 一十 had read 分点 "to divide" as one word). Found by the streaming test itself: before the first of these, three of the round-7 fixture sentences streamed to other words than the whole text (一万二一个月: the split resumed after the kept 一万二 took 一个 apart), and 两三百 streamed as 两 + 三百; and after it, a joined text, 不太好 + 记得…, kept 不 while 太 + 好 were held (the hold now starts at the first of the degree words before 好). After that, `segment.test.ts` (as R7-APP extended it, run unchanged): 37,175 runs a side, none differing, and its chunk check 50,615 runs with no chunk changed; its list of texts whose streamed words differ from the whole text's is empty (the tree before round 7 listed 4, 下周 + 三十八; R7-APP's run during round 7 listed 5, numbers next to 十分 such as 五十十分块, and then 2, 一十 + 分, which the last two holds above removed). Checked with a scratch copy of that test's word check over all 14,155 of its texts and cap runs, every plan, in eight shards: 0 with other words. A scratch run of the 408 round-7 sentences and neighbours, five plans each on both sides: 4,110 runs, none differing. The cost, `align.ts --variations 20` on the same tree with the round-7 core and with the 645ce91 core: owner direction p50 383, p95 1,238, max 4,308 ms both ways (no owner-set line holds these words).

**What counts as one word** (the guideline the test set follows): a CC-CEDICT headword a learner would look up as a unit (我们, 吃饭, 不客气, 一下, 下个月); aspect and sentence particles stand alone (了 着 过 的 地 得 吗 呢 吧 啊); 不/没 + verb split unless CC-CEDICT lists the pair (不要, 没有, 不舒服); number + classifier split except lexicalised 一 + classifier (一个, 一下, 一次). A short list of dictionary entries whose idiomatic sense is rare in speech is split by default (我去 "WTF" → 我 去; 坏了 "shoot!" → 坏 了; 不想 "unexpectedly" → 不 想 "don't want to"; 你等一下 → 你 等一下, not 你等 "you all"; 把门关上 → 把 门 关上, not 把门 "to keep goal"; also 家的, 完了, 个人, 好多, 到家, 水下, 放进, 没了, 到了, 想睡, 得很, 你我, 了了, 很是, 走你, 我等, 跟人, 给事, 在教, 到得, 对地, and (round 6) 来得 "to emerge" (你来得真早 is 来 得 真 早), 得直 "to win an appeal" (急得直哭 is 急 得 直 哭), 三次 "third" and 四次 "fourth" (我来过三次 is 三 次 "three times"), and (round 6B) the curse 你妈 (你妈在家吗 is 你 妈 "your mom"), and (round 7) 加点 "to work extra hours" (汤里再加点盐 is 加 点 "add a little") and 点见 "to check an amount" (三点见 is 三 点 见): `PREFER_SPLIT` in `tools/dict/build.ts`). Round 7: a household bill is one word, thing + 费 (网费, 水电费, 煤气费; the build adds the ones CC-CEDICT lacks).

**Grammar after the best split** (`segment.ts`; each looks only at the run being split and never changes a word a live revision kept). Round 3B:

- **点 after a verb is "a little"**: when a 点 word that is itself a verb and object (its sense is "to …": 点菜 "to order dishes", 点钱 "to count money") follows a verb, and the rest is a word, 点 stands alone: 我去买点菜 → 买 点 菜 "buy some groceries", 你拿点钱 → 拿 点 钱. Verbs that take another verb (去 来 要 想 会 能 帮 …) keep the 点 word: 我去点菜 "I'll go and order", 我们点菜吧. 吃点心 keeps 点心 "snack" (not a verb).
- **After 把 + the object comes its verb**: when nothing after the object in the clause acts, because the object took the verb's first character (他把门锁上了 split as 门锁 "door lock" + 上), the object gives it back: its last character joins the next word when that makes a verb (门 锁上 "to lock"), or stands as the verb (把门锁好 → 门 锁 好). Not after a number or 这/那, where 把 is a measure (一把椅子).
- **小 or 老 + surname + 家/们/也/不…** is a name and what follows it, not the start of a word: 小王家 → 小 王 家 "Xiao Wang's home", not 小 + 王家 "princely". The surname list and the words that may follow a name are shared with the meaning rules (`COMMON_SURNAMES`, `AFTER_NAME`, `NOT_BEFORE_NAME`).
- **A week word + a day number names a day** (round 5, `splitWeekday`): 下周 / 上星期 / 这礼拜 / 每周 … followed by 一–六, 日 or 天 gives its unit to the day when the dictionary has the day's name: 房租下周一交 → 下 周一 交 "next Monday" (it was 下周 + 一 "one"), 下星期三 → 下 星期三, 上礼拜天 → 上 礼拜天; 下周我不在 keeps 下周, and 下周末 is 下 周末 as before.
- **Round 5B.** 得了 is one word ("all right!") only as a clause of its own (得了吧, 得了，别说了); with more after it in its clause it is 得 + 了 (你得了多少分 → 你 得 了 多少 分, 他得了感冒), and right after a verb it is can or cannot (吃得了 → 吃 得 了, 了 liǎo) (`splitGot`). 长得 "to look" stays one word said of a person (她长得很漂亮, 他长得像他爸爸) or before a word of looks (好看 漂亮 可爱 帅 像 …: 这花长得真好看); before how something grows (快 慢 高 大 壮 …, past 很/真/越来越) or said of anything that is not a person, it is 长 + 得 (草长得很快, 这棵树长得很高, 孩子长得很快, 庄稼长得很好) (`splitGrow`; a person is a pronoun, a name or a word whose sense names one: child, daughter, teacher …). A number before 分 counts (`splitCountedPoints`): 一 + 百分 "percent" becomes 一百 + 分, 九 + 十分 "very" 九十 + 分, after 点 or a money unit too (三点二十分, 三毛二分), and 几分 ending its clause (你得了几分？, 几点几分) or 十分 ending it after a score was got (我得了十分); 这道题十分难 and 有几分道理 keep 十分 "very" and 几分 "somewhat". Names: 小 + surname + 来/去/说 splits the surname off (小胡来了 → 小 胡 来 了, not 胡来 "to act arbitrarily"; also 小向来了, 小何来了); after 老 only where 老 cannot be "always" (opening its clause or after a verb: 你别老胡来 keeps 胡来); and a verb word that took a surname before a title gives it back (我找钱先生 → 找 钱 先生, not 找钱 "to give change") (`splitSurnameFromVerb`).
- **Round 6.** A quality + a count is not the word they make (`splitComparedCount`): before what the count counts (岁 号 倍 次 天 年 个 块 斤 口 小时 …), 大一, 小一, 早两 … split into the quality and the number, so 你比我大一岁 is 大 一 岁 "a year older" (it was 大一 "first year of university" + 岁; the round-6 blind set), 早两天 早 两 天; 我大一的时候 keeps 大一 and 大一点 is 大 一点.
- **Round 6B.** Words written with Latin letters are one word (`mixedWordFrom`, `mixedWordEndingAt`): letters followed by characters (T恤 "T-shirt", U盘, X光, A4纸, K歌, OK绷) or characters followed by letters (唱K, 卡拉OK), the longest dictionary word that takes the whole run of letters, in capitals or not (t恤 is T恤). Letters that make no such word stay a Latin token (WiFi 密码, 唱 KTV). A live line keeps no word that ends after the first character that could still join letters that are arriving (卡拉 + O may become 卡拉OK: `latinJoinStart`, read by `certainEnd` in `live.ts`). A verb + 上/下 + a thing (`splitResultFromObject`): 上/下 completes the verb and the thing is its object, so 种上菜 is 种 上 菜 "planted vegetables", not 上菜 "to serve food", 换上鞋 is 换 上 鞋; only after one character that is a verb in some reading (种 is zhǒng "seed" first) and not a helping word or adverb (他们在上菜, 别上班, 去上课 keep their word), when the 上/下 word acts and the rest names a thing (我穿上衣 keeps 上衣 "jacket"), and not before a place a verb of moving goes to (搬上楼 keeps 上楼). After 把 + object, a verb in any reading takes back its character (他把树种在门口 is 树 种 "to plant", not 树种 "tree species"). The manner 得 before a clause of its own (`splitMannerFromThing`): 冰得手都麻了 is 得 手 都 "so cold my hands went numb", not 得手 "to go smoothly"; only after a word in the same run and before 都/也/直/一直/全 (他得手了 keeps it). 妈的 "damn it" with a word after it in its clause is 妈 + 的 (你妈的手机 "your mom's phone"; 去你妈的！ and 妈的，又停电了 keep the curse). A count runs on into a word that starts with a numeral (`splitCountFromWord`): 发烧三十八度 split as 三十 + 八度 "octave", now 三十八 + 度 "degrees"; 二十一天 and 五十一岁 the same.
- **Round 9** (M1-CORE): a number + measure CC-CEDICT keeps as a set term splits before the thing it counts (一家店, 三条微信: `splitCountedThing`); a verb + 在 kept as one word splits before where something is put (存在卡里: `splitPutAt`); a degree word kept with a quality's first character gives it back (真牛逼: `splitDegreeFromQuality`). Details under [Meaning in this sentence](#meaning-in-this-sentence), "Round 9".
- **Round 9 fixes** (R9-CORE, council round 9 A1 and A7). Whether a kept number + measure splits now depends on what the kept word means (`countKeptWhole`): one whose English is already a count keeps its word (一个 "a; an", 一点 "a bit", 一块 "a piece", 一头 "one head"; "first" no longer counts as one, so 一号楼, 一声雷, 一轮比赛 split); one that is never a count of the thing after it keeps it (`NEVER_A_COUNT`: 一手 "a skill", 一身 "the whole body", 一宿, 一刻); one that says how something is done (`HOW_DONE`: "together", "readily", "persistently", "for a time") never splits when it is an everyday word (HSK 1–3: 一起, so 一起点外卖 is 一起 点 外卖, not 一 起 "occurrences" 点), and the rarer ones count before a thing like any other (一道菜, 一口饭, 一度电). 一下, 一会, 一样, 一直, 一定 are not measure words in the dictionary and never split. Every numeral + measure CC-CEDICT keeps whole after 一 (34) is judged in `R9_COUNT_WORDS` with the reason: 32 split as judged; 一员大将 and 一面镜子 keep their word (their English, "a member", "one side", reads as a count), so 一面镜子 shows "one side". A number before 口 + a thing counts mouthfuls (`splitMouthful`: 喝了一口水 is 一 口 水, not 一 + 口水 "saliva"; only 口, since other measures start everyday words that follow a number whole: 两方面, 三年级). A verb said twice before its verb + object word gives the second copy back (`splitDoubledVerb`: 通通风 is 通 + 通风 "to ventilate", not 通通 "all" + 风), only when the object does not act on its own (偷偷看, 天天吃 stay); the streaming hold covers it like the round-9 splits. Kept whole as CC-CEDICT has them (decided, not changed): verb + object set phrases such as 回老家, 打游戏, 打电话. Their English is right and idiomatic, and no offline signal told the composed ones (回老家, 看医生) from idioms of the same shape (走后门, 炒鱿鱼, 拍马屁); 老家 and 游戏 still have their own cards wherever they are said alone.
- **Round 7** (council round 7, A-3, and the backlog). Numbers (`numberValue`, `mergeNumerals`): a run of numerals is one number only as far as it reads as one, the longest start that does, and the rest is read the same way (三千五一个月 split as 三千五一 + 个 + 月, now 三千五 + 一个 + 月; 三千八两百块 is 三千八 + 两百 + 块; 一百一一斤 is 一百一 + 一 + 斤). A digit after 百 or 千 counts the next unit down, as it is said (两百八 280, 三千五 3,500, 一万二 12,000), 零 skips units (一百零五 105), and two neighbouring digits say a range (五六十 50–60, 十五六 15–16, 两三百 200–300). A count runs on into a word (`splitCountFromWord`) and 十分 after a count is points (`splitCountedPoints`) only when the numerals before still make one number with it (一万二 + 一个 stays; 三百 + 十分 is not 三百十 + 分). Ordinals (`mergeOrdinal`): 第 or a 第 word and the numerals after it are one number, 第二十一 "21st" (it split as 第二 + 十一); 第 + 几个 is 第几 + 个, 好 + 几个 is 好几 + 个 "several". After a count a time unit + 前/后/内 is the unit and when (`splitCountedTime`: 两年前 split as 两 + 年前 "by the end of the year", 三天后 as 三 + 天后 "female superstar"); 点 after a count is o'clock with the word after it on its own (`splitOClock`); a decimal said with 点 before a unit is its digits (`splitDecimal`: 三十七点五度 split as 三十七 点 五度 "five degrees", 一点五倍 as 一点 "a bit" 五 倍); a price per unit after a money unit, 两块五一斤, is 五 + 一 + 斤, not 五一 "May Day". A degree word + 好 + something done, ending its clause, says how easy it is (`splitEasyTo`): 他挺好说话的 split as 挺好 "very good" + 说话 and is 挺 + 好说话 "easy to talk to" (the build adds 好说话); the degree word and 好 part when they are one word (挺好, 很好, 不好, 不太好), and 好 joins the deed when the dictionary has the pair (好用, 好办) or stands as "easy to" (很好找, 不好买, 这条路不好走, where 好走 is the farewell only after nothing that says how: 一路好走, 您好走 keep it). 天气很好出去玩吧 keeps 很好: more is done after 出去.

**Words that are words only as a clause of their own** (`META_FLAG_ALONE`, `Dictionary.isAlone`): 好的 "OK", 知道了 "got it", 对了 "by the way", 有了 "got it!", 那是 "of course", 是的 "yes", and the greeting 你好 (round 2: 你好厉害 is 你 好 厉害 "you're so good", not "hello" + 厉害; 你好吗, 你好啊 and 你好，我是… keep it whole). When the clause (a run of Chinese characters between punctuation) holds anything besides the word and particles, the splitter runs again without them: 好的 is one word in 好的。 and 嗯好的, but 好的东西 is 好 的 东西, 我知道了 is 我 知道 了, 你说对了 is 你 说 对 了, 那是什么 is 那 是 什么. A live revision that resumes inside a run counts the kept words before it as part of the clause. A separate 了 counts as something besides the word (round 4B): 了 says something changed or got done, which a set phrase cannot take, so 你好了吗 is 你 好 了 吗 "are you ready / better?", not "hello" + 了 吗 (知道了 and 对了 hold their 了 inside the word). A form of address before the greeting 你好 is not something besides it (round 6, `isAddressWord` in `segment.ts`): a surname, 小/老, a title (老师 阿姨 姐 …), a word for family or friends (妈 宝贝 小哥 大家 …), or words that only say which one before one of them (快递小哥, 保安叔叔: no pronoun, no 的, nothing done), so 李姐你好, 阿姨你好, 王老师你好 and 快递小哥你好 keep 你好 "hello"; 我老师你好 and 他你好 split as before. CC-CEDICT has no 好的; the build adds it (`EXTRA_ENTRIES`).

### Pronunciation in context

- Multi-reading characters take the reading of the word they are in (银行 háng, 睡觉 jiào, 长大 zhǎng, 还是 hái). On their own they are resolved from neighbours: 得 dé "to get" before 了 and something after it, when what comes before is not a verb (你得了多少分, 他得了感冒, 我女儿得了奖; round 5B); 得 děi after a pronoun or 就/还/也/都 and before a verb, and (round 4B) before something to be done (a word whose everyday sense is "to …", or 先, 马上, 把 … that lead into one) when it opens its clause (得叫人来修) or follows a thing pointed at (这个得修, 这些碗得洗, 我的车得修: a demonstrative, a measure, a number or 的 before the subject), else de, which follows a verb or a quality (跑得快, 急得哭了). Round 6 (replacing round 5's list of chores): after a bare thing as the subject, 得 before anything done is děi (碗得消毒, 车得开走, 窗户得关上, 猫得打疫苗了, 狗得出去遛遛, 电费得在网上交, 这个得多放点盐), since a thing cannot be so anything that it does something. Something done is a word whose everyday sense is "to …" or one that leads into it (先, 马上, 重新, 多放 …), a word with a "to …" sense among its first two (检查 "inspection; to examine", 喂 "hey; to feed", 加油), a word that is a verb by its shape (热一下, 泡一泡, 盖好: a verb + 一下, said twice round 一, or a result right after it), or 还 ending its clause (huán, 书得还). It stays de when the word before is an action or a state: on the state list (气 急 累 饿 吓 高兴 …), or a quality or feeling by the English of its everyday sense (渴 "thirsty", 冷 "cold", 尴尬 "awkward", 烫 "scalding hot", 头疼 "headache": `QUALITY` in `annotate.ts`, one word or a word and its degree); or when what follows is plainly a reaction (`isReaction`): a reaction of the body or the feelings by its English (哭, 发抖, 跳起来, 出汗), a degree (要命, 不行, 受不了), can or cannot (睡不着, 走不动, 说不出话), or a deed already done with more after it (扔了手机, 吃了三碗饭; 碗得洗了 is not one). An amount after a thing, a person, a demonstrative or nothing is děi "to need; to take" too (这得多少钱？, 做这个菜得两个小时). Attacked on three sets of generated and written sentences (scratch probes, reported with round 6). Set 1, which the rule was written against: 39 things × 63 deeds × 2 endings, 4,914/4,914 děi; 51 states × 40 reactions × 2 subjects, every 得 that stands alone de (the other 162 are 得 inside 懒得, 慌得, 吓得发抖, words of their own). Set 2, written after the rule, other words: 42 things × 45 deeds × 2 and 46 states × 35 reactions × 3 subjects; the round-5 list read 1,914/3,780 děi and 4,416/4,416 de; this rule's first run 3,432/3,780 and 3,936/4,692 de; then the English list of qualities was widened with the states its misses showed and the verb-by-shape rule added (盖好), 3,510/3,780 and 4,566/4,692, the misses left being 包裹 (its everyday sense is "to wrap up"), 网费 and 煤气费 (split as 网 费, 煤气 费: 费 "to cost"), and the states 冰 "ice", 潮 "tide", 难堪 "hard to take". Set 3, 74 whole household sentences written after that and not tuned: 72/74 (the round-5 rule: 52/74), missing 鸡蛋得冷藏 (冷藏 "refrigeration") and 药得饭后吃 (饭 后 split). Round 6B: a word is also a quality when a later sense is wholly one (冰 "ice" is also "(of an object) to feel cold", 潮 "damp; moist; humid", 难堪 "embarrassed"; one English word that also names a thing, 灯 "lamp; light", is not enough); a thing then 都/也/直 after 得 is a clause of its own saying how far it went, a reaction (冰得手都麻了, 哭得眼睛都肿了); something done is a word with a "to …" sense anywhere among its senses (冷藏 "refrigeration; cold storage; to keep … in cold storage", 鸡蛋得冷藏); and a time word, or a thing and 后/前/以后 …, before something done is when to do it (药得饭后吃, 作业得明天交, 房租得月底交). The three sets again (scratch probes copied from round 6, run before and after): set 1 4,914/4,914 děi and the same 3,998 de as before (the other 162 still words of their own); set 2 3,600/3,780 děi (包裹 is "parcel" first in the build now) and 4,830/4,830 de (冰, 潮, 难堪 right, and the 138 得 that the splitter had joined into 得手 "to go smoothly" in …得手都抖了 now stand alone and read de); set 3 74/74. What it cannot tell: there are no word classes, so a quality none of whose senses is on the list reads as a thing, a thing whose everyday sense is an action stays de, and 网费 and 煤气费 still split as 网 费, 煤气 费 (费 "to cost") and read de.
得多 or 得很 ending its clause is always de, "much (more)", "very": 这个好得多 had read děi since round 4B (the demonstrative rule above), found while checking this one; 长 zhǎng before 得/大/高 or in "…长了", else cháng; 还 huán before 给/钱/书 or a pronoun, before 了/完/清, or ending its clause after a word (你借的书还了吗, 钱还完了, 什么时候还？), else hái (hái always leads into something said: 你还没吃饭吗, 我还要); 觉 jiào after 睡/一/个/着 (睡不着觉); 只 zhī after a number or 这/那; 干 gān after 很/太…, in "noun 干了", or (round 5) ending its clause after 没/不 when the clause opens with a thing (碗还没干, 衣服没干呢; 我还没干 and 活还没干 stay gàn), else gàn; 地 dì before 了/上/下/里/拖/扫/擦, after 扫/拖/在 and (round 5) 把/被 and (round 6) the measures 块/片 (这块地 "this plot of land"), or opening its clause (我刚把地拖了, 地拖了吗？), else de (慢慢地走, 高兴地跳); 哪 nǎ "where" ending its clause (or before 了/呢/啊) after a verb of going or being (去哪？, 你在哪？, 放哪了), na (the particle) ending a clause after any other word; 过 guo (particle) after a verb, else guò; 着 zháo in 睡着了-type phrases and right after 不 or 得, where it is a result reached or not (睡不着 shuì bu zháo, 找不着, 睡得着; the aspect particle zhe follows a verb, never 不 or 得), else zhe; 了 liǎo after a verb + 得 (吃得了 "can finish it", round 5B), else le; 都 dōu; 缝 fèng "crack; seam" after a measure, 有 or 没 or ending its clause (开个缝, 门上有一条缝), else féng "to sew" (缝衣服; round 6, the round-6 blind set); 种 zhǒng "kind" after a count or 这/那, zhòng "to plant" after a pronoun, before 花/菜/树/地/草 or (round 6B) right before a result, a direction or an aspect (种上菜, 种下树, 种了花, 种在门口, 种好了).
- A surname in a name reads as the surname (round 5B, `surnameReading` in `annotate.ts`, asking `nameParts` in `segment.ts`): 曾老师 Zēng (not céng "once"), 老任 Rén (not rèn), 小肖 Xiāo (not xiào), 覃先生 Qín (CC-CEDICT's first surname reading of 覃; Tán is the other). These four are the only ones of the 110 whose surname reading differs from the everyday one; the others keep their reading in lower case.
- Tone changes, applied to both pinyin and respelling: 不 → bú before a fourth tone, bu in A-不-A questions (好不好) and between a verb and 着 zháo (睡不着 shuì bu zháo); 一 → yí before a fourth tone (and before 个), yì before other tones, yī when counting, in ordinals, at the end, and (round 5) ending a longer word (周一, 星期一, 统一, 唯一, 万一), yi in 看一看; third tone → second before another third tone inside a word, and across words after a one-syllable word (你好 ní hǎo, 我很好 wǒ hén hǎo, 只有我 zhí yǒu wǒ). Punctuation separates clauses.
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
- Meanings keep the literal and the real meaning apart: 你好 → literal "you good", meaning "hello". Without Gemini (round 9 fixes, council A4), `PhraseBank.meaning` takes, in order: a stored Gemini meaning; the English the phrase was heard with (`heardMeaning`: the latest logged line it was heard in that has a translation; the whole line's English when the phrase is the line, the part the transcript's aligner `alignFinal` puts under it when the phrase is one clause of the line, the sense the English picks when it is one word inside a clause: 不好意思 in 不好意思我来晚了 "sorry"); else one dictionary sense for the whole phrase: the phrase as one dictionary word, the same with particles at its end left out (走吧: 走 as that line says it), or a verb + 不/得 + its result says can or cannot (round 9: 睡不着 "can't fall asleep", literal "sleep not succeed"; `canOrCannot`). Otherwise nothing: meaning and literal are both "", since a word-by-word join read as a meaning ("do many (done)" for 做多了, "one rise a bit") was worse than none. What the speaking card shows under the reply (`SpeakCard`, `meaningOf`): the line's own English when the reply is the whole logged line; else a Gemini meaning; else the heard English for the phrase; else the whole-phrase dictionary sense; else no English line. For one dictionary word the literal is its parts' own short meanings (`partsLiteral` in `phrases.ts`; the parts are its characters, or for three characters and more its cheapest split into shorter words: 不客气 → 不 客气 "not polite"): a part one of the word's senses uses shows that sense, the shortest (碎 in 打碎 is "shatter"), others show their first; a word already said is not said again (吃饱 "eat till full", was "eat eat till full"; 谢谢 says "thank" once); a noun suffix says nothing (饺子, 桌子). It is "" when it adds nothing over the meaning shown, every word of it being in that meaning (喝茶 "drink tea" for "to drink tea", 还有, 桌子), and the screens then show no literal line. The surprises stay: 你好 "you good", 加油 "add oil", 东西 "east west", 马上 "horse on". `enrichPhrases` asks Gemini for literal, meaning, a usage note and 1–3 typical replies, and stores them (model, limits and measured quality: [Gemini](#gemini)). With no key, no network, an HTTP error, bad JSON or a timeout, it returns dictionary meanings instead, and the reason is in the Gemini call log.
- Replies: replies stored for phrases found in the last Chinese line from someone else (longest phrase first), then built-in household exchanges (谢谢 → 不客气, 你吃了吗 → 吃了 / 还没, …), then 好的 / 我听不懂 / 请再说一遍 when nothing matches. `suggestReplies` asks Gemini for the remaining slots when a key is set ([Gemini](#gemini)). Pinyin and respelling of every reply are computed offline.

### Search ranking (round 9 fixes)

Council round 9 A5 found vulgar, variant and unused entries high in English results ("milk" gave 奶子 4th and 湩 5th, "water" 溍 3rd, "thank you" 三克油, "turn off" 闗 関, "hungry" 饿鬼) and the household word missing ("spicy": 辣 not in the first 30). The dictionary build keeps these characters' senses but drops their "variant of" and "Japanese" notes, so the fix is at query time in `search.ts` (no rebuild; the CC-CEDICT sources are not on disk):

- `demotion(id)`: a word with any vulgar sense steps back 12 (`isVulgar`, and "booby"), whatever sense matched; a character with no HSK standing whose first reading and first sense are those of a character HSK words are written with steps back 14 (靣 and 麫 for 面, 稲 for 稻, 闗 and 関 for 关: the index of those characters is built on the first search that needs it, from the packed entries); any other character with no HSK standing that is almost never seen (cost ≥ 15) steps back 10 (湩, 溍). Senses that answer only as a joke step back 20 ("humorous": 三克油) and slang 6. "(loanword)" is no penalty: 咖啡 "(loanword) coffee" and 饭 "(loanword) fan" are answers.
- Matching: a gloss that says the query whole or names it more closely is an answer (对不起 "I'm sorry" for "sorry", 牛奶 "cow's milk" for "milk"), and so is a bracket that names it (辣 "hot (spicy)" for "spicy"); a plural query also searches its singular ("shoes" → 鞋).

Thirty English and fifteen sound-it-out queries were written before running (`R9_ENGLISH`, `R9_SOUND` in `search-ranking.test.ts`; 洗手间 was added as a right answer for "bathroom" and "toilet" after the first run). Rank of the household word, first → final: spicy >30 → 1, milk 9 → 1, shoes >30 → 1, sorry 4 → 1, bathroom 2 → 1 and toilet 2 → 1 (洗手间 counted), the other 24 English 1 → 1 (English first: 24/30 → 30/30). None of the reviewer's entries is in the first five any more (三克油 is 6th for "thank you", 関 6th for "turn off"). Sound-it-out: 12/15 first before and after; lah 3 (啦, 拉 before 辣), teeyen 3 (天 before 甜), yow shur 2 (要是 "if" before 钥匙): with no tone typed the commoner word said the same comes first, left as it is. Cost (Bun, this Mac, two runs): the first search 4–5 → 6–7 ms (the standard-character index), later searches median 0.3–0.4 → 0.4–0.6 ms, the slowest 2–3 → 5–6 ms (the first query that builds the index).

## Calm transcript

The learning core's half of `docs/design/calm-transcript.md`: the turn's one spotlight word and its gloss, the dots on a practising word's first appearance, the reading stage, everything the hold band needs in one call, the chunks a turn is shown in with a lead line and a secondary line each (10.17), turns in either language and in a mix of both (11), acknowledgements (11.11), each chunk's timing for the paragraph placement rule (12), and the quick view's sound line (14). Code: `calm.ts` (pure rules), `conversation.ts` (memory), `sense.ts` (meaning in a sentence), `chunks.ts` (chunks and translation alignment), `live.ts` (the live turn), `hant.ts` (Traditional → Simplified), `ack.ts` (acknowledgements), `sound.ts` (the sound line), `refine.ts` (Gemini), `words.ts` (display words), `readback.ts` (read-back text), `reactions.ts` (reactions inside a turn), wired in `core.ts`.

### The Live screen's use

```ts
// One LiveLine per turn. Pass the turn id so marks are right from the first word.
// A turn said in English (the owner today): `said: 'en'`. With speaker recognition, pass `side` too.
const line = learning.createLiveLine(turn.id, event.language === 'en' ? { said: 'en' } : undefined)

// Every engine transcript event for the turn, with its time on the engine's clock (turns on the time rules):
const at = event.timestampMs
if (event.role === 'source') line.updateSaid(event.text, { final: event.isFinal, at, segments: event.segments }) // what was said, any language or mix
else line.updateTranslation(event.session === 'en' ? 'en' : 'zh', event.text, { final: event.isFinal, at }) // EN's English, ZH's Chinese (by session)
// The engine's reaction events (a run of the other language inside the turn-holder's utterance):
learning.acks.reaction(reactionEvent, lineOf(reactionEvent.utteranceId)) // a reaction leaves what was said and becomes chunk.ack
// (The older pair still works: update() = the Chinese, updateEnglish() = the English, by what the line was created with.)

// At each sentence end of a roommate turn (cheap; does nothing once chosen):
learning.spotlight({ id: turn.id, speaker: 'S1', text: line.getSnapshot().text, line })
// When the level events show a silence inside the turn: its length (450 ms closes the chunk; 250 ms after 吗/呢/吧…).
line.pause(silenceMs, { at })
// When it is final: log it. The spotlight and the chunks are stored with the line.
learning.finalizeUtterance({ id: turn.id, time, speaker, language, text, translation, line })

// Drawing: by role, never by language.
const { chunks, side } = line.getSnapshot()        // side: 'roommate' (English leads) | 'owner' (Chinese leads)
for (const chunk of chunks) {
  // chunk.lead: the first, heavier line (the listener's language); chunk.secondary under it.
  // Either line: { language, said, text, partial (draw as not final), waiting (hold one line of `language`), done, words,
  //               settled (how much of text + partial is final for this chunk), stream, offset }.
  // Reveal word by word: displayWords(chunk.lead) → { id, text, start, end, settled, kind }[]; show a word once `settled`.
  // The Chinese line (lead for the owner, secondary for a roommate) carries the words: spotlight, dots, hold data.
  // The said line arrives first and is the anchor; a lead that is a translation fills its held line from above.
  // chunk.ack: { text: "oh no · seriously?", language, parts } — one quiet line after this chunk, or null.
  // chunk.timing: { openedAt, saidClosedAt, leadFirstAt, leadDoneAt, readMs, readBy, leadChars, leadLines } (section 12).
  const chinese = chunk.lead.language === 'zh' ? chunk.lead : chunk.secondary
  if (view.sound) drawSoundLine(soundLine(chinese.words, settings.spelling)) // quick view: one respelled line, tone per syllable
}

// Acknowledgements: every utterance update, with its voice-activity span, goes through the detector first.
const decision = learning.acks.update(
  { id: event.utteranceId, language: event.language, text: event.text, final: event.isFinal, speechStartMs: event.speechStartMs, speechEndMs, atMs: event.timestampMs },
  turnLine, // the utterance's own LiveLine once the screen made one (a turn); acknowledgements go into the turn-holder's
)
// decision.kind: 'turn' → show it as a turn; 'pending' → draw nothing yet and hold its voice; 'ack' → draw nothing (it is
// placed in the turn-holder's line as chunk.ack when that chunk closes). On a timer (every 100–250 ms):
learning.acks.tick(engineNowMs)
// Later changes (pending decided, an acknowledgement that grew or that the meaning check said was content):
learning.acks.subscribe((decision) => { if (decision.kind === 'turn' && decision.upgraded) openTurnUnder(decision) })

// At the pause after a roommate turn (1.5 s of silence): the gloss line.
const gloss = learning.turnGloss(turn.id) // { word, readings, respelling, meaning, chunk } | null

// Holding a word, and on every slide to the next one (pass the words of the line the finger is on):
const peek = learning.wordInLine({ id: turn.id, text: line.getSnapshot().text, words: chinese.words }, word.start)
// { state, readings, respelling, pinyin, meaning, saved, heard: { count, last } }

// After the conversation, in the background (never awaited by a screen):
void learning.refineLines()
```

`learning.understanding().stage` (the 80% reading stage) is still computed, but the design no longer uses it: the lead line is set by side (10.17), not by how much the owner knows.

History draws a conversation with `learning.viewConversation(utterances)`: per line `{ id, words, chunks }` with the same `spotlight`, `dots` and `chunk` fields, the chunks' stored English, and the gloss meaning as it appeared (`utterance.spotlight.meaning`).

### Calls

| Call | Returns | Notes |
| --- | --- | --- |
| `createLiveLine(id?)` | `LiveLine` | `id` is the turn id (optional; the line is named when logged otherwise). |
| `line.update(text, { final?, at? })` | `LineSnapshot` | The turn's Chinese: what was said (default), or ZH's translation for a line created with `said: 'en'`. `final` closes the last chunk. |
| `line.updateEnglish(text, { final?, at? })` | `LineSnapshot` | The turn's English: EN's translation (default), or what was said for a `said: 'en'` line. Re-uses every `WordView`; only chunk objects change. |
| `spotlight({ id, speaker, text, final?, line? })` | `Spotlight \| null` | `{ word, start, end, chunk, reason }`. Considers complete sentences only until `final`. Once chosen for an id it never changes, also after restarts and after the owner learns the word. Sets `spotlight` on the line's word. The owner's turns never have one. |
| `explainSpotlight(turn)` | `SpotlightDecision` | The same decision with each rejected word and why (`name`, `number`, `filler`, `known`, `practising`, `too-long`, `rare`, `resting`), or `none: 'spacing'`. Chooses nothing. For tuning. |
| `turnGloss(id)` | `Gloss \| null` | For a logged roommate turn with a spotlight: `{ word, start, end, chunk, pinyin, respelling, readings, meaning, meaningSource }`. The meaning is fixed the first time it is read with a translation. |
| `wordInLine({ id?, text, translation?, words? }, start)` | `WordInLine \| undefined` | The word containing offset `start`: `state`, `learnable`, `particle`, `readings` (per syllable: pinyin, respelling, tone), `pinyin`, `respelling`, `meaning` and `meaningSource` in this sentence, `saved`, `heard: { count, last: { utteranceId, time, speaker } \| null }` (the latest other line). Pass `words` from the live snapshot so offsets match. |
| `understanding()` | `Understanding` | `{ share, words, stage, since }`, below. |
| `viewConversation(utterances)` | `LineView[]` | History's lines with marks and chunks. Pass a conversation or a day, oldest first. |
| `createLiveLine(id?, { said?, side? })` | `LiveLine` | `said: 'en'`: `updateEnglish()` is what was said and `update()` is ZH's Chinese (the owner's English turn). `side`: whose turn, once speakers are recognised; otherwise the first chunk's language decides (`zh` → roommate, `en` → owner). |
| `line.updateSaid(text, { final?, at? })` | `LineSnapshot` | What was said, in either language or a mix. Traditional characters become Simplified first. `at`: when it arrived (engine clock); with it the 10.4 time gate applies, and `chunk.timing` uses it. Chunk breaks do not depend on it. |
| `line.updateTranslation('en' \| 'zh', text, { final?, at? })` | `LineSnapshot` | EN's English goes over the chunks said in Chinese, ZH's Chinese over the chunks said in English, each in order. |
| `line.pause(gapMs?, { at? })` | `LineSnapshot` | Rule 3: a silence of 450 ms closes the open chunk when it stands alone (4 ems, or 3 English words). Rule 4: 250–449 ms closes it after a sentence-final particle (吗 呢 吧 啊 呀 嘛 啦). No `gapMs`: a long pause (as before). |
| `line.settled` | `boolean` | What was said and every translation it needs are final (ZH's Chinese is waited for only once some has arrived). |
| `line.addAck`, `line.upgradeAck`, `line.currentChunk()` | | Used by `learning.acks`; the screen does not call them. |
| `line.feeds` | `'zh' \| 'en'` | What `update()` carries for this line. |
| `learning.acks` | `AckDetector` | `update(utterance, line?)`, `tick(nowMs)`, `subscribe(fn)`, `decision(id)`, `settle()`. See [Acknowledgements](#acknowledgements). |
| `soundLine(words, spelling?)` | `SoundLine` | The quick view's "How it sounds" line for a Chinese line's words: `{ words: { start, text, pinyin, syllables: { text, tone }[] }[], text }`. Cached per words array. |
| `toSimplified(text)` | `string` | Traditional → Simplified, character for character (offsets unchanged). The same string back when there is nothing to change. |
| `line.updateSaid(text, { final?, at?, segments? })` | `LineSnapshot` | `segments`: the source event's text by spoken language. With the engine's reaction events (`learning.acks.reaction`), a reaction inside the turn is taken out of what was said (see [Reactions inside a turn](#reactions-inside-a-turn)). |
| `line.reaction(run)` | `LineSnapshot` | The engine's decision about one run of the other language in this turn. Called by `learning.acks.reaction`. |
| `line.translationText(language)` / `line.readBack(language)` | `string` | A translation stream as kept (read-back dropped) / the text dropped as read-back. See [Read-back text](#read-back-text). |
| `learning.acks.reaction(event, line?)` | `AckDecision` | The engine's `ReactionEvent`: `reaction` → `kind: 'ack'` (placed in `line`, then the meaning check); `pending` → `'pending'`; `turn` / `embedded` → `kind: 'turn', inline: true` (`embedded: true` for a word such as Costco): it stays in the sentence and no turn opens. |
| `displayWords(chunkLine)` | `DisplayWord[]` | The line's words for the reveal, with stable ids and `settled`. Cached per line object. See [Settled text and display words](#settled-text-and-display-words). |
| `wordUnits(text, language, tokens?)` | `WordUnit[]` | The same units for any text (a logged line): pass `learning.split(text)` for Chinese. |
| `refineLines(ids?)` | `Promise<number>` | Gemini, after the turn: each word's meaning in its sentence and the English per chunk, stored with the line (`meanings`, `chunks`). Default: lines logged since the last call. 12 lines per request (`REFINE_BATCH`), 3 requests at once (`REFINE_CONCURRENCY`). Lines whose request failed stay pending and are sent again on the next call. Never rejects; without a key it sends nothing. Returns the number of lines updated. |

Pure functions and constants for tests and tuning: `decideSpotlight(tokens, facts, chunkOf?)`, `spotlightCooldownMs(times)`, `nextReadingStage(stage, share, words)`, `sameConversation(previous, next)`, `splitConversations(utterances)`, `completeSentencesEnd(text)`, `meaningInSentence(dictionary, tokens, index, translation)`, `Chunker`, `EnglishAligner`, `TranslationAligner`, `chunkFinal(text, tokens, language?)`, `alignFinal`, `alignTranslation`, `chunkIndexAt`, `emWidth`, `countChars`, `CHUNK_RULES`, `READING`, `readingMs`, `finishedChunk`, `decideByBehaviour`, `endsWithQuestion`, `ackSize`, `ackPrompt`, `habitKey`, `ACK_RULES`, and the `SPOTLIGHT_*`, `READING_*`, `UNDERSTANDING_*`, `CONVERSATION_GAP_MS` constants.

Stored with each logged line (`Utterance`): `spotlight` (the pick with its `reason`, its `chunk`, and the gloss `meaning` once shown; `null` when the roommate turn has none; absent on the owner's lines and older lines), `chunks` (`{ start, end, english, joined, said?, chinese? }[]`; `said: 'en'` with `chinese` for a chunk said in English inside a Chinese line, whose Chinese is ZH's and not in the line's text), `meanings` (Gemini's, keyed by word start). `log.update(id, patch)` accepts these fields. `log.lastByWord(word, exceptId?)` reads one index entry from its end.

### What a conversation is

A run of utterances on one local day with no gap over 10 minutes (`CONVERSATION_GAP_MS`) between consecutive starts. `sameConversation` and `splitConversations` are the one statement of this rule; History's `CONVERSATION_GAP_MS` in `src/screens/history/model.ts` has the same value and should import it from the core. The current conversation is rebuilt from today's log after a restart or a deletion.

### The spotlight rule

For a roommate turn, at most one word:

1. **Candidates**: learnable words (never particles, numbers or Latin), and not a name (proper noun or surname-first entry), a numeral or numeral + classifier, or a filler (嗯 呃 那个 就是 …). State `new` or `heard` (never known or practising). 1–3 characters. Common (dictionary cost ≤ 11.25, about the 5,000 most common words) or at the owner's HSK level + 2 (`hskLevel` option, default 0), unless it has been heard at home before (a household word is always eligible). Not resting.
2. **Rank**: content words before grammar words (pronouns, 是 在 有, adverbs, prepositions, conjunctions, position words: the English beside them already says them); then heard at home most (capped at 5 lines); then most common; then shortest; then earliest in the turn.
3. **Resting** (never the same word again and again): after its 1st, 2nd, 3rd and later spotlights a word rests 1, 3, 7 and 14 days. So it is never repeated within a conversation or a day.
4. **Spacing**: in a conversation, 3 roommate turns pass with no spotlight after each one (at most one in four roommate turns).
5. **When**: at the first sentence end of the turn; if nothing qualifies, at the next; at the latest when the turn is final. Then fixed.

Deterministic for the same history and time. A decision costs a median 11–22 µs for a 34-character turn (Bun; p99 29 µs at load average 3, up to 0.5 ms at load average 15), once per finished turn.

Measured on four hand-written 30-turn household conversations (15 roommate turns each, `fixtures/household-conversations.ts`):

| Learner | Spotlights per conversation | Words |
| --- | --- | --- |
| Beginner, first conversation ever | 4, 4, 4, 4 | 回来 做 买 不错 · 安排 放 派 行 · 钱 转 换 找 · 吃饭 便宜 字幕 分钟 |
| Intermediate (HSK 1–3 known, after a week of household history) | 4 | 回来 五花肉 还有 热水器 |

So a 30-turn conversation shows about 4 accented words, and a screen (two or three roommate turns) shows at most one. The count is set by the spacing, not the learner: an intermediate learner still gets four, but they are household words (五花肉, 热水器) instead of beginner words. "Often none" happens on short exchanges and at intermediate level when the remaining words are rare; it does not happen in a long beginner conversation.

### Meaning in this sentence

`meaningInSentence` (used by `wordInLine`, `turnGloss`): one line, at most 28 characters.

1. Particles by position: 了 "(completed action)" inside a clause and before 吗/没 (你吃饭了吗？), "(so…!)" after 太 (太贵了), "(about to happen)" after 快/要 (快过期了, 要下雨了), "(change: now)" at a clause end otherwise; 的, 吗, 呢, 吧, 着, 过, 得, 地 …
2. Right after a verb, a result or direction complement: 完 "(finished)", 好 "(done; ready)", 到 "(reached; managed to)", 掉 "(away; off)", 住, 错, 光, 坏, 满, 开, 上 "(on; closed; up)", 下 "(down)", 走, and after a verb of moving or carrying 来 "(here; this way)", 去, 回, 进, 出, 起. A verb is a learnable word whose everyday sense starts "to …", not a helping or mental verb (要来 is "want to come").
3. Context rules for about 60 common words with several uses (要 想 会 还 就 点 打 开 关 好 多 对 给 在 到 上 下 快 一直 也 又 都 才 再 再说 把 被 让 跟 等 过 那 可 看 用 菜 回 没 叫 还是 到底 …): the neighbouring words and the translation choose. 快 before a verb and 了 is "about to; almost"; 一直 before 没/不 is "never; all along"; 还 before 行/好/可以/不错 is "fairly; pretty", after 比 "even (more)"; 再 after 等一下/先/吃完 is "then (after that)"; 开 after 水/汤 with 了 is "to boil"; 都/也 after 一点/什么/谁 before a negative is "(not) at all", 都 before a number and 了 is "already"; 在 before a verb is "(doing: -ing)"; 上/下 before 个/次/星期 are "last"/"next"; 等 opening a clause that goes on with 再/就 is "once; when".
4. Otherwise the sense of the reading used here whose words appear in the translation (with simple stemming: "made" matches "to make").
5. Otherwise the dictionary's first usable sense (skipping bound, literary, surname, variant and classifier senses, senses that live only inside set words, "used mostly in …", and, round 5, vulgar senses, which no step shows), or two short synonyms when they fit. Round 4: the second is added only when CC-CEDICT gives both in one sense ("to buy; to purchase") or they share a word root ("to analyze; analysis"); see [The short gloss (round 4)](#the-short-gloss-round-4). 火 is "fire", never "fire; urgent"; 外面 "outside", never "outside; surface"; 水 "water", never "water; to swim".

A measure word right after a number or 这/那/哪/每/几, with a thing or nothing after it, shows what one of it is when the dictionary has a unit sense (那双鞋 "pair", 一件衣服 "item", 两瓶啤酒 "bottle", 一杯水 "cup"), else what it counts (这本书 "(measure: books)", 这辆车 "(measure: vehicles)"). This comes before the translation and the first sense. Round 6: after 这/那 the word must have a thing after it, not something said of it (这间房 "(measure: rooms)", but 这水太烫了 "water", 这床很舒服 "bed", 这票多少钱 "ticket"), since the build now keeps measure senses (see [Dictionary asset](#dictionary-asset), "Round 6").

Before any of these, a person's name: 小 or 老 + a common surname (小林, 老王, 小李, 小王家, 小韩) shows "Xiao Lin (a name)" on the whole name or on each half when the splitter leaves it in two (see "Round 3" and "Round 3B" below); a common surname before a title (谭先生, 王老师, 陈阿姨) shows "Tan (a name)", and the title what it means there (先生 "Mr.", 太太 "Mrs.", 阿姨 "auntie (polite address)"; round 5B below).

Context rules added in round 3B: 倒 dào before a thing is "to pour out; to empty" (倒垃圾, 倒杯水), before a verb or a word that starts with a degree word or a negation "actually; though" (这个倒不错, 我倒觉得); 点 right after a verb is "a little; some" (买点菜, 多穿点) unless the English says "order"; 菜 after 买 (点) is "groceries".

**Everyday first senses.** The 300 most heard words (the dictionary's own subtitle-count costs) were each checked by hand on 2026-12-07: where CC-CEDICT's first sense is not what the word most often means in speech, the build puts the everyday one first (`SENSE_OVERRIDES` in `tools/dict/build.ts`, about 90 words): 才 "only then; just" (was "ability"), 别 "don't" (was "to leave"), 后 "after" (was "empress"), 当 "to be (a role); when" (was "ding dong"), 被 "passive marker: by" (was "quilt"), 告诉 gàosu "to tell" (was gàosù "to press charges"), 钱 "money" (was "coin"), 一起 "together", 一直 "all along", 不会 "won't; can't", 不错 "not bad", 当然 "of course", 过来 "to come over" (was "see 过来"), 关 "to close; to turn off" (was "mountain pass"), 里 "in; inside", 门 "door". That first sense is also the word's short gloss everywhere (word cards, search). Round 3B (2026-12-08) checked the next 300 the same way (rank 301 to 600 by cost) and moved the everyday sense first for 24 more: 穿 "to wear; to put on" (was "to bore through": CC-CEDICT lists "to wear" fourth, and the four-sense, 140-character limit dropped it), 倒 dào "to pour out" (was "to invert"), 刚 "just" (was "exactly; precisely"), 话 "words; what someone said" (was "dialect"), 啥 "what" (was "dialectal equivalent of 什么"), 挺 "quite; very" (was "straight"), 好好 "well; properly", 家伙 "guy" (was "household dish"), 宝贝 "darling; baby", 太太 "wife; Mrs.", 根本 "(not) at all", 确定 "sure", 不管 "no matter", 担心 "to worry", 帮助 "to help", 关于 "about", 愿意 "to be willing", 拜托 "please!", 作为 "as", 主意 "idea", 特别 "very; especially", 大概 "probably", 绝对 "absolutely", 由 "by; from"; and 妻子 reads qīzi "wife" (`WORD_DEFAULTS`), not qīzǐ "wife and children". Seen and left as they are: 正 "straight", 成 "to succeed", 便 "plain", 呆 "foolish", 待 dài, 连 "to link", 拍 "to pat", 不到, 好不, and subtitle-markup words such as 黑体 "sans-serif typeface". Words that are one only as a clause of their own (好的 "OK; sure") and preferred splits (不想) are in [Word splitting](#word-splitting).

Hand-checked sets (`fixtures/meanings.ts`, 1,248 word-in-sentence cases, 237 of them added in round 7; `sense.test.ts`). The first two number columns are the score when the set was first measured; the next two are now, after round 9 (2026-12-15, `REPORT=1 bun test src/core/__tests__/sense.test.ts`; rounds 8 and 9 changed no score), so a regression shows:

| Set | First measured, with the translation | Without | Now, with the translation | Without | First gloss alone (now) |
| --- | --- | --- | --- | --- | --- |
| Dev (rules written against it) | 59/59 | 58/59 | 59/59 | 58/59 | 38/59 |
| Test (written before the first rules, same author) | 62/62 | 61/62 | 62/62 | 61/62 | 49/62 |
| Blind (written after the first rules) | 42/42 | 42/42 | 42/42 | 42/42 | 35/42 |
| Round 1: the reviewers' cases and grammar uses (rules written against it) | 98/98 | 98/98 | 98/98 | 98/98 | 64/98 |
| **Round-1 blind** (132 cases written after the round-1 rules, measured once, untuned) | **116/132 (87.9%)** | **114/132 (86.4%)** | 119/132 (118/132 with the old target) | 118/132 (117/132 with the old target) | 97/132 |
| **Round-2 blind** (70 household sentences written after the round-2 rules, measured once, untuned) | **61/70 (87.1%)** | **58/70 (82.9%)** | 69/70 | 68/70 | 60/70 |
| **Round-3 blind** (78 household sentences written after the round-3 rules, measured once, untuned) | **66/78 (84.6%)** | **66/78 (84.6%)** | 78/78 (70/78 with the old targets) | 78/78 (70/78 with the old targets) | 69/78 |
| **Round-3B blind** (80 household sentences written after the round-3B rules, measured once, untuned) | **68/80 (85.0%)** | **67/80 (83.8%)** | 80/80 (70/80 with the old targets) | 79/80 (69/80 with the old targets) | 69/80 |
| **Round-4 blind** (84 household sentences written after the round-4 rules, measured once, untuned) | **77/84 (91.7%)** | **77/84 (91.7%)** | 79/84 | 79/84 | 74/84 |
| **Round-5 blind** (86 household sentences written after the round-5 rules, measured once; its errors fixed after) | **79/86 (91.9%)** | **75/86 (87.2%)** | 86/86 (81/86 with the old targets) | 86/86 (81/86 with the old targets) | 77/86 |
| **Round-6 blind** (85 household sentences, 100 cases, written after the round-6 rules, measured once; its errors fixed after) | **91/100 (91.0%)** | **90/100 (90.0%)** | 100/100 (95/100 with the old targets) | 100/100 (95/100 with the old targets) | 87/100 |
| **Round-6B blind** (120 household sentences in six groups of 20, written after the round-6B leftover rules, measured once; its errors fixed after) | **92/120 (76.7%)** | **86/120 (71.7%)** | 120/120 (111/120 with the old targets) | 120/120 (111/120 with the old targets) | 95/120 |
| Round-7 families (117 cases in seven families, written before running, rules written against them) | 40/117 | 30/117 | 116/117 (110/117 with the old targets) | 116/117 (110/117 with the old targets) | 47/117 |
| **Round-7 blind** (120 household sentences in six groups of 20, written after the round-7 family rules, measured once; its errors fixed after) | **97/120 (80.8%)** | **94/120 (78.3%)** | 120/120 (109/120 with the old targets) | 120/120 (108/120 with the old targets and pattern) | 97/120 |

Before this round the first three sets scored 59, 62 and 40/42 with the translation and 52, 55 and 37 without. Every case the reviewers listed is right: 快过期了, 一直没/不, 还行/还可以, 你吃饭了吗 (了), 一起, 钱, 好的, 过期, 等一下我们再吃 (再), 水开了 (开), 你好.

The round-1 blind set's 16 misses with the translation: 13 are the splitter keeping a longer dictionary word than the case named, whose own meaning shows and is right (打电话, 打游戏, 听不懂, 卖完, 买好, 收到, 等一会儿, 只有, 几个, 怎么了, 那个人, 不用谢, 着呢); 3 are wrong: 帮 in 你帮我拿一下 ("for someone", should be "to help"), 的 in 这是我的 ("(emphasis)", should be "'s; mine"), and 这个最好吃 split as 最好 吃 ("had better" + "to eat"; it is 最 好吃 "the tastiest"). Without the translation two more: 在 in 你在干什么 ("at; in": 干什么 is not glossed "to …") and 好 in 这个菜好咸 ("good", should be "so"). They were left as they are so the set stays blind; they are the next round's cases.

**R2-PREP:** the three wrong ones are fixed as rules, with their own test (`sense.test.ts`, "the round-1 blind misses"): 帮 is "to help" (a context rule: the English's "for me" no longer picks the "for someone" sense); 的 at a clause end right after a pronoun names whose it is, "('s: mine, yours…)" (是我昨天买的 keeps "(emphasis)"); and the splitter takes 最好 apart into 最 + 好X when 好X is a dictionary word that ends the clause (only particles after it: 这个最好吃, 这件最好看了), while "had better" before a verb phrase stays one word (你最好吃完再走, 你最好吃点东西). The set, no longer blind for these three: **119/132 with the translation, 116/132 without** (was 116 and 114); after round 2, 119/132 and 118/132 (好 in 这个菜好咸 is now "so"; the round-2 rules were written with that miss in view).

**Round 2 (R2-CORE): everyday meanings offline.** A reviewer's probe, reproduced with `meaningInSentence` and no translation before any change: 你好厉害 split as 你好 厉害 ("hello" + "terrible; intense"); 好咸 and 好多人 gave 好 "good" and 咸 "all; everyone"; 加油 "to add oil"; 辛苦了 "exhausting"; 慢走 "Stay a bit!"; 不好意思 "to feel embarrassed"; 水快开了 gave 开 "to open". Fixed as rules where a rule exists:

- **Splitting:** 你好 is a word only as a clause of its own (above), so 你好厉害 is 你 好 厉害.
- **好 as a degree word**, "so; very" (`isDegree` in `sense.ts`): before what is said of the subject, not before a thing. The word after 好 ends the clause (or is a verb of feeling: 好想你), it describes rather than acts (its sense is not "to …", except "to be …" and "to feel …"), and before 好 is a subject, not a verb, 是, a measure or a number (这个菜好咸, 你好厉害, 今天好热, 我好累啊; but 是好东西, 一个好地方, 这个好做). With nothing before it only a one-character word counts (好咸！, but 好主意！ stays "good"). 好多, 好少: "so (many; much)".
- **开 "to boil"** when 水/汤/锅/粥 stands anywhere before it in the clause and nothing follows as its object (水快开了, 汤还没开; 门开了 stays "to open").
- **咸 "salty"**: a build rule, not an entry. CC-CEDICT lists 咸 "all; everyone" and 鹹 "salty" as two lines that both simplify to 咸 xián; the build appended the second form's senses after the first and then kept four, so "salty" was dropped. Merged traditional forms are now weighed by how often the longer words written with each are heard, and one that outweighs the first form 4 times or more goes first (`mergeTraditionalForms`, `FORM_EVIDENCE_RATIO` in `tools/dict/build.ts`). Every first sense that changed was reviewed against the old asset (25 entries): 咸 salty, 药 medicine (was "leaf of the iris"), 云 cloud, 松 loose, 钟 bell; clock, 局 office, 幸 fortunate, 丰 abundant, 尸 corpse, 筑 to build, 准 accurate, 历 to experience, 当 lost "ding dong"; 苏 trades one rare sense for another. At lower ratios the reorders go wrong (游 "to walk" at 3.4×, 奸 3.0×, 熏 1.8×), and a first form in no heard word at all (喂, said on its own) keeps its place.
- **Phrases said to someone at home** take their everyday sense first (`SENSE_OVERRIDES`): 加油 "come on!; keep going", 不好意思 "sorry; excuse me", 慢走 "take care; bye", 辛苦 "hard; tiring", 厉害 "amazing; formidable". Their other uses are context rules: 加油 with 车/油/油箱 or "gas, fuel" in the English is "to refuel"; 不好意思 after a subject and before a verb is "too embarrassed to" (我不好意思问他; 不好意思打扰一下 stays "sorry"); 辛苦 + (pronoun) + 了 with no degree word is "thanks for your hard work" (辛苦了, 你辛苦了, 大家辛苦了; 工作很辛苦 stays "hard"); 厉害 after 得 or with "badly, severe…" in the English is "badly; severely" (疼得厉害).

**Round-2 blind set** (`BLIND3`, 70 everyday household sentences written after these rules, before any of them was run through the splitter or the dictionary; measured once, not tuned): **61/70 (87.1%) with the translation, 58/70 (82.9%) without**, the dictionary's first gloss alone 54/70. The misses with the translation: 7 are the splitter keeping a longer dictionary word than the case named (饿死, 喝茶, 敲门, 还有, 吃饱, 打碎, 用完); 淡 "insipid; diluted" is right but bookish for 这个汤太淡了 ("bland"); 来 in 我来洗碗 is "to come" (it is "I'll do it"). Without the translation three more: 刚 "exactly; precisely" in 他刚出去 (it is "just"), 晚 "evening; night" in 他每天都很晚回家 (it is "late"), and 起床 "to get out of bed", which is right but missed the case's pattern (/get up|rise/). They are reported, not fixed, so the set stays blind.

**Round 3 (R3-CORE): household meanings offline.** The reviewers' probe, reproduced with `meaningInSentence` and no translation before any change: 来 in 我来洗碗 "to come", 刚 in 我刚回来 "exactly; precisely", 晚 in 我来晚了 and 他每天都很晚回家 "evening; night", 水 "water; to swim", 小林 "Kobayashi", 老王 as 老 "prefix used before the…" + 王 "king or monarch". Each is now a test (`sense.test.ts`, "round-3 household meanings with no translation") and a rule:

- **来 "let me; I'll (do it)"** right after 我/咱 (我们/咱们: "let's; we'll (do it)") when a verb follows (我来洗碗, 我来帮你) or nothing but 吧/啊 (我来吧). 我来了, 我马上就来, 我们下次再来, 他来洗碗 and 他来北京了 stay "to come", and "come" in the English decides for "to come".
- **刚 "just (now)"** before a verb (我刚回来, 他刚出去, 我刚吃完饭); before a number "only just; barely".
- **晚 "late"** right after a verb of coming, going, rising or sleeping (来晚了, 起晚了), after a degree word (很晚, 太晚, 不晚), before 了 or 点, or before a verb (晚睡). 住一晚 keeps "evening; night"; 晚上 is its own word.
- **The short gloss** carries a second sense only when it is a synonym (step 5 above). Over every HSK 1–6 word on its own (4,983 words, old against new `sense.ts`), 71 short glosses lost their second sense and kept their first (the one other change is 老). Unrelated pairs gone: 水 water/to swim, 云 cloud/to say, 树 tree/to cultivate, 绿 green/to cheat on, 出口 an exit/to speak, 入口 entrance/to import, 所有 all/to have, 是 to be/correct. Related pairs also lost, a cost accepted (the first sense alone is right): 生活 to live/life, 死亡 to die/death, 游戏 game/to play, 练习 to practice/exercise.
- **Names.** 小 or 老 + one of the 110 most common surnames (round 5B counted the list: 110, not the 111 this line used to say) (the national surname ranking, a data list like the dictionary; the romanisation comes from the dictionary's "surname X" reading) is a name: 小林 "Xiao Lin (a name)" (the dictionary has 小林 only as the Japanese surname), 老王 and 小李 split in two show the name on both halves. Not a name when 小/老 describe a thing: after a number, a measure, 这/那, 的 or a degree word (一小张纸, 这个老房子), or when a one-character thing follows (小方桌, 小高个); words the dictionary has (小时, 小心, 老师, 老板, 小马 "pony") stay words. Checked on 77 phrases with 小 and 老 (words, descriptions and names, 12 of them names): no false name; 小王家 and 小韩 were missed until round 3B (below). The spotlight rule (`calm.ts`) asks the same `nameAt`, so it never offers 王 in 老 王 as a new word "king" (`sense.test.ts`).
- **老 on its own** (the dictionary keeps only its long prefix sense): before a verb "always; keep (doing)" (他老迟到, 老不回家), otherwise "old" (我老了, 太老了).

**Words the splitter keeps whole.** The round-2 blind set's seven splitter misses (饿死, 喝茶, 敲门, 还有, 吃饱, 打碎, 用完) were looked at one by one. Decision: showing the longer word with its own meaning is right for a learner, and the parts stay reachable. Reasons: each is a CC-CEDICT word whose meaning is the sentence's when the right sense is chosen; and the parts are one tap away, since the word sheet shows the character-by-character literal under the meaning (喝茶 "drink tea", 敲门 "hit door", 饿死 "hungry die", `phrases.ts` `dictionaryMeaning`). What was wrong was the sense or a neighbour, now fixed as rules: a verb + 死 word before 了 takes the sense without death in it (饿死了 "to be very hungry", not "to starve to death"); 还有 with something after it is "still have; there's still" (洗衣机里还有衣服), "and also" at a clause start or with "also" in the English; 了 after a two-character verb + result word (用完了, 打碎了, 吃饱了, 卖完了) is "(completed action)", as after 完 on its own (放不下了 is not: that is can/cannot). The seven `BLIND3` cases now name the whole word; the old targets are kept in comments, and the table gives both scores.

**Round-3 blind set** (`BLIND4`, 78 everyday household sentences written after these rules, before any of them was run through the splitter, the dictionary or the rules; scored once, not tuned): **66/78 (84.6%) with the translation and 66/78 without**, the dictionary's first gloss alone 56/78. Of the 12 misses (the same with and without the translation), 7 are the splitter keeping a whole word that is right by the decision above (关上, 拿走, 下雪, 找不到, 没电, 打扫卫生) or splitting one the case named whole (洗 衣服); counted by that decision the set reads 73/78 (93.6%). Five are wrong, reported and not fixed so the set stays blind: 倒 in 倒垃圾 "to invert" (it is dào "to pour; to empty"); 穿 in 多穿点 "to bore through" (the dictionary's first sense; it is "to wear"); 还 in 你借的书还了吗 "still" (it is huán "to give back": the reading rule looks only at the next word); 我去买点菜 split as 买 点菜 ("to order dishes"; it is 买 点 菜 "buy some groceries"); 他把门锁上了 split as 门锁 上 ("door lock"; it is 门 锁上 "locked the door").

**Round 3B (R3B-CORE, 2026-12-08): the round-3 blind set's five errors and two names.** Each was reproduced with `meaningInSentence` and no translation before any change, and each is now a test that fails on the round-3 code (`sense.test.ts`, "round-3B"; run against an export of commit 20570b6 it fails at its first line, 倒 "to invert"):

- 倒 in 倒垃圾: "to pour out; to empty" (a context rule, and 倒 dào's first sense in the build).
- 穿 in 多穿点: "to wear" (the build; see "Everyday first senses").
- 还 in 你借的书还了吗: read huán, "to give back" (the reading rule, [Pronunciation in context](#pronunciation-in-context)). This one rule lives in `annotate.ts`.
- 我去买点菜: 买 点 菜, 点 "a little; some", 菜 "groceries" (the splitter, [Word splitting](#word-splitting)).
- 他把门锁上了: 门 锁上 "to lock" (the splitter).
- 小王家: 小 王 家, "Xiao Wang (a name)"; 小韩: "Xiao Han (a name)". When the build's sense limit dropped a surname's "surname X" sense (韩 keeps "Han, one of the Seven Hero States…" and "Korea…"), the name comes from its proper-noun reading (Han2 → Han).

The round-3 blind set's other seven misses were the splitter keeping a whole word that is right by the round-3 decision, or splitting one the case named whole; those cases now name the word the splitter keeps (打扫卫生, 关上, 没电, 锁上, 拿走, 下雪, 找不到; 洗 for 洗衣服), with the old target in a comment, and the table gives both scores. The same change moved one round-1 blind case: 你把门锁上 named 上, which the splitter now keeps inside 锁上 "to lock" (118/132 with the old target, 119/132 with the new).

**Round-3B blind set** (`BLIND5`, 80 everyday household sentences written after these rules, before any of them was run through the splitter, the dictionary or the rules; scored once, not tuned): **68/80 (85.0%) with the translation, 67/80 (83.8%) without**, the dictionary's first gloss alone 59/80. Of the 12 misses with the translation, 9 are the splitter keeping a whole word that is right by the round-3 decision (吃药 "to take medicine", 还给 "to return something to", 在家 "to be at home", 带上门 "to close the door", 晾干 "to dry by airing", 天黑 "to get dark") or splitting into right words one the case named whole (忘 了, 尝 尝, 买 到 "(reached; managed to)"); counted by that decision the set reads 77/80 (96.3%) with the translation and 76/80 without. Wrong, reported and not fixed so the set stays blind:

- 睡不着 (CC-CEDICT has no such word) split as 睡 不 着 with 着 read zhe "(ongoing state, -ing)"; it is zháo "(manage to) fall asleep". The 着 zháo reading rule covers only 睡着了-type phrases.
- 困 in 我好困啊 "to trap; to surround"; it is "sleepy" (睏, a traditional form merged into 困 whose heard words do not outweigh 困's: the same mechanism as 咸 in round 2, below the 4× bar).
- 一会儿 in 我刚才睡了一会儿 "now...now..." with the translation (its "just now" matched that rarer sense); without the translation it is right, "a while".
- Without the translation only: 热 in 我把菜热一下 "hot" (it is "to heat up"). 发烧 "to have a high temperature" is right but missed the case's pattern (/fever/).

Seen while scoring, outside the cases' target words: in 你要的东西我买到了, 要 shows "about to" and 了 "(about to happen)" (it is "want" and a completed action; the 了 rule sees 要 earlier in the clause). Fixed in round 4, below.

**Round 4 (R4-CORE, 2026-12-08): the reviewers' household errors and the round-3B blind set's.** Each was reproduced with `meaningInSentence` and no translation before any change (the reviewer's probe `run/council/r4-probes/probe.test.ts`, and the round-3B set's misses above), and each is now a test (`sense.test.ts`, "round 4"; `dictionary.test.ts`, "merged written forms" and "a long sense has a short head"):

- 睡不着: 着 reads zháo, "(manage to; succeed)", with 不 unstressed (shuì bu zháo) and the respelling from zháo ([Pronunciation in context](#pronunciation-in-context)). 找不着 and 用得着 are CC-CEDICT words with their own reading.
- 困 in 我好困啊: "sleepy; tired". The cause was the merge of written forms (困 "to trap" and 睏 "sleepy", the mechanism that hid "salty"); see [Dictionary asset](#dictionary-asset), "Merged traditional forms". The same mechanism had undone round 2's 药 "medicine" (it read "leaf of the iris" again).
- 一会儿: "a moment; in a moment" whatever the translation says (a rule; "just now" in the English no longer picks "now...now...").
- 热 before 一下 or food, or after 把 in its clause: "to heat up; to warm up" (我把菜热一下, 我去热饭); 今天好热 and 天热了 stay "hot".
- 修: "to repair; to fix"; 刷: "to scrub; to brush"; 湿: "wet; damp" (build, everyday first senses).
- 轮到: "to be someone's turn". It showed "to be turn": the line left out a bracket that holds only whose it is ("to be (sb's or sth's) turn"). Such a bracket is now kept, unbracketed (`plainMeaning`).
- 外卖: "takeout" (it was "to provide a takeout or…"); the build gives every long sense a one-line head, below.
- Measure words after 那/这/一 or a number: 那双鞋 "pair" (it was "two; double"); see step 5 above.
- 的 right after 谁: "(whose: 's)" (是谁的？, 谁的手机).
- 你要的东西我买到了: 要 before 的 is "to want", and 了 no longer counts that 要 as "about to" (了 "(completed action)").
- 好 at the end of a clause after the thing alone (饭好了, 衣服好了): "ready; done" (the round-4 blind set's error, fixed after scoring); 响: "to make a sound; to ring" (it was "echo").

Opus's 30 household sentences from the round-4 review are a test of their own: every word the reviewer named, and the ones that were right, with no translation and no meaning cut off. The round-3B blind set's other ten misses were the splitter keeping a whole word that is right by the round-3 decision, or splitting one the case named whole; those cases now name the word the splitter gives (着 for 睡不着, 忘, 吃药, 还给, 在家, 带上门, 尝, 晾干, 买, 天黑), with the old target in a comment, and the table gives both scores. Without the translation 发烧 "to have a high temperature" is right but misses the case's pattern (/fever/); left as it is.

**Round-4 blind set** (`BLIND6`, 84 everyday household sentences written after these rules, before any of them was run through the splitter, the dictionary or the rules; scored once, not tuned): **77/84 (91.7%) with the translation and 77/84 without**, the dictionary's first gloss alone 73/84. Of the 7 misses, 5 are the splitter keeping a whole word whose meaning is right (这些 "these", 热水澡 "hot bath or shower", 淋湿 "to get soaked", 从来不 "never", 修好 "to repair"); counted by the round-3 decision the set reads 82/84 (97.6%). Two were wrong: 好 in 饭好了 "good" (it is "ready") and 响 in 门铃响了 "echo" (it is "to ring"). A set stops being blind once it is scored, so both were then fixed (above); the table's "now" columns include that. Seen while scoring, outside the targets: 快 in 快来吃 shows "fast; quick" (it is "hurry"); 了 after 淋湿 and 洗干净 shows "(change: now)".

**Round 4B (R4B-TIDY, 2026-12-08): seen in round 4 and not fixed then.** Each reproduced with `meaningInSentence` and no translation before any change, and each now a test (`sense.test.ts`, "round 4B"):

- 快 before a verb with no 了 or 要 in its clause is a command, "hurry; quickly" (饭好了，快来吃, 快去睡觉, 快走吧, 你快回来); it showed "fast; quick". With 了 after it, it is still "about to; almost" (快过期了, 车快来了); after a verb or 得, "fast".
- 了 after a result said right after its verb is "(completed action)": 淋湿了 (湿 is now a result word with 脏, 破 and 熟), 洗干净了, 摔破了; it showed "(change: now)". 天黑了 and 门开了 stay "(change: now)", and so does 了 after a modal (我得走了, 该睡觉了), which used to read "(completed action)" after 走.
- 得 děi "to have to": see [Pronunciation in context](#pronunciation-in-context); the respelling follows the reading.
- 你好了吗: 你 好 了 吗, 好 "ready; done" (see [Word splitting](#word-splitting)).
- 一块儿 / 一块: "together" before a verb or ending its clause (我们一块儿去吧, 跟我一块儿), "a piece" before a thing, "one yuan" before 钱. Found while reading the pointer change below: 一块儿 had shown "erhua variant of 一块", and would otherwise have shown 一块's "a piece; a chunk" everywhere.
- A first sense that only points at another entry is resolved at the build ([Dictionary asset](#dictionary-asset), "Pointer senses"): 等一会儿 shows "Wait a moment!" (it showed "erhua variant of 等一会"), 好玩儿 "amusing", 干吗 "what are you doing?; what for?…".

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79 (`REPORT=1 bun test src/core/__tests__/sense.test.ts`). No new blind set was written this round.

**Round 5 (R5-CORE, 2026-12-08): the round-5 reviewer's household errors.** Each was reproduced with `meaningInSentence` and no translation before any change (a probe of the sentences the reviewer named, `council/round5.md` A-3), and each is now a test (`sense.test.ts`, "round 5"):

- 地 in 我刚把地拖了: dì "floor; ground", not de "(-ly)" (the reading rule, [Pronunciation in context](#pronunciation-in-context)); 拖 with the floor in its clause is "to mop" (地拖了吗 too; 别拖了 stays "to drag").
- 等会儿 / 等会: words now (CC-CEDICT has 待会儿 and 等一会儿 but not these; `EXTRA_ENTRIES`). 等会儿, 等会, 等一会儿 and 等一会 before what will be done are "in a moment; later" (我等会儿再洗, 等一会儿我们吃饭), ending their clause "wait a moment" (你等一会儿。).
- 下周一: 下 + 周一 "next" + "Monday" (the splitter, [Word splitting](#word-splitting)); 一 ending a longer word keeps yī (zhōuyī; it was yì before 我 and yí before 倒); weekdays are written in lower case and are no longer names ([Dictionary asset](#dictionary-asset), "Round 5").
- 饭快好了: 好 "ready; done" with 快, 快要, 马上就, 还没 between the thing and it (饭马上就好了, 饭还没好, 我快好了); 了 after 马上就 is "(about to happen)". 饭 is "meal; food" (the build), "cooked rice" after a bowl of it (再来一碗饭) or with "rice" in the English.
- 烫: "scalding hot; very hot" (the build; 水太烫了, 汤很烫, 小心烫); before clothes "to iron", before hair "to perm".
- 装修: "to renovate; to fit out (a home)" (the build).
- 那: "that" (the build); "then; so" stays a rule (那我们走吧), and on its own before more is said it is "well then; so" (那，你明天来吗？).
- 得 after a bare thing: děi where it can be told ([Pronunciation in context](#pronunciation-in-context), with what it cannot tell).
- Found while testing these: 哪 ending a clause after a verb of going or being is nǎ "where" (下周末去哪？ showed "(emphatic sentence-final…)", 你在哪？ "which"); 这个好得多 read děi.

**Vulgar senses** (round 5). The app is for all audiences and the owner learns from housemates, so a vulgar sense is never a word's short gloss or a reading's first sense: the build moves it last and marks it "(vulgar)" for the word sheet, and a reading with nothing else leads with "(vulgar word)" (草 cǎo "grass"; its cào reading "(vulgar word) / (vulgar) to fuck"; 他妈的 "(vulgar word) / (vulgar) damn it!"). Vulgar means CC-CEDICT marks it "(vulgar …)" or "(taboo …)", or one part of a sense uses an English obscenity (lower case only: "Moby Dick" and 迪克 "Dick" stay; "pussy willow" stays). Only that part goes: 拉屎 "to defecate; to crap", "(vulgar) to shit". The line (`meaningInSentence`) never shows a vulgar part, from the dictionary or matched in the translation (`isVulgar`, `splitVulgar` in `sense.ts`; `markVulgar` in `tools/dict/build.ts`). Counted over the whole asset, the round-4B asset against this one: 122 entries had a vulgar sense (36 of them heard, cost below 14), 103 had a reading that led with one (23 heard: 草, 操, 屄, 妈的, 他妈的, 你妈, 我操, 卧槽, 鸡巴, 狗屁, 屁话, 拉屎, 贱货 …), and 59 a vulgar short gloss; now 96 keep a vulgar sense on the word sheet, every one marked and after every other sense, no reading leads with one, no short gloss is one, and 65 readings lead with "(vulgar word)". The 26 that lost theirs (each read) are words whose other senses now fill the build's sense limit, which comes before the vulgar ones: 25 rarely heard words that keep one sense (撕逼 "to have a catfight"; 狗改不了吃屎 and four other sayings show their "fig." sense) and 日, whose "(vulgar) to fuck" now falls past its four senses. `dictionary.test.ts` scans every reading for it. Left as they are: 我操 and 卧槽 show "WTF", and 王八蛋 "bastard" (insults that CC-CEDICT does not mark vulgar).

**Round-5 blind set** (`BLIND7`, 86 everyday household sentences written after these rules, before any of them was run through the splitter, the dictionary or the rules; scored once): **79/86 (91.9%) with the translation, 75/86 (87.2%) without**, the dictionary's first gloss alone 68/86. Of the 7 misses with the translation, 5 are the splitter keeping a whole word whose meaning is right (锁门 "to lock the door", 弄坏 "to break", 泡茶 "to make tea", 搬走 "to move out") or splitting one the case named into right words (多少 钱); counted by the round-3 decision the set read 84/86 (97.7%). Two were wrong: 干 in 洗碗机里的碗还没干 "to do; to work" (it is gān "dry") and 大扫除 split as 大 + 扫除 (CC-CEDICT lacks the word). Without the translation four more: 轮流 "to alternate" (right, but "to take turns" is what it means at home), 怎么 in 你今天怎么回来这么早 "how" (it is "how come"), 臭 in 这袋垃圾有点臭 "stench" (it is "smelly"), 开 in 这个灯怎么开 "to open" (it is "to turn on"). All six are fixed and tested ("round 5"): 干 gān ending its clause after 没/不 when the clause opens with a thing; 大扫除 an `EXTRA_ENTRIES` word; 轮流 "to take turns" and 臭 "smelly; stinky" first in the build; 怎么 with 这么/那么 later in its clause is "why; how come"; 开 with something that is turned on named before it (and no object after) is "to turn on". 袋 in 这袋垃圾 showed "pouch" and now shows "bag" (the build). The cases the splitter answers with a whole word now name it, with the old target in a comment, and the table gives both scores: 86/86 with and without the translation now (81/86 with the old targets).

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79; the round-4 reviewer's 30 sentences have no wrong meaning offline, as before. Every HSK 1–6 word and every word with a cost below 12 (9,333) was compared on its own, the round-4B tree against this one (`meaningInSentence`, no context): 33 short glosses or readings changed, each one listed above or a weekday's lower-case pinyin, and 等会儿 is one word.

**Round 5B (R5B-CORE, 2026-12-08): the second reviewer's meanings** (council round 5, Sol F6). Each was reproduced with `meaningInSentence` and no translation before any change, and each is now a test (`sense.test.ts`, "round 5B"; run against an export of HEAD 67834e6 both tests fail, the first at its first line, 你得了多少分 split as 你 得了 多少 分):

- 你得了多少分？: 得了 showed "all right!" and 分 "to divide; to separate". Now 你 得 了 多少 分: 得 dé "to get; to obtain" (before an illness, 他得了感冒, "to catch (an illness)"), 了 "(completed action)", 分 "points; marks" (the splitter and the reading rule above; 分 is a context rule). 分 after a number, 多少 or 几 is "points; marks", "minute" after o'clock (三点二十分, 现在几点几分？) and "fen (0.01 yuan)" after a money unit (三毛二分). Seen next to it and fixed: 我考了一百分 split as 一 + 百分 "percent" and 九十分 as 九 + 十分 "very" (the splitter, above); 考 showed "to check" (CC-CEDICT's four kept senses); it is now "to take (an exam); to test" unless the English says check or verify; 名 after 第一/第三 is "place (in a ranking)" (it showed "name").
- 草长得很快: 长得 showed "to look". Now 长 zhǎng "to grow" + 得 (the splitter above; 长 zhǎng on its own is "to grow", where it showed "to grow; chief").
- 谭先生, 邱先生: 谭 showed "to speak" and 邱 "mound" (variant senses: CC-CEDICT gives 谭 as a variant of 谈 and 邱 of 丘). Now any of the 110 common surnames right before a title (先生 太太 小姐 女士 老师 师傅 阿姨 叔叔 同学 老板 医生 大夫 经理 大哥 大姐 哥 姐 奶奶 爷爷 大爷 大妈; not 总: 钱总不够) is a name, "Tan (a name)", and 先生 after it is "Mr.", 太太 "Mrs.", 小姐 "Miss; Ms.", 阿姨 "auntie (polite address)", 叔叔 "uncle (polite address)", 师傅 "master (polite address)"; 你先生 keeps "gentleman; sir". Not a name: a count before it (一万先生); 向 and 于, which are also prepositions before a person, unless they open the clause or follow a verb (我向老师道歉 "towards"; 我找向老师, 向老师好 are names). 那个王老师 and 这位张先生 are names. One decision, `nameParts` in `segment.ts`, serves the reading, the meaning and the spotlight rule.
- The round-3 name rule checked against every surname (`sense.test.ts`, "every common surname"): all 110 × 7 titles × 3 sentences (谭先生来了。, 我找谭先生。, 谭先生，你好。) and 小/老 + each (小谭来了。, 老谭在家吗？, 我去找小谭。), 2,640 sentences. Before the change 310 were names: none before a title, and 小/老 failed for 11 surnames, because the dictionary has the pair as a word (小黄 "taxicab", 小马 "colt", 小于 "less than", 小白 "novice", 小龙 "snake", 小钱, 小康, 小牛 "calf", 老钱 "old money", 老赖 "debt dodger") or the splitter took the surname into the next word (小胡来了 → 胡来, 小向来了 → 向来). Four surnames read wrong inside a name (曾 céng, 任 rèn, 肖 xiào, 覃 tán; [Pronunciation in context](#pronunciation-in-context)). Now 2,640 of 2,640, each read as its surname. A 小/老 word the dictionary has is a name said of a person, and that word after a count, a measure, 是, 属, 点/一点 or 这/那, or before a number or a one-character thing (我买了一匹小马 "colt", 小于五 "less than", 他是个老赖 "debt dodger", 我属小龙 stays a word); on its own (小马, 小龙) it is now the name.

What it cannot tell: a surname before a title is always a name, so a word that is a surname too and modifies the title is read as one (no such phrase was found in the fixtures; 中文老师 and 历史老师 keep their words because the splitter keeps 中文 and 历史 whole). 长得 decides person against thing from the word right before it, so 她的头发长得很长 is growing and 她长得很胖 is looks; a subject further back is not seen.

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79, round-5 blind 86 / 86 (`REPORT=1 bun test src/core/__tests__/sense.test.ts`); the round-4 and round-5 reviewers' sentences pass as before. Every Chinese run in the HEAD test fixtures, the HEAD tests and the round-4 probe (2,369 strings, the HEAD export against this tree: splitter, reading and `meaningInSentence` with no translation) changed in 6: four with 王先生 (now "Wang (a name)" + "Mr."), 头发长了 (长 "to grow", was "to grow; chief") and 考 on its own. Every HSK 1–6 word and every word with a cost below 12 (9,333) compared on its own: 3 changed, 考 "to take (an exam); to test", and 小马 and 小龙 alone, now names. No new blind set was written this round.

Seen while checking, not fixed then (outside that round's cases): in 五块三毛二分 块 shows "lump" and 毛 "hair" (money units); 这次 次 shows "next in sequence"; 这道题 道 "road; path" (the measure for questions); 我属小龙 属 "category" (it is shǔ "to be born in the year of"); in 李姐你好 the greeting 你好 splits as 你 好 because the clause holds a name (the one-clause rule); a number token such as 一百 has no meaning line. All but the last are fixed in round 6 (below); the last in round 7 (a number token shows its value in digits).

**Round 6 (R6-CORE, 2026-12-08): very common phrases** (council round 6, A-1 and its item 8, and the backlog items above). Each was reproduced with `meaningInSentence` and no translation before any change (`run/council/r6-probes/core/probe.test.ts`), and each is now a test (`sense.test.ts`, "round 6"; run against an export of the tree before this round (commit c095af6) it fails at its first line, 老公 "eunuch"):

- 你老公回来了吗？: 老公 showed "eunuch" (lǎogong; CC-CEDICT's "eunuch" reading led because it has two senses, one a pointer). The build makes lǎogōng "husband" the default reading (`WORD_DEFAULTS`), so the line, the word sheet and the pinyin lead with it; the translation cannot pick "eunuch", because only the reading in use is matched.
- 我妈让我早点回家: 早点 showed "breakfast" (its only CC-CEDICT sense; "a bit earlier" is under 早点儿). The build gives it "a bit earlier; early" first, with "breakfast" kept as its second sense; the line says "breakfast" only for a thing eaten or bought: after a verb (买早点, 我给你买了早点), after 的/个/份/这/那, before what is said of it and not an action (早点在桌上, 早点好了, 今天的早点是包子), or with "breakfast" in the English. 晚点 before what is done is "a bit later" (我晚点回来); 火车晚点了 keeps "late; delayed".
- 保安: "security guard" first in the build (it showed "to ensure public security").
- Money after a count: 块 "yuan; kuai (money)" when 钱, a number, a smaller unit, 多/半 or nothing follows, or the English talks money (五块三毛, 三块钱, 两块五, 三块多, 多少钱？三块。, 便宜两块吧); "piece" before a thing, after 这/那, or when the clause cuts or breaks something (两块蛋糕, 这块地, 那块给他, 切成三块). 毛 and 角 after a count: "ten cents (0.1 yuan)". 一块 before a number, 毛 or 钱, or ending a clause that talks price (再便宜一块吧, 就差一块钱): "one yuan". 差 before an amount: "to be short (of)".
- 次 after a count or 这/那/每: "time; occasion" (这次我来, 那次, 这次考试; the build's first sense too: CC-CEDICT lists the measure last, as "classifier for enumerated events: time", and the four-sense limit dropped it); 这回, 下回: "time; occasion"; 三次 and 四次 now split ("third", "fourth" were dictionary words).
- 道 as a measure counts what follows it: 这道题 "(measure: questions)", 这道菜 and 一道菜 "(measure: dishes; courses)", 那道门 "(measure: doors; walls)"; 我们一道去 keeps "together". 题 is "question; problem" first in the build (it showed "topic").
- 我属小龙: 属 shǔ "to be born in the year of" (the build's first sense; CC-CEDICT lists it eighth); before anything that is not one of the twelve animals, 什么 or 啥, "to belong to; to be" (这房子属我).
- A greeting after a form of address: 李姐你好 keeps 你好 "hello" (see [Word splitting](#word-splitting)); 早 after one, or on its own, is "good morning" (王老师早, 大家早, 阿姨早, 早！, 你早), and 好 after one is "hello (greeting)" (张阿姨好, 大家好, 老师们好, 叔叔好, 保安叔叔好); a title or family word said to someone before a greeting is the way they are called (阿姨你好: 阿姨 "auntie (polite address)"). Only with nothing but a softener after (你妈妈好吗 asks how she is: "well; fine"; 老师好厉害 "so; very"; 你来得真早 "early"). 同学 is "classmate" first in the build.
- 碗得消毒: 得 děi "to have to" (see [Pronunciation in context](#pronunciation-in-context): the list of chores is replaced by a rule, attacked on three sets, with what it cannot tell); 气 before a manner 得 is "angry" (他气得扔了手机), 要命 after 得 "terribly; extremely".

Attacked with neighbours (longer and shorter sentences, other measures and money words, other greetings and the lines that follow them, other things and deeds): sentences printed with the probe and read, and every Chinese run in the old test fixtures, tests and the round-4 probe (2,142 strings, the c095af6 export against this tree, splitter, reading and `meaningInSentence` with no translation): 47 changed, each read: money (块 "lump" → "yuan" in 一百块, 两百块？, 才五块钱 …), 次, 号 ("number; day of the month"), 早点 before a verb (你要早点睡, 我们明天早点起床), 三次 split, 一口 "a mouthful" after 尝, 您好 and 曾老师好 "hello", 他气得 "angry", 擦 "to wipe", 出差, 岁 "years old" after a number; two were wrong and fixed before this was written (庄稼长得很好 read děi through the "a verb by its shape" rule until degree words were kept out of it; 哪家？ lost its measure until 哪/每 were kept out of the 这/那 rule). Every HSK 1–6 word and every word with a cost below 12 (9,331) on its own: 13 changed, each one listed in this section (属 擦 早 楼 次 题 保安 出差 半天 同学 早点 老公 要命). Seen and not fixed: 我们走好吗 shows 好 "(done; ready)" (a result after 走); T恤 splits as T + 恤 "anxiety"; 种上菜 splits as 种 上菜 "to serve food"; 急 in 我急得要命 shows "urgent". All four are fixed in round 6B (below).

**Round-6 blind set** (`BLIND8`, 85 everyday household sentences, 100 cases, written after these rules, before any of them was run through the splitter, the dictionary or the rules; scored once): **91/100 (91.0%) with the translation, 90/100 (90.0%) without**, the dictionary's first gloss alone 81/100. Of the 9 misses with the translation, 3 are the splitter keeping a whole word whose meaning is right (几天 "several days", 不舒服 "unwell", 一口, whose meaning was wrong, below), 1 a case written wrong (晚上好 showed "Good evening!" against a lower-case pattern), 1 a target the sentence does not hold as a word (打折, said 打完折), and 5 wrong: 岁 "year" (it is "years old"), 出差 cut off ("to go on an official or…"), 半天 "half of the day" in 我找了半天 (it is "a long time"), 缝 "to sew" in 你把窗户开个缝 (it is fèng "a crack"), 一口 "readily" in 你要不要尝一口 (it is "a mouthful; a bite"), and in 打完折 打 "to hit", 折 "to break". Without the translation two more: 擦 "to rub; to scratch" in 把桌子擦一下 (it is "to wipe"), 转 "to turn" in 我给你转了五十块 (it is "to transfer (money)"). Seen while scoring: 你比我大一岁 split as 大一 "first year of university" + 岁. All are fixed and tested ("round 6: the round-6 blind set"): 岁 after a count "years old", 大/小 with 比 before and 岁 after "older"/"younger", 出差 "to go on a business trip", 半天 "a long time; half of the day", 擦 "to wipe; to rub" (the build), 缝 by its place, 一口 after a verb of eating or drinking, 打 … 折 within three words "to give (a discount)" and 折 "discount (打折)", 转 with money "to transfer (money)", and the split of a quality + a count ([Word splitting](#word-splitting)). The cases the splitter answers with a whole word now name it, with the old target in a comment, and the pattern for 晚上好 ignores case: 100/100 with and without the translation now (95/100 with the old targets).

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79, round-5 blind 86 / 86; the round-4 reviewer's 30 sentences have no wrong meaning offline, as before.

**Round 6B (R6B-CORE, 2026-12-08): the leftovers of round 6.** Each was reproduced with `meaningInSentence` and no translation before any change, and each is now a test (`sense.test.ts`, "round 6B: family words …"; run against an export of commit d2b6225 it fails at its first line, 妈 "ma"):

- Family words said alone or after 我/你/他: 妈 showed "ma" (CC-CEDICT's first sense) and is "mom; mother" first in the build; 你妈 was one word, the curse, and is split by default (`PREFER_SPLIT`), so 你妈在家吗 is 你 妈 "your mom" (妈的 with a word after it is 妈 + 的, [Word splitting](#word-splitting)); 奶 showed "breast" and is "milk" first, "grandma (奶奶)" right after a pronoun (我奶说…); 婆 showed the slang "femme" and is "old woman; mother-in-law (husband's mother)"; 婶's one sense did not fit the line and now shows "aunt". 妈呀 on its own is "oh my!". Every kinship character was checked alone and after 我 and 你 (妈 爸 哥 姐 弟 妹 爷 奶 叔 姨 舅 婶 姑 伯 婆 嫂 姥 孙 儿 女 公): the others already showed the family member; 儿 alone shows its erhua note and 女, 公 their everyday senses ("female", "public"), left as they are, since 我儿, 我女 and 我公 are not said at home.
- 好吗 / 好不好 ending a clause after something proposed is "OK?" (我们走好吗, 你帮我拿一下好吗, 我们走，好吗？), even right after its verb, where 好 would otherwise be a result; not after can or will (你能写好吗 "done"), after 了 (你做好了吗), or after a person (他最近好吗 "well; fine") (`asksOk`).
- Words written with a Latin letter stay whole (T恤, A4纸, K歌, U盘, 唱K, 卡拉OK: [Word splitting](#word-splitting)). Two build faults lay under it: a reading whose pinyin starts with a capital was taken for a proper noun even when the capital is the word's own Latin letter (T恤 [T xu4]), so T恤, U盘, X光, B超 and five others were marked names (never learnt, never spotlighted), and K歌 with 56 other unheard words was dropped as a name nobody says. The first syllable of a character decides now ([Dictionary asset](#dictionary-asset), "Round 6B"). A4纸 is added (`EXTRA_ENTRIES`).
- 种上菜: 种 上 菜, 种 zhòng "to plant", 上 "(on; closed; up)", 菜 "vegetables" after 种 (the splitter and the reading rule).
- 急 said of a person is "anxious; in a hurry" (我急得要命, 你先用吧，我不急, 别急, 你急什么); 这个事情很急吗 keeps "urgent".
- 得 after a quality not on the list (冰得手都麻了), a deed glossed first as a thing (鸡蛋得冷藏) and when to do it (药得饭后吃): see [Pronunciation in context](#pronunciation-in-context), with what it still cannot tell. 冰 before a manner 得 is "ice-cold; to feel cold"; 都 after a manner 得 and a thing is "even; so much that" (冻得手都红了).

Attacked with neighbours: 60 sentences around each fix printed and read (other family words and the curses, 好吗 after requests, can, 了 and people, more Latin words in both orders and lower case, other verbs before 上/下 and other things after them, 得 before more deeds, times and reactions); they found five more, fixed before this was written: 你妈的手机 read 妈的 as the curse once 你妈 split; 他把树种在门口 split as 树种 "tree species"; 房租得月底交 read de until "end of the month" counted as a time; 拍X光 showed "to pat" (拍 before a photo, a scan or a video is "to take (a photo); to film", 拍个照's 照 "photo"); 饭好了没有 showed "good" (a 没有 tag after it is now the same as nothing). Every Latin-letter sentence above, with the other fixes' sentences (24 in all), was streamed through a live line one, two and three characters at a time and with a wrong last character revised each time, on both sides of the conversation: 192 runs, the same words as the whole text's every time once `certainEnd` stopped at `latinJoinStart` (before that, 卡拉OK split as 卡拉 OK on the owner's side), and `segment.test.ts` keeps that check. Every Chinese run in the d2b6225 tests, fixtures and the two reviewers' probes (2,343 strings, the d2b6225 export against this tree, splitter, reading and `meaningInSentence` with no translation): 30 changed, each read and each one of the fixes here (妈, 急, 包裹, 搬走, 滑, 取, 电, 卡, 找钱 …); four had been wrong before this was written and were fixed: 我找钱先生 read 找 "to give change" (钱 there is a surname), 搬上楼 lost 上楼, 很乐意 showed "content" (a "to be …" sense is already said of the subject), and 卡's meaning was cut off. Every HSK 1–6 word and every word with a cost below 12 (9,328) on its own: 7 changed (吸 妈 拧 电 包裹 定位 搬走), each listed in this section.

**Round-6B blind set** (`BLIND9`, 120 everyday household sentences in six groups of 20, written after the leftovers were fixed, before any of them was run through the splitter, the dictionary or the rules; scored once). First score, with the translation / without:

| Group | With | Without |
| --- | --- | --- |
| Kitchen and food | 16/20 | 15/20 |
| Money, rent and bills | 12/20 | 11/20 |
| Cleaning and repairs | 18/20 | 16/20 |
| Time, plans and visitors | 17/20 | 17/20 |
| Feelings, health and small talk | 14/20 | 14/20 |
| Phones, deliveries and transport | 15/20 | 13/20 |
| **All** | **92/120 (76.7%)** | **86/120 (71.7%)** |

Of the 28 misses with the translation, 9 are the splitter keeping a whole word whose meaning is right (转给, 垫上 "to pay for someone", 买一送一, 回老家, 吃坏, 累坏, 太好了, 骑车) or splitting into right words (尝 尝), and 3 are patterns written wrong (没事 "it's OK" and 怎么了 "What's up?" against lower-case patterns; 坐 "to take a seat" against /sit/); counted by the round-3 decision, with the patterns corrected, the set read 104/120 (86.7%). The other 16 were wrong: 下 in 可以下菜了 and 下饺子 "under; below" (it is putting food in to cook) and in 我下了地铁 (getting off); 平摊 "to spread out"; 退 "to retreat" (押金 is refunded); 找 "to look for" in 他找了我二十块钱 (giving change); 花 "flower" in 花了我两千多; 充 "sufficient" in 充钱; 味儿 "taste" in 有股味儿; 拧 "mistake" in 拧紧; 搬走 "to carry"; 取 "to take" in 取快递; 定位 "to orientate"; 卡 "to stop" in 网太卡了; 三十八度 split as 三十 + 八度 "octave"; 油 "oil" in 这个菜太油了; and without the translation 糊 "to paste" (饭糊了), 卡 "to stop" (my card), 滑 "to slip" (太滑了), 吸 "to breathe", 看 "to look at" (来看我), 离 "to leave" (离这儿不远), 包裹 "to wrap up". All are fixed and tested ("round 6B: the round-6B blind set"): 下 before a vehicle "to get off", before food "to put in (to cook)"; 糊 with food "burnt"; 油 after a degree word "oily"; 退 with a deposit, money or goods "to return; to refund"; 卡 "card" after 的/张/银行 or before 里/上, "laggy; slow" after a degree word or ending a clause about the phone or the internet; 找 before an amount of money "to give change" (not before a name: 我找钱先生); 花 before 了, money, an amount or time "to spend"; 充 before money or power "to top up; to charge"; 味儿/味道 after 股 or with 闻 "smell; odor"; 取 a parcel "to pick up", money "to withdraw"; 离 with 远/近 after it "from (distance)"; 看 a person after 来/去 "to visit"; after a degree word a word whose first sense acts and a later one describes shows the later one (太滑了 "slippery"; not a verb of feeling, and not a first sense "to be …": 很乐意 stays "to be willing"); 度 after a count "degree(s)", "kWh" with 电; a count runs on into a word (`splitCountFromWord`); and the build puts the everyday sense first for 拧, 吸, 搬走, 定位, 包裹, 平摊 and, seen while fixing 度, 电 "electricity" (it showed "lightning"). The cases the splitter answers with a whole word now name it, with the old target in a comment, and the three patterns are corrected: 120/120 with and without the translation now (111/120 with the old targets). `REPORT=1 bun test src/core/__tests__/sense.test.ts` prints the score by group.

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79, round-5 blind 86 / 86, round-6 blind 100 / 100; the reviewers' probes were run and read (`run/council/r4-probes/probe.test.ts`, and `run/council/r6-probes/core/probe.test.ts` on round 6's sentences): every word the round-6 reviewers named is right, and the round-4 probe shows what it showed at d2b6225 (the strings of both are in the 2,343 above).

Seen and not fixed: 第二十一名 splits as 第二 + 十一 (名 then shows "(measure: people)"); 妈呀，好可怕 shows 好 "good" (it is "so"); 端上菜来 shows 来 "to come"; 拿下手机 keeps 拿下 "to arrest". All four are fixed in round 7 (below).

**Round 7 (R7-CORE, 2026-12-08): families, not cases** (council round 7, A-3, and the backlog above). Each named case was reproduced with `meaningInSentence` and no translation before any change (划算 "to calculate"; 点 in 想吃什么随便点 and 我想点个宫保鸡丁 "a bit; o'clock"; 好 in 没睡好, 吃好了 "(done; ready)" and in 你好点了没 "good"; 挺好说话 split 挺好 + 说话; 两百八十, 一百零五 and 两百八 with no meaning and 三千五一个月 split 三千五一 + 个; 三块五, 十块零五 showing 五 "five"; 转 in 微信转你了 "to turn"; 网费, 煤气费 split with 费 "to cost"; and the four backlog items). Then each fix's family was written whole, sentences, English and patterns, before any of it was run (`R7_FAMILIES`, 117 cases), scored once, fixed, and scored again:

| Family | First, with the translation | Without | Final, with | Without |
| --- | --- | --- | --- | --- |
| Result complements after verbs (好 well or done, 好点 better, 拿杯水来, 拿下耳机) | 4/17 | 4/17 | 16/17 | 16/17 |
| Verbs that take another sense with food, money or an app (点, 转, 交, 扫, 刷) | 13/18 | 5/18 | 18/18 | 18/18 |
| Numbers and amounts (written out, abbreviated, money tails) | 0/16 | 0/16 | 16/16 | 16/16 |
| Fees (thing + 费) | 4/16 | 4/16 | 16/16 | 16/16 |
| Ordinals (第 + a count) | 3/16 | 3/16 | 16/16 | 16/16 |
| Degree word + 好 + verb, and 好 + a quality | 5/17 | 4/17 | 17/17 | 17/17 |
| Qualities the dictionary leads with an action (划算, 实惠, 值, 挤, 省事) | 11/17 | 10/17 | 17/17 | 17/17 |
| **All** | **40/117** | **30/117** | **116/117** | **116/117** |

Six final cases name the whole word the splitter gives, whose meaning is right (坐好 "to sit properly", 左转, 刷手机, 好人, 不划算), or the part the case named a word that no dictionary here has (费电 is 费 + 电, 费 "to use (a lot of)"); with the old targets the families read 110/117. The one left wrong: 门锁好了吗 splits as 门锁 "door lock" + 好 "ready; done" ("is the door lock fixed?"); "is the door locked?" is the likelier reading, but splitting a thing + verb character off before a result would also break 水管好了 and the like; left as it is.

The rules (`sense.ts` unless named):

- **Result 好 by its verb** (`goodAsResult`): after a verb that makes or readies something (做 洗 修 写 煮 炒 收拾 准备 …, `MAKING`) "(done; ready)"; after any other verb "(well; properly)" (没睡好, 吃好了, 坐好, 门锁好了, 关好门, 放好了, 听好了); after 说/想/约/商量 + 了 "(settled; agreed)" (我们说好了, 想好了吗). 好 + 点/一点/些/多了 is "better" (你好点了没, 我感冒好点了, 吃了药好多了, 买个好点的; 好多人 stays "so many"), 点 after it "a bit", 好些了 "a bit better".
- **Easy to**: 好 after a degree word or 不 and before a deed that ends its clause is "easy to" (很好找, 不好买, 这里很好停车吗, 这条路不好走); the splitter makes it (see [Word splitting](#word-splitting)). 好 + a quality at the start of a clause is "so" (妈呀，好可怕, 好麻烦啊, 好难受; a quality by its English, `isQuality` in `annotate.ts`, whose list gained awful, scary, troublesome, unwell and the like), and so before a quality + 的 + a thing (好漂亮的衣服, 好大的雨); 好主意, 好消息, 好天气 stay "good". 超 before a quality or 好X is "super; very" (超好吃).
- **点 to order**: before food, drink or takeout past a count or measure (想点个宫保鸡丁, 点两杯奶茶: a food word or a food in its English), before 什么, or with nothing after it after one who orders (随便点, 你点吧, 你们点了吗, 我来点, where 来 is "let me"); 点一下 is "to tap; to click"; after a quality "a bit" (慢点说, 便宜点); before another thing "a little; some" (想点办法); between a count and a digit before a unit "point (decimal)" (三点五米, 三十七点五度; 七点半 and 七点十五见 stay o'clock).
- **Money and an app**: 转 with an app, money, a bill or an amount in its clause, or (until round 8, see below) a person right after it, is "to transfer (money)" (微信转你了, 我转你五十; 你转过来, 转一圈 stay "to turn"); 转给 with money is "to transfer (money) to" (把文件转给他 keeps "to pass on to"); 交 with a bill, rent, money or a deposit is "to pay (a bill)" (交作业 keeps "to hand over"); 扫 with a code "to scan"; 包 with 水电/吃住 "to include"; 收 with laundry "to bring in; to put away" (收快递 keeps "to receive").
- **Numbers**: a number token has a meaning now, its value in digits (两百八十 "280", 三千五 "3,500", 一万二 "12,000", 五六十 "50–60", 第二十一 "21st"); the digit after a money unit with nothing after it, or a price per unit, is the next unit down with the amount (三块五 "50 cents (¥3.50)", 十块零五 "5 cents (¥10.05)", 一块五一斤 "50 cents (¥1.50)"); 多 after a count is "more than; over" (一个多小时, 两千多); a time unit after a count is the unit (年 after a count showed "grain", 三年 is "year": `UNIT` gained the units of time, length and weight), 前/后/内 after it "ago", "later", "within" (两年前, 三天后, 半年前, 两个月后, 三天内); 位 and 名 after an ordinal "place".
- **Fees**: thing + 费 is one word (the build); 费 after any other thing is "fee; bill", and before what is used up or after a degree word "to use (a lot of); to cost" (很费电, 费了很大劲).
- **Direction after something carried**: 来/去 ending a clause after a carrying verb and its thing is "(here; this way)" / "(there; away)" (拿杯水来, 端上菜来, 带个朋友来, 送个东西去; 叫他来 keeps "to come"); 过来/过去 after a carrying verb "(over here)"/"(over there)" (拿过来, 带过去). Found while attacking this: 坐车来 and 开车来 showed 来 "(here; this way)" since round 1 (a means of travel is not something carried); fixed.
- **Build** ([Dictionary asset](#dictionary-asset), "Round 7"): 划算 "worth it; a good deal", 实惠, 值, 拿下 "to take down; to take off", 省事 shěngshì, 电费 and 话费 as bills.

Attacked with neighbours: 167 sentences around the fixes (longer and shorter, other numbers, units, ordinals, degree words, food and non-food after 点, 转 and 交 without money, 来 after a person or a vehicle) printed and read, then fixed where wrong before this was written (三块五毛 read 块 "piece"; 一块五一斤 read 五一 "May Day"; 三点五米; 半年前, 两个月后, 三天内; 不太好用; 一路好走 and 您好走, which a first version of the 好走 rule split; 好几个人 "good"; 想好了; 学好中文 "to follow good examples"; 点一下 "to order"; 转你了; 费了很大劲; 坐车来; 七点半 read "point (decimal)" until the decimal needed a unit after it). Then every Chinese string in the 645ce91 tests and fixtures and the two reviewers' probes (3,006 strings, the 645ce91 core against this one, splitter, reading and `meaningInSentence` with no translation): 128 changed, each read and each one of the fixes above (numbers now with a value, 电费 "electricity bill", 交 "to pay (a bill)", 咸 "salty" first, result 好 "(well; properly)" after 关/锁/睡/摆, 收 laundry, 点 "a little; some" after 喝/买/省着, 多 "more than", 年 "year", 真的假的, 几号 "what date?"). Every HSK 1–6 word and every word with a cost below 12 (9,330) on its own: 12 changed (份 值 咸 存 晒 粘 加点 发给 实惠 拿下 没事 请客), each listed here or under the blind set; 加点 alone now splits (`PREFER_SPLIT`). The reviewer probes: `r6-probes/core` prints the same as at 645ce91 on round 6's sentences; `r4-probes/probe.test.ts` differs in three words, each a fix here (咸 "salty; salted", 电费 "electricity bill", 交 "to pay (a bill)"); `r4-probes/partial.test.ts` passes and prints the same.

What it cannot tell: making against other verbs is a list (`MAKING`), so a verb of making not on it reads "(well; properly)"; 好 before a verb is "easy to" only after a degree word or 不 and when the clause ends after the verb (很好出去玩吧 keeps "good"); a decimal needs a unit after its digit (三点五 alone is o'clock); 好 + a quality at the start of a clause needs the quality's English on the list.

**Round-7 blind set** (`BLIND10`, 120 everyday household sentences in the six groups of BLIND9, written after the family rules, before any of them was run through the splitter, the dictionary or the rules; scored once). First score, with the translation / without:

| Group | With | Without |
| --- | --- | --- |
| Kitchen and food | 16/20 | 16/20 |
| Money, rent and bills | 18/20 | 16/20 |
| Cleaning and repairs | 17/20 | 15/20 |
| Time, plans and visitors | 16/20 | 16/20 |
| Feelings, health and small talk | 15/20 | 16/20 |
| Phones, deliveries and transport | 15/20 | 15/20 |
| **All** | **97/120 (80.8%)** | **94/120 (78.3%)** |

Of the 23 misses with the translation, 9 are the splitter keeping a whole word whose meaning is right (烧开, 漏水, 一遍, 回老家 "to go back to one's roots", 想家, 打不通, 退回) or splitting into right words where the case named one no dictionary here has (累 死, 快递 柜). 14 were wrong: 咸 "salted" (a translation with "salt" picked it), 下 in 下碗面 "under; below" (the measure hid the food), 请客 "to give a dinner party", 存 "to exist", 收 in 衣服我帮你收了 "to receive", 三点见 split as 三 + 点见 "to check an amount", 多 in 一个多小时 "many; much", 没事 "it's not important", 早点 in 早点休息 "breakfast" (休息's first sense is "rest", so it did not count as something done; now any "to …" sense counts), 语音 "speech sounds", and words the splitter kept whose meaning was wrong: 加点 "to work extra hours", 几号 "heroin" (CC-CEDICT's only sense), 发给 "to issue", 真的假的 split as 真的 + 假 + 的. Without the translation four more were wrong (粘 "to glue", 涨价 "to appreciate", 包 in 包水电 "to cover", 晒 "to shine on"), and 收拾 "to put in order" is right against a pattern written too narrow. All are fixed and tested (the build's first senses, `PREFER_SPLIT` 加点 点见, the words 真的假的 and 第几, and the rules above); the cases the splitter answers with a whole word now name it, with the old target in a comment: 120/120 with and without the translation now (109/120 and 108/120 with the old targets and pattern). `REPORT=1 bun test src/core/__tests__/sense.test.ts` prints both sets by group.

Every earlier set scores what it scored before this round (with the translation / without): dev 59 / 58, test 62 / 61, blind 42 / 42, round-1 cases 98 / 98, round-1 blind 119 / 118, round-2 blind 69 / 68, round-3 blind 78 / 78, round-3B blind 80 / 79, round-4 blind 79 / 79, round-5 blind 86 / 86, round-6 blind 100 / 100, round-6B blind 120 / 120. The splitter's household sentences: two gold splits changed with the guideline (网费 one word; 门锁有点问题，不 好 开), dev 105/105, test 109/110 as before.

**Round 8 (R8-CORE, 2026-12-09): the reviewers' wrong meanings** (council round 8, Sol Accuracy 2 and Opus 5). A deliberately small pass: the named words only, no new set. Each was reproduced with `meaningInSentence`, with the translation and without, before any change, and each is now a test (`sense.test.ts`, "round 8"). Wrong even with the translation, which matters most because the word sheet keeps it:

- **充好** in 我手机充好电了 and 请把电充好 showed the dictionary compound's "to substitute shoddy goods". The splitter keeps 充好 whole; with electricity or a device in the clause (电 手机 电池 电脑 充电宝 …), or "charge" in the English, the word now reads "to charge fully" (a rule on the word, `CHARGED`; the split is unchanged, so streaming is unaffected).
- **订** in 我已经订好票了 showed "to agree" (CC-CEDICT's first sense); with a ticket, room, table or order in the clause (`BOOKED`), or "book" or "reserve" in the English, it is "to book; to order".
- **转** in 你转你那边的开关 showed "to transfer (money)": round 7 counted a person right after 转 as enough. Now only money, an amount or a payment app in the clause (or "transfer" or "send" in the English) makes it "to transfer (money)"; otherwise it is the dictionary's "to turn". 我转你五十 and 微信转你了 keep "transfer"; 我转你 with nothing else now reads "to turn".
- **店** after 家 (这家, 那家, 一家) or before 的 + 菜, 东西, 饭 … is "shop; restaurant" (was "inn").
- **条** after 这, 那 or a count is the measure word: "(measure: messages, items)" before 消息, 短信, 微信 … and "(measure: long, thin things)" otherwise (一条鱼, 这条路, 那条裤子); its "strip" sense had matched the unit list.
- **Verb 了 verb** (看了看, 想了想, 试了试, 点了点头) is one brief action: each one-character verb shows its sense and "(briefly)" (想 "to think (briefly)", not "to want to"); when the second is a longer word (点头), that word keeps its own meaning and gives the first verb its sense (点 in 点了点头 "to nod (briefly)", was "a little; some"). Said twice with 了 after each (走了走了) it is not one action and keeps its meaning (`briefAction`).

Wrong without a translation: **好** before 能, 会 or 想 and a verb is "so; very" (他好能吃啊, 你好会说话); **要** before weather (明天要下雨), or before a verb after a time ahead with no person before it (快递明天要到, 房东说下个月要涨房租), is "going to; will" (我明天要上班 keeps "to want"); **爱好** is "hobby; interest" unless a thing follows it after a person (他爱好音乐 "to like"); **停** with a car or a parking space in the clause is "to park (a car)" (车停在楼下了, 你车停哪了), while 雨停了 and 车停了 with nothing after keep "to stop". The build leads **盘子** with "plate; dish" (was "tray") and **转发** with "to forward (a message)" (was "to transmit"); see [Dictionary asset](#dictionary-asset), "Round 8".

Checked, not swept: every earlier set scores exactly what it scored before (the table above; `REPORT=1` output compared line by line). Every Chinese string in the tests, fixtures and reviewer probes (3,637 strings; the cadeb72 core against this one, splitter, reading and `meaningInSentence` with no translation): 13 changed, each one of the fixes above (条 in 这条路不好走, 这条路很长, 这条裤子太长了; 店 in 这家店还不错, 这家店的菜很实惠; 盘子 five times; 停 in 你的车停在哪儿了 and 你的车停哪儿了; 要 in 房东说下个月要涨房租). The Chinese in the council reviews (122 strings): 12 changed, the reviewers' own cases. `r4-probes/probe.test.ts` prints the same as at cadeb72; `r4-probes/partial.test.ts` passes. The streaming tests (`segment.test.ts`, `chunk-words.test.ts`) report no difference; no splitter code or word cost changed.

What it cannot tell: 充好 with nothing charged named (充好了吗？ on its own) still reads "to substitute shoddy goods"; 店 on its own (我去店里) still reads "inn", and 一家店 splits as 一家 "the whole family" + 店; 转你 with no money named reads "to turn"; 要 after a person and a time ahead (我明天要去) keeps "to want"; the lists (`CHARGED`, `BOOKED`, `MESSAGE`, `PARKED`, `WEATHER`, `AHEAD`) are lists.

**Round 9 (M1-CORE, 2026-12-15): families, not cases, for the round-8 leftovers.** Each named error was reproduced at HEAD 49821e9 with `meaningInSentence`, with the translation and without, before any change. Still wrong there: 充好了吗 with no device ("to substitute shoddy goods"); 店 alone ("inn": 我去店里, 店里没人); 一家店 split as 一家 "the whole family" + 店; 要 in 我明天要去 ("to want", with "I'm going tomorrow." too); 我转你吧 ("to turn"); 家 as a measure, cut ("(measure: families or…)"); 你停哪儿了 ("to stop"); 真牛逼 split 真牛 + 逼 "to force"; 冷藏 after 得 ("refrigeration"); 还有吗 ("and also"); and the phrase sheet's offline meaning of 睡不着 ("sleep not touch"). Already right at HEAD and kept as tests: 那条消息 条, 点了点头 点, 盘子, 爱好, 转发, 车停在楼下 停, 这家店的菜 店, 明天要下雨 要. Then each fix's family was written whole, sentences, English and patterns, before any of it was run (`R9_FAMILIES` and `R9_CAN_OR_CANNOT` in `fixtures/meanings.ts`), scored once, fixed, and scored again (`sense.test.ts` and `phrases.test.ts`, "round 9"):

| Family | First, without the translation | With | Now, without | With |
| --- | --- | --- | --- | --- |
| Measure words after numbers and demonstratives (20) | 15/20 | 15/20 | 20/20 | 20/20 |
| Future 要 (20) | 11/20 | 12/20 | 20/20 | 20/20 |
| Shop and place nouns (18) | 12/18 | 18/18 | 18/18 | 18/18 |
| Result complements (20) | 12/20 | 13/20 | 20/20 | 20/20 |
| Verbs whose sense changes with money, apps or vehicles (21) | 14/21 | 15/21 | 21/21 | 21/21 |
| A deed after must or should, glossed only as a noun (20) | 13/20 | 15/20 | 19/20 | 20/20 |
| 还有 at a question's end and before an amount (15) | 14/15 | 14/15 | 15/15 | 15/15 |
| Verb + 不/得 + result as a phrase, the phrase sheet's meaning (20) | 0/20 | n/a | 19/20 | n/a |

Eight first-score misses were the splitter keeping a CC-CEDICT word whose own meaning reads right (修好, 写完, 摔坏, 左转, 取钱, 骑车, 开走; the targets now name the whole word, the old target in a comment), and one pattern was written too narrow (车停好了 好 "(well; properly)": "parked properly" reads right). 开走 counted as kept but read "to go" and is fixed below.

- **Measure words** (`measureMeaning`, `measureLine`, `MEASURE` in `sense.ts`). A unit sense counts only when it is the unit itself ("pair", "cup", "sheet of paper"), not a phrase that starts with one: 只 showed "grain that has begun" (its "grain" matched). A classifier sense in brackets counts ("(classifier for animals, one of a pair)"). A list too long for one line keeps the items that fit, never a cut word. Where CC-CEDICT's own words still run long or lead with a rare use, the commonest measure words have a short line: 家 "(measure: shops, families)", 只 "(measure: animals)", 口 "(measure: people; mouthfuls)", 台 "(measure: machines)", 张 "(measure: flat things)", 场, 座, 根, 节, 阵, 遍, 篇, 卷, 听, 枚, 幅, 栋, 株, 刻, 届, 窝, 刀, 挂, 火. A test runs every HSK 1–4 measure word after 两 and after 这: none cut. 行 after a count before a thing reads háng "row" (一行字; `annotate.ts`). Splitting (`splitCountedThing` in `segment.ts`): numerals + one measure character that CC-CEDICT keeps as a set term whose English is no count (一家 "the whole family", 三条 "three of a kind (poker)", 三台 the county) split before the thing they count: 一家店 is 一 家 店, 三条微信 is 三 条 微信. 一个, 一些, 一次, 一点 keep their word, and so does 一家 before a word said of it or one that points (我们一家都来了, 一家三口, 尝一口这种菜).
- **Future 要**: a time ahead before 要 and a deed after it is a plan whoever says it (我明天要去, 他下个月要搬家, 我下礼拜二要出差); round 8 kept "to want" after a person. With the English: "about to" gives "about to" (it gave "will; going to"), and a future time in the English with a deed after 要 gives "going to; will" ("I'm going tomorrow."). A thing before 要 and a deed after it needs it done (牛奶要冷藏, 这个要冷藏吗: "need to; should"); an amount after 要, after a thing or nothing, is what it costs or takes (这个要多少钱, 要多久); after a person, how many they want (你要几个). 要多少 had read "need to; should" (多少 starts with 多).
- **Shop and place nouns**: 店 on its own is "shop; store" (an English inn or hotel keeps the dictionary's); 酒店 "hotel" (was "wine shop"), 前台 "front desk; reception" (was "stage"), 物业 "property management", 驿站 "parcel pickup point" (was "relay station for post horses"); 站 after a place, a count, 下 or 到 is "station; stop" (快递站, 下一站, 到站了; 站在门口, 站起来 stay "to stand").
- **Result complements**: 充好 is "to charge fully" unless the English says shoddy, substitute or fake (充好了吗？ with nothing named: the household reading, since the idiom is rare at home); 充 on its own is "to top up; to charge" unless the English fills, acts as or poses (充上电了吗, 在手机上充了一百块; CC-CEDICT leads with the literary "sufficient; full"); 充满 with a device or electricity is "to charge fully" (屋里充满了烟 keeps "full of"); a result after a word that is something done by its own rule takes the result reading (菜热好了: 热 is "to heat up" there, so 好 is "(done; ready)", not "good").
- **Money, apps and vehicles**: 转 with a person after it and nothing else (我转你吧, 你转我) is the household reading, "to transfer (money)"; the English decides first ("turn" keeps "to turn"), and a thing named after the person keeps "to turn" (你转你那边的开关). 开走 is "to drive off; to leave". 停 before where (你停哪儿了, 停这儿吧) is "to park (a car)". A verb + 在 that CC-CEDICT keeps as one word splits when what follows is where something is put (`splitPutAt`): 我把钱存在卡里 is 存 在 "to deposit in", not 存在 "to exist"; 问题还存在 keeps it.
- **A deed after must or should**: after 要, 该, 需要, 必须, 别, 记得, děi 得 and the like, or before 起来/一下, a word CC-CEDICT leads with as a noun (one word, or a last word such as "-tion", "-ment") shows its "to …" sense (鸡蛋得冷藏 "to keep in cold environment", 这件事得调查 "to investigate", 你得休息 "to rest"). 快点 "hurry up; faster" is not a noun and keeps its sense.
- **还有** with only a question particle or 没有 after it asks or says there is some left (还有吗？, 还有没有？, 应该还有吧: "still have; there's still"); 还有呢？ and 还有， keep "and also".
- **A degree word kept with a quality's first character** gives it back (`splitDegreeFromQuality`): 真牛逼 is 真 + 牛逼, not 真牛 "really cool" + 逼 "to force". Only when the character after is rare on its own (no HSK level) and nothing but a particle follows, so 他好像是学生 keeps 好像. 牛逼 still shows "(vulgar word)": the vulgar marking is left for the owner.
- **The phrase sheet's verb + 不/得 + result** (`canOrCannot` in `phrases.ts`): 睡不着 means "can't fall asleep" (literal "sleep not succeed"), 吃不完 "can't finish eating", 找得到 "can find", 洗不干净 "can't wash clean", 搬不动 "can't move (too heavy; too tired)". The meaning takes the verb and result's own dictionary word when there is one (睡着 "to fall asleep", 打开 "to open", 想起来 "to remember"), else the verb and what the result adds; with 动 and 下 the phrase is about strength or room, not that word (坐不下 "can't sit (no room)", not "can't sit down"). A phrase CC-CEDICT has whole keeps its sense (听不懂, 找不到, 对不起); 来不来 and 吃得好 are not this.
- **Streaming**: the three new splits read the words after them, which may still grow (一口 + 洗 + 衣机 first split one way and then the other), so `clauseOpenFrom` holds such a word while those words are among the last three of the run. Before the hold the streaming test found 3 differing runs on the owner's side (一口洗衣机…); after it, 0 on both sides.

Checked: every earlier set scores exactly what it scored at HEAD (`REPORT=1 bun test src/core/__tests__/sense.test.ts`, run on this tree and on an export of 49821e9, outputs compared line by line, the round-9 lines aside). Every Chinese string in the fixtures and the round-4 reviewer probe (2,391 strings) was split and given meanings offline on both trees: 78 differ, each read by hand; one was worse (我们得快点 had 快点 "to do something more quickly"), fixed by limiting the deed rule to noun senses. No dictionary rebuild was needed or made (the CC-CEDICT sources are not on disk).

What it cannot tell: 走不动 reads "can't go (too heavy; too tired)" (走 leads with "to go"); 你该体检了 keeps "physical examination" (CC-CEDICT gives 体检 no "to …" sense); the measure lines, the place nouns and the 要 subject test are short lists (`MEASURE`, `PERSON_ENGLISH`, `TIME_ENGLISH`); 门口站了一个人 would read 站 "station; stop"; none of it has been judged by a Mandarin speaker.

**Round 9 fixes (R9-CORE, 2026-12-16, council round 9 A3, A6, A7).** Each finding was reproduced at f8d486b with the reviewers' sentences (调高 diào "to transfer"; 把杯子倒过来 倒 "actually; though" with "upside down" in the English; 这辆车开不动了 开 "to open", 不动 "motionless"; 你要不先洗澡 "otherwise"; 这间 "between"; 通通风 通通 "all"). The families were written whole before any was run (`R9_FIX_FAMILIES`, `R9_TRANSLATION_OVER_RULE` in `fixtures/meanings.ts`), scored, fixed and scored again (`sense.test.ts`, "round 9 fixes"):

| Family | First, without | With | Now, without | With |
| --- | --- | --- | --- | --- |
| 调 tiáo "to adjust" and diào (16) | 3/16 | 3/16 | 16/16 | 16/16 |
| 调's reading (16) | 4/16 | | 16/16 | |
| 倒 upside down, reversed (15) | 5/15 | 7/15 | 15/15 | 15/15 |
| Verb + 不动 (15) | 2/15 | 2/15 | 15/15 | 14/15 |
| 要不 as a suggestion (15) | 4/15 | 4/15 | 13/15 | 13/15 |
| The translation against a rule (7, with the English only) | | 5/7 | | 7/7 |

Two targets moved to the word the splitter keeps after the first run (倒着 "backwards; in reverse", 拿不动 "to be unable to lift"). Left wrong: 多穿点，要不会感冒的 and 带把伞，要不会淋湿 split 要 + 不会, as 要不会做就问我 ("if you can't, ask me") must; and 拿不动 with "too heavy" in the English reads its own "to find too heavy", which is right but not "can't".

- **The translation over a rule** (`translationOverRule`). A word's own rule reads the words around it; the English says what was meant. When the rule has given a meaning and the line has a translation, the translation wins if no word of the rule's meaning is in it and one of the word's own senses is there whole (车停在楼下 "The car stopped downstairs": 停 "to stop", not "to park (a car)"; 我明天要去 "I want to go tomorrow": "to want"). A word of the English that another word of the line says is not evidence for this one ("go" in "I want to go" is 去's, "car" is 车's), and one light English word alone is not either (`LIGHT_ENGLISH`: "get some cash" keeps 取 "to withdraw", "the meeting runs until three" keeps 开 "to hold", "dead tired" keeps 死 "extremely"). On the earlier hand-checked sets with their English, 28 word meanings changed by it, each read: 还 "yet" in a negative (was "still", 9 lines), 到 "until", 再 "more", 多 "a lot of", 份 "portion", 关 "to shut", 叫 "to call", 看 "to see", 好 "well", 热 "hot" (the rule had "to heat up" in 暖气太热了), 开 "to turn on" in 声音开大一点 (was "to open"; neither is "turn up"), 停 "to stop". No set score changed.
- **调** (`annotate.ts` reading, `RULES.调`): tiáo "to adjust; to set" at home (把空调调低, 声音调高一点, 闹钟调好了, 调成静音, 这个怎么调); diào "to transfer" when someone is moved (被调到上海, 把他调走了, 调回北京: away, here, or to a named place) and the noun diào "key; tune (music)" after 的 or a count. The respelling follows the reading.
- **倒**: before 过来/过去 "to turn upside down", after a verb at the clause end "upside down; reversed" (字写倒了, 照片挂倒了, 衣服穿倒了), unless a liquid or the trash is in the clause (把水倒过来 pours); where it goes after it (倒进碗里, 倒在杯子里) is pouring, never "actually". dǎo "to fall" when the clause's subject is a standing thing (树倒了, 椅子倒了) or after a push or a fall (推倒, 累倒); 垃圾满了，该倒了 keeps dào.
- **Verb + 不动** (`RESULT.不动`): "(can't; too heavy or tired)" (开不动, 搬不动, 走不动, 推不动, 吃不动); on its own it keeps "motionless" (站着不动). 开 with a vehicle named before it and nothing else to open is "to drive" (这辆车开不动了). 了 after it is a change ("can't … any more"), not something done.
- **要不** (`RULES.要不`): "how about; maybe" opening an offer (你要不先洗澡？, 要不我们叫外卖吧, 要不改天吧); "otherwise" after a clause that does not ask or propose (快点，要不就迟到了; 早点睡，要不明天起不来), or before 就, 会, 还, 也. The English decides first.
- **这间, 那张** (`STANDS_FOR_ONE`): a measure that is no household thing on its own stands for "this one" after 这/那 with nothing counted (我住这间, 就这间吧, 那间更大, 那张是谁的): its measure line, not 间 "between" or 张 "to open up". A measure that is a thing on its own keeps it (这床很舒服, 这水太烫了).
- **The verb said twice** (散散步, 聊聊天, 通通风, 晒晒太阳): the first copy is "(briefly; a little)" and the verb + object word its deed (通风 "to ventilate", where CC-CEDICT leads with "airy").

Checked: every hand-checked set scores what it scored at f8d486b (`bun test src/core/__tests__/sense.test.ts` on this tree and on an export of f8d486b, the score lines compared). Every fixture sentence was given meanings on both trees, with its English and without: 76 word meanings differ, each read; two were worse and were fixed (垃圾满了，该倒了 had read dǎo "to fall"; 了 after V不动 had read "(completed action)"). The streaming test reports 0 differing runs on both sides and 0 chunk changes; two joined fixture texts (…刷手机大一下个星期…, …下周一口饭…) end with words other than the whole text's, as they do at f8d486b with the same texts (there they were 24; the 22 this change removed are lines with 一起 split as 一 起).

### The short gloss (round 4)

A word's one-line meaning with nothing to go on (no rule, no translation) is its first usable sense, and a second only when CC-CEDICT gives both as one sense or they share a word root. Round 3 also let a second sense of the same kind stand (both "to …" or neither), which still showed other meanings: 火 "fire; urgent", 外面 "outside; surface", 年 "year; grain", 腿 "leg; hip bone".

Compared over every HSK 1–6 word on its own (4,988 words; the export of commit b809d0d against the round-4 tree, `meaningInSentence` with no context): 1,655 short glosses changed. 1,568 lost their second sense and kept their first; 69 had been cut off and now fit (below); 18 changed their meaning (困, 药, 修, 刷, 响, 走, 赢, 一般, 不然, 一会儿, 丑, 克, 冲, 台, 布, 蒙, 铺, 岁; all in this section and the asset section). A fixed sample of 100 of the 1,568 (every 15th) was judged by hand: about 5 had shown an unrelated meaning (哨 "sentry", 年 "grain", 滚 "to roll", 耳朵 "handle", 解除 "to sack") and about 95 a synonym (累 "tired; weary", 穷 "poor; destitute"). So the change removes roughly 80 unrelated second senses from HSK words at the cost of roughly 1,490 synonyms; every first sense in the sample was right on its own. Two tests that would have kept the synonyms were tried and dropped: "same kind" lets unrelated pairs through at about the same rate for actions as for things (刮 "to scrape; to blow", 存 "to exist; to deposit"), and treating the dictionary as its own thesaurus (other words glossed with each share a character) still joined 外面 "outside; surface".

The 1,200 most heard words were compared the same way (332 changed). Where the first sense alone was not the everyday meaning, it moved first in the build: 走 "to go; to leave" (was "to walk"), 赢 "to win", 一般 "ordinary", 队 "team", 晚饭 "dinner", 男 "male", 接下来 "next" (was "to accept"), 不然 "otherwise", 湿 "wet".

With Gemini (`refineLines`, real key): see [Gemini](#gemini); `GEMINI_API_KEY=… bun test src/core/__tests__/gemini-live.test.ts` runs the same 163 cases and prints the score.

### Chunks

A turn is shown as short chunks (calm-transcript 10.3, 10.17). `Chunker` splits **what was said** as it arrives, in either language: a roommate's Chinese, the owner's English, or a mix. `CHUNK_RULES` holds every threshold. Checked against the prose rule and the mockup builder (`chunkStarts`): on the design's 175-character paragraph it gives exactly the 16 chunks of section 12.3, and the mixed examples of 11.4, 11.7 and 12.6 come out as written, except the run-on sentence (below).

**Chinese chunks**, measured in ems of the Chinese size (a Han character 1, a Latin letter or digit 0.55, a thin space 0.25 between Han and a Latin or digit run and for a space; punctuation hangs and counts 0):

- A sentence-final mark (。？！；…?!;) closes a chunk once it is 4 ems wide (`minChars`, the design's MIN), so 嗯。好的，我知道了。 stays one chunk.
- Once a chunk is 8 ems wide (`commaAfter`, CLAUSE_MIN), the next comma-class mark (，、：,:) closes it.
- **Cap (rule 5):** the word that would take the chunk past 20 ems (`maxChars`, MAX; it was 18 characters before the one-size layout) closes it, never inside a word and only at a settled word (not in the last 4 still-revising characters). Where the design says "close before that word", the core prefers, within the cap, a break before a clause opener (因为 所以 但是 如果, a pronoun …) or after a final particle that leaves at least 8 ems (`preferClauseBreak`). Measured on the 4 unpunctuated hand-checked paragraphs: 6/8 chunk groups with exactly their English with the preference, 2/6 with the design's literal rule. On 12.6's run-on sentence it gives 我跟你说那个新来的室友 / 他每天晚上都很晚回来 / 而且回来以后还要洗澡吹头发。 where the design shows 19 + 15 characters. Set `preferClauseBreak: false` for the literal rule.
- **Pause (rules 3 and 4):** `line.pause(gapMs)`: 450 ms closes the chunk when it stands alone; 250–449 ms only after 吗 呢 吧 啊 呀 嘛 啦. The core cannot hear: the screen passes the silence it saw in the level events.
- **One sentence per chunk** (round 2, replacing 12.5's minimum open time): a sentence end closes the chunk as soon as it arrives once the chunk is 4 ems wide, timed or not, so Live splits a turn exactly where History does. 12.5 kept a sentence end open for 1.2 s when the next sentence had arrived whole and fit under the cap; that put 快过期了。如果没人要，我明天就扔了。 in one chunk on the built Live screen (`live-03`), against the owner's "one sentence or clause each", while History split it. The one exception left is `minChars`: a sentence under 4 characters (嗯。, 好。, 你呢？) rides with the next. Checked on every hand-checked Chinese text (347 texts, 424 chunks, each also streamed as one timed batch): none holds a sentence of 4 or more characters and then more, and Live equals History (`turns.test.ts`, "one sentence per chunk").
- `final` closes the last chunk, however short.

**English chunks** (what the owner said), in words and characters (a Han character inside counts 2): a sentence end with 3 words (`enSentenceWords`), a clause mark with 5 (`enClauseWords`), a pause with 3 (`enPauseWords`), and at most 70 characters (`enMaxChars`, two secondary lines).

**Language of a chunk and switches (11.4, 11.7):** a chunk's language is its first run of one script that is a clause's worth (3 Latin words, or 4 Han characters: `switchLatinWords`, `switchHanChars`), else its first run. Shorter runs of the other script are embedded words: "明天去 Costco，你要什么？" and "Amy 说她 12月3号 早上 7点45 的航班，" are Chinese chunks with Latin inside; "Can you get me some 酱油?" is English with a Chinese word inside. When a run of the other script grows to a clause's worth and what comes before it stands alone, the chunk closes before the run (`endsWith: 'switch'`) and the run opens the next chunk: 我刚下班， / so tired, man. / 累死了。 The run may span a comma; a run split across two transcript batches is recognised when its third word arrives, and its first words move from the open chunk's tail to the new chunk once (the open chunk was never closed, so no frozen text moves).

**Closed means frozen.** A closed chunk never changes its range or re-breaks. Its id is `c<index>`, stable for the turn. Only the open chunk at the end changes. The one exception: if the engine deletes text that was already in a closed chunk, that chunk reopens (not seen: the engine's transcripts grow by appending).

**Translations over the chunks.** `TranslationAligner` (target `'en'` or `'zh'`; `EnglishAligner` is the `'en'` one) places EN's English over the chunks said in Chinese and ZH's Chinese over the chunks said in English, each stream in order and only over its own chunks. The rule (round 4) is calm transcript 10.4; in short:

- **Breaks only where the translation's own clauses end:** after a sentence end, semicolon or clause mark, or before a conjunction or subject pronoun that translates the next chunk's first word (因为 → "because", 我 → "I"; for Chinese the other way round), never after "and", "the", "to". Never at a plain word.
- **The best fitting place**, by length (4.0 English characters per Chinese character, the median over the 163 hand-checked lines, with a spread fitted on 213 hand-checked pairs), the kind of end on each side, and the marks inside each (`CHUNK_RULES.align`, with where each cost was measured). Since round 5B an English number word counts as 4 letters ("three hundred twenty" is 三百二), and a chunk after a length cut is matched without its opening words up to its first mark when the piece before ended on the same kind of mark (they were translated in that piece).
- **Groups:** a piece may cover two or three chunks when the translation has no mark between them; the later ones are `joined`. Whether the chunk after a piece is joined is decided by the text after it, while nothing of that chunk is settled.
- **Never moves:** a word is settled only once no break could fall before it; the arriving tail (`partial`) stops at the first place a break could still fall. A choice that text still to come could change waits for it at most 900 ms (`align.waitMs`) from the first held word's arrival (900 ms bounds that one decision, not settling: a character also waits for its chunk to close, and after the 900 ms the held words can stay with the chunk until a later break; measured settle waits per translation character, `bun tools/reveal-check/settle-why.ts`, design timing and 20 variations, round 7: paragraph p50 0 / p95 895 / max 2,521 ms, punctuated sets 0 / 689 / 2,415, unpunctuated 645 / 2,931 / 5,071, owner direction 381 / 1,231 / 4,308, conversations 0 / 1,065 / 3,192; of it the break decision alone p95 0–655, max 2,295 ms) (the updates' `at`; without `at` the text alone decides); then the best place that has arrived is taken, unless one still to come could fit 3 nats better (`align.laterBy`), in which case the held words stay with the chunk and the break comes later (round 5B). There is no time gate and no forced word break any more, and the core no longer measures the lag `L` (round 4B removed the tracker, which only the old gate read).

Hand-checked sets, streamed as the engine does (`chunks.test.ts`, `turns.test.ts`; on 21 timings in `tools/reveal-check/align.ts`, which exits 1 on any chunk group that is not its pair; calm transcript 10.4 has the table). Since round 5B the pieces are clauses (multi-clause pieces split, so a slip inside one shows), and the conversations' multi-chunk turns have pieces too (`tools/reveal-check/conversation-pieces.ts`): on 21 timings every set, both directions, has every group right (5,500/5,500; at round 4B the same check finds 5,378/5,482, and 824/902 in the owner direction), and so do 300 timings not used while fixing (82,500/82,500).

| Set | Right | Moved under a closed chunk | Re-broken |
| --- | --- | --- | --- |
| Roommate, 12 punctuated paragraphs (Chinese in 3-character batches, English lagging / leading) | 43/43 chunk groups, 12/12 turns, each | 0 | 0 |
| Roommate, 4 unpunctuated paragraphs, lagging / leading | 8/8, 4/4 each | 0 | 0 |
| **Owner**, the punctuated paragraphs turned round (`turns.test.ts`) | 45/45 chunk groups with exactly their Chinese (round 4B: 35/39 on the old pieces, 40/45 on the clause pieces) | 0 | 0 |
| Lin's paragraph (section 12) in 1 s batches, with and without times | 14/16 chunks with exactly their English: 如果你在的话，能不能帮我开一下门， holds "…and let him in to take a look?" and 让他进去看看？ is joined (the English has no mark between them) | 0 | 0 |

### Lead line and secondary line (10.17)

Every chunk has `side`, `said`, `lead` and `secondary`. The side (decided at the turn's first chunk, by its language today, or given as `createLiveLine(id, { side })`) sets the lead: **a roommate's chunk leads with English, the owner's with Chinese**, whatever was said. The other line is the secondary. Each line is `{ language, said, text, partial, waiting, done, words, stream }`:

- `said: true` is what was spoken. It arrives first and never moves (the anchor). A said line's `partial` is the open chunk's last 4 characters, which may still be revised.
- A translation line is `waiting` until its first text: hold one line of its language (35 for English, 46 for Chinese). `waiting` turns false when the translation ends with nothing for it (the reserved line goes at the pause, 10.4).
- `words`: the Chinese line's words (`WordView`, with `spotlight`, `dots`, `chunk`, readings), whether it is what a roommate said (offsets into `snapshot.text`) or ZH's translation of the owner's English (offsets into ZH's text; `stream: 'zh'`). An English line has the Chinese words said inside it (酱油, tappable), else none.
- Objects are reused while unchanged: a said line keeps its object while its translation fills in, and a complete chunk is returned as the same object on every later update.

The older fields keep their meaning: `english` / `englishPartial` are the chunk's English line (now what was said, for an English chunk), `start` / `end` are offsets into `snapshot.text`, and `joined` is true only when the English line is a translation that shares the chunk before's.

### Mixed-language turns (11)

- **What can be known today is the language** (11.1). A turn said in Chinese is a roommate's, in English the owner's. A roommate speaking English is placed as the owner's (Chinese leads, her English is the secondary line); the owner speaking Chinese as a roommate's (English leads, and the spotlight may fall on what they said). When speaker recognition exists, pass `side` and the same chunk shows what was said as the lead (`said: true`) with the translation under it (11.5, 11.6). Nothing else changes.
- **A turn that switches language** gets one chunk per run, each with its own `said`; EN's English goes over the Chinese ones and ZH's Chinese over the English ones. The engine today keeps one session's source text per utterance (live-engine §1), so a switch inside an utterance arrives only as far as that text has both scripts (change E1). The core takes whatever source text it is given.
- **Latin inside Chinese** is a `latin` (or digit `number`) token: never learnable, never coloured, never a spotlight, one unbreakable token, measured by width.
- **A Chinese word inside English** is a `word` token with its dictionary data on the English line's `words`.
- **Traditional characters** from a `zh-Hant` piece become Simplified before analysis (`toSimplified`, character for character, so offsets hold; the original is not kept, because the design shows Simplified everywhere). The table (`dict/hant-data.ts`, 34 KB) is generated from CC-CEDICT by `dict/hant-build.ts`: 3,423 characters that are never Simplified, plus 20 ambiguous ones (著 乾 於 瞭 …) that change only near a certainly Traditional character, decided by 681 CC-CEDICT words (看著 → 看着, 著名 stays).
- No spotlight falls on an embedded Chinese word of an English chunk or on Ting's own Chinese (11.5).

### Acknowledgements

`learning.acks` (an `AckDetector`) decides, for each short utterance from the side not holding the turn, whether it is an acknowledgement (11.11). It uses no list of words.

**Input** (`AckUtterance`, one per transcript update of an utterance): `{ id, language, speaker?, text, final?, speechStartMs, speechEndMs?, atMs }`. `speechStartMs` is the transcript event's; `speechEndMs` is the end of the utterance's voice activity once the engine has seen it (change E5 asks the engine for per-utterance voice segments; until then the screen can take it from the 15 Hz level events). `speaker`, once it exists, replaces the language in S1.

**By behaviour**, on the device: S1 other side (language today, speaker later); S2 short (at most 1.2 s of speech and 4 Han characters or 4 words: `ACK_RULES`); S6 the line itself neither asks nor tells anything (`lineForm`, below); S3 starts while the turn-holder speaks or within 700 ms of their last speech; S5 the turn-holder's last chunk did not ask (？ ? or a final 吗 呢); S7 it is a reaction by its form, or a meaning check will judge it; S4 the turn-holder resumes within 1 s of its end, or never stopped. All → acknowledgement; any failing → a turn. It is `pending` (draw nothing, hold its voice) until S4 can be told, at most `resumeMs` after it ends (`tick`). A pending line that runs past S2, or comes to ask or tell something, while it is said becomes a turn at once ("yeah, but…"); an acknowledgement already placed is upgraded the same way.

**The line's own form** (`lineForm(text, language)`, S6 and S7). Grammar, not a list of reactions:

- *Asks*: it asks for something: a question word with or without a mark (what, who, which, when, where, why, how; 什么, 谁, 哪, 几, 多少, 怎么, 为什么, 啥, 多久 …; 哪 at the very end is the particle of 天哪), a choice (A-not-A 贵不贵, 有没有; 还是; "or" in a question), or a yes/no question (final ? ？, 吗 呢 么) **with content of its own** (is it far?, you coming?, 你去吗？, 坏了吗？, 好吗？). Such a short line is a turn (多少钱？, 多少钱, 谁啊？, 几点来？, tomorrow?, two hundred?), in both languages, as in the engine (`LineForm`).
- *Echo* (R2-PREP): a yes/no question with **no content of its own**, which only echoes or weighs what was just said: auxiliaries and pronouns alone (is it?, did he?, you did?, can't be?), truth and response words, optionally negated, alone or as a tag (right?, 是吗？, 对吗？, 是不是？, 对不对？, 真的假的？, 不会吧？, 真的啊), a stance adverb (really?, seriously?, honestly?), or an interjection before at most one word (oh really?, no way?, 哦，是吗？). Consent words are not truth words (好吗？, 好不好？, 行不行？ ask for an answer: turns). An echo is **not a turn by form**: it is a reaction candidate. Behaviour then decides it as it does a reaction by form: said while the turn-holder goes on (S4) it is an acknowledgement, said into a pause after they stop it is a turn (they may be waiting for an answer); with a meaning check available it is also judged, and `content` makes it a turn. With no meaning check, behaviour alone decides it (S7 lets it through). The owner named "really" and "no way" as reactions; before R2-PREP every short line ending in a question mark was a turn, so "Really?", 是吗？ and 真的吗？ were voiced over the speaker.
- *Tells*: a number with a unit (六点, 五十块, fifty bucks; not "hundred percent", not a bare 666), a time word (tomorrow, Tuesday, now; 明天, 今晚, 星期五, 下个), a place (在我房间, 冰箱里, 桌子上; in the fridge, at home), a thing pointed at or owned (the blue one, 这个, 红色那个, mine, my room, 我的; not the exclamations "oh my god", 我的天), an aspect of an event (already, never, yet; 已经, 还没, 刚), a request (don't buy it, I'll pay, 别买了, 我来付), or someone it is about (call him, not me). Round 2 (R2-CORE) adds closed classes for what a line is about: someone as an object (ask her, tell me, 问她, 告诉他, 给我; not good for her, poor me, 笑死我了), a phrase led by a preposition of time, place or company (after dinner, with Lin, 跟小林, 从家里; not for real, of course, and not 对, which is also "right"), a place or quantity word (upstairs, home, once, both, nobody), someone named or related ("Lin's coming", 他哥哥, 我妈…, 我男朋友), an experience done (我付过了), and someone else doing it too (小林也来; not 我也是, 也对).
- *Reacts* (S7): only interjections and response words (oh, wow, yeah, okay, right; 嗯, 哦, 哈哈, 对, 好的, 是啊, 行吧), a repetition (对对对, 可以可以, right, right), or a short line led by an interjection (oh no, oh man, 哦哦). A line that is none of these (totally, makes sense, 原来如此, 有道理) is unsure: with a meaning check available it waits for S4 and is judged as before; **with no check (no key, the free-tier limit hit, Google out of reach, or the check failed) it is a turn**. Out of reach is learned from one call: after a call that could not reach Google at all (no network, or no answer in its whole budget) the core stops asking for 30 s (`OFFLINE_HOLD_MS` in `gemini.ts`), as it already did for a daily quota (1 hour). Before round 2 only the quota was remembered, so with a key and no network every short line was drawn as a reaction on the promise of a check, and upgraded only when its own check failed; now only the first is (`ack.test.ts`, "a meaning check that cannot be reached"). A missed reaction costs a quiet extra line; a swallowed turn loses what someone said. A household habit skips S6 and S7.

Runs inside an utterance (the engine's `reaction` events) follow the same rules: a run the engine calls a reaction that asks or tells, or is unsure (neither a reaction by form nor an echo) while no check can run, stays in what was said where it was said (`inline`, a turn); a run whose meaning check fails becomes a turn unless it reacts by form or is an echo. **The engine reads the same form** (`LineForm` in `FloorTracker.swift` / `.kt`): asks and tells are turns there at once, echoes are left to behaviour. Both read `fixtures/line-form.json` (505 lines since round 2, written by `line-form.test.ts`; `UPDATE_LINE_FORM=1` rewrites it after a deliberate change; the round-2 classes changed 19 rows and added 82, and the engine's `LineForm.swift` / `.kt` need the same nine patterns), and the Swift and Kotlin tests fail on any line they read differently.

**Placement:** an acknowledgement goes into the turn-holder's live line as `addAck` on the chunk that was open when it began, and shows as that chunk's `ack` once the chunk closes (the speaker's next chunk opens, or the turn ends). Several in one gap share one line: each wording once, the newest three, joined with " · ". It never opens a turn and never moves a chunk.

**The meaning check** (Gemini, task `ack`, `gemini-3.5-flash-lite` with minimal thinking, then `gemini-3.1-flash-lite`): sent once per reaction as soon as it has ended with S1–S3 and S5 holding, off the audio path. It sends the turn-holder's last chunk in both languages, the short line and what the turn-holder said in the 2 s after it, and asks "only reacts, or adds something?" (`react` / `content` with a confidence). It may only upgrade: an acknowledgement judged `content` (confidence ≥ 0.5) becomes a turn, and so does an acknowledgement that is no reaction by form when the check fails (timeout, network, limit). Before placement it is never drawn; after placement its line stays exactly as it is (`AckLine.grew`), and the decision (`kind: 'turn', upgraded: true`) tells the screen to open the turn under it. A turn is never made an acknowledgement. A reaction judged `react` is counted for the household's habits (`a/h/<speaker or language>/<text>`); confirmed 3 times, it is accepted at 1.5 × the S2 limits.

**Measured** on the test set (`fixtures/ack-lines.ts`): the design's 106 lines (44 English and 44 Chinese reactions, each said mid-statement and right after a question; 18 real turns in the contexts written beside them, the ones with none in both) = 201 cases; the 56 extension cases (20 English and 20 Chinese reactions not in the design's lists, 16 short real turns said mid-statement); round 1 (2026-12-07): 64 short real questions and answers, 32 per language (多少钱？, 谁啊？, 几点来？ among them), and 32 new reactions, all said mid-statement, written before the S6/S7 rules but in view while writing them; a blind set of 48 short turns and 40 reactions written after the rules; and round 2 (R2-PREP): 32 echo questions (16 per language: really?, is it?, oh really?, no way?, are you sure?, 是吗？, 真的吗？, 真的假的？, 不会吧？, 是不是？, 啊？ …), each said mid-statement (expected: reaction) and into a pause where the speaker stops (expected: turn), and 32 short real questions said mid-statement (how much, what time, where and 多少钱, 几点, 谁啊 without a mark; is it far?, tea or coffee?, 好吗？, 行不行？, 还是明天？, 坏了吗？ …), written with the echo rule in view; plus 10 questions whose form alone cannot say which they are (can I?, are you okay?, you serious?, for real?, okay?, 能吗？, 你确定吗？, 好吧？, 可以吗？, 有吗？), reported and not scored. Times are synthetic (a statement 0–3 s, the line from 3.3 s, the speaker carrying on 0.4 s after it, answering, stopping for 1.5 s, or waiting), and the lines are text, not recordings. `ack.test.ts`, no key.

| Set | Before round 1 (behaviour alone) | Round 1, behaviour alone | Round 1, check to follow | **R2-PREP, behaviour alone** (no check: no key, limit hit, or check failed) | **R2-PREP, check to follow** (what is drawn before it answers) | **Round 2 (R2-CORE), behaviour alone** | **Round 2 (R2-CORE), check to follow** |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Design, 201 | 91.7% / 100% / 92.9% | 100% / 40.9% / 100% | 100% / 94.3% / 100% | 100% / 50.0% / **100%** | 100% / 100% / 100% | 100% / 50.0% / **100%** | 100% / 100% / 100% |
| Extensions, 56 | 72.7% / 100% / 6.3% | 100% / 55.0% / 100% | 100% / 100% / 100% | 100% / 57.5% / **100%** | 100% / 100% / 100% | 100% / 57.5% / **100%** | 100% / 100% / 100% |
| Round 1, 96 | 34.8% / 100% / 6.3% | 100% / 50.0% / 100% | 100% / 90.6% / 100% | 100% / 59.4% / **100%** | 100% / 96.9% / 100% | 100% / 59.4% / **100%** | 100% / 96.9% / 100% |
| Blind, 88 (round 2's classes were written against its misses) | — | 100% / 45.0% / 100% | 76.5% / 97.5% / 75.0% | 100% / 47.5% / **100%** | 76.9% / 100% / 75.0% | 100% / 47.5% / **100%** | 100% / 100% / 100% |
| Round 2, 96 (EN 48, ZH 48) | — | — | — | 100% / 100% / **100%** | 100% / 100% / 100% | 100% / 100% / **100%** | 100% / 100% / 100% |
| **Round 3 blind, 88** (EN 44, ZH 44; written after round 2's classes, untuned) | — | — | — | — | — | 100% / 40.0% / **100%** | **67.9% / 95.0% / 62.5%** |

Each cell is precision / recall of "is a reaction" / share of real turns kept as turns. Without a meaning check no real turn is swallowed in any set; the price is reactions shown as quiet turn lines: only interjections, response words, repetitions and interjection-led lines are taken as reactions by form (oh wow, yeah, 对对对, 好的, 哈哈), while totally, makes sense, 原来如此, 有道理 are unsure and so turns. Household habits recover them over time. When a check will follow, the unsure lines are drawn as reactions until it answers, so the turns still kept rest on the check: on the blind set 12 of 48 real turns were statements with no grammatical marker that round 1's S6 knew (upstairs, ask her, after dinner, both, 他哥哥, 跟小林, 我付过了, 问她), which only the check could make turns.

**Round 2 (R2-CORE), short real answers.** The classes added to *tells* above make all 12 turns by form, and the blind set reads 100% with a check to follow. It was written against those 12, so a fresh set was written after them (round 3, `fixtures/ack-lines.ts`: 48 short turns, 40 reactions, said mid-statement) and measured once: with no check every real turn is still kept (48/48); **with a check to follow, 30 of 48 real turns are turns by form and 18 are drawn as reactions until the check answers** (Mike did, tell Sam, next door, her phone died, we're out of soap, Sarah has it, he left early, 我没钱了, 房东来过, 下周吧, 放门口, 小王知道, 坐地铁, 走路去, 外卖到了, 水不热, 没电了, 要排队). None is lost (a check that answers `content`, or fails, upgrades it), but each shows as a reaction for about the check's round trip (p50 624 ms when measured). Two reactions are read as turns: how nice (a question word) and 离谱 (离 opens the company/direction class). The finding this answers: closed classes do not generalise to statements. A subject with a verb is the commonest short answer (her phone died, 外卖到了) and also the shape of the commonest fixed reactions (I see, got it, 我知道, 我晕), so form alone cannot separate them without a list of reactions, which the owner ruled out; what separates them reliably is the meaning check. Round 2: every echo question is a reaction mid-statement and a turn into a pause, and every short real question a turn, in both languages, with and without a check. The design's echo questions (really?, seriously?, wait, really?, 真的吗, 是吗), turns in round 1, are acknowledgements again when the speaker goes on: that is the design set's recall with a check going from 94.3% to 100%. Of the 10 unsure-by-form lines, said mid-statement, can I?, are you okay? and okay? are taken as acknowledgements (auxiliary and pronoun only, or a response word) and the other seven as turns; said into a pause, all ten are turns. The one round-1 reaction still missed with a check to follow is "you serious?" (a pronoun with a word of its own: a turn by form).

The blind set was first measured with an earlier S6 that let yes/no questions without a pronoun through as possible reactions: behaviour with a check to follow then kept 32 of 48 real turns (66.7%), and swallowed 坏了吗？, 要钱吗？, 能退吗？, 明早吗？. S6 was then changed to "every question is a turn" (the brief's rule, and the engine's); the 75.0% above is after that change, so it is no longer a blind figure for that one rule.

**With the meaning check** (`GEMINI_API_KEY=… GEMINI_TASKS=ack bun test src/core/__tests__/ack-live.test.ts`, calls paced 4.2 s apart): the round-1 run on 2026-12-07 could not measure it. Of 182 calls, 167 failed: Gemini answered 503 "high demand" (`server`) or timed out on both Flash-Lite models, and later 3.5 Flash-Lite hit the free-tier daily quota. With the check failing, every unsure line became a turn, as designed: real turns kept 100% on all four sets, recall 48.5% overall. The earlier run (before round 1, 151 calls, none failed) measured the check itself: design 100% / 100% / 100%, extensions 95.2% / 100% / 87.5%, check latency p50 624 ms, p90 819 ms. The two left wrong then were "tomorrow?" and 别买了 said mid-statement, which the check called reactions; both are now turns by S6.

### A whole paragraph (12)

`chunk.timing`, set once per event and then fixed (a complete chunk is not recomputed):

| Field | Meaning |
| --- | --- |
| `openedAt` | arrival of the chunk's first said character |
| `saidClosedAt` | the update that closed it |
| `leadFirstAt`, `leadDoneAt` | arrival of the lead's first and last characters (for a said lead: `openedAt`, `saidClosedAt`) |
| `readMs` | reading time of the lead: 15 characters a second (a Han character counts 3), at least 1.5 s (`READING`) |
| `readBy` | the subtitle model's read-by time: the later of `leadDoneAt` + 1 s and `leadFirstAt` + `readMs`; from the predicted lead length until the lead is done; null before any lead |
| `leadChars`, `leadLines` | the lead's length, predicted until done (4.2 English characters per Han character, or the inverse), and its lines at the one size (25 English or 10 Chinese characters a line): the height the read-by guard counts for a lead still arriving |

All on the caller's clock: pass the engine's `timestampMs` as `at` on every update (or on none: then the core's clock). On Lin's paragraph streamed in 1 s batches on the design's timing model, every chunk's `readBy` is within 2.1 s of the design's own (12.3), the difference being the batching; see the per-chunk printout of `turns.test.ts`.

### Quick view: how it sounds (14)

`soundLine(chinese.words, spelling)` gives one line per Chinese line: each word's respelling (or pinyin, in `spelling: 'pinyin'`; both in `'both'`) and per syllable its spoken tone (after tone changes) for the pitch line; Latin and digits as they are. It is built from the words the line already carries, so it costs no dictionary work, and is cached per words array: a whole 16-chunk paragraph takes 7.5 µs the first time and 0.4 µs after (Bun).

### Words are never divided (CORE-FIX-2)

The engine's deliveries can stop anywhere, inside a word ("grocerie" + "s? I bought"), a number ("3." + "50") or a Chinese word (超 + 市). The core never divides text there, in what was said or in a translation:

- **A pause** (`line.pause`) that comes while the text ends inside what may still be a word (a letter, digit or Han character; an apostrophe or hyphen after a letter; ".", "," or ":" after a digit: `mayContinueWord`) closes the chunk at the end of that word once the next text shows where it ends, with the marks that ride on it ("groceries?"), or at `final`. A pause after a mark or a space closes at once, as before. When the pause fell inside a Chinese word that more Han follows, that word's end must also be settled (no longer re-split: the last 4 characters can be). So 你明天在家吗 + a 300 ms pause closes after 吗？ when the question mark arrives, or after 吗 when other text does.
- **A mark at the very end** of text still arriving that may be inside a number (3. 1, 7:) does not close a chunk yet.
- **The aligner** takes a break only where the next character has arrived and shows it is one: an English mark followed by a space, a cue word that is whole ("so" is not "so" until the character after it shows it is not "some"), a Chinese word end that is no longer re-split. The time gate's force waits while the text stops on a mark. A translation revised before what is placed resumes at the next word boundary.
- At `final`, marks that arrive after their word's chunk closed join that chunk, so nothing is left open.

Checked by streaming with deliveries cut at random characters (`stream-words.test.ts`): the owner's English with pauses between deliveries (60 seeds), roommate turns with their English (all 16 hand-checked paragraphs plus numbers, 12 seeds, with and without times), ZH's Chinese (30 seeds). Every chunk boundary is a word boundary of the whole text. The hand-checked alignment results are unchanged, chunk for chunk, in all four streaming modes (lagging, leading, with and without times).

### Every line settles

Found from the real-key run ("菜了吗?" left unsettled): a pause closed the owner's chunk at "groceries" before the "?" arrived, so the "?" opened a chunk of its own that never closed (`final` closes only a chunk with a counted character). With a chunk still open, ZH's translation never got its final placement, so its tail stayed `partial`. Fixed by the pause rule above and by marks joining the last chunk at `final`. A second cause, found while testing: in a turn that switched language, the translation moved past the next chunk of its own language twice, so the chunk after a switch never got its English and the rest of it was dropped. Tests: a turn ending without punctuation, a turn ending right after a revision (the said text and ZH's tail both revised in the final event), a pause before the question mark, and a switch turn streamed in steps.

### Settled text and display words

The display shows a word only once it can no longer move to another chunk or change. What is checked of it (round 7): streamed through the core, 50,615 runs (every fixture string, joined clauses, and 6,720 runs with a clause-held word across the length cap, 1, 2, 3 and 5 characters at a time and with a revised last character) closed no chunk that later changed and none inside a word it shows, and gave the whole text's chunks (`src/core/__tests__/segment.test.ts`, "Chinese said, its chunks"); streamed through the feed, the cap runs and Sol's 今天晚上…把门锁上了… one character at a time put no word in two chunks and every character in exactly one chunk's words, at every update (`src/app/__tests__/chunk-words.test.ts`, which fails on the round 6 code). The owner's direction (the Chinese translation under English chunks) is not in either test. The core says so per chunk line:

- `chunk.lead.settled`, `chunk.secondary.settled`: the length of `text + partial` (UTF-16) that is final for this chunk, in whole words with their marks. It only grows; it equals the whole line once `done`.
- **Translation line**: the words before the first place the aligner could ever break this chunk's translation, whatever arrives next: a mark or a cue word from half the expected length, a plain word from 0.9 of it (after a chunk closed on length, a pause or a switch, or while the chunk is open), or a word the time gate would force. Before the next chunk's first words are known, any cue word counts. While the chunk is open, its expected length is taken from the least it will keep (the said line's settled end). The prediction is also **committed**: the aligner never breaks inside what it reported settled, so the guarantee holds even when a later join changes the group.
- **Said line**: all of it once the chunk is closed. While open: whole words before the line's stable point (the last 4 characters, or earlier while a word only its clause decides is still open, `TextStream.stableEnd()`; before round 7 the chunker used the last 4 characters without that hold and could close a chunk inside 门锁, which the feed then drew in both chunks: council round 7 P-1 and Sol UI-1), and before any place the chunk could still close: a clause break the cap may prefer (from 8 ems, before 因为/我/你… or after 了/吧/吗…), or a run of the other script that may become a switch; and only once the chunk's language is known. Also committed: the chunker never closes the open chunk before it.

`displayWords(line)` gives the line's units, each `{ id, text, start, end, settled, kind }`, offsets into `text + partial`:

- English: words with their punctuation ("fridge?”", "3.50."), an opening quote joined to the word after it.
- Chinese: the segmenter's words (the line's own `words`), a mark riding on the word before ("吗？”", an opening quote on the word after), a Latin run as one unit ("New York", "Costco"), a number with its unit ("12月", "3号", "7点45", "3.5").
- `id` is `stream:offset` (`said:24`, `en:40`, `zh:7`): unique within the turn, and a settled word's id, text and range never change. An unsettled word's text may still grow ("grocerie" → "groceries?").
- `settled`: the word ends inside `line.settled`.
- Cached per line object, so calling it on every render is a lookup while the line is unchanged.

`wordUnits(text, language, tokens?)` gives the same units for any other text (History, a sheet).

**How the app replaces its copy** (`src/app/stage.ts` `leadWords`, which re-derives the aligner's breaks and cue words): for each chunk, `const words = displayWords(chunk.lead)`; release words in order while `words[i].settled`; key each word by `words[i].id` (stable). Drop `CUES`, `countHan`, the 0.5/0.9 thresholds and `splitWords(joinEnglish(...))` from the stager. For the said line, `displayWords(chunk.secondary)` the same way (all settled once the chunk is closed). The kit and `liveFeed` need to pass the core's `ChunkLine` (or its `settled` and `displayWords`) through `TranscriptChunk`.

Measured on the design's paragraph (section 12) streamed in 1 s batches on its timing model (`turns.test.ts`): an English word is settled p50 0 s and p90 1 s after its text arrives; waiting for its chunk's line to be done would be p50 2 s, p90 4 s. 130 of 140 words are settled before their line is done. On the randomly cut streams above, no settled text ever changed or moved (`SettledWatch`), and no settled display word's text changed.

**Placed once (round 3).** A short line said as a line of its own goes through `acks.reaction(event, holderLine, { own: true })`: the same rules decide it, but the app holds its text off screen until the decision no longer waits (`checking` is true while a meaning check is in flight), for at most 1.2 s, and then places it once as a turn or as an acknowledgement. The meaning check is asked at the engine's first `pending` report of the line, not after the holder goes on, so its answer normally arrives inside the cap. Measured numbers are in `docs/design/calm-transcript.md` 11.11.


**Round 4 (in `ack.ts`, for a line of its own).** Three changes, so a line's text and voice wait only while something can still decide them:

- **No check, no wait.** When no meaning check can judge the line (none available: no key, the quota used up, Google out of reach; or its check failed), a line that is no reaction by its form (S7) is a turn at the engine's first report of it (`pending`), whatever the holder does next. Before, it waited for S4 like a reaction candidate.
- **`content` decides at once.** A check answering `content` (confidence ≥ 0.5) on a line still pending makes it a turn then, without waiting for S4. A `react` answer still waits for S4 (the holder going on).
- **`meaningState()`** says why the check cannot judge short lines now, or `undefined` when it can: `no-key`, `quota` (the day's quota used up), `offline` (Google could not be reached), `limited` (the per-minute limit), `rejected` (the key or the request refused). The Latency page shows it in one row (`docs/app-shell.md`). Tested in `ack.test.ts` ("why the meaning check cannot answer"); the first two through the app in `src/app/__tests__/liveSession.test.ts`.

### Read-back text

A session that should stay silent sometimes reads the speaker's own words back in the same language; the engine drops that audio but not the text (live-engine 4d). The line drops it from the translation streams it keeps, deciding from the streams alone:

- A clause of a translation stream (cut at its marks) is read-back when it copies, in the same language, a clause someone said within `READBACK_RULES.windowMs` (4 s) before it arrived (or up to 0.5 s after): this turn's own said text, any other live line's, or any utterance `learning.acks` saw.
- **Never a real translation that shares words**: the copy must start where a said clause starts; a copy of fewer than 4 units must be that whole said clause; at least 60% of its units are the said clause's own (a run of the other script in the said text, such as 酱油 in English, may stand for 1–3 units). A clause of one unit is a copy only when it continues the copy just before it ("man." after "so tired,").
- **The translation still owed comes first**: a clause is read-back only once the stream has already translated at least half of this line's own speech in the other language (before the copied text, when it copies this turn; else all that had arrived). So "Okay." → 好的 right after a roommate's 好的, and "so tired" → 累死了 in a turn that then says 累死了, stay as translations.
- The kept text only grows: a clause still arriving is held back while it could still turn out to be a copy, and passed on as soon as it cannot. The common case (nothing said in that language in the last 4 s) passes the stream through unchanged at no cost.

Effects: the chunks, `snapshot.text` (ZH's Chinese for a `said: 'en'` line) and the ZH words' offsets are of the kept text. `line.translationText(language)` is the kept stream and `line.readBack(language)` what was dropped. `finalizeUtterance` logs the line's kept translation when the line has one (not the `translation` passed in). Example (`ack-short`): ZH's 我明天要去机场接我妈妈。几点？ for the owner's "I am going to the airport tomorrow to pick up my mom." keeps 我明天要去机场接我妈妈。 (the roommate said the same sentence 12 s earlier: out of the window) and drops 几点？, which the roommate had just said.

### Reactions inside a turn

The engine sends a `ReactionEvent` per short run of the other language inside the turn-holder's utterance, with its decision (`pending`, `reaction`, `turn`, `embedded`), and source events carry `segments` (the text by spoken language, with arrival times). Pass both: `line.updateSaid(text, { segments })` and `learning.acks.reaction(event, holderLine)`.

- `reaction`: the run is taken out of what was said ("…没接。Oh no, 后来…" shows as "…没接。后来…") and becomes an acknowledgement after the chunk holding the text before it (`chunk.ack`, its trailing comma dropped, `parts[].atMs` its arrival). As before, it shows once that chunk closes, joins others in the same gap, and never moves a chunk.
- `pending`: what was said is held back from that run on until it is decided, so nothing shown changes when it is. Once the engine has sent any reaction event, a short run with no decision yet is held the same way for at most `REACTION_HOLD_MS` (2 s) after it.
- `embedded` (Costco, 酱油) and `turn`: the run stays where it was said, as part of the sentence (a long run is a switch, by the chunk rules). The decision has `kind: 'turn', inline: true` (and `embedded: true`): the screen opens no turn for it.
- At `final` nothing is held.
- **Behaviour, then meaning**: the engine's decision is the behaviour. A `reaction` then goes to the same meaning check (Gemini `ack`), with the holder's chunk in both languages and what they said after it; `content` with confidence ≥ 0.5 turns it into a turn: before placement it is removed (never drawn) and the decision says `upgraded`; after placement its line stays exactly as it is (`grew`).

`splitReactions(text, segments, runs, holder, expectRuns, nowMs, final?)` is the pure function behind it, for tests and tools.


Additions only; nothing was renamed or removed. Meanings that shift:

- `CHUNK_RULES.maxChars` is 20 (was 18) and is now in ems; Latin and digits count by width, not as characters.
- `ChunkEnd` has a new value, `'switch'`; `ChunkRange` has an optional `language`.
- A turn's chunks can now be in English: `english` / `englishPartial` are then what was said; `joined` is only for a translated English line.
- For a line created with `said: 'en'`, `snapshot.text` / `words` are ZH's Chinese and `start` / `end` point into it; English chunks are chunked by the English rules.
- `line.pause()` without an argument behaves as before; with a length it applies rules 3 and 4.
- `line.settled` waits for ZH's Chinese only when the turn has a chunk said in English and some of ZH's text has arrived.
- `update()` and `finalizeUtterance` turn Traditional characters into Simplified; the log keeps Simplified.
- `viewConversation` chunks have the new fields; an owner's line logged without stored chunks is now chunked on their English with the Chinese aligned over it (it was the other way round).
- `GeminiTask` has a new value, `'ack'`, with its plan in `GEMINI_PLANS`.
- `LearningCore` has a new member, `acks`.

CORE-FIX-2 (additions only; nothing renamed or removed):

- `ChunkLine` has `settled` and `offset`; `AckLine.parts[]` may have `atMs`; `AckDecision` may have `inline` and `embedded`; `UpdateOptions` has `segments`; `AlignOptions` has `stableEnd` and `openKeeps`; `LiveLineOptions` has `recent` and `runs`; `AckDetectorOptions` has `heard` and `runs`. New: `line.reaction`, `line.translationText`, `line.readBack`, `line.heldAck`, `learning.acks.reaction`, `displayWords`, `wordUnits`, `splitReactions`, `REACTION_HOLD_MS`, `ReadBackFilter`, `RecentSaid`, `READBACK_RULES`, `mayContinueWord`, `wordEnd`.
- `line.pause()` that comes while the text may end inside a word closes the chunk at the end of that word once it is known (above), not at once. Code that expected the close in the same call (a test of 我下班以后去超市 + `pause(500)`) sees it with the next text.
- Translation text that reads back said text is no longer in the chunks, `snapshot.text` (for `said: 'en'` lines) or the logged `translation`.
- A chunk said in the language of a switch now gets its translation when it comes after a chunk of the other language (it got none, and the rest of the translation was dropped).
- Faster: the aligner's break search no longer slices the text at every space (it was quadratic in the translation's length), and a line re-annotates only from the last clause mark before what changed (tone changes never cross one). Results are the same: checked against the whole-text split at 300+ points of streamed text, and the alignment of every hand-checked set is unchanged.

### What the design asks that the data cannot support

- **Acknowledgements spoken over the speaker** (11.11, the common case): one microphone and one voice detector put both voices in one utterance, and the engine keeps one session's text. A "yeah" said over Lin arrives, if at all, as a short Latin run inside her Chinese (an embedded word) and cannot be separated. S3 and S4 can be measured only for reactions in a gap. Needs E1 and E5, and speaker recognition.
- **Rule 4's "the next word starts 250 ms or more after it"** cannot be seen in text that arrives in batches about once a second; it is implemented on the silence the screen measures (`pause(gapMs)`).
- **10.4's time gate** works at the resolution of the transcript batches (about 1 s), coarser than its 150 ms tolerance; it changed no result on the hand-checked sets.
- **The household habit** and **participation** (11.9) need per-speaker identity to be right; per language today, a habit is the whole other side's. Participation and "You said it" are built (see [Participation](#participation) and [You said it](#you-said-it)); both are exact only once speaker recognition knows the owner.

### How much the owner understands

`understanding().share`: of the running learnable words in roommates' speech (owner lines excluded) over the last 14 days (`UNDERSTANDING_WINDOW_DAYS`), the share whose current state is known or practising. Every occurrence counts, so common words weigh as much as they are heard.

`stage`: `'beginner'` (English leads) or `'reading'` (Chinese leads). It enters `reading` at 80% (`READING_ENTER_SHARE`) and leaves below 70% (`READING_LEAVE_SHARE`); it never changes on fewer than 300 running words (`UNDERSTANDING_MIN_WORDS`); and once read during a conversation it stays fixed until that conversation ends. It is stored (`c/stage`), so a restart does not flip it. A full recount over 529 words took 0.25–0.3 ms; the result is cached until a line is logged or a word changes state. Read it when a conversation starts or at a pause, not per frame.

### First appearance

`WordView.dots` is true for a practising word on its first appearance in the conversation (its first occurrence in the first line that showed it), and stays true on that line. Later lines and later occurrences are false. The owner's lines count by their Chinese (what was shown when the English was logged, and all of it once final).

### Measured numbers (calm transcript)

Bun 1.4.3 on the Apple M5 Pro, load average 4 unless noted. Hermes not measured for these calls.

| What | Result |
| --- | --- |
| Per caption update, existing benchmark, before → after (committed core run from a copy, interleaved, same load) | median 4.0–4.2 → 3.4–3.6 µs; tail revision 6.7–7.1 → 5.5–5.9 µs. No regression (the difference is within the setup's variation) |
| Chinese update + English update with chunks, alignment and dots (new benchmark) | median 4.9–5.5 µs, p99 18–37 µs |
| **Turns pass (2026-12-07), before → after**: the committed core copied aside and the new one, run alternately in separate processes, 4–5 pairs, same load (average 3.6–4.8) | caption update median 3.3–3.6 → 3.9–4.3 µs (p99 8–12 → 10–13 µs); tail revision 5.2–5.7 → 5.9–6.8 µs; with the English 4.4–4.9 → 5.3–6.1 µs (p99 15–24 → 18–28 µs); a 120-character paragraph in 3-character batches with its English 19.9–22.2 → 20.8–24.6 µs. **About 0.6 µs (17%) slower per update**, 1 µs with the English. The profile spreads it over the richer chunk (two lines and its timing for the open chunk) and the Traditional scan; complete chunks are reused without being looked at, so the cost does not grow with the paragraph |
| Chunker alone, per update, 30-character sentence | 0.20 → 0.11 µs |
| `soundLine` for a whole 16-chunk paragraph / cached | 7.5 µs / 0.4 µs |
| `acks.update`, a statement, a reaction and the resume (3 updates) | median 1.3 µs |
| `wordInLine` sliding along a 20-character line | median 0.6–0.8 µs, p99 7–16 µs |
| Spotlight decision, 34-character turn | median 11–22 µs |
| `understanding()` full recount, 529 words / cached | 245–303 µs / 2.5 µs |
| **CORE-FIX-2 (2026-12-07), the existing benchmark before → after**: `bench.test.ts`, the committed core copied aside and this one, run alternately in separate processes, 5 pairs, load average 3.4–5.4 | caption update median 3.9–4.1 → 3.8–4.0 µs (p99 10.3–12.6 → 10.3–15.8 µs); tail revision 6.1–6.4 → 4.5–5.0 µs; Chinese + English update 5.8–6.4 → 5.8–6.2 µs (p99 20.1–23.9 → 17.3–27.8 µs). **No rise**: the added work (settled prediction, said-line commit, read-back check) is paid for by the incremental annotation and the linear break search |
| The same, both cores in one process, alternating rounds (3,000 lines of 30 updates each, same load) | caption update alone 3.50 → 3.17–3.21 µs (p99 11.3–11.5 → 10.2–10.4); with English, the Chinese update 4.17–4.25 → 3.50–3.58 µs; the English update alone 0.42 → 0.54–0.58 µs (p99 4.9–5.2 → 3.5–3.6): on this short sentence the English update by itself costs about 0.14 µs more (the settled prediction), and the step it belongs to (Chinese + English) about 0.55 µs less |
| A 124-character English translation streamed 4 characters at a time over a 20-character Chinese line, 20,000 lines (one run each, under the CPU profiler) | 1,286 → 692 ms in total (the break search was quadratic in the translation's length) |
| Settled text, paragraph in 1 s batches | English word settled p50 0 s, p90 1 s after arriving (its line done: p50 2 s, p90 4 s) |

## Gemini

The core makes five kinds of Gemini text call. All of them go through `requestJson` in `gemini.ts`, and every setting (model, thinking, output limit, time limits) is in one place, `GEMINI_PLANS`. The live translation itself (the Gemini Live WebSocket) is not part of the core; see `docs/live-engine.md`.

| Call | Core API | Who waits | Sent to Google |
| --- | --- | --- | --- |
| `translate` | `search.translate(text)` | The owner, after submitting a search | Only the text the owner typed and submitted. |
| `replies` | `suggestReplies(lines)` | The owner, after a roommate's turn | The last 6 lines of the conversation as text (Chinese or English, as logged), each marked `OWNER` or `ROOMMATE`. No names, speaker ids, times or audio. |
| `enrich` | `enrichPhrases(texts)` | Nobody (after a conversation, or saving a phrase that has no meaning yet) | The phrase texts only: short Chinese clauses from the roommates' speech, with no surrounding line. |
| `ack` | `learning.acks` (the meaning check), also for reactions the engine found inside a turn (`acks.reaction`) | A short line said on its own: its text is held off screen until the answer, at most 1.2 s (measured median 249–624 ms, calm transcript 11.11); inside a turn nobody waits: the screen draws by behaviour and the answer can only upgrade an acknowledgement into a turn | One short reaction: the turn-holder's last chunk in both languages, the reaction's text, and the turn-holder's text in the 2 s after it (for a reaction inside a turn: the chunks after it). No names, ids, times or audio. |
| `refine` | `refineLines(ids?)` | Nobody (after the turn) | For each line: its Chinese, its English translation, its words with their character offsets, and its chunks. Lines are named `L1`…`L12` within the request. No ids, speakers, names, times or audio. |

### Privacy: what the text calls add

The live translation already streams all microphone audio to Google, and Google returns the transcript and the translation. The background calls (`enrich`, `refine`) send that same text back to Google: they reveal nothing a roommate said that Google has not already received as audio. What they add:

- The text is sent a second time, to a different endpoint (`generateContent`), under the same API key. `refine` and `replies` put several lines of one conversation in one request.
- `translate` sends what the owner types in Search, which is not otherwise sent.
- `ack` sends short pieces of the live conversation while it happens (one request per reaction in a gap), a few seconds after the audio.
- How Google may use the text depends on the key's billing. Google's Gemini API terms (https://ai.google.dev/gemini-api/terms) say that on unpaid services Google may use submitted content to improve its products, and human reviewers may read it; with billing enabled it does not. The same applies to the Live audio. The key measured here is a free-tier key. Verify the current wording before the app states it to the owner.

Nothing is sent without a key. Nothing is sent for lines the owner deletes before refinement.

### Models and limits (measured 2026-12-07)

Each plan is in `GEMINI_PLANS`. The first model is used. The second is used only when the first is unavailable to the key or over its limit. The chosen model was measured through the plan in the final run of the whole suite with the key. The other rows are single-model runs of the same tests (`GEMINI_MODEL=…`).

| Call | Plan (model / thinking) | Limits | Measured: latency p50 / worst | Quality on the hand-checked set |
| --- | --- | --- | --- | --- |
| `translate` | `gemini-3.5-flash-lite` / minimal, then `gemini-3.1-flash-lite` / minimal | 1,024 output tokens; 3.5 s per request; 8 s per call | 880 / 1,592 ms (24 calls). Earlier run: 810 / 1,038 ms | 12/12 English → Chinese, 11/12 Chinese → English (literal and meaning both right). Earlier run 24/24. 你好: "you good" / "hello" |
| | `gemini-3.1-flash-lite` / minimal (alone) | | 1,581 / 5,164 ms | 24/24 |
| `replies` | `gemini-3.5-flash-lite` / minimal, then `gemini-3.1-flash-lite` / minimal | as `translate` | 938 / 1,111 ms (10 calls). Earlier run: 919 / 2,487 ms | Suggestions that fit the line for 10/10 lines |
| | `gemini-3.1-flash-lite` / minimal (alone) | | 999 / 3,206 ms | 10/10 |
| `enrich` | `gemini-3.5-flash-lite` / low, then `gemini-3.6-flash` / low | 8,192 output tokens; 30 s per request; 60 s per call | 982 / 3,520 ms (11 calls) | One phrase per call 10/10 (literal and meaning), all 10 with a usage note and replies; all 10 in one call 9/10. 你好: "you good" / "hello" |
| | `gemini-3.6-flash` / low (alone) | | 3.2 / 3.3 s | 2/2, then its daily quota ran out |
| `ack` | `gemini-3.5-flash-lite` / minimal, then `gemini-3.1-flash-lite` / minimal | 256 output tokens; 2.5 s per request; 4 s per call | 624 / 1,921 ms (151 calls; p90 819 ms) | See [Acknowledgements](#acknowledgements) |
| `refine`, meaning in sentence | `gemini-3.5-flash-lite` / low, then `gemini-3.6-flash` / low; 12 lines a request, 3 requests at once | as `enrich` | 2.7 / 4.3 s per 12-line request (14 calls) | 160/163 (98%). Other runs: 161/163, 161/163; with minimal thinking 160/163 at the same speed. Offline rules: 161/163 |
| | `gemini-3.6-flash` / low (alone) | | 8.3 / 16.3 s | 159/163 |
| | `gemini-4-hydrogen` / low (alone) | | 26 / 60 s | 71/72 on the 6 of 14 requests it answered; the rest were 503s, timeouts and its daily quota |
| | `gemini-3.8-flash` / low (alone; `gemini-flash-latest`, the old default) | | none answered | 0/163: 503 "high demand" or no answer in 30 s on all 14, then its daily quota |
| `refine`, English per chunk | same request | | (in the same requests) | 50/50 chunk groups right (offline alignment: 47/51); Gemini's split was stored for 7 of 16 paragraphs, and the offline split was kept for the rest |

Why these models: the owner wants the fastest and the most accurate, and price is no concern. `gemini-3.5-flash-lite` was the fastest model that answered, and on every set it scored as high as any slower model that answered. So it comes first for every call, including the background ones, where the most accurate model was the goal. No measured model beat it on accuracy. The Pro and Gemini 4 Neon/Carbon models were not measured, because a free-tier key has no quota for them. Thinking is `minimal` where a person waits; it made no measured difference to quality on these sets. Background calls use `low`, because the refinement scored the same with it at no cost in speed. The fallback models keep the calls working when a free-tier key runs out of requests (15 a minute per Flash-Lite model).

Meaning in sentence, Gemini against the offline rules: both get 160–161 of 163. Gemini is not more accurate on this set. Its value is outside the set: words the 40 context rules do not cover, and an English split under chunks that follows the meaning.

How the numbers were taken: `GEMINI_API_KEY=… bun test src/core/__tests__/gemini-live.test.ts`, through the core's own code (`search.translate`, `suggestReplies`, `enrichPhrases`, `refineLines`). Latency is the whole call as the caller sees it, retries included, from a Mac on home broadband. To measure another model through the same code, set `GEMINI_MODEL=<id> GEMINI_THINKING=<level>`. `GEMINI_PACE_MS` spaces the requests, so a free-tier key's per-minute limit is not what gets measured. `GEMINI_TASKS` limits the run to some of the calls.

Hand-checked sets: `fixtures/gemini-cases.ts` (12 English and 12 Chinese search phrases, 10 roommate lines for replies, 10 phrases for enrichment, with the owner's 你好 → literal "you good", meaning "hello" in all three), `fixtures/meanings.ts` (the 163 word-in-sentence cases) and `fixtures/chunk-paragraphs.ts` (16 paragraphs). Two `meanings.ts` patterns were widened for Gemini's correct wordings: 别 accepts "Don't" and "do not". The offline scores are unchanged.

What this free-tier key could use (`GET /v1beta/models`, then one request each, 2026-12-07). Google's docs do not list free-tier text limits; these come from the 429 replies:

| Model | On this key |
| --- | --- |
| `gemini-3.5-flash-lite` (`gemini-flash-lite-latest`) | Answers. No daily limit hit in about 250 requests today, sent up to 3 at once; a few 503s and per-minute 429s. |
| `gemini-3.1-flash-lite` | Answers. |
| `gemini-3.6-flash` | 5 requests a minute, 20 a day. |
| `gemini-3-flash-preview` | 5 a minute. Answered "Say OK" in 1.2 s and a phrase in 4.7 s once; later requests timed out. |
| `gemini-4-hydrogen` | 20 a day; many 503s; 3–22 s per phrase even with low thinking. |
| `gemini-3.8-flash` (`gemini-flash-latest`, the old default) | 20 a day. `gemini-3.7-flash` shares its quota. |
| `gemini-3.5-flash` | One request got no answer in 40 s. |
| `gemini-pro-latest` (`gemini-3.1-pro`), `gemini-3.1-pro-preview`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-omni-1.2-flash` | Limit 0 on the free tier: not usable without billing, so not measured. |
| `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`, `gemini-4-argon` | 404, "no longer available to new users". |

A free-tier key therefore runs the background calls mostly on the fallback model. With billing on, the first model in each plan answers, and the Pro and Gemini 4 Neon/Carbon models become available. They should be measured with that key (`GEMINI_MODEL=…`) before any is put first in a plan.

### How a call behaves

- **Request**: `POST /v1beta/models/<model>:generateContent`. The key goes in the `x-goog-api-key` header, never in the URL. `generationConfig` = `responseMimeType: 'application/json'`, `responseJsonSchema` (the call's JSON Schema), `maxOutputTokens`, `thinkingConfig.thinkingLevel`. No `temperature`: Gemini 3.6 and later and Gemini 4 ignore it, and Google's docs say it will be rejected in a future release.
- **Answer**: the text parts that are not thoughts, parsed as JSON, then checked by the call's own parser. Chinese fields must contain Han characters, English fields must contain no Han characters, and required fields must not be empty. Anything else is a failure.
- **Retry**: once, after a backoff (250 ms for the calls a person waits for, 1 s for background calls, with jitter, or the server's own `retryDelay` if it fits the time budget). A call is retried after a request timeout, a network error, a per-minute 429, a 5xx, an answer that is not JSON, the wrong shape, or a cut-off answer (`MAX_TOKENS`).
- **Next model**: a daily quota or a limit of 0 on the key's tier (429 with a `…PerDay…` quota id), a retired model (404), and a per-minute 429 that will not clear within the budget all move to the plan's next model at once. The core remembers that model as unavailable for this key (1 hour for a quota, 1 day for a 404, the retry delay for a per-minute limit), so later calls skip the wasted round trip.
- **Out of reach** (round 2): a call that ends in a network error or with its whole budget spent holds back every model it tried for 30 s (`OFFLINE_HOLD_MS`), so `geminiAvailable` says no and what waits on a check (an acknowledgement) is decided without one. The next call after that tries again.
- **Not retried**: 400, 401, 403 (a bad request or a bad key), and a safety block.
- **Never throws**. Each caller falls back as before: dictionary meanings (`enrich`), offline replies (`replies`), `needs-connection` (`translate`), and nothing changed (`refine`, whose failed lines stay pending for the next `refineLines()` call).
- **Debug log**: every call is recorded. `recentGeminiCalls()` returns the last 50, and `GeminiOptions.onCall(record)` (pass it in `createLearningCore({ gemini })` or `createSearch({ gemini })`) receives each one as it finishes. A record is `{ task, at, ok, model, ms, attempts: { model, ms, error? }[], error? }`, and `error` is `{ kind, status?, message? }`. `kind` is one of `no-key`, `no-fetch`, `timeout`, `network`, `rate-limited`, `quota`, `unavailable`, `server`, `rejected`, `blocked`, `truncated`, `bad-json`, `invalid`; `message` is Google's own message, shortened. The key is never logged.

### Why refinement refined nothing (0/163)

Two causes, both reproduced on 2026-12-07 by running the original `refine.ts` and `gemini.ts` (from git `HEAD`) on six lines with the real key:

1. **The model would not answer.** The old default `gemini-flash-latest` is `gemini-3.8-flash`. On this free-tier key it has a quota of 20 requests a day, and that quota was spent when the coordinator ran the test. Every request got `429 RESOURCE_EXHAUSTED` (at 06:56 UTC: "requests per day limit exceeded on Free Tier … retry in 1h3m"). After the daily reset at 08:00 UTC, the old code's first request got `503` "This model is currently experiencing high demand" after 7,970 ms. In the measurement run after the reset, all 14 requests to `gemini-3.8-flash` failed with 503s or got no answer in 30 s, and then the quota ran out again: failed requests count against it. Even with quota, the 163 lines take 28 requests at 6 lines each, which is more than 20.
2. **The failure was invisible.** `generateJson` turned every failure (HTTP status, timeout, bad JSON) into `undefined`. It had no retry and no other model to try. `refineLines` then skipped the batch and returned 0, so "0 lines refined" was the only sign.

The request itself was valid. The same `responseSchema` request to `gemini-3.5-flash-lite` returned correct JSON.

The fix: each call has a plan with a model that answers on this key, and a fallback model. A daily quota, a retired model or a per-minute limit moves the call to the next model. Transient failures are retried once. Every failure is recorded with Google's reason (`recentGeminiCalls()`, `onCall`). Batches are 12 lines, so a conversation takes half as many requests. Lines whose request failed are sent again on the next `refineLines()` call.

### What Gemini gets wrong (do not rely on it)

Seen in the measurement runs above. The app should not rely on any of these:

- **The literal meaning is sometimes not literal.** 不好意思 came back as "not have meaning" (it is "not good meaning"); 随便 once as "as you wish", which is a meaning, not a word-by-word gloss. 你好 → "you good" was right in every run. Show the literal meaning as a learning aid, never as the definition.
- **Some words get the wrong sense in context.** 就 in 我马上就来 ("I'll be right there") came back as "then" in every run; 还 in 我还要一碗饭 ("another bowl") as "still"; 给 in 你给我一个苹果 as "to" rather than "to give"; 要 in 你要去哪儿 once as "to go". In one run 3.6 Flash gave 在 in 钥匙在桌子上 as "are" and 没 in 我没钱了 as "to be out of". About 2% of words are wrong, the same rate as the offline rules, though not the same words.
- **Style drifts.** Grammar described instead of translated ("(emphasizes imminence)", "(sequential particle)") before the prompt asked for the house style; "Don't" capitalised, "dont" without its apostrophe. Meanings are cut to 28 characters with "…" when longer.
- **The English split under chunks is often refused.** Gemini's split is stored only when its pieces, joined, are exactly the line's English, with one piece per chunk. That held for 3–7 of 16 paragraphs; for the rest, the offline alignment stays.
- **Some answers are left out.** In a batch, a phrase or word is occasionally missing from the answer (慢走 once came back without enrichment, and 吧 in 吃吧 once had no meaning). The offline meaning then stays.
- **Availability on a free-tier key.** Flash-Lite allows 15 requests a minute and occasionally returns 503s. 3.6 Flash and Gemini 4 Hydrogen allow 20 a day; 3.8 Flash also 20 a day, and it was overloaded. Latency varies with load: the same 3-word request to Gemini 4 Hydrogen took 2.9 s once and 22 s another time. A request can hang with no answer (3.5 Flash for more than 40 s, 3.8 Flash for more than 5 minutes), which is why every request has its own time limit.

## Storage layout

One `KeyValueStorage` (`getString`, `set`, `remove`, `keys(prefix)`, optional `compact()`), implemented by `createMmkvStorage(mmkv)` and `createMemoryStorage()`, wrapped by `WriteBehindStorage`. Keys: `a/h/<speaker or language>/<text>` how often the meaning check confirmed a reaction (11.11); `k/w/<word>` word record (`kh` says whether `known` came from HSK seeding; `s` when the owner last said it); `k/x/<id>` a Chinese line the participation rule holds back from `heard` (`"1"`) or counted because the owner was near (`"c"`); `k/c/<id>` an owner line's "You said it" credits, word → cards before and after; `l/u/<id>` utterance; `l/d/<day>`, `l/s/<speaker>`, `l/w/<word>` newline-separated utterance ids; `s/c/<cardId>` review card; `s/d/<day>` review counts; `p/c/<phrase>` phrase counts; `p/m/<phrase>` Gemini meaning; `p/s/<phrase>` saved, value = time saved (`"1"` from older builds); `c/s/<word>` the utterances the word was a spotlight of, one `<id> <time>` per line; `c/stage` the reading stage and the conversation it was decided for.

## Dictionary asset

`src/assets/dict/zh-dictionary.data.ts` (generated; licence in `src/assets/dict/NOTICE.md`) holds 116,266 simplified headwords (CC-CEDICT of 2026-12-07, and the words it lacks: 好的, 等会儿, 等会, 大扫除, A4纸, and round 7's household bills, 好说话, 第几, 真的假的) in a few strings: words grouped by length and sorted (fixed-stride binary search, no index to build at load), one ASCII cost and one metadata character per word, base-64 offsets, and an ASCII payload of numbered pinyin and English senses. Tone-mark pinyin and respellings are derived from the numbered pinyin when a word is shown. It also carries search's indexes (`search`, see [search-and-speech.md](search-and-speech.md#measured-numbers)): 11.43 MB in all (11,425,134 bytes after round 8; 11,425,104 after round 7; 11,423,162 after round 6B; 11,418,042 after round 6; 11,412,650 after round 5; 11,411,162 after round 4B; 11,152,651 after round 4), 4.0 MB of it the search indexes. Rebuild, then compare the new asset with the old one entry by entry:

```sh
bash tools/dict/fetch.sh <sources-dir>
cp src/assets/dict/zh-dictionary.data.ts <old-asset>
bun tools/dict/build.ts <sources-dir>
bun tools/dict/compare.ts <old-asset>        # every changed first sense or default reading, then counts
```

**Merged traditional forms** (round 2): when two traditional forms simplify to the same word and reading (咸 "all" and 鹹 "salty"), their senses are listed in CC-CEDICT's line order unless the longer heard words written with another form outweigh the first form's 4 times or more (`FORM_EVIDENCE_RATIO`); then that form's senses go first. Before, the second form's senses were appended and often cut by the four-sense limit, which lost "salty". 25 entries changed their first sense; see "Meaning in this sentence". The rebuilt asset is the same size (11.13 MB) and has the same 116,185 headwords.

**Merged traditional forms, round 4.** Two faults in that mechanism, both found through 困 and 药:

- A form's senses could still be cut by the four-sense limit: 困 has five senses of its own ("to trap" … "destitute"), so 睏 "sleepy; tired" never reached the asset. Now the first sense of every merged form that is not only a variant is kept (`leads` in `cleanSenses`): it replaces the last sense that is not one.
- A first form in no heard word at all kept its place whatever the other form weighed. That was meant for 喂 "hey" (0 against 餵 "to feed" 563), but it also kept 葯 "leaf of the iris" ahead of 藥 "medicine" (16,148) and so undid round 2's 药; likewise 攷 "to beat" ahead of 考, 証 "to admonish" ahead of 證, 彔 "to carve wood" ahead of 錄, 秖 and 懞. Now another form heard in 20 or more longer words outweighs a first form heard in none (`FORM_MIN_EVIDENCE`), and 喂 keeps "hey" through `SENSE_OVERRIDES`.

Weighing forms by the longer words written with them says how a form is used inside words, not how the character is used on its own (困难 outweighs 犯困, yet 困 said alone is "sleepy"; 很困 is heard 184 times and 好困 64 in the subtitles). So every heard character whose reading merges several forms (132 with a subtitle count) was checked by hand for what it means said on its own, and these moved their everyday sense first (`SENSE_OVERRIDES`): 困 "sleepy", 面 "noodles", 表 "watch", 周 "week", 丑 "ugly", 闲 "idle" (was "enclosure"), 台 "platform; stage" (was "(classical) you"), 冲 "to rinse", 布 "cloth", 克 "gram", 链 "chain" (was "cable length"), 赞 "to praise", 麻 "numb", 烟 "cigarette". An override's parts are no longer listed again after it.

**One-line senses** (round 4). A sense is shown under a word on one line of 28 characters (`MAX_MEANING_LENGTH`). A longer one used to be cut wherever the line ended (外卖 "to provide a takeout or…", 层 "to pile on top of one…"). The build now gives such a sense a short head and puts the rest in brackets, which the line leaves out and the word sheet keeps: "to pile on top (of one another)", "Lantern Festival (the final event …)", "the head of an institution (whose name ends in 院)". It cuts only where a phrase ends: a leading article; before ", " when what follows is not the rest of a list; before who/which/where/whose; for an action, before a preposition other than "of" once the verb has its object; for a thing, before "for" once two content words stand and the last is not a describing word; for a classifier, before its examples. When the first sense still does not fit, a part of the same sense that fits goes first, or a later sense whose every content word is in the first (外卖 → "takeout (business)", 酱 → "paste"; never an action for a thing, never a sense that opens with a qualifier, never a name). Last, a cut before "of", a preposition or a comma where the head ends on a content word ("chairman of the board (of directors)"); never before "or" or "and", which join inside a phrase ("a takeout or home delivery meal"). Measured on the first shown sense of every reading's first sense:

| | Before | After |
| --- | --- | --- |
| All 116,185 headwords, first sense longer than the line | 18,034 | 8,222 |
| Heard words (cost below 14, 25,961) | 1,449 | 660 |
| HSK 1–6 words (4,988) | 141 | 67 |
| HSK words whose meaning on its own ends in "…" (`meaningInSentence`, no context) | 129 | 60 |

What is left is mostly idioms, names and long definitions with no clean place to cut (伯母 "wife of father's elder brother", 出差 "to go on an official or business trip", 名胜 "a place famous for its scenery"); they still end in "…".

**Pointer senses** (round 4B). CC-CEDICT gives some entries only a pointer at another: "erhua variant of 等一會|等一会[deng3 yi1 hui4]", "variant of 干嘛", "see 他妈的", "old variant of 出", "abbr. for 体格检查", "same as 慢慢吃", sometimes followed by the target's gloss ("see 琵琶[pi2 pa5], pipa lute"). That is not a meaning: 等一会儿 showed "erhua variant of 等一会". When a reading's first shown sense is such a pointer, the build replaces it with the target entry's shown senses (the target reading with the pointer's pinyin, else its first; overrides and one-line heads included), then the reading's own senses that are not pointers, within the reading's own sense limits (`POINTER` and `resolvedSenses` in `tools/dict/build.ts`). A chain is followed (41 readings: a variant of a variant); a loop (1) is left as it was. A pointer whose target CC-CEDICT does not have (12) takes the gloss after its comma when it has one ("abbr. for 违章建筑, illegal construction" → "illegal construction"), else stays. "variant of 扒 in 扒手" (where it is used, not what it means) is not taken as a pointer. 6,580 readings were resolved. Still led by a pointer-like sense: 24 headwords, every one either a pointer with no entry to resolve to (面的 "abbr. of 面包车的士", 搭铁) or a sense with English of its own around the name ("abbr. for Massachusetts", "same as Fuxi 伏羲 …"); none is a heard or HSK word except 面的 (`dictionary.test.ts`, "a first sense that only points at another entry").

**Round-4B rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z; rebuilding first with the round-4 build gave a byte-identical asset, so every difference is from the pointer change). Old against new, over all 116,185 headwords: 6,078 entries' sense lists differ and 5,754 default readings' first senses; no default reading, reading order, word cost, HSK level or flag changed; no headword added or removed. Heard words (cost below 14): 484 changed, 326 of them in the default reading's first sense; HSK 1–6 words: 44 changed, 11 in the first sense (做主 "to decide", 桔子 "tangerine", 玩意儿 "toy", 大伙儿 "everyone", 干活儿 "to work", 使劲儿 "to exert all one's strength", 馅儿 "filling", 摊儿, 墨水儿, 贤惠, 泰斗); the other 33 changed a later reading (大 dài "see 大夫" → "doctor", 那 nǎ "variant of 哪" → "which", 非 "abbr. for 非洲" → "Africa", and the place-name readings of 友好, 富裕, 比如 …). Every heard or HSK word whose default first sense changed (332) was read, and every changed HSK word: 188 are place and other proper names ("see 武汉市" → "Wuhan, sub-provincial city…"), the rest variant spellings and erhua forms now showing their target's meaning (纹身 "to tattoo", 帐户 "account", 快点儿 "hurry up; faster", 差点儿 "almost", 妈的 "damn it!", 体检 "physical examination"). One read wrong for speech and is a context rule now (`sense.ts`): 一块儿 inherited 一块's "a piece; a chunk" (it is mostly "together"), see "Meaning in this sentence", round 4B. Left as the target says: 谭 and 邱, whose ordinary reading is a variant of 谈 / 丘 while in speech they are almost always surnames (the reading order puts the surname reading second, as before); 草 cào's reading "variant of 肏" now shows its target's vulgar sense, as CC-CEDICT gives it. 11,411,162 bytes (11.41 MB), 258,511 more: the senses payload grew 167,253 characters and search's postings 87,819 (the resolved English is searchable: "tattoo" now finds 纹身 first, checked through `createSearch`); load time and memory were not re-measured.

**Round-4 rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z; rebuilding first with the round-3B build gave a byte-identical asset, so every difference is from round 4). Old against new, over all 116,185 headwords: 10,526 first senses differ, of which 10,428 have the same words with a bracket added or parts reordered (the one-line heads) and 98 changed meaning (every one listed by the tool and read: the merged forms and overrides above, the evidence rule, and promotions such as 外卖, 酱, 名次 "rank", 不得不 "have to"); 12,397 entries' sense lists differ; no default reading, reading order, word cost, HSK level or flag changed; no headword added or removed. 11,152,651 bytes (11.15 MB), 22,316 more.

**Round 5** (2026-12-08). Days of the week: CC-CEDICT writes 星期一, 周一, 礼拜天 … as proper nouns (Xing1 qi1 yi1), which put a capital in the pinyin and made each a name (`properOnly`: never spotlighted, never learnt); the build writes all 24 in lower case (`lowerCaseWeekdays`), and 周日, which also had a lower-case "(dialect) weekday" reading that showed first, now leads with "Sunday". Three spoken words CC-CEDICT lacks were added (`EXTRA_ENTRIES`): 等会儿, 等会 "in a moment; later; wait a moment", 大扫除 "a thorough cleaning (of the home)". Vulgar senses go last, marked (see "Vulgar senses" under [Meaning in this sentence](#meaning-in-this-sentence)). New first senses (`SENSE_OVERRIDES`): 装修 "to renovate", 那 "that", 饭 "meal; food", 烫 "scalding hot", 轮流 "to take turns", 臭 "smelly", 袋 "bag".

**Round-5 rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z; rebuilding first with the round-4B build gave a byte-identical asset, so every difference is from round 5). Old against new: 116,188 headwords (3 added, none removed); 111 first senses changed (the 7 overrides, 周日, and 103 vulgar: every one listed by the tool and read); 23 default readings and 23 flags changed (the weekdays, lower case and no longer names; the 24th, 周日, already had a lower-case default reading, and changed its first sense and reading order instead); 154 entries' sense lists differ; no word cost or HSK level changed. 11,412,650 bytes (11.41 MB), 1,488 more.

**Round 6** (2026-12-08). A heard character's measure-word sense is kept through the sense limit, as a merged form's first sense is (`measureSense`, joined to `leads` in `cleanSenses`): CC-CEDICT lists it last, so the four-sense limit had dropped it (道 kept "road; path" … and lost "classifier for … questions …, courses in a meal"; 毛 lost the money unit). It replaces the last sense that is not kept for another reason, so 88 characters (each heard at least 3 times in the subtitles; rarer ones keep one sense) show a measure sense now and lose a fourth sense (团 "ball", 面 "surface", 局 "situation", 门 "way to do sth" …); the line shows a measure sense only after a count or 这/那 before a thing ([Meaning in this sentence](#meaning-in-this-sentence)). New first senses (`SENSE_OVERRIDES`): 保安 "security guard", 次 "time; occasion", 属 "to be born in the year of", 早点 "a bit earlier; early", 题 "question; problem", 同学 "classmate", 出差 "to go on a business trip", 半天 "a long time; half of the day", 擦 "to wipe; to rub", 楼 "building; floor". Default reading: 老公 lǎogōng "husband" (`WORD_DEFAULTS`). Split by default (`PREFER_SPLIT`): 来得, 得直, 三次, 四次.

**Round-6 rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z; rebuilding first with the round-5 build gave a byte-identical asset, so every difference is from round 6). Old against new: 116,188 headwords (none added or removed); 11 first senses changed (the 10 overrides and 老公's reading), 1 default reading (老公), 99 entries' sense lists differ (those 11 and 88 measure senses, every one listed by the tool and read); 7 word costs (来得, 得直, 三次, 四次, and 三次元, 三次方程, 三次曲线, whose best split now costs more); no HSK level or flag changed. 11,418,042 bytes (11.42 MB), 5,392 more; load time and memory not re-measured.

**Round 6B** (2026-12-08). A proper noun is told by its first syllable that belongs to a character (one with a tone number), not by the first letter of the pinyin: CC-CEDICT writes a Latin letter in a word as it is (T恤 [T xu4], K歌 [K ge1]), which made those words names (`isProper`). A word of Latin letters only (PK [P K]) is judged by its first letter, as before. New first senses (`SENSE_OVERRIDES`): 妈 "mom; mother", 奶 "milk", 婆 "old woman; mother-in-law", 婶 "aunt (father's younger brother's wife)", 拧 nǐng "to twist; to screw", 吸 "to suck in; to absorb; to inhale", 搬走 "to move out", 定位 "location", 包裹 "parcel; package", 平摊 "to split (costs) equally", 电 "electricity; electric". Split by default (`PREFER_SPLIT`): 你妈. Added (`EXTRA_ENTRIES`): A4纸.

**Round-6B rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z; rebuilding first with the round-6 build gave a byte-identical asset, so every difference is from round 6B; rebuilding twice gives the same bytes). Old against new: 116,246 headwords, 58 added (A4纸, and 57 CC-CEDICT words that open with a Latin letter and were dropped as unheard names: K歌, B站, OK绷, Q弹, Z世代, UP主, TF卡 …; every one listed by the tool), none removed; 11 first senses changed (the 11 overrides, each listed by the tool and read); no default reading; 9 flags (B超 C盘 T台 T恤 U盘 X光 AA制 BP机 T型台 are no longer names); 3 word costs (你妈, and 操你妈, 日你妈, whose best split now costs more); no HSK level changed. 11,423,162 bytes (11.42 MB), 5,120 more; load time and memory not re-measured.

**Round 7** (2026-12-08). Added (`EXTRA_ENTRIES`): the household bills CC-CEDICT lacks (网费, 水电费, 煤气费, 燃气费, 暖气费, 取暖费, 宽带费, 电话费, 手机费, 停车费, 快递费, 配送费, 打包费, 中介费, 维修费, 垃圾费, 卫生费), 好说话 "easygoing; easy to talk to", 第几 "which number?", 真的假的 "really?; are you serious?". New first senses (`SENSE_OVERRIDES`): 划算 "worth it; a good deal", 实惠 "affordable; good value", 值 "(to be) worth", 拿下 "to take down; to take off", 电费 "electricity bill", 话费 "phone bill", 刷手机 "to scroll on one's phone" (its first sense was one character over the line), 学好 "to learn well", 份 "portion; serving", 几号 "what date?" (CC-CEDICT's only sense is slang for heroin), 发给 "to send to", 存 "to deposit; to save", 晒 "to dry in the sun", 请客 "to treat (someone)", 涨价 "to go up in price", 粘 zhān "to stick (to)", 语音 "voice message", 咸 "salty" (before "salted"), 回老家 "to go back to one's hometown". Default reading: 省事 shěngshì (`WORD_DEFAULTS`). Split by default (`PREFER_SPLIT`): 加点, 点见.

**Round-7 rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z, copied from an earlier round's scratch download, not fetched again; rebuilding first with the round-6B build gave a byte-identical asset, so every difference is from round 7; rebuilding twice gives the same bytes). Old against new: 116,266 headwords, 20 added (listed above), none removed; 21 first senses changed (the overrides, 省事's reading, and 値, a variant form that shares 值's entry), 1 default reading (省事), 2 word costs (加点, 点见), no flag or HSK level changed. 11,425,104 bytes (11.43 MB), 1,942 more; load time and memory not re-measured.

**Round 8** (2026-12-09). New first senses (`SENSE_OVERRIDES`): 盘子 "plate; dish" (was "tray"), 转发 "to forward (a message)" (was "to transmit"). **Rebuild, compared whole** (`tools/dict/compare.ts`; the same CC-CEDICT file, 2026-12-07T06:04:36Z, copied from an earlier round's scratch download, not fetched again; rebuilding first with the round-7 build gave a byte-identical asset, so every difference is from round 8): 116,266 headwords, none added or removed; 2 first senses changed (the two overrides) and 2 entries' sense lists; no default reading, reading order, word cost, HSK level or flag changed. 11,425,134 bytes, 30 more.

**Pronunciation notes** (round 3B): CC-CEDICT writes some notes on how a word is said as a sense, or inside one. The build used to keep them: 外面's first sense read "outside for this sense)" (from "outside (also pr. [wai4 mian5] for this sense)"), and "Beijing pr.", "coll. pr.", "often pr." and "ancient pr." stood as senses of 主意, 作料, 鳗鱼, 电鳗 and 石. A bracketed note is now removed whole, and a sense that is only such a note is dropped (`cleanSense`, `isPronunciationNote`; `dictionary.test.ts` scans every sense of the asset for them).

**Round-3B rebuild, compared whole** (CC-CEDICT of 2026-12-07T06:04:36Z, the same file as before): rebuilding first with the round-3 build gave a byte-identical asset, so every difference below is from the round-3B changes. Old against new, over all 116,185 headwords: 26 first senses changed (the 24 reviewed words in "Everyday first senses", 妻子, and 外面), 1 reading order (妻子 qīzi first), 4 entries lost only a pronunciation-note sense (石, 作料, 鳗鱼, 电鳗), no word costs, HSK levels or flags changed, no headword added or removed. 11,130,335 bytes (11.13 MB), 433 bytes more.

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
| Asset on disk | 11.43 MB source with the search indexes after round 7 (11,425,104 bytes; 11,423,162 after round 6B, 11,418,042 after round 6, 11,412,650 after round 5, 11,411,162 after round 4B, 11.15 MB after round 4, 11.13 MB before it; 7.24 MB before the indexes), 10.97 MB as Hermes bytecode for the search check bundle measured before round 4 (7.12 MB before the indexes); the bytecode and load numbers were not re-measured after round 4's 22 KB, round 4B's 259 KB, round 5's 1.5 KB, round 6's 5.4 KB, round 6B's 5.1 KB or round 7's 1.9 KB |
| Load (Hermes bytecode) | Dictionary usable 8–10 ms after script start (18–27 ms with the Mac under load average 33); first split builds the per-length lookup index in 2–6 ms |
| Memory (Hermes) | JS heap 1.8 MB allocated after load and first split, 3.3 MB after the full check; process peak RSS 29.9 MB vs 9.3 MB for an empty script. With the search indexes in the asset (2026-12-07): 36.4 MB peak RSS for the core alone, against 28.5 MB for the asset without them, measured the same way in the same session |
| Memory (Bun) | JS heap +4.9 MB; RSS +26–30 MB (includes Bun transpiling the 7 MB source) |
| Split + annotate a 30-character sentence | Hermes 66–69 µs (214–322 µs under load average 33); Bun median 5.4 µs (13.6 µs under load) |
| Per caption update (incremental split, state, pinyin, respelling, gloss for every word of a ≤30-character line) | Hermes 19 µs mean (78–132 µs under load average 33); Bun median 3.8 µs, p99 13 µs (13.1 µs, p99 93 µs under load) |
| Splitter accuracy, 215 household sentences | Dev half (used for tuning) 105/105 exact; held-out half 109/110 sentences exact (99.1%), word F1 99.8% (95.5% exact before tuning) |

Run `bun test` for the accuracy and Bun timings, and `HERMES=<hermes binary> bash tools/dict/hermes-check.sh <dir>` for the Hermes numbers.
