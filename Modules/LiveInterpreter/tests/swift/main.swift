// Tests for the pure Swift core (ios/Core). Run: sh Modules/LiveInterpreter/tests/swift/run.sh
import Foundation

var failures = 0
var passes = 0
func check(_ condition: Bool, _ message: String, file: String = #file, line: Int = #line) {
  if condition { passes += 1 } else { failures += 1; print("FAIL line \(line): \(message)") }
}
func near(_ a: Double, _ b: Double, _ tolerance: Double) -> Bool { abs(a - b) <= tolerance }

func sine(frequency: Double, rate: Double, seconds: Double, amplitude: Double) -> [Float] {
  (0..<Int(rate * seconds)).map { Float(amplitude * sin(2 * Double.pi * frequency * Double($0) / rate)) }
}

func dominantPower(_ samples: [Int16], frequency: Double, rate: Double) -> Double {
  var re = 0.0, im = 0.0
  for (index, sample) in samples.enumerated() {
    let phase = 2 * Double.pi * frequency * Double(index) / rate
    re += Double(sample) * cos(phase)
    im += Double(sample) * sin(phase)
  }
  return (re * re + im * im).squareRoot() / Double(samples.count)
}

// AudioLevel: full-scale sine is about -3 dBFS, silence is 0.
do {
  let tone = sine(frequency: 440, rate: 16000, seconds: 0.1, amplitude: 1).map { Int16($0 * 32767) }
  check(near(AudioLevel.level(tone[...]), (60 - 3.01) / 60, 0.01), "full-scale sine level")
  check(AudioLevel.level([Int16](repeating: 0, count: 160)[...]) == 0, "silence level is 0")
  let quiet = sine(frequency: 440, rate: 16000, seconds: 0.1, amplitude: 0.001).map { Int16($0 * 32767) }
  check(AudioLevel.voicedSpan(quiet, sampleRate: 16000) == nil, "-63 dBFS tone is not voiced")
  var padded = [Int16](repeating: 0, count: 1600)
  padded.append(contentsOf: tone)
  check(AudioLevel.voicedSpan(padded, sampleRate: 16000) == 1600..<3200, "voiced span found after 100 ms silence")
}

// StreamResampler: 48 kHz -> 16 kHz keeps a 1 kHz tone, removes a 12 kHz tone, and is seamless across chunk edges.
do {
  let input = sine(frequency: 1000, rate: 48000, seconds: 1, amplitude: 0.5)
  let whole = StreamResampler(inputRate: 48000, outputRate: 16000).process(input)
  check(abs(whole.count - 16000) <= 1, "48k->16k length \(whole.count)")
  let chunked = StreamResampler(inputRate: 48000, outputRate: 16000)
  var pieces: [Int16] = []
  var offset = 0
  for size in [480, 1024, 333, 4096, 2000] + Array(repeating: 1024, count: 60) where offset < input.count {
    let end = min(input.count, offset + size)
    pieces.append(contentsOf: chunked.process(Array(input[offset..<end])))
    offset = end
  }
  check(pieces == Array(whole.prefix(pieces.count)), "chunked resampling equals one-shot")
  let kept = dominantPower(Array(whole[1000...]), frequency: 1000, rate: 16000)
  check(kept > 0.4 * 16384, "1 kHz passes (\(kept))")
  let alias = StreamResampler(inputRate: 48000, outputRate: 16000)
    .process(sine(frequency: 12000, rate: 48000, seconds: 1, amplitude: 0.5))
  let aliased = dominantPower(Array(alias[1000...]), frequency: 4000, rate: 16000)
  check(aliased < 0.05 * 16384, "12 kHz does not alias to 4 kHz (\(aliased))")
  let up = StreamResampler(inputRate: 8000, outputRate: 16000).process(sine(frequency: 500, rate: 8000, seconds: 0.5, amplitude: 0.5))
  check(abs(up.count - 8000) <= 1, "8k->16k length \(up.count)")
}

// PcmChunker: fixed chunks with absolute start indexes.
do {
  let chunker = PcmChunker(chunkSize: 640)
  check(chunker.append([Int16](repeating: 1, count: 500)).isEmpty, "no chunk before 640 samples")
  let chunks = chunker.append([Int16](repeating: 2, count: 1000))
  check(chunks.count == 2 && chunks[0].start == 0 && chunks[1].start == 640, "two chunks at 0 and 640")
  check(chunks[0].samples.count == 640 && chunks[0].samples[499] == 1 && chunks[0].samples[500] == 2, "chunk content in order")
}

// StereoRouting: hard left, gain applied, other ear silent.
do {
  let routed = StereoRouting.route([16384, -16384], gains: [1, 0])
  check(routed == [[0.5, -0.5], [0, 0]], "hard left")
  let both = StereoRouting.route([16384], gains: [0.5, 2, 0])
  check(both == [[0.25], [1.0], [0]], "per-channel gain, three channels")
}

// JitterBuffer: the same vectors as tools/live-probe/tests/playback.test.ts.
do {
  var buffer = JitterBuffer(settings: .adaptive)
  check(buffer.decide(backlogMs: 0, isVoiced: true, silenceMs: 5000) == .play(leadingMs: 120, rate: 1, underrun: false), "first speech waits the cushion")
  check(buffer.decide(backlogMs: 100, isVoiced: true, silenceMs: 0) == .play(leadingMs: 0, rate: 1, underrun: false), "queued speech plays on")
  check(buffer.decide(backlogMs: 0, isVoiced: true, silenceMs: 150) == .play(leadingMs: 200, rate: 1, underrun: true), "jitter hole grows the cushion")
  check(buffer.cushionMs == 200, "cushion 200")
  var pause = JitterBuffer(settings: .adaptive)
  _ = pause.decide(backlogMs: 0, isVoiced: true, silenceMs: 5000)
  check(pause.decide(backlogMs: 0, isVoiced: true, silenceMs: 900) == .play(leadingMs: 120, rate: 1, underrun: true) && pause.cushionMs == 120, "interpreter pause does not grow")
  var turn = JitterBuffer(settings: .adaptive)
  _ = turn.decide(backlogMs: 0, isVoiced: true, silenceMs: 5000)
  check(turn.decide(backlogMs: 0, isVoiced: true, silenceMs: 2500) == .play(leadingMs: 120, rate: 1, underrun: false), "new turn is not an underrun")
  var fixed = JitterBuffer(settings: JitterBuffer.Settings(startMs: 150, minMs: 150, maxMs: 150, growMs: 0, shrinkMs: 0, shrinkAfter: .max))
  check(fixed.decide(backlogMs: 240, isVoiced: false, silenceMs: 0) == .play(leadingMs: 0, rate: 1, underrun: false), "silence kept within margin")
  check(fixed.decide(backlogMs: 260, isVoiced: false, silenceMs: 0) == .drop, "silence dropped beyond margin")
  check(fixed.decide(backlogMs: 1200, isVoiced: true, silenceMs: 0) == .play(leadingMs: 0, rate: 1.15, underrun: false), "stretch")
  check(JitterBuffer.stretchRate(excessMs: 2000) == 1.25, "max stretch")
  var shipped = JitterBuffer()
  check(shipped.decide(backlogMs: 0, isVoiced: true, silenceMs: 5000) == .play(leadingMs: 400, rate: 1, underrun: false), "shipped 400 ms")
  check(shipped.decide(backlogMs: 0, isVoiced: true, silenceMs: 100) == .play(leadingMs: 400, rate: 1, underrun: true) && shipped.cushionMs == 400, "shipped does not grow")
}

// ScriptFamily: judge a transcript by its characters.
check(ScriptFamily.of("你好，今天晚上我們一起") == .chinese, "chinese")
check(ScriptFamily.of("Hey, did you finish the groceries?") == .english, "english")
check(ScriptFamily.of("Tôi với anh nói ý hạ cái cuối tuần này cái安排") == .other, "vietnamese mishearing")
check(ScriptFamily.of("は私 は 下番 して スーパー で惣菜") == .other, "japanese mishearing")

// A misheard (Vietnamese) transcript loses to a clean Chinese one even when longer.
do {
  let tracker = UtteranceTracker(runId: "v")
  let chinese = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = tracker.source(text: "Tôi với anh nói ý hạ cái cuối tuần này", language: "vi", sessionTarget: "en", atMs: 1200)
  let update = tracker.source(text: "我跟你说一下这个周末", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1250)
  check(update?.text == "我跟你说一下这个周末" && update?.language == "zh-Hans" && chinese.language == "zh-Hans", "clean Chinese wins over Vietnamese mishearing")
  let english = tracker.speechStarted(atMs: 5000, sentAtMs: 5040, sample: 80000)
  let labelled = tracker.source(text: "So, here is the plan", language: "zh", sessionTarget: "zh-Hans", atMs: 6200)
  check(labelled?.language == "en" && english.language == "en", "English text mislabelled zh is English")
}

// EchoText: fragments of what the speaker just played are echo (measured leaks from the simulator run).
do {
  var echo = EchoText()
  echo.played("。周日，我可能会睡个懒觉，然后也许我们可以晚上一起看电影。我买了牛奶和鸡蛋，今天早上。", atMs: 29_000)
  check(echo.isEcho("我买了牛奶", atMs: 32_000), "played fragment is echo")
  check(!echo.isEcho("你想吃什么？", atMs: 32_000), "new speech is not echo")
  check(!echo.isEcho("我", atMs: 32_000), "single characters are never judged")
  check(!echo.isEcho("我买了牛奶", atMs: 38_000), "older than 8 s")
}

// OutputSwitcher: first come, first served, with a hangover.
do {
  var switcher = OutputSwitcher()
  check(switcher.update(nowMs: 0, earbudSpeech: true, speakerSpeech: false) == nil, "earbud keeps the output while it speaks")
  check(switcher.update(nowMs: 100, earbudSpeech: true, speakerSpeech: true) == nil, "both: the playing voice keeps it")
  check(switcher.update(nowMs: 300, earbudSpeech: false, speakerSpeech: true) == nil, "hangover after the earbud finished")
  check(switcher.update(nowMs: 600, earbudSpeech: false, speakerSpeech: true) == .speaker, "switch to the speaker after 400 ms")
  check(switcher.update(nowMs: 650, earbudSpeech: true, speakerSpeech: true) == nil, "no second request while switching")
  check(switcher.confirm(nowMs: 850) == 250 && switcher.current == .speaker, "switch took 250 ms")
  check(switcher.update(nowMs: 900, earbudSpeech: true, speakerSpeech: true) == nil, "speaker keeps it while Chinese plays")
  check(switcher.update(nowMs: 1400, earbudSpeech: true, speakerSpeech: false) == .earbud, "back to the earbud")
}

// EchoSimulator: playback lands in the input at its play time, attenuated.
do {
  let echo = EchoSimulator(gain: 0.5, delayMs: 0)
  echo.add(startMs: 1010, samples: [Int16](repeating: 1000, count: 160))
  var input = [Int16](repeating: 0, count: 640) // covers 1000..<1040 ms
  echo.mix(into: &input, endMs: 1040)
  check(input[159] == 0 && input[160] == 500 && input[319] == 500 && input[320] == 0, "echo at 10–20 ms, half level")
}

// ModeResolver: auto follows the route; manual wins.
do {
  let none = ModeResolver.resolve(requested: nil, manual: nil, earbudsConnected: false)
  check(none.mode == .speakerTurns && none.buds == .none && !none.isGuess && none.confidence == 1, "no earbuds → speaker turns")
  let buds = ModeResolver.resolve(requested: nil, manual: nil, earbudsConnected: true)
  check(buds.mode == .earsAndSpeaker && buds.buds == .unknown && buds.isGuess && buds.confidence == 0.5, "earbuds → guessed one bud")
  let corrected = ModeResolver.resolve(requested: nil, manual: .splitEars, earbudsConnected: true)
  check(corrected.mode == .splitEars && corrected.buds == .two && !corrected.isGuess, "one-tap correction to two buds")
  let fixed = ModeResolver.resolve(requested: .bothEars, manual: nil, earbudsConnected: true)
  check(fixed.mode == .bothEars && !fixed.isGuess, "explicit mode kept")
}

// TurnTaking: hold while someone talks, then oldest waiting speech first.
do {
  var turns = TurnTaking()
  turns.heardSpeech(atMs: 1000)
  check(turns.isTurnActive(nowMs: 1900) && !turns.isTurnActive(nowMs: 2000), "1 s window")
  let held: [(name: String, speechSinceMs: Double?)] = [("en", 3000), ("zh-Hans", 2500), ("x", nil)]
  check(TurnTaking.next(nowMs: 4000, turnActive: true, anyPlaying: false, held: held) == nil, "never over a talker")
  check(TurnTaking.next(nowMs: 4000, turnActive: false, anyPlaying: true, held: held) == nil, "one at a time")
  check(TurnTaking.next(nowMs: 4000, turnActive: false, anyPlaying: false, held: held) == "zh-Hans", "oldest first")
}

// TranscriptCleaner removes service tags.
check(TranscriptCleaner.clean("[zh-Already zh-Hans> 一起做饭[zh-Already zh-Hans> 吧") == "一起做饭吧", "tags removed")

// LatencyStats: nearest-rank percentiles over a rolling window.
do {
  var stats = LatencyStats(capacity: 50)
  for value in 1...100 { stats.add(Double(value)) }
  check(stats.values.count == 50 && stats.percentile(50) == 75 && stats.percentile(95) == 98, "window 51...100 p50 75 p95 98")
}

// Backoff: doubling, capped, jittered within ±20 %.
do {
  check(Backoff.delay(attempt: 0, jitter: 0.5) == 0.25, "first retry 250 ms")
  check(Backoff.delay(attempt: 3, jitter: 0.5) == 2, "fourth retry 2 s")
  check(near(Backoff.delay(attempt: 20, jitter: 1), 9.6, 1e-9), "capped at 8 s +20 %")
  check(near(Backoff.delay(attempt: 1, jitter: 0), 0.4, 1e-9), "-20 % jitter")
}

