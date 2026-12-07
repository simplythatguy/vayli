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

print("\(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
