# Search and speech

`src/core/search.ts` finds words and phrases from whatever the owner types. `src/core/speech.ts` plays any word or phrase out loud, normally or slowly. Both are pure TypeScript with no UI. They run in NitroUI's Hermes runtime, which provides `fetch` and no Node APIs. The native audio player is a separate piece of work: this module defines its contract (`SpeechPlayer`) and ships an in-memory fake.

## Set up once

```ts
import { MMKV } from 'nitro-mmkv'
import { createMmkvStorage } from './core'
import { createSearch } from './core/search'
import { createSpeech } from './core/speech'

export const search = createSearch({
  learning: { ...learning, isSaved: (text) => learning.isSaved(text) }, // see "What the learning core still needs"
  storage: createMmkvStorage(new MMKV({ id: 'ting-search' })), // recent searches only (keys start with q/)
  gemini: { apiKey: () => settings.geminiKey },
})

export const speech = createSpeech({
  player: nativeSpeechPlayer, // Swift/Kotlin, implements SpeechPlayer
  cache: nativeAudioCache, // files in the app's caches directory, implements AudioFileCache
  learning,
  gemini: { apiKey: () => settings.geminiKey },
})

// When the app is idle after launch: builds the English and sound indexes in ~8 ms slices.
void search.warmUp()
```

## Search

### One call per keystroke

```ts
const { mode, results, offerTranslation } = search.search(text) // synchronous, never touches the network
```

| Owner types | Read as | Example |
| --- | --- | --- |
| English | Meanings from CC-CEDICT. The last word matches as a prefix while typing. A few everyday words also search the formal word CC-CEDICT uses (fridge → refrigerator, tv → television, bathroom → toilet). | `eat` → 吃 |
| Chinese characters | The exact word first, then longer words that start with it, then words that contain it. A sentence that is not one dictionary word becomes one `phrase` result followed by its words in order. | `冰` → 冰, 冰箱 … |
| Pinyin | With or without tones (`bingxiang`, `bing1 xiang1`, `bīngxiāng`), any case. `v`, `u:` and `ü` are all ü. Typed tones push matching tones up. | `bing4 xiang4` → 病象 first |
| Sound-it-out spelling | Whatever `respell.ts` produces now: each syllable's respelling is read from `respellSyllable`, so a new scheme needs no change here. Hyphens, spaces, capitals and accents are ignored. Doubled letters and an "h" that only lengthens a vowel are forgiven at a lower rank. | `sheeyeh-sheeyeh` → 谢谢 |

Latin input is tried as English and as sound at once, and the two lists merge by score: `fan` gives 翻 (fān) and 扇子 ("fan") side by side.

**Ranking.** Score = how well it matched + how common the word is + HSK level + heard at home − obscurity.

- How well it matched: an exact meaning ("to eat" for `eat`) or the exact syllables outrank a meaning that only starts with or contains the words, or a syllable still being typed. A later sense, a later reading, or a qualified gloss ("hello (when answering the phone)") ranks a little lower.
- How common: the dictionary's frequency cost (−ln p from conversational subtitles), the same number the word splitter uses.
- Heard at home: +6 for a word whose state is heard, practising or known. +4 for a word heard at least once.
- Obscurity: entries whose first sense is a variant, archaic, a surname, literary or dialect, "used in", an abbreviation, an erhua variant, or a proper noun only, sink by 6 to 15 points. Entries without a Chinese character ("3Q") are dropped.

`offerTranslation` is true when no word answers the query whole (no exact meaning, exact syllables or exact Chinese word), when the owner typed a Chinese sentence, or when the owner typed three or more English words. Show a translate row then; it calls `search.translate(text)`.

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

English goes to natural spoken Mandarin; Chinese keeps the typed text and gets English. It uses the same Gemini text model, key and fallback as the phrase bank (`generateJson` in `gemini.ts`: `gemini-flash-latest`, JSON schema, 8 s timeout). It returns the phrase bank's fields (literal meaning, real meaning, usage note), split and annotated offline with the word splitter. A successful translation is kept in memory per text, so asking again costs no request. Call it when the owner submits or taps the translate row, never on every keystroke.

### Saving and recent searches

- `search.save(text)`: a dictionary word goes into the review deck (`learning.practise`). Anything else goes into the phrase bank and the review deck (`learning.savePhrase`), and `learning.enrichPhrases([text])` stores Gemini's meanings and replies for it (offline, it changes nothing). `search.unsave(text)` and `search.isSaved(text)` mirror it. There is no store of its own.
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