// MicRingBuffer: absolute indexes, overwritten ranges are clipped.
do {
  let ring = MicRingBuffer(seconds: 1, sampleRate: 10)
  ring.append((0..<25).map(Int16.init))
  check(ring.extract(start: 20, end: 25) == [20, 21, 22, 23, 24], "recent range")
  check(ring.extract(start: 0, end: 18) == [15, 16, 17], "overwritten start clipped")
  check(ring.extract(start: 0, end: 10) == nil, "fully overwritten")
}

// WavEncoder: header fields.
do {
  let wav = WavEncoder.encode([1, -1], sampleRate: 16000)
  check(wav.count == 48, "44-byte header + 4 bytes")
  check(String(decoding: wav[0..<4], as: UTF8.self) == "RIFF" && String(decoding: wav[8..<12], as: UTF8.self) == "WAVE", "RIFF/WAVE tags")
  check(wav[24] == 0x80 && wav[25] == 0x3E, "16000 Hz little-endian")
}

// VoiceActivity: 1 s silence, 1 s speech-level tone, 1 s silence.
do {
  let silence = [Int16](repeating: 0, count: 16000)
  let tone = sine(frequency: 300, rate: 16000, seconds: 1, amplitude: 0.3).map { Int16($0 * 32767) }
  let stream = silence + tone + silence
  let vad = VoiceActivity()
  var events: [VoiceActivity.Event] = []
  var start: Int64 = 0
  for chunk in stride(from: 0, to: stream.count, by: 640) {
    let slice = Array(stream[chunk..<min(stream.count, chunk + 640)])
    events += vad.process(slice, startSample: start)
    start += Int64(slice.count)
  }
  check(events == [.onset(sample: 16000), .offset(sample: 32000)], "onset at 1 s, offset at 2 s: \(events)")
}

// LanguageFamily.
check(LanguageFamily.of("zh-Hant") == "zh" && LanguageFamily.of("zh") == "zh" && LanguageFamily.of("en-US") == "en", "families")

// LiveProtocol: setup message shape and server message parsing.
do {
  let setup = LiveProtocol.setupMessage(target: "zh-Hans", resumptionHandle: nil)
  let object = try! JSONSerialization.jsonObject(with: Data(setup.utf8)) as! [String: Any]
  let body = object["setup"] as! [String: Any]
  check(body["model"] as? String == "models/gemini-4-live-translate", "model name")
  let generation = body["generationConfig"] as! [String: Any]
  let translation = generation["translationConfig"] as! [String: Any]
  check(translation["targetLanguageCode"] as? String == "zh-Hans" && translation["echoTargetLanguage"] as? Bool == false, "translation config")
  check(body["inputAudioTranscription"] != nil && body["outputAudioTranscription"] != nil, "both transcriptions requested")
  let resumed = LiveProtocol.setupMessage(target: "en", resumptionHandle: "abc")
  check(resumed.contains("\"sessionResumption\":{\"handle\":\"abc\"}"), "resumption handle passed")
  let audio = LiveProtocol.audioMessage([1, 2])
  check(audio == "{\"realtimeInput\":{\"audio\":{\"data\":\"AQACAA==\",\"mimeType\":\"audio/pcm;rate=16000\"}}}", "audio message bytes")
  let server = """
  {"serverContent":{"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"AQD//w=="}}]},
   "inputTranscription":{"text":"你好","languageCode":"zh-Hans"},"outputTranscription":{"text":"Hello","languageCode":"en"}},
   "sessionResumptionUpdate":{"newHandle":"h1","resumable":true}}
  """
  let events = LiveProtocol.parse(Data(server.utf8))
  check(events == [
    .audio(pcm: [1, -1]),
    .transcript(kind: .input, text: "你好", language: "zh-Hans"),
    .transcript(kind: .output, text: "Hello", language: "en"),
    .resumption(handle: "h1", resumable: true),
  ], "parse \(events)")
  check(LiveProtocol.parse(Data("{\"setupComplete\":{}}".utf8)) == [.setupComplete], "setupComplete")
  check(LiveProtocol.url(apiKey: "k+/=")?.absoluteString.hasSuffix("?key=k+/%3D") == true || LiveProtocol.url(apiKey: "k+/=")?.query?.contains("k") == true, "key in query")
}

// UtteranceTracker: the measured conversation timeline (en then zh), both sessions sending.
do {
  let tracker = UtteranceTracker(runId: "t")
  let english = tracker.speechStarted(atMs: 2000, sentAtMs: 2040, sample: 32000)
  // English source arrives from both sessions; only the en-target session's copy is used.
  let fromOther = tracker.source(text: "Hey, did you", language: "en", sessionTarget: "zh-Hans", atMs: 3400)
  check(fromOther?.text == "Hey, did you" && fromOther?.sessionTarget == "zh-Hans", "en source from zh session shown until the en session reports")
  check(tracker.source(text: "Hey, did you", language: "en", sessionTarget: "en", atMs: 3420) == nil, "same text from the matching session changes nothing")
  let first = tracker.source(text: " finish", language: "en", sessionTarget: "en", atMs: 3430)
  check(first?.utteranceId == english.id && first?.text == "Hey, did you finish" && first?.sessionTarget == "en" && first?.isFinal == false, "matching session preferred")
  let zhText = tracker.translation(text: "嘿，你", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 3570)
  check(zhText.last?.utteranceId == english.id && zhText.last?.role == .translation, "zh translation joins en utterance")
  let timing = tracker.translationAudio(sessionTarget: "zh-Hans", receivedMs: 4000, playedMs: 4300)
  check(timing?.utteranceId == english.id && timing?.speechStartMs == 2000 && timing?.firstAudioSentMs == 2040, "timing record")
  check(tracker.translationAudio(sessionTarget: "zh-Hans", receivedMs: 4250, playedMs: 4550) == nil, "timing once per utterance")
  _ = tracker.source(text: " the groceries?", language: "en", sessionTarget: "en", atMs: 4400)
  _ = tracker.translation(text: "买完菜了吗？", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 5550)
  tracker.speechEnded(atMs: 6000, sample: 96000)
  // Chinese reply starts 2 s later; its source comes from the zh-Hans session only.
  let chinese = tracker.speechStarted(atMs: 8000, sentAtMs: 8040, sample: 128000)
  _ = tracker.source(text: "你好,今天", language: "zh-Hant", sessionTarget: "en", atMs: 9400)
  let zhSource = tracker.source(text: "[zh-Already zh-Hans> 你好，今天", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 9430)
  check(zhSource?.utteranceId == chinese.id && zhSource?.text == "你好，今天" && zhSource?.language == "zh-Hans", "zh source cleaned, simplified session preferred")
  // The zh-Hans session misses words the en session caught: the more complete text wins.
  _ = tracker.source(text: "晚上我們一起做飯吧", language: "zh-Hant", sessionTarget: "en", atMs: 10400)
  let fuller = tracker.source(text: "", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 10410)
  check(fuller == nil && chinese.sourceSession == "en" && chinese.source == "你好,今天晚上我們一起做飯吧", "more complete transcript wins")
  let enTranslation = tracker.translation(text: "Hello,", language: "en", sessionTarget: "en", atMs: 9540)
  check(enTranslation.last?.utteranceId == chinese.id, "en translation goes to zh utterance, not the en one")
  let early = tracker.tick(nowMs: 7000)
  check(early.isEmpty, "nothing final 1 s after the speaker stopped")
  let finals = tracker.tick(nowMs: 8100)
  check(finals.contains { $0.utteranceId == english.id && $0.role == .source && $0.isFinal && $0.text == "Hey, did you finish the groceries?" }, "en source final after settle")
  check(finals.contains { $0.utteranceId == english.id && $0.role == .translation && $0.isFinal && $0.text == "嘿，你买完菜了吗？" }, "en translation final after settle")
}

