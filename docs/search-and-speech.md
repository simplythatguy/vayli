# Search and speech

`src/core/search.ts` finds words and phrases from whatever the owner types. `src/core/speech.ts` plays any word or phrase out loud, normally or slowly. Both are pure TypeScript with no UI. They run in NitroUI's Hermes runtime, which provides `fetch` and no Node APIs. The native audio player is a separate piece of work: this module defines its contract (`SpeechPlayer`) and ships an in-memory fake.

## Set up once

```ts
import { MMKV } from 'nitro-mmkv'
import { createMmkvStorage } from './core'
import { createSearch } from './core/search'
import { createSpeech } from './core/speech'

export const search = createSearch({
  learning, // the LearningCore itself
  storage: createMmkvStorage(new MMKV({ id: 'ting-search' })), // recent searches only (keys start with q/)
  gemini: { apiKey: () => settings.geminiKey },
})

export const speech = createSpeech({
  player: nativeSpeechPlayer, // Swift/Kotlin, implements SpeechPlayer
  cache: nativeAudioCache, // files in the app's caches directory, implements AudioFileCache
  learning,
  gemini: { apiKey: () => settings.geminiKey },
})
```

The English and sound indexes ship inside the dictionary asset, so the first query needs no warm-up. `search.warmUp()` still exists and resolves at once.

## Search

### One call per keystroke

```ts
const { mode, results, offerTranslation } = search.search(text) // synchronous, never touches the network
```

| Owner types | Read as | Example |
| --- | --- | --- |
| English | Meanings from CC-CEDICT. The last word matches as a prefix while typing. A few everyday words also search the formal word CC-CEDICT uses (fridge → refrigerator, tv → television, bathroom → toilet). | `eat` → 吃 |
| An English sentence | When no gloss answers it whole: the best word for each word of the sentence, in order, skipping glue words (a, the, is, to, I, you, my, …). Match kind `in-sentence`, and `offerTranslation` is true. | `where is the charger` → 哪里, 充电器 |
| Chinese characters | The exact word first, then longer words that start with it, then words that contain it. A sentence that is not one dictionary word becomes one `phrase` result followed by its words in order. | `冰` → 冰, 冰箱 … |
| Pinyin | With or without tones (`bingxiang`, `bing1 xiang1`, `bīngxiāng`), any case. `v`, `u:` and `ü` are all ü. Typed tones push matching tones up. | `bing4 xiang4` → 病象 first |
| Sound-it-out spelling | Whatever `respell.ts` produces now: each syllable's respelling is read from `respellSyllable`, so a new scheme needs no change here. Hyphens, spaces, capitals and accents are ignored. Doubled letters and an "h" that only lengthens a vowel are forgiven at a lower rank. | `sheeyeh` → 谢谢 |

Latin input is tried as English and as sound at once, and the two lists merge by score. Pinyin and sound-it-out match whole words, also while typing: words that start with the typed syllables compete with the typed syllables by frequency (`sheeyeh` → 谢谢 before 写, `bingsh` → 冰箱).

**Ranking.** Score = how well it matched + how common the word is + the packed prior (HSK level − obscurity) + heard at home. Frequency terms are −ln p, so one point is a factor of e.