One sound at a time: each play call stops what is playing. iOS: play files with `AVAudioEngine` + `AVAudioUnitTimePitch` (rate, pitch 0), or `AVPlayer` with `audioTimePitchAlgorithm = .timeDomain`. Speak with `AVSpeechSynthesizer`, a `zh-CN` voice and `AVSpeechUtteranceDefaultSpeechRate × rate`. Android: `PlaybackParams().setSpeed(rate).setPitch(1f)` and `TextToSpeech` with `Locale.SIMPLIFIED_CHINESE` and `setSpeechRate(rate)`. `createFakeSpeechPlayer()` and `createMemoryAudioCache()` stand in for both in tests and in UI work.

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

Apple M5 Pro, macOS 27.0, Bun 1.4.3, and Hermes built from NitroUI 0.4.0's revision running `hermesc -O` bytecode (the same setup as [learning-core.md](learning-core.md#measured-numbers)). In Hermes the clock is `Date.now()`, so per-query times are averages over batches of 40 runs. Load average was 2.7–17 during the Hermes runs. Not measured on an iPhone yet.

| What | Bun | Hermes |
| --- | --- | --- |
| Chinese query, cold (no index needed) | 0.73 ms | 3 ms |
| Index build: sound (118,622 readings) + English (51,577 tokens) | 9 + 72 ms | 106 + 216 ms |
| `warmUp()` in 8 ms slices | | 322 ms over 37 slices; longest slice 24 ms |
| Memory | 6.4 MB typed arrays, including a 1.4 MB per-query score table | JS heap 0.9 → 4.5 MB after the build, 7.6 MB after 1,800 queries. Peak RSS 70 MB, against 28.5 MB for the learning core alone in the same harness: most of the difference is short-lived payload copies made during the build. |
| Per keystroke (12 queries typed letter by letter, 1,660 keystrokes) | median 0.07 ms, p99 1.18 ms, max 2.99 ms | mean 1.55 ms (5 queries typed letter by letter, 800 keystrokes) |
| Slowest single query | `shi` 0.59 ms | `shi` 3.38 ms |

A Latin query before `warmUp()` finishes builds the rest of the indexes synchronously, which takes up to about 320 ms in Hermes. Call `warmUp()` after launch.

`bun test src/core/__tests__/search.test.ts` prints the Bun line. The Hermes harness is a scratch script, not checked in; it bundles `src/core/search.ts` the way `tools/dict/hermes-check.sh` does.

## 25 real queries

Top three results, in order. "Translate row" marks `offerTranslation`. Bun is the median of 50 runs and Hermes the median of 5 batches of 40, both warm.