// UtteranceTracker: consecutive same-language utterances hand the translation over at a sentence end.
do {
  let tracker = UtteranceTracker(runId: "s")
  let a = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = tracker.source(text: "One.", language: "en", sessionTarget: "en", atMs: 1200)
  tracker.speechEnded(atMs: 1500, sample: 24000)
  let b = tracker.speechStarted(atMs: 2200, sentAtMs: 2240, sample: 35200)
  _ = tracker.translation(text: "一。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 2600)
  let handover = tracker.translation(text: "二", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 3900)
  check(handover.contains { $0.utteranceId == a.id && $0.isFinal && $0.text == "一。" }, "first translation closed")
  check(handover.last?.utteranceId == b.id && handover.last?.text == "二", "second translation starts on b")
}

// UtteranceTracker: a late translation belongs to the utterance it translates, never a newer line (council round 3,
// Sol 9). Replay of results/simulator-2026-12-07T15-07-45-552Z.json (run 1): after a rotation, the Chinese session's
// new connection (2) translated "Hey, did you finish the groceries?…" (said at 55.1 s) 24 s late, piece by piece,
// while the next English line "Sure, I can cook tonight…" (67.1 s) was waiting; the app showed it under that line.
do {
  enum Step { case start(String), end, source(String, String, Int), translation(String, String, Int) }
  func replay(_ steps: [(Double, Step)]) -> (tracker: UtteranceTracker, ids: [String: String], placed: [(String, String)]) {
    let tracker = UtteranceTracker(runId: "late")
    var ids: [String: String] = [:]
    var placed: [(String, String)] = []
    var clock = steps.first?.0 ?? 0
    for (at, step) in steps.sorted(by: { $0.0 < $1.0 }) {
      while clock + 100 < at { clock += 100; placed += tracker.tick(nowMs: clock).filter { $0.role == .translation }.map { ($0.utteranceId, $0.text) } }
      switch step {
      case .start(let name): ids[name] = tracker.speechStarted(atMs: at, sentAtMs: at + 40, sample: Int64(at * 16)).id
      case .end: tracker.speechEnded(atMs: at, sample: Int64(at * 16))
      case .source(let session, let text, let connection): _ = tracker.source(text: text, language: session == "en" ? "en" : "zh-Hans", sessionTarget: session, atMs: at, connection: connection)
      case .translation(let session, let text, let connection):
        placed += tracker.translation(text: text, language: session, sessionTarget: session, atMs: at, connection: connection).filter { $0.role == .translation }.map { ($0.utteranceId, $0.text) }
      }
    }
    for _ in 0..<120 { clock += 100; placed += tracker.tick(nowMs: clock).filter { $0.role == .translation }.map { ($0.utteranceId, $0.text) } }
    return (tracker, ids, placed)
  }
  // The paragraph (U1) translated on connection 1 at its usual lag; the rotation switched both sessions to connection 2.
  let before: [(Double, Step)] = [
    (300, .start("U1")), (1500, .source("en", "So, here is the plan.", 1)), (1600, .source("zh-Hans", "So, here is the plan.", 1)), (2000, .end),
    (2500, .translation("zh-Hans", "那么，这就是计划。", 1)),
  ]
  let lines: [(Double, Step)] = [
    (55_100, .start("U3")), (56_300, .source("en", "Hey,", 2)), (56_700, .source("zh-Hans", "Hey, did you", 2)), (57_300, .source("en", " did you finish the", 2)),
    (58_300, .source("en", " groceries? I bought", 2)), (58_800, .source("zh-Hans", " finish the groceries? I bought milk", 2)),
    (59_300, .source("en", " milk and eggs this morning.", 2)), (59_800, .source("zh-Hans", " and eggs this morning.", 2)), (60_500, .end),
    (60_800, .start("U4")), (62_000, .source("zh-Hans", "你好,今天晚上", 2)), (62_100, .source("en", "你好,今天晚上我們", 2)), (64_000, .source("zh-Hans", "我们一起做饭吧,你想吃什么?", 2)), (66_000, .end),
    (67_100, .start("U5")), (68_300, .source("en", "Sure,", 2)), (68_700, .source("zh-Hans", "Sure, I can", 2)), (69_300, .source("en", " I can cook", 2)),
    (69_800, .source("zh-Hans", " cook tonight.", 2)), (70_300, .source("en", " tonight. How about noodles", 2)), (70_300, .translation("en", "Hello, tonight we're going to cook dinner together, what do you want to eat?", 2)),
    (70_800, .source("zh-Hans", " How about", 2)), (72_300, .source("en", " with some vegetables?", 2)), (73_000, .end),
    (73_500, .start("U6")), (75_000, .source("zh-Hans", "好啊,我下班以后去超市买菜。", 2)), (77_000, .source("zh-Hans", "大概七点到家。", 2)), (79_000, .end),
    (83_400, .translation("en", "Honey, I'll go to the supermarket after work to buy groceries and will be home around 7 o'clock.", 2)),
  ]
  let late: [(Double, Step)] = [(79_300, "嘿，你"), (80_800, "买完"), (82_100, "菜了吗？我"), (82_900, "今天"), (84_300, "早上买了牛奶"), (85_500, "和鸡蛋。")].map { ($0.0, .translation("zh-Hans", $0.1, 2)) }
  let run1 = replay(before + lines + late)
  let u3 = run1.ids["U3"]!, u5 = run1.ids["U5"]!
  let chinese = run1.placed.filter { $0.1.contains("嘿") }
  check(!chinese.isEmpty && chinese.allSatisfy { $0.0 == u3 }, "the late translation is placed on the line it translates (\(chinese.map(\.0)))")
  check(!run1.placed.contains { $0.0 == u5 }, "nothing lands on the newer line \(u5) (\(run1.placed.filter { $0.0 == u5 }))")
  check(run1.tracker.utterance(id: u3)?.translation == "嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。" && run1.tracker.utterance(id: u3)?.isTranslationFinal == true, "and it closes there (\(run1.tracker.utterance(id: u3)?.translation ?? "-"))")
  // The other order of events the model can produce: it never translated U3 (it skipped it), and U5's own translation
  // came on time on a connection whose lag is known: then it is U5's, and U3 stays without one.
  let onTime: [(Double, Step)] = [(69_200, "当然，"), (70_100, "我今晚可以做饭。")].map { ($0.0, .translation("zh-Hans", $0.1, 2)) }
  let known: [(Double, Step)] = [(53_000, .start("U2")), (53_800, .source("zh-Hans", "Okay.", 2)), (54_000, .end), (54_900, .translation("zh-Hans", "好的。", 2))]
  let skipped = replay(before + known + lines.filter { $0.0 < 73_000 } + onTime)
  let placedOnTime = skipped.placed.filter { $0.1.contains("当然") }
  check(!placedOnTime.isEmpty && placedOnTime.allSatisfy { $0.0 == skipped.ids["U5"]! }, "an on-time translation on a connection with a known lag is the newer line's own (\(placedOnTime.map(\.0)))")
}

// UtteranceTracker: with voice activity frozen (loudspeaker playing), caption silence ends the utterance.
do {
  let tracker = UtteranceTracker(runId: "c")
  let open = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = tracker.source(text: "So, here is the plan.", language: "en", sessionTarget: "en", atMs: 1200)
  check(tracker.tick(nowMs: 4000).isEmpty, "still open 2.8 s after the last caption")
  let finals = tracker.tick(nowMs: 4200 + 1500)
  check(open.speechEndMs == 1200 && finals.contains { $0.isFinal && $0.role == .source && $0.text == "So, here is the plan." }, "caption silence finalizes")
}

// UtteranceTracker: noise with no text is discarded.
do {
  let tracker = UtteranceTracker(runId: "n")
  tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  tracker.speechEnded(atMs: 300, sample: 4800)
  _ = tracker.tick(nowMs: 4400)
  check(tracker.utterances.isEmpty, "noise utterance dropped")
}

// OutputPlan: split, both, ears-and-speaker with the dual route present and missing.
do {
  let buds = OutputPlan.Port(kind: .earbuds, channels: 2)
  let speaker = OutputPlan.Port(kind: .speaker, channels: 1)
  let split = OutputPlan.make(ports: [buds], requested: .splitEars, ownerLeft: true, ownerGain: 1, otherGain: 0.8)
  check(split.ownerGains == [1, 0] && split.otherGains == [0, 0.8] && split.activeMode == .splitEars, "split left owner")
  let right = OutputPlan.make(ports: [buds], requested: .splitEars, ownerLeft: false, ownerGain: 1, otherGain: 1)
  check(right.ownerGains == [0, 1] && right.otherGains == [1, 0], "split right owner")
  let both = OutputPlan.make(ports: [buds], requested: .bothEars, ownerLeft: true, ownerGain: 1, otherGain: 1)
  check(both.ownerGains == [1, 1] && both.otherGains == [1, 1], "both ears")
  let dual = OutputPlan.make(ports: [speaker, OutputPlan.Port(kind: .earbuds, channels: 1)], requested: .earsAndSpeaker, ownerLeft: true, ownerGain: 1, otherGain: 1)
  check(dual.channelCount == 2 && dual.ownerGains == [0, 1] && dual.otherGains == [1, 0] && dual.activeMode == .earsAndSpeaker, "speaker ch0, HFP bud ch1")
  let stereoSpeaker = OutputPlan.make(ports: [OutputPlan.Port(kind: .speaker, channels: 2), buds], requested: .earsAndSpeaker, ownerLeft: true, ownerGain: 1, otherGain: 1)
  check(stereoSpeaker.ownerGains == [0, 0, 1, 1] && stereoSpeaker.otherGains == [1, 1, 0, 0], "4-channel dual route")
  let missing = OutputPlan.make(ports: [buds], requested: .earsAndSpeaker, ownerLeft: true, ownerGain: 1, otherGain: 1)
  check(missing.isDualUnavailable && missing.activeMode == .splitEars && missing.ownerGains == [1, 0], "falls back to split")
  let mono = OutputPlan.make(ports: [speaker], requested: .splitEars, ownerLeft: true, ownerGain: 1, otherGain: 1)
  check(mono.ownerGains == [1] && mono.otherGains == [1], "mono output plays both")
}

// EchoGate: playback windows merge, capture overlap includes the tail, captions lag.
do {
  var gate = EchoGate()
  gate.addPlayback(startMs: 1000, endMs: 2000)
  gate.addPlayback(startMs: 2100, endMs: 2500)
  check(gate.windows.count == 1 && gate.windows[0].end == 2500, "close windows merge")
  check(!gate.overlapsPlayback(fromMs: 900, toMs: 1000), "before playback open")
  check(gate.overlapsPlayback(fromMs: 2700, toMs: 2740), "tail closed")
  check(!gate.overlapsPlayback(fromMs: 2800, toMs: 2840), "after tail open")
  check(gate.coversCaption(atMs: 5700) && !gate.coversCaption(atMs: 5900), "captions ignored 3.3 s after playback")
}

// EchoGate.close: a word played from the phone ended early.
do {
  var gate = EchoGate()
  gate.addPlayback(startMs: 1000, endMs: 3000)
  gate.close(atMs: 1800)
  check(gate.windows.count == 1 && gate.windows[0].end == 1800, "window ends at the real end")
  check(!gate.overlapsPlayback(fromMs: 2200, toMs: 2240), "open again after the real end and its tail")
  gate.addPlayback(startMs: 5000, endMs: 6000)
  gate.close(atMs: 4000)
  check(gate.windows.count == 1, "a window that had not started is removed")
}

// ScriptRuns: the language actually spoken, from the script (inputs are real probe transcripts).
do {
  let costco = ScriptRuns.split("明天去Costco,你要什么吗?")
  check(costco.map(\.family) == ["zh", "en", "zh"], "Han, Latin, Han: \(costco.map(\.family))")
  check(costco.map(\.text).joined() == "明天去Costco,你要什么吗?", "runs keep every character")
  check(costco[1].text == "Costco," && costco[1].units == 1 && costco[0].units == 3, "units: words and Han characters")
  let pass = ScriptRuns.split(" Can you pass the醬油, please?")
  check(pass.map(\.family) == ["en", "zh", "en"] && pass[0].units == 4 && pass[1].text == "醬油, ", "English with one Chinese word")
  check(ScriptRuns.split("早上7点的").map(\.family) == ["zh"], "digits next to Han are Chinese")
  check(ScriptRuns.split("天上午10").map(\.family) == ["zh"], "trailing digits after Han are Chinese")
  check(ScriptRuns.split(" 100%,可是我").map(\.family) == ["en", "zh"], "a spaced number is English (hundred percent)")
  check(ScriptRuns.split(" come at 10:00 tomorrow").map(\.family) == ["en"] && ScriptRuns.split(" come at 10:00 tomorrow")[0].units == 5, "time inside English")
  check(ScriptRuns.split("。").isEmpty, "punctuation alone has no run")
  check(ScriptRuns.split("Amy说她").map(\.text) == ["Amy", "说她"], "a name before Chinese")
}

// Utterance segments: the shown text by script, with arrival times.
do {
  let tracker = UtteranceTracker(runId: "s")
  tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = tracker.source(text: "我刚下班,", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1000)
  let update = tracker.source(text: " so tired, man.", language: "en", sessionTarget: "zh-Hans", atMs: 2000)
  check(update?.segments.map(\.family) == ["zh", "en"], "switch inside a turn: two segments")
  check(update?.segments.map(\.text).joined() == update?.text, "segments join to the text")
  check(update?.segments[1].startMs == 2000 && update?.segments[0].endMs == 1000, "segment times are arrival times")
  check(tracker.lastSourceUtteranceId == "s-1", "piece went to the open utterance")
}

// FloorTracker: reactions by behaviour, on the measured timelines (arrival ms on the clip clock).
do {
  // ack-zh-spaced, English session's input: Chinese, " Yeah," then Chinese again 1072 ms later.
  let floor = FloorTracker()
  for (text, at) in [("我跟你说,", 2491.0), ("房东今天", 3460), ("又没来", 4436), ("收拾衣机。", 5495), (" Yeah,", 6422)] {
    floor.source(session: "en", text: text, atMs: at, utteranceId: "u-1")
  }
  var signals = floor.signals(nowMs: 6500, lastSpeechMs: 6450, speechKnownSinceMs: 0)
  check(signals.count == 1 && signals[0].decision == .pending && signals[0].holderFamily == "zh" && signals[0].isShort && signals[0].overlapsHolder, "yeah inside Chinese is pending")
  check(floor.holderFamily(nowMs: 6500, lastSpeechMs: 6450, speechKnownSinceMs: 0) == "zh", "Chinese holds the turn")
  floor.source(session: "en", text: "他说明", atMs: 7494, utteranceId: "u-1")
  signals = floor.signals(nowMs: 7500, lastSpeechMs: 7450, speechKnownSinceMs: 0)
  check(signals[0].decision == .reaction && signals[0].holderResumed, "speaker went on: reaction")

  // ack-turns: "No." right after 你明天上午在家吗？ is an answer (S5), decided at once.
  let answer = FloorTracker()
  for (text, at) in [("你明天", 13447.0), ("上午在家", 14491), ("吗？", 15440), (" No.", 16395)] {
    answer.source(session: "zh-Hans", text: text, atMs: at, utteranceId: "u-2")
  }
  signals = answer.signals(nowMs: 16400, lastSpeechMs: 16000, speechKnownSinceMs: 0)
  check(signals.count == 1 && signals[0].afterQuestion && signals[0].decision == .turn, "answer to a question is a turn")

  // "yeah, but I think we should call…" grows past four words: a turn.
  let grows = FloorTracker()
  for (text, at) in [("我觉得我们", 2431.0), ("应该先给", 3410), ("房东打个", 4446), ("Yeah, but", 5439)] {
    grows.source(session: "zh-Hans", text: text, atMs: at, utteranceId: "u-3")
  }
  check(grows.signals(nowMs: 5500, lastSpeechMs: 5400, speechKnownSinceMs: 0)[0].decision == .embedded, "no clause end before it (this session lost 电话。): embedded so far")
  grows.source(session: "zh-Hans", text: " I think we should call", atMs: 6450, utteranceId: "u-3")
  let grown = grows.signals(nowMs: 6500, lastSpeechMs: 6400, speechKnownSinceMs: 0)[0]
  check(grown.decision == .turn && !grown.isShort && grown.units == 7, "grew into a turn")
  let growsBook = ReactionBook(prefix: "g")
  growsBook.update([ReactionSignals(session: "zh-Hans", utteranceId: "u", family: "en", text: "Yeah, but", holderFamily: "zh", startMs: 5439, endMs: 5439, speechMs: 600, units: 2, isShort: true, overlapsHolder: true, holderResumed: false, afterQuestion: false, decision: .embedded)], nowMs: 5500)
  growsBook.update([grown], nowMs: 6500)
  check(growsBook.entries.count == 1 && growsBook.entries[0].decision == .turn, "an embedded run can still become a turn")

  // A short reply after a statement, then silence on the microphone: a turn without waiting for resumeMs.
  let reply = FloorTracker()
  reply.source(session: "en", text: "我明天上午去公司。", atMs: 1000, utteranceId: "u-4")
  reply.source(session: "en", text: " Okay, sure.", atMs: 2000, utteranceId: "u-5")
  check(reply.signals(nowMs: 2000, lastSpeechMs: 1350, speechKnownSinceMs: 0)[0].decision == .pending, "silence not yet long enough")
  check(reply.signals(nowMs: 2100, lastSpeechMs: 1350, speechKnownSinceMs: 1500)[0].decision == .pending, "voice activity unknown (speaker playing): wait")
  check(reply.signals(nowMs: 2100, lastSpeechMs: 1350, speechKnownSinceMs: 0)[0].decision == .turn, "nobody went on: a turn after 700 ms of silence")
  let talking = FloorTracker()
  talking.source(session: "en", text: "我明天上午去公司。", atMs: 1000, utteranceId: "u-4")
  talking.source(session: "en", text: " Okay, sure.", atMs: 2000, utteranceId: "u-5")
  check(talking.signals(nowMs: 2100, lastSpeechMs: 2000, speechKnownSinceMs: 0)[0].decision == .pending, "someone is still talking: wait")
  check(reply.signals(nowMs: 2150, lastSpeechMs: 2100, speechKnownSinceMs: 0)[0].decision == .turn, "a final decision does not change")
  check(reply.signals(nowMs: 3600, lastSpeechMs: 3000, speechKnownSinceMs: 0)[0].decision == .turn, "speaker did not resume within resumeMs: a turn")

  // A late, unconnected short line is a turn (S3).
  let late = FloorTracker()
  late.source(session: "en", text: "我明天上午去公司。", atMs: 1000, utteranceId: "u-6")
  late.source(session: "en", text: " Okay.", atMs: 5000, utteranceId: "u-7")
  check(late.signals(nowMs: 5000, lastSpeechMs: 4900, speechKnownSinceMs: 0)[0].decision == .turn, "not inside the other side's speech")

  // A word inside the speaker's own clause is embedded, not a reaction (mix-words: 明天去 → Costco).
  let words = FloorTracker()
  for (text, at) in [("明天去", 2446.0), ("Costco,你要", 3438), ("什么吗?", 4490)] { words.source(session: "zh-Hans", text: text, atMs: at, utteranceId: "u-8") }
  check(words.signals(nowMs: 4500, lastSpeechMs: 4400, speechKnownSinceMs: 0).map(\.decision) == [.embedded], "embedded word")
  // The same script after a long pause is a new run (a new turn), not the old one growing.
  let split = FloorTracker()
  split.source(session: "en", text: "你明天在家吗？", atMs: 1000, utteranceId: "u-9")
  split.source(session: "en", text: " No.", atMs: 2000, utteranceId: "u-9")
  split.source(session: "en", text: " Are you home?", atMs: 7000, utteranceId: "u-10")
  check(split.runsBySession["en"]?.count == 3 && split.signals(nowMs: 7000, lastSpeechMs: 6900, speechKnownSinceMs: 0)[0].text == "No.", "runs split at a long pause")

  check(FloorTracker.isQuestion("你明天在家吗") && FloorTracker.isQuestion("Are you home?") && FloorTracker.isQuestion("你呢。") && !FloorTracker.isQuestion("我回家了。"), "question endings")

  // A short line that asks for or gives something is a turn, even when the speaker goes straight on
  // (it is never swallowed as a reaction). Both directions; decided by the line's own form, with or
  // without a question mark.
  let asks: [(holder: [String], line: String, next: String, family: String)] = [
    (["我跟你说,", "房东今天", "又没来收拾。"], " What time?", "他说明天", "en"),
    (["我跟你说,", "房东今天", "又没来收拾。"], " How much?", "他说明天", "en"),
    (["我跟你说,", "房东今天", "又没来收拾。"], " how much is it", "他说明天", "en"),
    (["我跟你说,", "房东今天", "又没来收拾。"], " the blue one", "他说明天", "en"),
    (["I went to the store,", " and the new", " rice cooker was there."], "多少钱？", " It was on sale", "zh"),
    (["I went to the store,", " and the new", " rice cooker was there."], "多少钱", " It was on sale", "zh"),
    (["I went to the store,", " and the new", " rice cooker was there."], "谁啊？", " It was on sale", "zh"),
    (["I went to the store,", " and the new", " rice cooker was there."], "几点来？", " It was on sale", "zh"),
    (["I went to the store,", " and the new", " rice cooker was there."], "在冰箱里", " It was on sale", "zh"),
  ]
  for (index, ask) in asks.enumerated() {
    let tracker = FloorTracker()
    var at = 1000.0
    for piece in ask.holder { tracker.source(session: "s", text: piece, atMs: at, utteranceId: "q\(index)"); at += 1000 }
    tracker.source(session: "s", text: ask.line, atMs: at, utteranceId: "q\(index)")
    let first = tracker.signals(nowMs: at + 50, lastSpeechMs: at, speechKnownSinceMs: 0)
    check(first.count == 1 && first[0].decision == .turn, "\(ask.line) is a turn at once (\(first.first.map { String(describing: $0.decision) } ?? "none"))")
    tracker.source(session: "s", text: ask.next, atMs: at + 900, utteranceId: "q\(index)")
    let after = tracker.signals(nowMs: at + 950, lastSpeechMs: at + 900, speechKnownSinceMs: 0)
    check(after.first?.decision == .turn && after.first?.family == ask.family, "\(ask.line) stays a turn when the speaker goes on")
  }
  // An echo question only echoes or weighs what was said: the speaker going on makes it a reaction
  // (its voice is not played over them); the speaker stopping makes it a turn (they may want an answer).
  let echoes: [(holder: [String], line: String, next: String)] = [
    (["我跟你说,", "房东今天", "又没来收拾。"], " Really?", "他说明天"),
    (["我跟你说,", "房东今天", "又没来收拾。"], " Seriously?", "他说明天"),
    (["我跟你说,", "房东今天", "又没来收拾。"], " Is it?", "他说明天"),
    (["I went to the store,", " and the new", " rice cooker was there."], "是吗", " It was on sale"),
    (["I went to the store,", " and the new", " rice cooker was there."], "真的吗？", " It was on sale"),
    (["I went to the store,", " and the new", " rice cooker was there."], "是不是？", " It was on sale"),
  ]
  for (index, echo) in echoes.enumerated() {
    let goesOn = FloorTracker()
    let stops = FloorTracker()
    var at = 1000.0
    for piece in echo.holder {
      goesOn.source(session: "s", text: piece, atMs: at, utteranceId: "e\(index)")
      stops.source(session: "s", text: piece, atMs: at, utteranceId: "e\(index)")
      at += 1000
    }
    goesOn.source(session: "s", text: echo.line, atMs: at, utteranceId: "e\(index)")
    stops.source(session: "s", text: echo.line, atMs: at, utteranceId: "e\(index)")
    let first = goesOn.signals(nowMs: at + 50, lastSpeechMs: at, speechKnownSinceMs: 0)
    check(first.count == 1 && first[0].decision == .pending && !first[0].asksQuestion, "\(echo.line) waits for behaviour")
    goesOn.source(session: "s", text: echo.next, atMs: at + 900, utteranceId: "e\(index)")
    check(goesOn.signals(nowMs: at + 950, lastSpeechMs: at + 900, speechKnownSinceMs: 0).first?.decision == .reaction, "\(echo.line) while the speaker goes on: reaction")
    check(stops.signals(nowMs: at + 700, lastSpeechMs: at - 900, speechKnownSinceMs: 0).first?.decision == .turn, "\(echo.line) into a pause: turn")
  }
  // Statements of the same shape are still reactions, and a question word inside the speaker's
  // own clause is still embedded.
  let statement = FloorTracker()
  for (text, at) in [("我跟你说,", 1000.0), ("房东今天又没来。", 2000), (" No way.", 3000), ("他说明天", 3900)] { statement.source(session: "s", text: text, atMs: at, utteranceId: "q") }
  let no = statement.signals(nowMs: 3950, lastSpeechMs: 3900, speechKnownSinceMs: 0)
  check(no.first?.decision == .reaction && no.first?.asksQuestion == false, "No way. is still a reaction")
  let inside = FloorTracker()
  for (text, at) in [("明天去", 1000.0), ("Costco?", 2000)] { inside.source(session: "s", text: text, atMs: at, utteranceId: "q") }
  check(inside.signals(nowMs: 2050, lastSpeechMs: 2000, speechKnownSinceMs: 0).first?.decision == .embedded, "明天去Costco? stays embedded")
}

// FloorTracker by voice (Sol A1): where speaker recognition is sure, another voice in the same language is another
// person. A roommate's English reaction inside the owner's English, the owner's Chinese reaction inside a roommate's
// Chinese; unsure voices add no boundary and nothing is swallowed.
do {
  // Owner (s-owner) speaks English in u1 and goes on in u3; Lin (s-lin) says "Hundred percent." in u2, in a pause.
  func englishCase(lin: String?) -> FloorTracker {
    let tracker = FloorTracker()
    for (text, at, id) in [("So the landlord called again,", 1000.0, "u1"), (" and he says the heater", 2000, "u1"), (" is fixed tomorrow.", 3000, "u1"),
                           (" Hundred percent.", 4000, "u2"), (" Then we can cook again.", 4900, "u3")] {
      tracker.source(session: "zh-Hans", text: text, atMs: at, utteranceId: id)
    }
    tracker.voice(utteranceId: "u1", speakerId: "s-owner")
    tracker.voice(utteranceId: "u2", speakerId: lin)
    tracker.voice(utteranceId: "u3", speakerId: "s-owner")
    return tracker
  }
  let sure = englishCase(lin: "s-lin").signals(nowMs: 5000, lastSpeechMs: 4950, speechKnownSinceMs: 0)
  // "Hundred percent." is no reaction by its form: a candidate, which the app's core decides (meaning check, or a turn).
  check(sure.count == 1 && sure[0].text == "Hundred percent." && sure[0].decision == .candidate && sure[0].holderFamily == "en" && sure[0].family == "en",
        "a roommate's English reaction inside the owner's English is a candidate for the core (\(sure.map { "\($0.text) \($0.decision)" }))")
  let unsure = englishCase(lin: nil)
  check(unsure.signals(nowMs: 5000, lastSpeechMs: 4950, speechKnownSinceMs: 0).isEmpty && unsure.runsBySession["zh-Hans"]?.count == 1,
        "an unsure voice adds no boundary: its words stay in the turn they arrived in")
  // The voice is decided after the words (at the end of the utterance): the split comes when it does.
  let late = FloorTracker()
  for (text, at, id) in [("我跟你说,", 1000.0, "v1"), ("房东今天又没来。", 2000, "v1"), ("对对对。", 3000, "v2")] { late.source(session: "en", text: text, atMs: at, utteranceId: id) }
  late.voice(utteranceId: "v1", speakerId: "s-lin")
  check(late.signals(nowMs: 3100, lastSpeechMs: 3050, speechKnownSinceMs: 0).isEmpty, "before the owner's voice is known: one run")
  late.voice(utteranceId: "v2", speakerId: "s-owner")
  check(late.signals(nowMs: 3150, lastSpeechMs: 3050, speechKnownSinceMs: 0).first?.decision == .pending, "the owner's 对对对 in Lin's Chinese: pending once the voice is known")
  late.source(session: "en", text: "他说明天来。", atMs: 3900, utteranceId: "v3")
  late.voice(utteranceId: "v3", speakerId: "s-lin")
  let owner = late.signals(nowMs: 4000, lastSpeechMs: 3950, speechKnownSinceMs: 0)
  check(owner.count == 1 && owner[0].text == "对对对。" && owner[0].decision == .reaction, "Lin went on: the owner's Chinese 对对对 is a reaction")
  // Mid-clause, another sure voice is still another person (never "embedded" in the holder's sentence).
  let mid = FloorTracker()
  for (text, at, id) in [("I think we should", 1000.0, "w1"), (" Yeah.", 2000, "w2"), (" call him tomorrow.", 2800, "w3")] { mid.source(session: "zh-Hans", text: text, atMs: at, utteranceId: id) }
  mid.voice(utteranceId: "w1", speakerId: "a")
  mid.voice(utteranceId: "w2", speakerId: "b")
  mid.voice(utteranceId: "w3", speakerId: "a")
  check(mid.signals(nowMs: 2900, lastSpeechMs: 2850, speechKnownSinceMs: 0).first?.decision == .reaction, "another voice mid-clause: a reaction, not embedded")
  // A same-language reaction is decided for the screen only: no voice holds for it (that voice also translates the holder).
  let book = ReactionBook(prefix: "t")
  book.update(englishCase(lin: "s-lin").signals(nowMs: 4100, lastSpeechMs: 4050, speechKnownSinceMs: 0), nowMs: 4100)
  check(book.entries.count == 1 && book.pending(otherThan: "zh") == nil, "the Chinese voice (translating the owner) is not held for Lin's English reaction")
}

// LineForm: the engine reads every test line exactly as the learning core's lineForm does
// (src/core/__tests__/fixtures/line-form.json, written by the core's line-form test).
do {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()
  let file = root.appendingPathComponent("src/core/__tests__/fixtures/line-form.json")
  struct Row: Decodable { let text: String; let language: String; let asks: Bool; let tells: Bool; let echo: Bool; let turn: Bool }
  if let data = try? Data(contentsOf: file), let rows = try? JSONDecoder().decode([Row].self, from: data) {
    var differ: [String] = []
    for row in rows {
      let form = LineForm(row.text, family: row.language)
      if form.asks != row.asks || form.tells != row.tells || form.echo != row.echo || form.turn != row.turn {
        differ.append("\(row.text) (core asks \(row.asks) tells \(row.tells) echo \(row.echo); engine \(form.asks) \(form.tells) \(form.echo))")
      }
    }
    check(rows.count > 400 && differ.isEmpty, "LineForm agrees with the core on \(rows.count - differ.count) of \(rows.count) lines\(differ.isEmpty ? "" : ": " + differ.prefix(8).joined(separator: "; "))")
    print("LineForm: \(rows.count - differ.count) of \(rows.count) lines as the core reads them")
  } else {
    check(false, "line-form.json readable at \(file.path)")
  }
}

// Run decisions: on every line of the core's fixture, said short inside the holder's speech, the engine finalises a
// reaction only where the core does with no meaning check; where only a meaning check could make it one ("her phone
// died", 外卖到了) it is a candidate for the core to decide, its voice played; otherwise a turn
// (Modules/LiveInterpreter/tests/fixtures/run-decisions.jsonl, written from the core by run-decisions.test.ts).
do {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()
  let file = root.appendingPathComponent("Modules/LiveInterpreter/tests/fixtures/run-decisions.jsonl")
  struct Row: Decodable { let text: String; let language: String; let reacts: Bool; let echo: Bool; let turn: Bool; let resumed: Bool; let offline: String; let checked: String }
  let rows = ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n").compactMap { try? JSONDecoder().decode(Row.self, from: Data($0.utf8)) }
  var differ: [String] = []
  var unseen = 0
  for row in rows {
    let expected = row.offline == "ack" ? "reaction" : row.checked == "ack" ? "candidate" : "turn"
    let form = LineForm(row.text, family: row.language)
    if form.reacts != row.reacts { differ.append("\(row.text): reacts core \(row.reacts) engine \(form.reacts)") }
    let floor = FloorTracker()
    let holder = row.language == "zh" ? ("We're going to the market tomorrow,", " and then we cook.") : ("我们明天去超市，", "然后做饭。")
    floor.source(session: "en", text: holder.0, atMs: 1000, utteranceId: "u1")
    floor.source(session: "en", text: row.text, atMs: 2000, utteranceId: "u1")
    if row.resumed { floor.source(session: "en", text: holder.1, atMs: 3000, utteranceId: "u1") }
    let signals = floor.signals(nowMs: row.resumed ? 3100 : 3600, lastSpeechMs: 0, speechKnownSinceMs: 0).filter { $0.family == row.language }
    guard signals.count == 1 else { unseen += 1; continue }
    let got: String
    switch signals[0].decision {
    case .reaction: got = "reaction"
    case .candidate: got = "candidate"
    case .turn: got = "turn"
    case .pending: got = "pending"
    case .embedded: got = "embedded"
    }
    if got != expected { differ.append("\(row.text) (\(row.resumed ? "went on" : "stopped")): core \(expected), engine \(got)") }
  }
  check(rows.count > 1000 && differ.isEmpty, "run decisions agree with the core on \(rows.count - unseen - differ.count) of \(rows.count - unseen) rows\(differ.isEmpty ? "" : ": " + differ.prefix(10).joined(separator: "; "))")
  print("Run decisions: \(rows.count - unseen - differ.count) of \(rows.count - unseen) rows as the core decides them (\(unseen) not one run of their script: \(unseen == 0 ? "none" : "see the fixture"))")
  check(unseen <= 20, "at most a few rows are not one run of their own script (\(unseen))")
}

// ReactionBook: both sessions' views of one reaction merge; the first final decision sticks.
do {
  let book = ReactionBook(prefix: "t")
  func signal(_ session: String, start: Double, decision: ReactionSignals.Decision, units: Int = 1) -> ReactionSignals {
    ReactionSignals(session: session, utteranceId: "u", family: "zh", text: "对对", holderFamily: "en", startMs: start, endMs: start, speechMs: 440,
                    units: units, isShort: true, overlapsHolder: true, holderResumed: decision == .reaction, afterQuestion: false, decision: decision)
  }
  book.update([signal("zh-Hans", start: 15477, decision: .pending)], nowMs: 15500)
  check(book.entries.count == 1 && book.pending(otherThan: "en")?.id == "t-r1", "one pending reaction, voice en would translate it")
  check(book.pending(otherThan: "zh") == nil, "not for the Chinese voice")
  book.update([signal("zh-Hans", start: 15477, decision: .reaction, units: 3), signal("en", start: 15900, decision: .pending)], nowMs: 16500)
  check(book.entries.count == 1 && book.entries[0].decision == .reaction && book.entries[0].signals.units == 3, "merged across sessions, decided")
  book.update([signal("en", start: 15900, decision: .turn)], nowMs: 20000)
  check(book.entries[0].decision == .reaction, "first decision sticks")
  // A candidate from either session is never finalised as a reaction: the more careful reading wins.
  let careful = ReactionBook(prefix: "c")
  careful.update([signal("zh-Hans", start: 15477, decision: .reaction, units: 1), signal("en", start: 15900, decision: .candidate, units: 3)], nowMs: 16500)
  check(careful.entries.count == 1 && careful.entries[0].decision == .candidate, "reaction and candidate merge to a candidate (\(careful.entries.map(\.decision)))")
  check(book.takeChanged().count == 1 && book.takeChanged().isEmpty, "changes reported once")
}

// RepeatFilter: a session speaking the speaker's own words back (ack-zh-spaced, real pieces).
do {
  var filter = RepeatFilter()
  for (text, at) in [("他说明", 7494.0), ("天上午10", 8451), ("点一定会", 9456), ("来。", 10433)] { filter.input(session: "en", text: text, atMs: at) }
  filter.output(target: "zh-Hans", text: "是的，", atMs: 6776)
  check(!filter.isRepeating(target: "zh-Hans"), "a translation of yeah is not a repeat")
  filter.output(target: "zh-Hans", text: "他说明天", atMs: 10797)
  check(filter.isRepeating(target: "zh-Hans"), "the speaker's own Chinese read back")
  filter.output(target: "zh-Hans", text: "来", atMs: 11000)
  check(filter.isRepeating(target: "zh-Hans"), "a one-character copy changes nothing")
  filter.output(target: "zh-Hans", text: "不", atMs: 11100)
  check(!filter.isRepeating(target: "zh-Hans"), "any piece that is not a copy ends it")
  filter.output(target: "zh-Hans", text: "一定会来。", atMs: 12771)
  check(filter.isRepeating(target: "zh-Hans"), "repeating again")
  for (text, at) in [(" No way.", 11513.0)] { filter.input(session: "en", text: text, atMs: at) }
  filter.output(target: "zh-Hans", text: "不可能。", atMs: 14116)
  check(!filter.isRepeating(target: "zh-Hans"), "a real translation ends the repeat")
  filter.input(session: "zh-Hans", text: " Do you want some noodles?", atMs: 20000)
  filter.output(target: "en", text: "I want noodles.", atMs: 22000)
  check(!filter.isRepeating(target: "en"), "shared words are not a repeat")
  filter.output(target: "en", text: "want some noodles?", atMs: 22100)
  check(filter.isRepeating(target: "en"), "English copied back")
}

// AudioPause: another app's audio pauses listening and gives it back.
do {
  var pause = AudioPause()
  check(pause.handle(.interruptionBegan) == .pause && pause.isPaused, "a call or video interrupts: pause")
  check(pause.handle(.interruptionBegan) == .none, "paused once")
  check(pause.handle(.interruptionEnded(shouldResume: false)) == .none, "ended without shouldResume: stay paused")
  check(pause.handle(.appBecameActive) == .resume && !pause.isPaused, "the owner came back to Ting: resume")
  check(pause.handle(.otherAudio(playing: true, atMs: 1000)) == .pause, "a mixing app plays: pause (the microphone hears it)")
  check(pause.handle(.otherAudio(playing: false, atMs: 1500)) == .none, "just stopped")
  check(pause.handle(.otherAudio(playing: false, atMs: 2900)) == .none, "not quiet long enough")
  check(pause.handle(.otherAudio(playing: false, atMs: 3000)) == .resume, "quiet 1.5 s: resume")
  check(pause.handle(.interruptionBegan) == .pause, "interrupted again")
  _ = pause.handle(.otherAudio(playing: true, atMs: 4000))
  check(pause.handle(.interruptionEnded(shouldResume: true)) == .none, "the other app still plays: stay paused")
  check(pause.handle(.appBecameActive) == .none, "not while the other app plays")
  check(pause.handle(.otherAudio(playing: false, atMs: 6000)) == .none && pause.handle(.otherAudio(playing: false, atMs: 7600)) == .resume, "resumes once it is quiet")
  check(pause.handle(.otherAudio(playing: false, atMs: 9000)) == .none, "listening: nothing to do")
}

// LevelMeter: the listen control's bars (docs/live-engine.md §4g).
do {
  func tone(_ frequency: Double, dbfs: Double, seconds: Double) -> [Int16] {
    sine(frequency: frequency, rate: 16000, seconds: seconds, amplitude: pow(10, dbfs / 20) * 2.squareRoot()).map { Int16(max(-32768, min(32767, $0 * 32768))) }
  }
  func noise(_ dbfs: Double, seconds: Double, seed: UInt64 = 7) -> [Int16] {
    MeterRoom.mix([Int16](repeating: 0, count: Int(seconds * 16000)), gainDb: 0, noiseDb: dbfs)
  }
  func plus(_ a: [Int16], _ b: [Int16]) -> [Int16] { zip(a, b).map { Int16(max(-32768, min(32767, Int($0) + Int($1)))) } }
  // Natural band index from display order.
  func natural(_ bands: [Double]) -> [Double] {
    var out = [Double](repeating: 0, count: 5)
    for (bar, band) in LevelMeter.displayOrder.enumerated() { out[band] = bands[bar] }
    return out
  }

  // Band split: a tone at each band's centre lights that band most, its neighbours far less.
  for (band, edges) in LevelMeter.bandEdges.enumerated() {
    let meter = LevelMeter()
    let centre = (edges.0 * edges.1).squareRoot()
    let room = noise(-70, seconds: 4)
    meter.process(Array(room[0..<32000]), isVoice: true)
    meter.process(plus(Array(room[32000...]), tone(centre, dbfs: -30, seconds: 2)), isVoice: true)
    let bands = natural(meter.reading.bands)
    check(bands.firstIndex(of: bands.max()!) == band, "tone at \(Int(centre)) Hz lights band \(band): \(bands.map { String(format: "%.2f", $0) })")
    for other in bands.indices where abs(other - band) >= 2 {
      check(bands[other] < 0.6 * bands[band], "band \(other) stays well below band \(band) for \(Int(centre)) Hz")
    }
  }

  // Scaling: 0 at the floor + 7 dB, 1 at -22 dBFS; a quiet room rests at 0.
  do {
    let meter = LevelMeter()
    meter.process(noise(-65, seconds: 3), isVoice: true)
    check(meter.reading.bands.allSatisfy { $0 == 0 } && meter.reading.level == 0, "room noise at -65 dBFS rests at 0 (\(meter.reading.bands), \(meter.reading.level))")
    let floors = meter.floors
    check(floors[5] > -72 && floors[5] < -62, "broadband floor follows the room: \(floors[5])")
    let room = noise(-65, seconds: 1, seed: 9)
    meter.process(plus(room, tone(400, dbfs: -22, seconds: 1)), isVoice: true)
    check(natural(meter.reading.bands)[1] > 0.98, "a -22 dBFS tone in its band reaches the top")
    let quiet = LevelMeter()
    quiet.process(noise(-65, seconds: 3), isVoice: true)
    quiet.process(plus(room, tone(400, dbfs: -46, seconds: 1)), isVoice: true)
    let mid = natural(quiet.reading.bands)[1]
    check(mid > 0.35 && mid < 0.75, "a -46 dBFS tone sits mid-scale: \(mid)")
    let loud = LevelMeter()
    loud.process(noise(-65, seconds: 3), isVoice: true)
    loud.process(plus(room, tone(400, dbfs: -6, seconds: 1)), isVoice: true)
    check(natural(loud.reading.bands)[1] == 1 || natural(loud.reading.bands)[1] > 0.999, "a loud tone clips at 1, never above")
  }

  // Attack and release: up within ~2 hops, about half after ~130 ms, gone in under 0.6 s.
  do {
    let meter = LevelMeter()
    meter.process(noise(-70, seconds: 3), isVoice: true)
    let burst = plus(noise(-70, seconds: 0.5, seed: 3), tone(400, dbfs: -30, seconds: 0.5))
    meter.process(Array(burst[0..<512]), isVoice: true)
    let peak = natural(meter.reading.bands)[1]
    meter.process(Array(burst[512...]), isVoice: true)
    let held = natural(meter.reading.bands)[1]
    check(peak > 0.85 * held, "attack: \(peak) of \(held) after 32 ms")
    let after = noise(-70, seconds: 1, seed: 4)
    meter.process(Array(after[0..<(16 * 128)]), isVoice: true)
    let released = natural(meter.reading.bands)[1]
    check(released > 0.2 * held && released < 0.65 * held, "release: about half after 128 ms: \(released) of \(held)")
    meter.process(Array(after[(16 * 128)..<(16 * 600)]), isVoice: true)
    check(natural(meter.reading.bands)[1] < 0.02, "released within 0.6 s")
  }

  // Noise-floor adaptation: louder room rises within a few seconds, quieter room falls within a second.
  do {
    let meter = LevelMeter()
    meter.process(noise(-75, seconds: 3), isVoice: true)
    let quietFloor = meter.floors[5]
    meter.process(noise(-50, seconds: 6, seed: 11), isVoice: true)
    check(meter.reading.level < 0.05, "a steady louder room settles back to 0 within 6 s: \(meter.reading.level)")
    check(meter.floors[5] > quietFloor + 20, "floor rose with the room: \(quietFloor) -> \(meter.floors[5])")
    meter.process(noise(-75, seconds: 1, seed: 12), isVoice: true)
    check(meter.floors[5] < -70, "floor falls to a quieter room within 1 s: \(meter.floors[5])")
    // Speech-like bursts (syllables with gaps) do not pull the floor into the speech.
    let speechy = (0..<12).flatMap { _ in plus(noise(-75, seconds: 0.25, seed: 5), tone(300, dbfs: -35, seconds: 0.25)) + noise(-75, seconds: 0.08, seed: 6) }
    meter.process(speechy, isVoice: true)
    check(meter.floors[1] < -60, "4 s of syllables leave the 250–600 Hz floor near the room: \(meter.floors[1])")
  }

  // Voice gate: bands open only with voice and fall to 0 when it ends; level is not gated.
  do {
    let meter = LevelMeter()
    meter.process(noise(-70, seconds: 3), isVoice: false)
    let speech = plus(noise(-70, seconds: 0.5, seed: 8), tone(200, dbfs: -30, seconds: 0.5))
    meter.process(speech, isVoice: false)
    check(meter.reading.bands.allSatisfy { $0 == 0 } && meter.reading.level > 0.5, "no voice: bars still, level moves (\(meter.reading.level))")
    meter.process(speech, isVoice: true)
    check(meter.reading.bands.max()! > 0.5, "voice: bars move")
    meter.process(noise(-70, seconds: 0.4, seed: 2), isVoice: false)
    check(meter.reading.bands.allSatisfy { $0 == 0 }, "bars settle within 0.4 s after voice ends")
  }

  // Muted (the phone speaks from its loudspeaker): nothing measured, floors hold still.
  do {
    let meter = LevelMeter()
    meter.process(noise(-70, seconds: 3), isVoice: true)
    let before = meter.floors
    meter.process(plus(noise(-70, seconds: 3, seed: 5), tone(300, dbfs: -20, seconds: 3)), isVoice: true) { _ in true }
    check(meter.reading.bands.allSatisfy { $0 == 0 } && meter.reading.level == 0, "muted: bars and level at 0")
    check(zip(before, meter.floors).allSatisfy { abs($0 - $1) < 0.001 }, "muted: floors unchanged")
  }

  // Voice presence: the detector's speaking state with a 250 ms hangover (not its 600 ms).
  do {
    let vad = VoiceActivity()
    let speech = tone(300, dbfs: -20, seconds: 0.3)
    _ = vad.process(speech + [Int16](repeating: 0, count: 160 * 20), startSample: 0)
    check(vad.isSpeaking && vad.isVoicePresent, "200 ms after speech: still present")
    _ = vad.process([Int16](repeating: 0, count: 160 * 6), startSample: Int64(speech.count + 160 * 20))
    check(vad.isSpeaking && !vad.isVoicePresent, "260 ms after speech: dots (utterance still open)")
    let fresh = VoiceActivity()
    _ = fresh.process(Array(speech[0..<320]), startSample: 0)
    check(!fresh.isVoicePresent, "20 ms of sound is not a voice yet")
    _ = fresh.process(Array(speech[320..<640]), startSample: 320)
    check(fresh.isVoicePresent, "wakes on the first 30–40 ms of a syllable")
  }

  // Pacing: 10 ms deliveries give 30 events a second; a stall does not burst.
  do {
    var pacer = MeterPacer()
    var count = 0
    for tick in 0..<300 where pacer.isDue(nowMs: Double(tick) * 10) { count += 1 }
    check(count == 90 || count == 91, "30 per second from 10 ms deliveries: \(count) in 3 s")
    var stalled = MeterPacer()
    _ = stalled.isDue(nowMs: 0)
    check(stalled.isDue(nowMs: 500) && !stalled.isDue(nowMs: 505), "after a stall: one event, then the cadence")
  }

  // Recorded speech (probe clips, macOS voices) in a quiet room, fed as the engine feeds it.
  let clips = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../tools/live-probe/clips").standardized
  for (name, language) in [("conversation", "zh+en"), ("zh-paragraph", "zh"), ("en-paragraph", "en")] {
    guard let audio = try? WavDecoder.decode(Data(contentsOf: clips.appendingPathComponent("\(name).wav"))) else {
      check(false, "clip \(name) missing")
      continue
    }
    // -18 dB: about -33 dBFS RMS, normal speech a metre or two away; room at -65 dBFS.
    let events = MeterRoom.feed(MeterRoom.mix(audio.samples, gainDb: -18, noiseDb: -65))
    let seconds = Double(audio.samples.count) / 16000
    check(abs(Double(events.count) / seconds - 30) < 1, "\(name): ~30 events/s (\(events.count) in \(seconds) s)")
    let voiced = events.filter(\.isVoice)
    let tallest = voiced.map { $0.reading.bands.max()! }.sorted()
    let median = tallest[tallest.count / 2]
    let p90 = tallest[tallest.count * 9 / 10]
    check(median > 0.45 && median < 0.8, "\(name) (\(language)): normal speech's tallest bar p50 \(median)")
    check(p90 < 0.95, "\(name): normal speech does not clip (p90 \(p90))")
    // The bars move with the syllables: plenty of frame-to-frame change while speaking.
    let steps = zip(voiced, voiced.dropFirst()).map { abs($0.reading.bands[2] - $1.reading.bands[2]) }
    check(steps.reduce(0, +) / Double(steps.count) > 0.03, "\(name): centre bar moves with the speech")
    let silent = events.filter { !$0.isVoice && $0.atMs > 3000 }
    check(silent.allSatisfy { $0.reading.bands.max()! < 0.35 }, "\(name): no bars without voice beyond the release")
  }
  if let audio = try? WavDecoder.decode(Data(contentsOf: clips.appendingPathComponent("conversation.wav"))) {
    let quiet = MeterRoom.feed(MeterRoom.mix(audio.samples, gainDb: -28, noiseDb: -65)).filter(\.isVoice).map { $0.reading.bands.max()! }.sorted()
    let normal = MeterRoom.feed(MeterRoom.mix(audio.samples, gainDb: -18, noiseDb: -65)).filter(\.isVoice).map { $0.reading.bands.max()! }.sorted()
    let loud = MeterRoom.feed(MeterRoom.mix(audio.samples, gainDb: 0, noiseDb: -65)).filter(\.isVoice).map { $0.reading.bands.max()! }.sorted()
    check(quiet[quiet.count / 2] + 0.08 < normal[normal.count / 2] && normal[normal.count / 2] + 0.15 < loud[loud.count / 2], "loudness shows: quiet < normal < loud (\(quiet[quiet.count / 2]), \(normal[normal.count / 2]), \(loud[loud.count / 2]))")
    let muted = MeterRoom.feed(MeterRoom.mix(audio.samples, gainDb: -18, noiseDb: -65), muted: 2000..<6000)
    check(muted.filter { $0.atMs > 2500 && $0.atMs < 6000 }.allSatisfy { $0.reading.bands.allSatisfy { $0 == 0 } && !$0.isVoice && $0.isMuted }, "the phone's own playback window: still, flagged")
  }
}

// Source and side (docs/live-engine.md §1, "Source and translation events"): the spoken language is
// from text in Ting's scripts; a mishearing is never shown as the source or labelled with its language.
do {
  check(SpokenLanguage.family(of: "Can you pass the 酱油, please?") == "en", "English sentence with a Chinese word is English")
  check(SpokenLanguage.family(of: "明天去Costco，你要什么吗？") == "zh", "Chinese sentence with an English word is Chinese")
  check(SpokenLanguage.family(of: "Hóa, sau tan đi học") == nil && SpokenLanguage.family(of: "そう 。") == nil, "mishearings are not Ting's scripts")
  check(SpokenLanguage.guess(fromMisheard: ["Hóa, sau tan đi học", "はわ 、仕事 終わっ た 後スーパー"]) == "zh", "Mandarin heard as Vietnamese and Japanese is Chinese")
  check(SpokenLanguage.guess(fromMisheard: ["そう", "そう 。"]) == "en", "a short English word heard as kana is English")

  // Measured zh-male: neither session heard Chinese characters. No source text; the side is Chinese;
  // the English translation is kept; the ZH session's Chinese "translation" is a read-back.
  let tracker = UtteranceTracker(runId: "s")
  let misheard = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  check(tracker.source(text: " Hóa, sau tan đi học, tôi ra siêu thị mua thức ăn", language: "vi", sessionTarget: "en", atMs: 1300) == nil, "a Vietnamese mishearing is not shown")
  check(tracker.source(text: "はわ 、仕事 終わっ た 後スーパー で 買っ た 菜", language: "ja", sessionTarget: "zh-Hans", atMs: 1330) == nil, "a Japanese mishearing is not shown")
  check(misheard.language == "zh", "the utterance is Chinese: \(misheard.language ?? "nil")")
  let english = tracker.translation(text: " Hoa, after school, I went to the supermarket", language: "en", sessionTarget: "en", atMs: 1600)
  check(english.last?.role == .translation && english.last?.language == "en" && tracker.lastTranslationUsable, "English translation kept, labelled with its target")
  check(tracker.translation(text: "和鸡蛋。哇，下班后在超市买的菜。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1700).isEmpty && !tracker.lastTranslationUsable, "Chinese output for Chinese speech is a read-back")
  var settled = tracker.tick(nowMs: 6000)
  settled += tracker.tick(nowMs: 9000)
  check(!settled.contains { $0.role == .source }, "no source event for a mishearing")
  check(settled.contains { $0.role == .translation && $0.isFinal && $0.text.hasPrefix("Hoa, after school") }, "its translation settles: \(settled.map(\.text))")

  // Measured short-en-sure: "Sure." heard as そう by both sessions; the EN session "translated" it to "Right".
  let sure = UtteranceTracker(runId: "y")
  let said = sure.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = sure.source(text: "そう", language: "ja", sessionTarget: "en", atMs: 1600)
  _ = sure.source(text: "そう 。", language: "ja", sessionTarget: "zh-Hans", atMs: 1610)
  check(said.language == "en", "the utterance is English")
  check(sure.translation(text: "Right", language: "en", sessionTarget: "en", atMs: 1700).isEmpty && !sure.lastTranslationUsable, "English output for English speech is not kept or voiced")
  check(sure.translation(text: "是的。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1800).last?.text == "是的。", "the Chinese translation is kept")

  // A translation that arrived before the spoken language was known, in that language, is dropped.
  let early = UtteranceTracker(runId: "e")
  let line = early.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = early.translation(text: " Okay.", language: "en", sessionTarget: "en", atMs: 1400)
  _ = early.source(text: " Okay.", language: "en", sessionTarget: "en", atMs: 1600)
  check(line.translation.isEmpty, "read-back taken early is cleared once the speech is known to be English")
  check(early.translation(text: "好的。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1700).last?.text == "好的。", "then the real translation is kept")

  // A lone phonetic symbol ("Yes." came back as "ə." once) is neither shown nor voiced; the source stays.
  let yes = UtteranceTracker(runId: "p")
  _ = yes.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  check(yes.source(text: "是。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1500)?.language == "zh-Hans", "source shown")
  check(yes.translation(text: "ə.", language: "en", sessionTarget: "en", atMs: 1700).isEmpty && !yes.lastTranslationUsable, "ə. is not a translation")
  var closed = yes.tick(nowMs: 5000)
  closed += yes.tick(nowMs: 9000)
  check(closed.contains { $0.role == .source && $0.isFinal } && !closed.contains { $0.role == .translation }, "source final, no translation event")
  check(SpokenLanguage.isUsable(translation: " Yes.", target: "en") && SpokenLanguage.isUsable(translation: "是的。", target: "zh-Hans"), "real translations are usable")
  check(!SpokenLanguage.isUsable(translation: "OK", target: "zh-Hans") && !SpokenLanguage.isUsable(translation: "ʔə", target: "en"), "wrong script or phonetics is not")

  // The guard drops the voice after an unusable text until a usable one, for at most 1.5 s.
  let guardian = VoiceGuard(holdsReactions: false, prefix: "g")
  let voice = [Int16](repeating: 3000, count: 6000)
  guardian.translation(target: "en", usable: false, atMs: 1000)
  check(guardian.audio(target: "en", pcm: voice, voiced: true, receivedMs: 1200) == .drop, "voice of ə. dropped")
  check(guardian.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 1200) == .play, "the other voice plays")
  check(guardian.audio(target: "en", pcm: voice, voiced: true, receivedMs: 2600) == .play, "silence lasts at most 1.5 s")
  guardian.translation(target: "en", usable: false, atMs: 3000)
  guardian.translation(target: "en", usable: true, atMs: 3100)
  check(guardian.audio(target: "en", pcm: voice, voiced: true, receivedMs: 3200) == .play, "a usable piece ends it")
}

// VoiceGuard with candidates (round 3 addendum, R3B-VOICE): the translated voice of a short line the engine cannot
// finalise (a candidate) follows the app's answer: dropped when the app says reaction, played at once when it says turn,
// played when `appCapMs` (1.2 s from its first voice) passes with no answer. A reaction by its form is still dropped by
// the engine, and a line whose form makes it a turn is never held.
do {
  let voice = [Int16](repeating: 3000, count: 6000)
  /// The holder speaks Chinese; `line` is said in English in her pause (its voice, ZH, arrives at 2200 unless `voiceAt`
  /// says otherwise); she goes on at 3000 unless `resumes` is false.
  func scene(_ line: String, voiceAt: Double? = 2200, resumes: Bool = true) -> (VoiceGuard, VoiceGuard.Action?) {
    let guardian = VoiceGuard(prefix: "v")
    guardian.input(session: "en", text: "我们明天去超市，", atMs: 1000, utteranceId: "u1")
    guardian.input(session: "en", text: " \(line)", atMs: 2000, utteranceId: "u1")
    _ = guardian.update(nowMs: 2100, lastSpeechMs: 2050, speechKnownSinceMs: 0)
    var action: VoiceGuard.Action?
    if let voiceAt, voiceAt < 3000 { action = guardian.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: voiceAt) }
    if resumes { guardian.input(session: "en", text: "然后做饭。", atMs: 3000, utteranceId: "u1") }
    return (guardian, action)
  }
  func released(_ guardian: VoiceGuard, at nowMs: Double, lastSpeechMs: Double? = nil) -> Int {
    guardian.update(nowMs: nowMs, lastSpeechMs: lastSpeechMs ?? nowMs - 50, speechKnownSinceMs: 0).reduce(0) { $0 + $1.chunks.count }
  }

  // The app silent: the candidate's voice waits, then plays when 1.2 s have passed since its first voice (2200).
  let (silent, heldSilent) = scene("her phone died")
  let silentAt3100 = released(silent, at: 3100)
  let entry = silent.book.entries.first
  check(heldSilent == .hold && entry?.decision == .candidate && silentAt3100 == 0 && entry?.voice == .held,
        "her phone died: a candidate, its voice still held once the speaker went on (\(String(describing: entry?.decision)), \(silentAt3100))")
  check(released(silent, at: 3300) == 0, "still held 1.1 s after its first voice")
  check(released(silent, at: 3400) == 1 && silent.book.entries.first?.voice == .released && silent.book.entries.first?.heldMs == 1200,
        "played when the cap passes with no answer (\(String(describing: silent.book.entries.first?.heldMs)))")

  // The app says reaction (its meaning check: "hundred percent" only reacts): dropped.
  let (dropped, _) = scene("hundred percent")
  _ = released(dropped, at: 3100)
  dropped.resolve(reactionId: dropped.book.entries[0].id, .reaction)
  check(released(dropped, at: 3200) == 0 && dropped.book.entries[0].voice == .dropped && (dropped.reactionDroppedMs["zh-Hans"] ?? 0) == 250,
        "hundred percent: the app says reaction, its voice is dropped (\(dropped.book.entries[0].voice))")

  // The app says turn (no meaning check: S7 keeps it a turn): played at once.
  let (played, _) = scene("her phone died")
  _ = released(played, at: 3100)
  played.resolve(reactionId: played.book.entries[0].id, .turn)
  check(released(played, at: 3150) == 1 && played.book.entries[0].heldMs == 950, "her phone died: the app says turn, played at once")
  // The first answer stands.
  played.resolve(reactionId: played.book.entries[0].id, .reaction)
  check(played.book.entries[0].voice == .released, "a later answer changes nothing")

  // The app's turn before the engine decides (its text was placed at the cap): played, whatever the engine says next.
  let (early, _) = scene("her phone died", resumes: false)
  early.resolve(reactionId: early.book.entries[0].id, .turn)
  check(released(early, at: 2300) == 1, "the app's turn while the engine still waits: played at once")

  // Pending, no answer, the engine undecided (someone still making sound, no words yet): a line the app decides waits
  // at most the cap too.
  let (undecided, _) = scene("her phone died", resumes: false)
  check(released(undecided, at: 3300, lastSpeechMs: 3290) == 0 && undecided.book.entries[0].decision == .pending, "pending: held")
  check(released(undecided, at: 3400, lastSpeechMs: 3390) == 1, "pending past the cap from its first voice: played")

  // Decided before its voice arrived: the next burst waits for the app; once it says reaction, a late burst is dropped.
  let (late, noVoice) = scene("her phone died", voiceAt: nil)
  _ = released(late, at: 3100)
  check(noVoice == nil && late.book.entries[0].decision == .candidate && late.book.entries[0].voice == .none, "candidate before any voice")
  check(late.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3300) == .hold, "its late voice waits for the app")
  late.resolve(reactionId: late.book.entries[0].id, .turn)
  check(released(late, at: 3400) == 1, "and plays once the app says turn")
  let (lateDrop, _) = scene("hundred percent", voiceAt: nil)
  _ = released(lateDrop, at: 3100)
  lateDrop.resolve(reactionId: lateDrop.book.entries[0].id, .reaction)
  check(lateDrop.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3300) == .drop && lateDrop.book.entries[0].voice == .dropped,
        "a late voice of a run the app called a reaction is dropped")
  let (lateTurn, _) = scene("her phone died", voiceAt: nil)
  _ = released(lateTurn, at: 3100)
  lateTurn.resolve(reactionId: lateTurn.book.entries[0].id, .turn)
  check(lateTurn.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3300) == .play, "a late voice of a run the app called a turn plays at once")

  // A reaction by its form: the engine drops it as before.
  let (yeah, heldYeah) = scene("yeah")
  check(heldYeah == .hold && released(yeah, at: 3100) == 0 && yeah.book.entries[0].decision == .reaction && yeah.book.entries[0].voice == .dropped,
        "yeah: a reaction by form, its voice dropped")
  // A line whose form makes it a turn is never held.
  let (what, heldWhat) = scene("what time?")
  check(heldWhat == .play && what.book.entries[0].decision == .turn, "what time?: a turn by form, never held (\(String(describing: heldWhat)))")
}

// HeldAudio: bounded memory, spill to a file, order kept across memory, file and re-queued front.
do {
  let directory = FileManager.default.temporaryDirectory.appendingPathComponent("held-test-\(UUID().uuidString)")
  let held = HeldAudio(name: "t", directory: directory, memoryLimitSamples: 24_000, maxSamples: 240_000)
  func item(_ n: Int) -> HeldAudio.Item { HeldAudio.Item(leadingSilenceSamples: n % 3 == 0 ? 100 : 0, pcm: [Int16](repeating: Int16(n), count: 6000), fadeIn: n % 5 == 0) }
  for n in 1...30 { held.append(item(n)) }
  check(held.memoryBytes <= 24_000 * 2, "memory stays under the limit (\(held.memoryBytes) B)")
  check(held.spilledBytes > 0, "older audio is spilled to a file")
  let files = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
  check(files.count == 1, "one spill file")
  held.prepend([item(0)])
  var order: [Int] = []
  var same = true
  while let next = held.popFirst() {
    order.append(Int(next.pcm[0]))
    same = same && next == item(Int(next.pcm[0]))
  }
  check(order == Array(0...30), "re-queued first, then everything in arrival order (\(order.prefix(5))…)")
  check(same, "items come back identical (silence, samples, fade)")
  check(held.isEmpty && held.totalSamples == 0 && held.spilledBytes == 0, "empty after draining")
  check(((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).isEmpty, "spill file deleted once drained")
  // Past the maximum, the oldest audio is dropped and counted.
  for n in 1...50 { held.append(item(n)) }
  check(held.totalSamples <= 240_000 && held.droppedSamples > 0, "capped at the maximum, oldest dropped (\(held.droppedSamples) samples)")
  check(held.popFirst()?.pcm[0] == Int16(50 - held.totalSamples / 6000 + 0), "the oldest kept is the first returned")
  held.removeAll()
  check(held.isEmpty && ((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).isEmpty, "removeAll deletes the file")
  try? FileManager.default.removeItem(at: directory)
}

// HeldAudio when it cannot spill (disk full, sandbox): append returns, memory stays bounded, and the
// oldest audio in memory is dropped and counted (it used to put the item back and loop forever).
do {
  let blocker = FileManager.default.temporaryDirectory.appendingPathComponent("held-blocker-\(UUID().uuidString)")
  FileManager.default.createFile(atPath: blocker.path, contents: Data([0]))
  // A directory under a regular file can never be created.
  let held = HeldAudio(name: "t", directory: blocker.appendingPathComponent("spill"), memoryLimitSamples: 24_000, maxSamples: 240_000)
  func item(_ n: Int) -> HeldAudio.Item { HeldAudio.Item(leadingSilenceSamples: 0, pcm: [Int16](repeating: Int16(n), count: 6000), fadeIn: false) }
  let done = DispatchSemaphore(value: 0)
  Thread { for n in 1...30 { held.append(item(n)) }; done.signal() }.start()
  let finished = done.wait(timeout: .now() + 3) == .success
  check(finished, "append returns when the spill file cannot be written")
  if !finished { print("\(passes) passed, \(failures) failed (HeldAudio hung)"); exit(1) }
  check(held.memoryBytes <= 24_000 * 2, "memory stays under the limit without a file (\(held.memoryBytes) B)")
  check(held.droppedSamples == 26 * 6000 && held.totalSamples == 4 * 6000, "the 26 oldest are dropped and counted (\(held.droppedSamples))")
  var order: [Int] = []
  while let next = held.popFirst() { order.append(Int(next.pcm[0])) }
  check(order == Array(27...30), "the newest are kept, in order (\(order))")
  try? FileManager.default.removeItem(at: blocker)
}

// HeldAudio: the spill file's consumed part is given back, so a long held backlog that is played while
// more arrives keeps the files on disk bounded (live audio plus one segment), not growing for the session.
do {
  let directory = FileManager.default.temporaryDirectory.appendingPathComponent("held-segments-\(UUID().uuidString)")
  let held = HeldAudio(name: "t", directory: directory, memoryLimitSamples: 12_000, maxSamples: 2_400_000, segmentBytes: 60_000)
  func item(_ n: Int) -> HeldAudio.Item { HeldAudio.Item(leadingSilenceSamples: 0, pcm: [Int16](repeating: Int16(truncatingIfNeeded: n), count: 6000), fadeIn: false) }
  func diskBytes() -> Int {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    return names.reduce(0) { $0 + ((try? FileManager.default.attributesOfItem(atPath: directory.appendingPathComponent($1).path)[.size] as? Int) ?? 0) }
  }
  // A standing backlog of about 20 items while 2,000 more pass through (12 MB in all).
  var next = 1
  var expected = 1
  var inOrder = true
  var peakDisk = 0
  for _ in 0..<20 { held.append(item(next)); next += 1 }
  for _ in 0..<2000 {
    held.append(item(next)); next += 1
    if let popped = held.popFirst() { inOrder = inOrder && popped.pcm[0] == Int16(truncatingIfNeeded: expected); expected += 1 }
    peakDisk = max(peakDisk, diskBytes())
  }
  let liveBytes = 20 * (9 + 6000 * 2)
  check(inOrder, "order kept across segments")
  check(peakDisk <= liveBytes + 60_000 + 9 + 12_000, "disk stays at the live backlog plus one segment (peak \(peakDisk) B, live \(liveBytes) B)")
  while held.popFirst() != nil {}
  check(held.isEmpty && diskBytes() == 0, "every segment file deleted once drained")
  try? FileManager.default.removeItem(at: directory)
}

// RotationPlan: the replacement opens from a handle taken while nothing was in flight, or at the deadline.
do {
  var plan = RotationPlan()
  check(!plan.shouldOpen(nowMs: 0, unvoicedMs: 10_000), "nothing due: never opens")
  plan.request(atMs: 10_000, timeLeftMs: 50_000)
  check(plan.dueDeadlineMs == 57_500, "deadline 2.5 s before the server's time runs out")
  plan.lastOutputMs = 11_000
  plan.handleMs = 10_500
  check(!plan.shouldOpen(nowMs: 11_200, unvoicedMs: 100), "mid-speech: wait")
  check(!plan.shouldOpen(nowMs: 12_500, unvoicedMs: 900), "speaker stopped, but the last handle is older than the quiet: wait")
  plan.handleMs = 11_900
  check(!plan.shouldOpen(nowMs: 11_950, unvoicedMs: 900), "the connection was still sending 950 ms ago: wait")
  plan.handleMs = 12_100
  check(plan.shouldOpen(nowMs: 12_200, unvoicedMs: 1_000), "speaker stopped, connection quiet 1.2 s, a handle since: open")
  check(!plan.shouldOpen(nowMs: 30_000, unvoicedMs: 0) || plan.dueDeadlineMs! <= 30_000, "talking before the deadline: wait")
  plan.lastOutputMs = 56_000
  check(plan.shouldOpen(nowMs: 57_500, unvoicedMs: 0), "deadline reached: open whatever the speaker does")
  plan.opened()
  check(plan.dueDeadlineMs == nil && !plan.shouldOpen(nowMs: 60_000, unvoicedMs: 5_000), "opened: no longer due")
  var unknown = RotationPlan()
  unknown.request(atMs: 0, timeLeftMs: nil)
  check(unknown.dueDeadlineMs == RotationPlan.defaultWaitMs, "no timeLeft: the default wait")
  check(RotationPlan.shouldSwitch(nowMs: 100, readyMs: 0, unvoicedMs: 150) && !RotationPlan.shouldSwitch(nowMs: 100, readyMs: 0, unvoicedMs: 140), "switch at a 150 ms pause")
  check(RotationPlan.shouldSwitch(nowMs: 4_000, readyMs: 0, unvoicedMs: 0), "or after 4 s regardless")
  check(LiveProtocol.durationMs("50s") == 50_000 && LiveProtocol.durationMs("1.5s") == 1_500 && LiveProtocol.durationMs("") == nil, "goAway timeLeft parsed")
}

// RotationRepeat: the replacement's re-translation of what the old connection said is dropped, with its audio,
// until the first new words. Pieces as recorded on two deadline rotations mid-paragraph.
do {
  let voiced = [Int16](repeating: 8000, count: 6000)
  func out(_ text: String) -> ServerEvent { .transcript(kind: .output, text: text, language: "en") }
  // Probe 2026-12-07T14-20-44 (zh-paragraph, rotation forced 0.5 s after the request): the old connection said
  // these after the replacement's handle; the replacement then began "the kitchen and living room, because we can walk…".
  var probe = RotationRepeat(switchedMs: 15_962, oldSaid: [" the kitchen and", " living room because"])
  for piece in [" the floor is really", " dirty.", " After I finish", " cleaning,"] { probe.oldSaid(piece) }
  var kept: [String] = []
  var audioKept = 0
  for (index, piece) in ["the kitchen and", " living room,", " because we can walk", " to the market", " next to the train"].enumerated() {
    // As recorded: each text piece arrives just before its audio.
    if probe.deliver(out(piece), atMs: 21_011 + Double(index)) { kept.append(piece) }
    if probe.deliver(.audio(pcm: voiced), atMs: 21_011 + Double(index)) { audioKept += 1 }
  }
  check(kept == [" because we can walk", " to the market", " next to the train"], "probe: the repeated start is dropped, the new words kept (\(kept))")
  check(audioKept == 3 && probe.droppedPieces == 2 && probe.state == .done, "audio after a repeated piece is dropped, after new words kept (\(audioKept))")
  // Simulator run 2026-12-07T15-10-51 (long.wav, EN session): the old connection finished the paragraph; the replacement said its end again.
  var sim = RotationRepeat(switchedMs: 45_400, oldSaid: [" In the afternoon, my colleague is coming over. So,", " please don't leave your shoes in the hallway.", " On Sunday,", " I'll probably sleep in, and then maybe we can watch a movie together in the evening."])
  let replacement = ["colleague... on Sunday, I'll probably sleep in, and", " in the evening, maybe", " we can watch a", " movie together."]
  // The replacement reworded and reordered the end of the paragraph ("colleague... on Sunday", "in the evening, maybe we can
  // watch a movie"): not clearly the same words in the same order, so the owner hears it again rather than risk losing a sentence.
  check(sim.deliver(out(replacement[0]), atMs: 51_435) && sim.state == .done, "simulator: a reworded repeat is delivered, and the filter stops")
  check(replacement.dropFirst().allSatisfy { sim.deliver(out($0), atMs: 51_435) } && sim.deliver(out("Hello,"), atMs: 61_253), "everything after it passes")
  // A rotation at a quiet moment: the old connection said nothing since the handle, so nothing is touched.
  var quiet = RotationRepeat(switchedMs: 0, oldSaid: [])
  check(quiet.deliver(.audio(pcm: voiced), atMs: 10) && quiet.deliver(out("After cleaning,"), atMs: 20) && quiet.state == .done, "quiet rotation: untouched")
  // Words already said do not swallow a new line after the window.
  var late = RotationRepeat(switchedMs: 0, oldSaid: ["we can watch a movie"])
  check(late.deliver(out("we can watch a movie"), atMs: 10_001), "after the window everything passes")
  // Chinese: by Han character.
  var zh = RotationRepeat(switchedMs: 0, oldSaid: ["我今天早上买了牛奶和鸡蛋。"])
  check(!zh.deliver(.transcript(kind: .output, text: "牛奶和鸡蛋。", language: "zh"), atMs: 1) && zh.deliver(.transcript(kind: .output, text: "你想吃什么？", language: "zh"), atMs: 2), "Chinese repeat dropped, new line kept")
  check(RotationRepeat.units("I'll  sleep—in, 明天") == ["i'll", "sleep", "in", "明", "天"], "units: words and Han characters")
}

// RotationRepeat matches only the same words in the same order (council round 3): fresh translation made of words
// or characters the old connection already said is delivered, with its audio.
do {
  func out(_ text: String, _ language: String = "en") -> ServerEvent { .transcript(kind: .output, text: text, language: language) }
  let chunk = [Int16](repeating: 8000, count: 6000) // 250 ms voiced
  var swapped = RotationRepeat(switchedMs: 0, oldSaid: ["We can eat after we clean."])
  check(swapped.deliver(out("We can clean after we eat."), atMs: 1) && swapped.deliver(.audio(pcm: chunk), atMs: 2), "same words, new order: delivered with its audio")
  var split = RotationRepeat(switchedMs: 0, oldSaid: ["We can eat after we clean."])
  check(split.deliver(out("We can"), atMs: 1) && split.deliver(out(" clean after we eat."), atMs: 2) && split.state == .done, "two short words then a new order: both delivered")
  var zh = RotationRepeat(switchedMs: 0, oldSaid: ["我们先吃饭，然后再打扫厨房。"])
  check(zh.deliver(out("然后我们再吃饭。", "zh"), atMs: 1) && zh.deliver(.audio(pcm: chunk), atMs: 2), "Chinese made only of characters already said, new order: delivered")
  var yes = RotationRepeat(switchedMs: 0, oldSaid: ["Yes."])
  check(yes.deliver(out("Yes."), atMs: 1) && yes.deliver(.audio(pcm: chunk), atMs: 2), "a one-word answer is not clearly a repeat: delivered")
  // Audio that runs ahead of its text (13 of 277 voiced onsets in the recorded probe runs) is not cut by state:
  // a matched piece owns at most the audio its words take at a fast pace.
  var ahead = RotationRepeat(switchedMs: 0, oldSaid: [" the kitchen and", " living room because", " the floor is really dirty."])
  check(!ahead.deliver(out("the kitchen and"), atMs: 1), "the repeated piece is dropped")
  let afterRepeat = (0..<5).map { _ in ahead.deliver(.audio(pcm: chunk), atMs: 2) }
  check(afterRepeat == [false, false, false, true, true], "its audio is dropped, the new words' audio after it is kept (\(afterRepeat))")
  check(ahead.deliver(out(" because we can walk"), atMs: 3) && ahead.state == .done, "the new piece ends the filter")
  var early = RotationRepeat(switchedMs: 0, oldSaid: [" the kitchen and", " living room because"])
  check(early.deliver(.audio(pcm: chunk), atMs: 1) && early.deliver(.audio(pcm: chunk), atMs: 1), "audio before any text passes")
  check(!early.deliver(out("the kitchen and"), atMs: 2), "its text is a repeat")
  check(!early.deliver(.audio(pcm: chunk), atMs: 3) && early.deliver(.audio(pcm: chunk), atMs: 3), "audio already played for the piece counts against it: one chunk dropped, the next kept")
  let silent = [Int16](repeating: 0, count: 6000)
  var quietGap = RotationRepeat(switchedMs: 0, oldSaid: [" the kitchen and"])
  check(!quietGap.deliver(out("the kitchen and"), atMs: 1) && quietGap.deliver(.audio(pcm: silent), atMs: 2), "silence is never dropped")
  // A tail bounded in length: words said long before the handle are not matched.
  let longTail = (0..<RotationRepeat.maxTailUnits).map { " w\($0)" }
  var bounded = RotationRepeat(switchedMs: 0, oldSaid: [" we can eat after"] + longTail)
  check(bounded.deliver(out("we can eat after"), atMs: 1), "words older than the bounded tail are not a repeat")
}

// RotationPlan.owesOutput: what keeps a drain open.
do {
  check(RotationPlan.owesOutput(.transcript(kind: .output, text: " cleaning,", language: "en"), target: "en"), "output text is owed")
  check(RotationPlan.owesOutput(.transcript(kind: .input, text: "打扫完以后，", language: "zh"), target: "en"), "Chinese heard by the English session: its translation may come")
  check(!RotationPlan.owesOutput(.transcript(kind: .input, text: " want to clean the kitchen", language: "en"), target: "en"), "English heard by the English session owes nothing")
  check(RotationPlan.owesOutput(.transcript(kind: .input, text: "cái nhỉ", language: "vi"), target: "en"), "a mishearing may still be translated")
  check(!RotationPlan.owesOutput(.audio(pcm: [Int16](repeating: 0, count: 6000)), target: "en") && RotationPlan.owesOutput(.audio(pcm: [Int16](repeating: 8000, count: 6000)), target: "en"), "silent chunks owe nothing, voiced ones do")
}

// SpeakerGate (E2): a translation is not voiced to its own speaker, only on a sure decision.
do {
  let chunk = [Int16](repeating: 2000, count: 6000)
  func sure(_ id: String, speaker: String, isOwner: Bool, status: String = "confirmed", confidence: Double = 0.9, ownerConfidence: Double = 0.9, final: Bool = false) -> SpeakerGate.Decision {
    SpeakerGate.Decision(utteranceId: id, speakerId: speaker, ownerId: "s1", status: status, confidence: confidence, ownerConfidence: ownerConfidence, isOwner: isOwner, isFinal: final)
  }
  // The owner is known from an earlier utterance.
  let gate = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  gate.decision(sure("u0", speaker: "s1", isOwner: true))
  check(gate.isOwnerKnown, "owner known")
  // The owner speaks Chinese: the English voice's first chunk waits for the decision, then is dropped.
  gate.utteranceStarted("u1", atMs: 0)
  gate.spokenLanguage("u1", family: "zh")
  gate.posted("u1", atMs: 1500)
  check(gate.audio(target: "en", utteranceId: "u1", pcm: chunk, receivedMs: 1450).action == .hold, "possible mute: held")
  check(gate.audio(target: "en", utteranceId: "u1", pcm: chunk, receivedMs: 1700).action == .hold, "still held")
  gate.decision(sure("u1", speaker: "s1", isOwner: true))
  check(gate.update(nowMs: 1750).isEmpty && gate.mutedMs["en"] == 500, "owner's Chinese: English voice dropped (500 ms)")
  check(gate.audio(target: "en", utteranceId: "u1", pcm: chunk, receivedMs: 1900).action == .drop, "the rest of it too")
  check(gate.holds == [300], "held 300 ms")
  // A roommate speaks English: the Chinese voice is dropped; the decision came first, no hold.
  gate.utteranceStarted("u2", atMs: 5000)
  gate.spokenLanguage("u2", family: "en")
  gate.decision(sure("u2", speaker: "s2", isOwner: false))
  check(gate.audio(target: "zh-Hans", utteranceId: "u2", pcm: chunk, receivedMs: 6800).action == .drop, "roommate's English: Chinese voice dropped")
  // The owner speaks English, a roommate Chinese: both translations play.
  gate.utteranceStarted("u3", atMs: 9000)
  gate.spokenLanguage("u3", family: "en")
  gate.decision(sure("u3", speaker: "s1", isOwner: true))
  check(gate.audio(target: "zh-Hans", utteranceId: "u3", pcm: chunk, receivedMs: 10_800).action == .play, "owner's English is translated for the roommate")
  gate.utteranceStarted("u4", atMs: 12_000)
  gate.spokenLanguage("u4", family: "zh")
  gate.decision(sure("u4", speaker: "s2", isOwner: false))
  check(gate.audio(target: "en", utteranceId: "u4", pcm: chunk, receivedMs: 13_800).action == .play, "roommate's Chinese is translated for the owner")
  // Unsure decisions that do not point to a mute release the held chunk at once: provisional, owner
  // not sure, a voice that is someone else's, unknown, and a final that is unsure.
  for (index, d) in [sure("u5", speaker: "s1", isOwner: true, status: "provisional"),
                     sure("u5", speaker: "s1", isOwner: true, ownerConfidence: 0.7), sure("u5", speaker: "s2", isOwner: false, confidence: 0.5),
                     SpeakerGate.Decision(utteranceId: "u5", speakerId: nil, ownerId: "s1", status: "unknown", confidence: 0, ownerConfidence: 0.9, isOwner: false, isFinal: false),
                     sure("u5", speaker: "s1", isOwner: true, confidence: 0.6, final: true)].enumerated() {
    let g = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
    g.decision(sure("u0", speaker: "s1", isOwner: true))
    g.utteranceStarted("u5", atMs: 0)
    g.spokenLanguage("u5", family: "zh")
    g.posted("u5", atMs: 1500)
    _ = g.audio(target: "en", utteranceId: "u5", pcm: chunk, receivedMs: 1600)
    g.decision(d)
    let released = g.update(nowMs: 1700)
    check(released.count == 1 && released[0].chunks.count == 1 && g.mutedMs["en"] == nil, "unsure decision \(index): the held chunk plays at once")
    check(g.audio(target: "en", utteranceId: "u5", pcm: chunk, receivedMs: 1800).action == .play, "unsure decision \(index): the rest plays")
  }
  // An early decision that points to the mute but is not sure yet (the owner, 0.55 on 1 s of speech)
  // keeps the voice held for the 2.5 s call; that call is sure, so it is dropped.
  let likely = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  likely.decision(sure("u0", speaker: "s1", isOwner: true))
  likely.utteranceStarted("u10", atMs: 0)
  likely.spokenLanguage("u10", family: "zh")
  likely.posted("u10", atMs: 1500)
  _ = likely.audio(target: "en", utteranceId: "u10", pcm: chunk, receivedMs: 1600)
  likely.decision(sure("u10", speaker: "s1", isOwner: false, confidence: 0.55))
  check(likely.update(nowMs: 1700).isEmpty, "points to the owner: still held")
  likely.posted("u10", atMs: 2500)
  check(likely.update(nowMs: 2900).isEmpty, "waits for the 2.5 s call (deadline 3.0 s)")
  likely.decision(sure("u10", speaker: "s1", isOwner: true, confidence: 0.85))
  check(likely.update(nowMs: 2950).isEmpty && likely.mutedMs["en"] == 250, "sure now: dropped")
  // The same, but the second call is unsure too: released at its deadline, never later.
  let stillUnsure = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  stillUnsure.decision(sure("u0", speaker: "s1", isOwner: true))
  stillUnsure.utteranceStarted("u11", atMs: 0)
  stillUnsure.spokenLanguage("u11", family: "en")
  stillUnsure.posted("u11", atMs: 2500)
  _ = stillUnsure.audio(target: "zh-Hans", utteranceId: "u11", pcm: chunk, receivedMs: 1600)
  stillUnsure.decision(sure("u11", speaker: "s2", isOwner: false, confidence: 0.6))
  check(stillUnsure.update(nowMs: 2999).isEmpty, "points to a roommate's English: held until 3.0 s")
  check(stillUnsure.update(nowMs: 3000).first?.chunks.count == 1, "released at the deadline")
  // No decision in time: released at the deadline (posted + 500 ms), never later.
  let late = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  late.decision(sure("u0", speaker: "s1", isOwner: true))
  late.utteranceStarted("u6", atMs: 0)
  late.posted("u6", atMs: 1500)
  _ = late.audio(target: "zh-Hans", utteranceId: "u6", pcm: chunk, receivedMs: 1600)
  check(late.update(nowMs: 1999).isEmpty, "waits until the deadline")
  check(late.update(nowMs: 2000).first?.chunks.count == 1, "released at 2000 ms")
  check(late.audio(target: "zh-Hans", utteranceId: "u6", pcm: chunk, receivedMs: 2100).action == .play, "after the deadline it plays")
  // Owner unknown: nothing is ever held or muted.
  let fresh = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  fresh.utteranceStarted("u7", atMs: 0)
  fresh.spokenLanguage("u7", family: "zh")
  check(fresh.audio(target: "en", utteranceId: "u7", pcm: chunk, receivedMs: 1600).action == .play, "owner unknown: plays at once")
  // A voice moving on to another utterance settles the earlier hold first; another speaker's audio is never dropped.
  let moving = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  moving.decision(sure("u0", speaker: "s1", isOwner: true))
  moving.utteranceStarted("u8", atMs: 0)
  moving.spokenLanguage("u8", family: "zh")
  _ = moving.audio(target: "en", utteranceId: "u8", pcm: chunk, receivedMs: 1600)
  moving.utteranceStarted("u9", atMs: 1000)
  moving.spokenLanguage("u9", family: "zh")
  moving.decision(sure("u9", speaker: "s1", isOwner: true))
  let step = moving.audio(target: "en", utteranceId: "u9", pcm: chunk, receivedMs: 1700)
  check(step.releases.first?.utteranceId == "u8" && step.action == .drop, "u8 (undecided) released, u9 (owner's Chinese) dropped")
  // Silent chunks after a muted translation are dropped uncounted; a voiced chunk still attributed to
  // the muted utterance plays once a newer utterance started 1.2 s before (it may be that speaker's).
  let tail = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  tail.decision(sure("u0", speaker: "s1", isOwner: true))
  tail.utteranceStarted("u12", atMs: 0)
  tail.spokenLanguage("u12", family: "zh")
  tail.decision(sure("u12", speaker: "s1", isOwner: true))
  check(tail.audio(target: "en", utteranceId: "u12", pcm: [Int16](repeating: 0, count: 6000), voiced: false, receivedMs: 2000).action == .drop && tail.mutedMs["en"] == nil, "silence: dropped, not counted")
  tail.utteranceStarted("u13", atMs: 4000)
  check(tail.audio(target: "en", utteranceId: "u12", pcm: chunk, receivedMs: 5000).action == .drop, "1.0 s after a newer start: still the owner's own tail, dropped")
  check(tail.audio(target: "en", utteranceId: "u12", pcm: chunk, receivedMs: 5300).action == .play, "1.3 s after: may be the newer speaker's, played")
  // A final decision is not replaced by a later early one.
  let order = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  order.decision(sure("u1", speaker: "s1", isOwner: true, final: true))
  order.decision(SpeakerGate.Decision(utteranceId: "u1", speakerId: nil, ownerId: "s1", status: "unknown", confidence: 0, ownerConfidence: 0.9, isOwner: false, isFinal: false))
  check(order.decision(for: "u1")?.isFinal == true, "final kept")
}

print("\(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