- How well it matched, English: an exact meaning ("to eat" for `eat`) outranks a meaning that starts with or contains the words. Each sense before the matched one costs 3 (a word's frequency mostly belongs to its first sense: `teacher` → 老师 before 先生), a later reading 3, a qualified gloss ("hello (when answering the phone)") 4.
- How well it matched, sound: exactly the typed syllables 38; a word one syllable longer 1 less per extra syllable, so frequency decides (`sheeyeh` → 谢谢, `shi` → 是); 6 less after a typed tone (`lu:4` → 绿, not 律师); 6 less while the last syllable is still being typed; respelling and forgiving spellings a little less; a typed tone +2 when it agrees, −6 when not.
- English first: when the query is an English word a gloss answers exactly (`fan`, `he`, `man`), toneless sound matches lose 10, so `fan` lists 扇, 扇子, 爱好者, 球迷, 粉丝 and the other "fan" words before 饭, and 翻 drops out of the first twelve.
- How common: the dictionary's frequency cost (−ln p from conversational subtitles), the same number the word splitter uses. Characters whose subtitle counts are encoding damage no longer look common (see [learning-core.md](learning-core.md#dictionary-asset)): 笵 "bamboo mold" was ranked like 犯.
- Packed prior, one character per entry in the asset: HSK boost (HSK 1 +4.5 … HSK 6 +2) minus obscurity (first sense a variant, archaic, a surname, literary or dialect, "used in", an abbreviation, an erhua variant: −6 to −14; proper noun only: −15). A character the HSK list leaves out takes the level of the HSK words it forms (饭 from 米饭, 说 from 说话); without it 翻 (HSK 5) outranked 饭. Entries without a Chinese character ("3Q") are dropped.
- Heard at home: +6 for a word whose state is heard, practising or known. +4 for a word heard at least once.

`offerTranslation` is true when no word answers the query whole (no exact meaning, exact syllables or exact Chinese word), when the owner typed a Chinese sentence, or when the owner typed three or more English words. Show a translate row then; it calls `search.translate(text)`. An English sentence's word-by-word results come first in `results`, so the screen needs no lookup of its own.

### Each result

```ts
interface SearchResult {
  kind: 'word' | 'phrase'
  text: string                         // 冰箱
  readings: SyllableReading[]          // [{ pinyin: 'bīng', respelling: 'bing', tone: 1 }, …], spoken tones
  pinyin: string; respelling: string   // whole word, words separated by spaces
  meaning: string                      // "refrigerator"
  state: WordState | null              // new / heard / practising / known; null for phrases and particles
  saved: boolean                       // review deck (word) or phrase bank (phrase)
  heard: { speaker, time, utteranceId, count } | null   // latest utterance it was heard in at home
  match: 'word' | 'meaning' | 'sound' | 'starts-with' | 'contains' | 'in-sentence'
  entryId: number; hsk: number
}
```

When the owner typed a reading that is not the word's default (行 as `hang2`), `readings` show that reading. Show `heard.time` with `formatClock`, and look up the display name for `heard.speaker` in the live module.

### Phrases the dictionary does not have

```ts
const result = await search.translate('can you pass the salt') // never rejects
if (result.status === 'ok') {
  const { chinese, literal, meaning, usage, words, readings } = result.phrase
  // 能把盐递给我吗？ · "can take salt pass to me?" · "Can you pass me the salt?" · "At the table."
} else {
  // { status: 'needs-connection', reason: 'no-key' | 'offline' }: show "needs a connection"; dictionary results stay.
}
```

English goes to natural spoken Mandarin; Chinese keeps the typed text and gets English. It uses the owner's key and the `translate` plan in `GEMINI_PLANS` (`gemini.ts`): `gemini-3.5-flash-lite` with minimal thinking, then `gemini-3.1-flash-lite` if the first is unavailable to the key; structured JSON output with a schema; 3.5 s per request, one retry, 8 s in all. Measured with the real key on 2026-12-07 (12 English and 12 Chinese hand-checked phrases, `GEMINI_API_KEY=… bun test src/core/__tests__/gemini-live.test.ts`): 24/24 right, p50 810 ms, worst 1,038 ms. 你好 comes back as literal "you good", meaning "hello". The reply is checked before it is used: English → Chinese must return Han characters, and the meaning must be English. Model choice, failure handling and what is sent to Google: [learning-core.md § Gemini](learning-core.md#gemini). Sent to Google: only the text the owner typed and submitted. It returns the phrase bank's fields (literal meaning, real meaning, usage note), split and annotated offline with the word splitter. A successful translation is kept in memory per text, so asking again costs no request. Call it when the owner submits or taps the translate row, never on every keystroke.

### Saving and recent searches

- `search.save(text, meaning?)`: a dictionary word goes into the review deck (`learning.practise`). Anything else goes into the phrase bank and the review deck (`learning.savePhrase`). Saving a translated phrase, pass what `translate` returned: `search.save(phrase.chinese, { literal: phrase.literal, meaning: phrase.meaning, usage: phrase.usage })` stores those meanings with no second Gemini request. Without `meaning`, `learning.enrichPhrases([text])` asks Gemini for them (offline, it changes nothing). `search.unsave(text)` and `search.isSaved(text)` (the core's `isSaved`) mirror it. There is no store of its own.
- `search.remember(query)` when the owner submits or opens a result. `search.recent()` lists the last 20 (`RECENT_LIMIT`), newest first, without duplicates (case and surrounding spaces ignored). `search.forget(query)` deletes one; `search.clearRecent()` deletes all. Stored as one key, `q/recent`.

## Speech

### Contract for the native player

```ts
interface SpeechPlayer {
  playFile(path: string, rate: number): void // WAV or the clip format, rate × speed, pitch preserved
  speak(text: string, rate: number): void    // on-device zh-CN voice, rate × its default speaking rate
  stop(): void
  onFinished(listener: () => void): () => void // fires on natural end and on stop
}
interface AudioFileCache {
  get(key: string): string | undefined                // path if the file exists
  put(key: string, bytes: Uint8Array): Promise<string> // writes, returns the path
}
```

One sound at a time: each play call stops what is playing. As built on iOS (docs/platform.md): files play through `AVAudioEngine` + `AVAudioUnitTimePitch` (rate, pitch 0); the device voice is rendered with `AVSpeechSynthesizer.write` at its normal rate and slowed by the same time-pitch unit (the utterance's own `rate` is not proportional to speed). Android: `PlaybackParams().setSpeed(rate).setPitch(1f)` and `TextToSpeech` with `Locale.SIMPLIFIED_CHINESE` and `setSpeechRate(rate)`. `createFakeSpeechPlayer()` and `createMemoryAudioCache()` stand in for both in tests and in UI work.

### Which sound plays

`speech.play(text, 'normal' | 'slow')` resolves with the source it used:

1. **The roommate's own recording.** Used when the text, ignoring punctuation and spaces, is a whole logged utterance with a clip path (`log.byWord` of its first learnable word). A word inside a longer utterance is not cut out of it.
2. **A cached natural-voice clip** (`cache.get(clipKey(text, model, voice))`).
3. **A new natural-voice clip** from Gemini text-to-speech, written through `cache.put`. If it is not ready within `PLAY_WAIT_MS` (700 ms), the on-device voice speaks instead and the clip still lands in the cache for the next tap.
4. **The on-device voice**, with no key, no network, an HTTP error or a timeout (15 s).

`speech.sourceFor(text)` answers the same question synchronously without the network, so a screen can show which voice it will be.

**Prefetch rule.** When a result, word sheet or card opens, call `speech.prefetch(text)`. It fetches the clip in the background, at most once per text even when called twice, and skips texts that have a recording. Never call it per keystroke or for every row of a list: a natural clip takes about 3 s to arrive (see below), so it must be fetched before the owner reaches for play.

### Normally or slowly

"Slowly" plays the same clip at `SLOW_RATE` = 0.65× with the pitch preserved. Every text has one cached clip.

Why stretch instead of asking the voice to speak slowly:
- Asking for slow speech (`speech_metadata.style: "speaking slowly and clearly for a language learner"`) made the sentence 2.2–2.4× longer (3.15 s → 7.68 s on Flash-Lite, 3.32 s → 7.18 s on Flash), far slower than 0.65×. The rate is not controllable, and a second request and a second cached file would be needed for every text.
- The same clip time-stretched to 0.65× (ffmpeg `atempo`, a time-domain stretch like iOS's `.timeDomain`) was transcribed back exactly by a second Gemini model, rated 10/10 as a slow model for a learner, with no warbling or echo heard. The "speak slowly" clip was rated 9/10 and "slightly robotic".
- The roommate's own recording and the on-device voice slow down the same way, so slow works offline too.

### Gemini text-to-speech (measured 2026-12-06 with the real key)

| What | Result |
| --- | --- |
| Models listed by `GET /v1beta/models` | `gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`, `gemini-3.1-flash-tts-preview`, `gemini-2.5-flash-preview-tts`, `gemini-2.5-pro-preview-tts` |
| Chosen | `gemini-3.8-flash-lite-tts` (`DEFAULT_TTS_MODEL`). Google's docs describe it as the workhorse for read-aloud features. It was as fast as Flash, and its clips all passed the pronunciation check. |
| Voice | `zh-cn-techagent-1` (`DEFAULT_TTS_VOICE`). It is a native Mandarin voice from the voice library (`GET /v1beta/voices?language_code=zh-CN`, two voices: this female voice, "bright, polite", and the male `zh-cn-concierge-1`, "warm, welcoming"). Prebuilt `Kore` on Flash said 冰箱 so that the checker heard 丁香. |
| Request | `POST https://generativelanguage.googleapis.com/v1beta/interactions`, header `x-goog-api-key`, body `{ model, input: [{ type: 'user_input', content: [{ type: 'text', text }] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice }] } }` |
| Response | JSON; the audio is the last `steps[].content[]` item with `type: 'audio'`, base-64 `data`, `mime_type: 'audio/wav'`. The clip is a complete WAV, 24 kHz mono 16-bit. `decodeBase64` handles it because Hermes has no `atob`. `asWav` adds a header if a model returns raw PCM. |
| 冰箱 | 0.85–1.00 s of audio, 40–47 KB. First byte 2715–3018 ms. |
| 冰箱里还有饺子，你饿了就自己煮一点吧。 | 3.15–3.70 s of audio, 151–174 KB. First byte 3041–3622 ms. |
| Streaming (`stream: true`, `?alt=sse`, raw 24 kHz PCM chunks) | First audio 1385–2030 ms. Not used: it needs a native streaming player. Prefetching on open hides the unary delay instead. |
| Pronunciation check (`tools/speech-probe/check.ts`, `gemini-3.5-flash` transcribes with heard tones) | Every Flash-Lite clip from both Mandarin voices and Kore: correct characters and tones, rated 10/10. Flash + Kore 冰箱: heard as 丁香. Some Flash clips were not checked (HTTP 429 from the checker). |

Every time above was measured from this Mac over home internet, one request at a time. Run the probe again with:

```sh
GEMINI_API_KEY=… bun tools/speech-probe/probe.ts <out-dir> gemini-3.8-flash-lite-tts zh-cn-techagent-1
GEMINI_API_KEY=… bun tools/speech-probe/check.ts <out-dir>
```

## Measured numbers

### Index build and memory (2026-12-07)

The indexes are built by `tools/dict/build.ts` (`src/core/dict/search-pack.ts`) and shipped in the dictionary asset as ASCII strings, read in place like the rest of the dictionary. Search builds nothing at launch. A sound group (the readings that start with one syllable) is decoded into typed arrays the first time a query touches it and kept, because Hermes reads typed arrays much faster than it calls `charCodeAt`; reading the strings directly made sound queries twice as slow in Hermes.

Measured with the same Hermes harness the earlier numbers used (`hermesc -O` bytecode, Hermes from NitroUI 0.4.0's revision; the script loads the core, seeds HSK 1–2, runs `warmUp()` in 8 ms slices, 25 queries in batches of 40, then 800 keystrokes), before and after, alternated three times in one session. The Mac was under load average 37–83 during the run, so times are slower than in calmer runs; compare columns, not with older numbers.

| What | Before (build on device) | After (shipped in the asset) |
| --- | --- | --- |
| Index build / `warmUp()` | 1,793–2,254 ms in 121–133 slices, longest slice 138–145 ms (322 ms at load 2.7–17 on 2026-12-06) | 0 ms |
| Peak RSS, core + search | 53.6, 63.6, 59.9 MB | 52.2, 47.9, 48.4 MB |
| Peak RSS, core alone (same harness) | 28.5 MB | 36.4 MB: the asset is 3.9 MB bigger and its strings are loaded with it |
| Search above the core | 25–35 MB | 12–16 MB |
| JS heap after the build / at end | 4.5 / 7.5 MB | 1.3 / 7.1 MB |
| Per keystroke (5 queries typed letter by letter, 800 keystrokes) | 8.60, 8.76, 2.37 ms mean | 8.65, 8.51, 3.09 ms mean |
| Bytecode, search check bundle | 7.12 MB | 10.97 MB |

Asset: 11.13 MB source (7.24 MB before). The search part: sound 1.19 M chars (118,620 readings), English tokens 0.39 M chars (46,305 tokens), postings 1.77 M chars (589,307 entry ids), prior 0.12 M chars. After round 4B (pointer senses resolved to their targets' meanings, [learning-core.md](learning-core.md#dictionary-asset)): 11.41 MB source, English tokens 0.40 M chars, postings 1.86 M chars; the timings above were measured on the 11.13 MB asset and not re-run.

In Bun (`bun test src/core/__tests__/search.test.ts` prints the line), with the Mac at load average 12–50: first Latin query 2–5 ms, per keystroke median 0.16–0.34 ms, p99 1.0–1.8 ms over 1,660 keystrokes. One run at load average 33 had a p99 of 20 ms and failed that test's 5 ms limit; the code before this change did the same at the start of the session (19.4 ms).

## Real queries

Top three results, in order. "Translate row" marks `offerTranslation`. Bun is the median of 50 warm runs, measured at load average 66, so the times are high.

| # | Kind | Query | 1 | 2 | 3 | Bun | Translate row |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | English | `eat` | 吃 chī “to eat” | 食 shí “to eat” | 吃饭 chīfàn “to have a meal” | 0.81 ms |  |
| 2 | English | `to eat` | 吃 chī “to eat” | 食 shí “to eat” | 吃饭 chīfàn “to have a meal” | 0.68 ms |  |
| 3 | English | `fridge` | 冰箱 bīngxiāng “refrigerator” | 电冰箱 diànbīngxiāng “refrigerator” | 雪柜 xuěguì “icebox” | 0.02 ms |  |
| 4 | English | `how much` | 多少 duōshao “how much?” | 几 jǐ “how many” | 若干 ruògān “a certain number or amount” | 0.08 ms |  |
| 5 | English | `hello` | 你好 níhǎo “hello” | 喂 wèi “hey” | 哈罗 hāluó “hello” | 0.08 ms |  |
| 6 | English | `thank you` | 谢谢 xièxie “to thank” | 领教 lǐngjiào “much obliged” | 三克油 sānkèyóu “thank you” | 0.16 ms |  |
| 7 | English | `water` | 水 shuǐ “water” | 浇灌 jiāoguàn “to water” | 溍 jìn “water” | 1.44 ms |  |
| 8 | English | `sleep` | 睡 shuì “to sleep” | 睡觉 shuìjiào “to go to bed” | 觉 jué “to feel” | 0.54 ms |  |
| 9 | English | `tired` | 累 lèi “tired” | 倦 juàn “tired” | 疲倦 píjuàn “to tire” | 0.20 ms |  |
| 10 | English | `fan` | 扇 shàn “fan” | 扇子 shànzi “fan” | 爱好者 àihàozhě “lover ” | 1.18 ms |  |
| 11 | English | `teacher` | 老师 lǎoshī “teacher” | 先生 xiānsheng “gentleman” | 师 shī “teacher” | 0.31 ms |  |
| 12 | Chinese | `冰箱` | 冰箱 bīngxiāng “refrigerator” | 电冰箱 diànbīngxiāng “refrigerator” | — | 0.04 ms |  |
| 13 | Chinese | `冰` | 冰 bīng “ice” | 冰箱 bīngxiāng “refrigerator” | 冰雹 bīngbáo “hail” | 0.18 ms |  |
| 14 | Chinese | `谢谢` | 谢谢 xièxie “to thank” | — | — | 0.03 ms |  |
| 15 | Chinese | `我想吃饺子` | 我想吃饺子 wó xiǎng chī jiǎozi “I think eat dumpling” | 我 wǒ “I” | 想 xiǎng “to think” | 0.04 ms | yes |
| 16 | Pinyin | `bingxiang` | 冰箱 bīngxiāng “refrigerator” | 病象 bìngxiàng “symptom” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 0.03 ms |  |
| 17 | Pinyin | `bingsh` | 冰箱 bīngxiāng “refrigerator” | 冰山 bīngshān “iceberg” | 冰雪 bīngxuě “ice and snow” | 0.16 ms | yes |
| 18 | Pinyin | `bing1 xiang1` | 冰箱 bīngxiāng “refrigerator” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 病象 bìngxiàng “symptom” | 0.03 ms |  |
| 19 | Pinyin | `bīngxiāng` | 冰箱 bīngxiāng “refrigerator” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 病象 bìngxiàng “symptom” | 0.06 ms |  |
| 20 | Pinyin | `nihao` | 你好 níhǎo “hello” | — | — | 0.02 ms |  |
| 21 | Pinyin | `shi` | 是 shì “to be” | 事 shì “matter” | 时 shí “o'clock” | 1.87 ms |  |
| 22 | Pinyin | `lv` | 律师 lǜshī “lawyer” | 旅游 lǚyóu “trip” | 绿 lǜ “green” | 0.13 ms |  |
| 23 | Sound-it-out | `sheeyeh` | 谢谢 xièxie “to thank” | 写 xiě “to write” | 些 xiē “classifier indicating a small amount or…” | 0.14 ms |  |
| 24 | Sound-it-out | `sheeyeh-sheeyeh` | 谢谢 xièxie “to thank” | 泄泻 xièxiè “to have diarrhea” | — | 0.04 ms |  |
| 25 | Sound-it-out | `jeeyow zuh` | 饺子 jiǎozi “dumpling” | 轿子 jiàozi “sedan chair” | 教子 jiàozǐ “to educate one's children” | 0.07 ms |  |
| 26 | Sound-it-out | `shway jeeyow` | 睡觉 shuìjiào “to go to bed” | 水饺 shuíjiǎo “boiled dumpling” | 水饺儿 shuíjiǎor “erhua variant of 水饺” | 0.03 ms |  |
| 27 | Sound-it-out | `nee how` | 你好 níhǎo “hello” | — | — | 0.01 ms |  |
| 28 | Sentence | `where is the charger` | 哪里 nálǐ “where?” | 充电器 chōngdiànqì “battery charger” | — | 0.41 ms | yes |
| 29 | Sentence | `can you pass the salt` | 会 huì “can” | 经过 jīngguò “to pass” | 盐 yán “salt” | 1.84 ms | yes |

Known weak spots:
- `fan`: English comes first, so 饭 (fàn, which CC-CEDICT also glosses "(loanword) fan") is ninth, after eight words that mean "fan", and before every match by sound alone. Typed as `fan4` it is first.
- `water`: the third result is 溍 jìn, a rare character jieba knows whose only CC-CEDICT sense is "water".
- `lv`: 律师 and 旅游 come before 绿, because a word longer than the typed syllables competes by frequency. `lu:4` or `lv4` gives 绿.
- `thank you`: 三克油, a jokey loanword CC-CEDICT glosses exactly "thank you", is still in the top results.
- Pinyin results show tone changes in context (水饺 shuíjiǎo), the same as the live caption.

## Not verified on a device

- Query and index times on an iPhone 14. The numbers above come from Hermes on a Mac.
- Slow playback by a person's ear. The native player and file cache exist (`Modules/Platform`: `SoundPlayer`, `AppFiles`; wired in `src/app/services.ts` through `src/platform/speechPlayer.ts` and `audioCache.ts`). On the simulator a file and the device voice play at 0.65× for 1/0.65 of their length with the pitch kept, measured from the recorded output (docs/platform.md, "Slow playback, measured from the recorded output"); nobody has listened to it, on the simulator or a phone.
- The quality of the on-device zh-CN voice (the simulator picks Tingting, super-compact; nobody has judged it).
- TTS first-byte times over cellular.