| # | Kind | Query | 1 | 2 | 3 | Bun | Hermes | Translate row |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | English | `eat` | 吃 chī “to eat” | 吃饭 chīfàn “to have a meal” | 食 shí “to eat” | 0.42 ms | 1.15 ms |  |
| 2 | English | `to eat` | 吃 chī “to eat” | 吃饭 chīfàn “to have a meal” | 食 shí “to eat” | 0.25 ms | 1.05 ms |  |
| 3 | English | `fridge` | 冰箱 bīngxiāng “refrigerator” | 电冰箱 diànbīngxiāng “refrigerator” | 雪柜 xuěguì “icebox” | 0.01 ms | 0.05 ms |  |
| 4 | English | `how much` | 多少 duōshao “how much?” | 几 jǐ “how many” | 若干 ruògān “a certain number or amount” | 0.03 ms | 0.15 ms |  |
| 5 | English | `hello` | 你好 níhǎo “hello” | 喂 wèi “hey” | 哈罗 hāluó “hello” | 0.03 ms | 0.15 ms |  |
| 6 | English | `thank you` | 谢谢 xièxie “to thank” | 领教 lǐngjiào “much obliged” | 三克油 sānkèyóu “thank you” | 0.05 ms | 0.23 ms |  |
| 7 | English | `water` | 水 shuǐ “water” | 浇 jiāo “to pour liquid” | 浇灌 jiāoguàn “to water” | 0.55 ms | 2.00 ms |  |
| 8 | English | `sleep` | 睡觉 shuìjiào “to go to bed” | 睡 shuì “to sleep” | 睡眠 shuìmián “sleep” | 0.16 ms | 0.82 ms |  |
| 9 | English | `tired` | 累 lèi “tired” | 疲倦 píjuàn “to tire” | 疲惫 píbèi “beaten” | 0.07 ms | 0.38 ms |  |
| 10 | English | `fan` | 翻 fān “to turn over” | 扇子 shànzi “fan” | 扇 shàn “fan” | 0.34 ms | 1.70 ms |  |
| 11 | Chinese | `冰箱` | 冰箱 bīngxiāng “refrigerator” | 电冰箱 diànbīngxiāng “refrigerator” | — | 0.02 ms | 0.13 ms |  |
| 12 | Chinese | `冰` | 冰 bīng “ice” | 冰箱 bīngxiāng “refrigerator” | 冰雹 bīngbáo “hail” | 0.06 ms | 0.47 ms |  |
| 13 | Chinese | `谢谢` | 谢谢 xièxie “to thank” | — | — | 0.01 ms | 0.10 ms |  |
| 14 | Chinese | `我想吃饺子` | 我想吃饺子 wó xiǎng chī jiǎozi “I think eat dumpling” | 我 wǒ “I” | 想 xiǎng “to think” | 0.02 ms | 0.07 ms | yes |
| 15 | Pinyin | `bingxiang` | 冰箱 bīngxiāng “refrigerator” | 病象 bìngxiàng “symptom” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 0.02 ms | 0.13 ms |  |
| 16 | Pinyin | `bing1 xiang1` | 冰箱 bīngxiāng “refrigerator” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 病象 bìngxiàng “symptom” | 0.02 ms | 0.13 ms |  |
| 17 | Pinyin | `bīngxiāng` | 冰箱 bīngxiāng “refrigerator” | 兵饷 bīngxiǎng “pay and provisions for soldiers” | 病象 bìngxiàng “symptom” | 0.02 ms | 0.15 ms |  |
| 18 | Pinyin | `nihao` | 你好 níhǎo “hello” | — | — | 0.01 ms | 0.05 ms |  |
| 19 | Pinyin | `shi` | 是 shì “to be” | 使 shǐ “to make” | 事 shì “matter” | 0.66 ms | 3.38 ms |  |
| 20 | Pinyin | `lv` | 绿 lǜ “green” | 驴 lǘ “donkey” | 旅 lǚ “trip” | 0.04 ms | 0.30 ms |  |
| 21 | Sound-it-out | `sheeyeh-sheeyeh` | 谢谢 xièxie “to thank” | 泄泻 xièxiè “to have diarrhea” | — | 0.03 ms | 0.13 ms |  |
| 22 | Sound-it-out | `jeeyow zuh` | 饺子 jiǎozi “dumpling” | 轿子 jiàozi “sedan chair” | 教子 jiàozǐ “to educate one's children” | 0.04 ms | 0.25 ms |  |
| 23 | Sound-it-out | `shway jeeyow` | 睡觉 shuìjiào “to go to bed” | 水饺 shuíjiǎo “boiled dumpling” | 水饺儿 shuíjiǎor “erhua variant of 水饺” | 0.01 ms | 0.10 ms |  |
| 24 | Sound-it-out | `nee how` | 你好 níhǎo “hello” | — | — | 0.01 ms | 0.05 ms |  |
| 25 | Phrase | `can you pass the salt` | — | — | — | 0.01 ms | 0.05 ms | yes |

Known weak spots:
- `fan`: English "fan" and pinyin fān compete, so 翻 "to turn over" comes before 扇子. 饭 (fàn) is 10th, after 笵 "bamboo mold". The dictionary's frequency cost for 笵 is as low as for 犯, which looks like a source-count error.
- `thank you`: the 3rd result, 三克油, is a jokey loanword that CC-CEDICT glosses exactly "thank you".
- Pinyin results show tone changes in context (水饺 shuíjiǎo), the same as the live caption.

## What the learning core still needs

`LearningCore` has no "is this saved" call, so `SearchLearning` asks for one. Proposed addition to `src/core/core.ts`:

```ts
// interface LearningCore
/** True when the word or phrase has review cards. */
isSaved(text: string): boolean

// createLearningCore
isSaved: (text) => srs.cardsFor('word', text).length > 0 || srs.cardsFor('phrase', text).length > 0,
```

Until then, an adapter can treat a word as saved while its state is `practising`. That misses a word that is still in the deck but that the scheduler already calls `known`.

## Not verified on a device

- Query and index times on an iPhone 14. The numbers above come from Hermes on a Mac.
- The native player and file cache do not exist yet, so slow playback with `AVAudioUnitTimePitch` at 0.65× has not been heard. The stretched sample was ffmpeg's, judged by a model, not by a person.
- The quality of the on-device zh-CN voice, and whether its rate scale matches 0.65× of normal.
- TTS first-byte times over cellular.
