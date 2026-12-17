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
  let update = tracker.source(text: "我跟你说一下这个周末", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1250).last
  check(update?.text == "我跟你说一下这个周末" && update?.language == "zh-Hans" && chinese.language == "zh-Hans", "clean Chinese wins over Vietnamese mishearing")
  let english = tracker.speechStarted(atMs: 5000, sentAtMs: 5040, sample: 80000)
  let labelled = tracker.source(text: "So, here is the plan", language: "zh", sessionTarget: "zh-Hans", atMs: 6200).last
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

// EchoText on the recorded echo runs (simulator, 2026-12-07 05:35 gate off and 05:36 timing only): the pieces the
// loudspeaker voice said and the ZH session's echo captions, in the order received. Every echo caption is found;
// 然后也许我们晚上一起 only by the in-order alignment (the phone said 然后也许我们可以晚上一起).
do {
  let gateOff: [(Double, Bool, String)] = [
    (0, true, "那么，这就是"), (1023, true, "周末"), (1964, true, "的计划。周六"), (3052, true, "早上，我想"), (4024, true, "打扫厨房"),
    (5022, true, "和客厅，"), (6012, true, "因为地板"), (6976, true, "真的很脏"), (8053, true, "了。之后，"), (9046, true, "我们可以步行"),
    (10009, true, "去车站"), (11004, true, "附近的市场，"), (11981, true, "买一周的水果。"), (13082, true, "下午，"), (13992, true, "我同事要"),
    (15042, true, "过来。所以"), (15956, true, "请不要把鞋子"), (16964, true, "留在走廊"), (17966, true, "里。周日，"), (18997, true, "我可能会"),
    (19997, true, "睡个懒觉，"), (20999, true, "然后也许我们可以"), (21971, true, "晚上一起"), (23013, true, "看电影。"),
    (24790, false, "然后也许我们晚上一起"),
    (27037, true, " we can watch a movie together in the evening. I bought我买了牛奶"), (28017, true, " milk and eggs this和鸡蛋。"),
    (29863, false, "我买了牛奶"), (30857, false, "和鸡蛋。"),
  ]
  let timingOnly: [(Double, Bool, String)] = [
    (19963, true, "睡个懒觉，然后"), (21047, true, "也许我们可以"), (22008, true, "晚上一起"), (22947, true, "看电影。"),
    (26948, true, "我买了牛奶"), (27952, true, "和鸡蛋，今天"), (29042, true, "早上。"), (29800, false, "我买了牛奶"),
    (33025, true, "来碗"), (33993, true, "蔬菜"), (34972, true, "面怎么样？"), (35713, false, "来碗"), (35952, true, "来碗"),
    (37762, false, "蔬菜面怎么"), (37948, true, "蔬菜面怎么"), (38934, true, "样？来碗"),
  ]
  for (name, run) in [("gate off", gateOff), ("timing only", timingOnly)] {
    var echo = EchoText()
    for (atMs, played, text) in run {
      if played { echo.played(text, atMs: atMs) } else { check(echo.isEcho(text, atMs: atMs), "\(name): echo caption \(text) found") }
    }
  }
}

// EchoText: a reply that reuses words the phone said is kept once the echo has run past them; a new sentence is
// kept; the echo of the phone's sentence in order is caught even when it drops a word.
do {
  var echo = EchoText()
  echo.played("你今天晚上想吃饺子还是面条？", atMs: 0)
  check(echo.isEcho("你今天晚上想", atMs: 1500), "echo, in order")
  check(echo.isEcho("吃饺子面条", atMs: 2500), "echo dropping a word (one in four may be missing)")
  check(!echo.isEcho("饺子", atMs: 3200), "a reply naming a word the echo has passed is kept")
  check(!echo.isEcho("我想吃面", atMs: 3400), "a new sentence is kept")
  check(!echo.isEcho("面条吧", atMs: 3600), "a reply starting with the phone's word, three characters, not in order: kept")
  check(echo.isEcho("你今天晚上想吃饺子", atMs: 4000), "six characters or more of the phone's sentence anywhere: echo")
  var short = EchoText()
  short.played("好的，明天见。", atMs: 0)
  check(short.isEcho("好的", atMs: 1200), "two characters at the echo's place: echo (the phone's own 好的)")
  check(!short.isEcho("好的", atMs: 2400), "the same two characters again, behind the echo: kept (the roommate's 好的)")
  // One character: echo only as the next played character after the last echo fragment.
  var single = EchoText()
  single.played("我买了牛奶和鸡蛋。", atMs: 0)
  check(single.isEcho("我", atMs: 2800) && single.isEcho("买了牛奶", atMs: 3800), "the echo split as 我 + 买了牛奶: both caught")
  check(!single.isEcho("对", atMs: 4000) && !single.isEcho("嗯", atMs: 4200), "a reply's 对 and 嗯: kept")
  // A one-character reply that equals the phone's next word is taken for echo (a known cost), but the phone's
  // own echo that follows is still caught.
  var chance = EchoText()
  chance.played("是的。是的。", atMs: 0)
  check(chance.isEcho("是", atMs: 2600), "the reply 是 before the echo arrives: taken for echo (the cost)")
  check(chance.isEcho("是的", atMs: 2800), "the phone's own 是的 right after it: still caught")
  // A reply repeating two or more of the phone's words before their echo arrives loses those words' caption
  // (a known cost); the phone's echo of the whole sentence after it is still caught.
  var reuse = EchoText()
  reuse.played("你要去商店吗？", atMs: 0)
  check(reuse.isEcho("去商店", atMs: 2500), "the reply 去商店 before the echo arrives: taken for echo (the cost)")
  check(reuse.isEcho("你要去商店吗", atMs: 2900), "the phone's whole sentence after it: still caught")
}

// LoudspeakerReference: placed in time, summed, cut when a voice pauses.
do {
  let reference = LoudspeakerReference()
  reference.add([Int16](repeating: 16384, count: 160), startMs: 1000)
  reference.add([Int16](repeating: 16384, count: 160), startMs: 1005)
  let window = reference.window(endMs: 1020, count: 320)
  check(window[0] == 0.5 && window[80] == 1.0 && window[160] == 0.5 && window[240] == 0, "placed at 1000 and 1005 ms, overlap summed")
  reference.cut(afterMs: 1008)
  let after = reference.window(endMs: 1020, count: 320)
  check(after[0] == 0.5 && after[80] == 1.0 && after[127] == 1.0 && after[128] == 0 && after[200] == 0, "nothing after the cut")
}

// CaptureGate: no waiting while nothing plays; the phone's voice waits up to the lookahead for the gated session;
// a talk-over marks the waiting chunks from the pre-roll on; Ting's own words are never talk-over.
do {
  func chunk(_ index: Int, audible: Bool, own: Bool = false) -> CaptureGate.Chunk {
    CaptureGate.Chunk(samples: [Int16](repeating: 0, count: 640), start: Int64(index * 640), fromMs: Double(index * 40),
                      toMs: Double(index * 40 + 40), audible: audible ? ["zh-Hans"] : [], ownPlayback: own)
  }
  let plain = CaptureGate(detector: TalkOverDetector())
  let clear = plain.push(chunk(0, audible: false))
  check(clear.decided.count == 1 && clear.decided[0].decision == .clear && clear.decided[0].isImmediate(for: "en"), "clear: decided at once, everyone hears it")
  let first = plain.push(chunk(1, audible: true))
  check(first.decided.isEmpty && !first.decided.contains { _ in true }, "echo: waits")
  var decided: [CaptureGate.Chunk] = []
  for index in 2...9 { decided += plain.push(chunk(index, audible: true)).decided }
  check(decided.first?.start == 640 && decided.first?.decision == .echo && decided.first?.isSilenced(for: "en") == true
        && decided.first?.isSilenced(for: "zh-Hans") == false && decided.first?.isImmediate(for: "zh-Hans") == true,
        "echo decided after the lookahead: EN silenced, ZH heard at once")
  check(decided.count == 1, "the first echo chunk waited until 300 ms of newer audio had come: \(decided.count)")
  let off = CaptureGate(detector: nil)
  check(off.push(chunk(0, audible: true)).decided.first?.decision == .echo, "detector off: decided at once, as before talk-over")
  let own = CaptureGate(detector: TalkOverDetector())
  let ownStep = own.push(chunk(0, audible: false, own: true))
  check(ownStep.decided.first?.isSilenced(for: "zh-Hans") == true && ownStep.decided.first?.isSilenced(for: "en") == true, "Ting's own word: every session silenced, at once")
}

// TalkOverDetector on recorded speech (probe clips): the phone plays zh-paragraph, its echo reaches the microphone
// 30 ms late at −6 dB in a room at −65 dBFS. Echo alone never decides; the male voice of zh-male starting over it at
// 20 s does, from close to its first sound.
do {
  let clips = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../tools/live-probe/clips").standardized
  if let played = try? WavDecoder.decode(Data(contentsOf: clips.appendingPathComponent("zh-paragraph.wav"))).samples,
     let talker = try? WavDecoder.decode(Data(contentsOf: clips.appendingPathComponent("zh-male.wav"))).samples {
    let room = MeterRoom.noise(count: played.count, dbfs: -65)
    let talkerFirst = Int64((0..<(talker.count / 160)).first { AudioLevel.level(talker[($0 * 160)..<($0 * 160 + 160)]) >= AudioLevel.voiceThreshold } ?? 0) * 160
    func feed(talkerAtMs: Double?) -> (onsets: [TalkOverDetector.Onset], stats: TalkOverDetector.Stats) {
      let detector = TalkOverDetector()
      detector.reference.add(played, startMs: 0)
      var onsets: [TalkOverDetector.Onset] = []
      for start in stride(from: 0, to: played.count - 640, by: 640) {
        let mic = (0..<640).map { index -> Int16 in
          let at = start + index
          var value = (at >= 480 ? Double(played[at - 480]) * 0.5 : 0) + room[at] * 32768
          if let talkerAtMs {
            let t = at - Int(talkerAtMs * 16)
            if t >= 0 && t < talker.count { value += Double(talker[t]) }
          }
          return Int16(max(-32767, min(32767, value)))
        }
        if let onset = detector.process(mic, startSample: Int64(start), startMs: Double(start) / 16) { onsets.append(onset) }
      }
      return (onsets, detector.stats)
    }
    let alone = feed(talkerAtMs: nil)
    check(alone.onsets.isEmpty, "echo alone: no onset (\(alone.onsets.map { Int($0.atMs) }))")
    check(alone.stats.isReady && alone.stats.delayMs == 30, "the echo path is learned, 30 ms late: \(alone.stats.delayMs ?? -1) ms, \(alone.stats.readyBands) bands ready")
    let over = feed(talkerAtMs: 20_000)
    let firstSound = 20_000 + Double(talkerFirst) / 16
    check(over.onsets.count >= 1 && abs(over.onsets[0].atMs - firstSound) <= 250 && over.onsets[0].decidedAtMs - firstSound <= 400,
          "a talker over the phone: onset near their first sound \(Int(firstSound)) ms: \(over.onsets.map { (Int($0.atMs), Int($0.decidedAtMs)) })")
  } else {
    check(false, "clips zh-paragraph and zh-male missing (sh tools/live-probe/make-clips.sh)")
  }
}

// EchoSimulator: playback lands in the input at its play time, attenuated; a paused voice is no longer heard.
do {
  let echo = EchoSimulator(gain: 0.5, delayMs: 0)
  echo.add(startMs: 1010, samples: [Int16](repeating: 1000, count: 160))
  var input = [Int16](repeating: 0, count: 640) // covers 1000..<1040 ms
  echo.mix(into: &input, endMs: 1040)
  check(input[159] == 0 && input[160] == 500 && input[319] == 500 && input[320] == 0, "echo at 10–20 ms, half level")
  echo.add(startMs: 1050, samples: [Int16](repeating: 1000, count: 320))
  echo.cut(afterMs: 1055)
  var later = [Int16](repeating: 0, count: 640) // 1040..<1080 ms
  echo.mix(into: &later, endMs: 1080)
  check(later[160] == 500 && later[239] == 500 && later[240] == 0, "cut at 1055 ms: 5 ms heard, then nothing")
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

// AudioPlaces: which pairs of places play (BRIEF-AUDIO contract), what each resolves to, and the plan for it.
do {
  typealias P = AudioPlaces.Place
  let places: [P] = [.auto, .leftEar, .rightEar, .bothEars, .phone, .none]
  let concrete: [P] = [.leftEar, .rightEar, .bothEars, .phone, .none]
  func ok(_ a: P, _ b: P, _ input: AudioPlaces.Input = .phone) -> Bool { AudioPlaces.isSupported(.init(owner: a, other: b, input: input)) }
  // Phone microphone: both auto; L+R and R+L; both in both ears; ears with the phone either way; both on the phone; none with anything.
  var expected = Set<String>(["auto auto", "leftEar rightEar", "rightEar leftEar", "bothEars bothEars", "phone phone"])
  for ear in [P.leftEar, .rightEar, .bothEars] { expected.insert("\(ear) phone"); expected.insert("phone \(ear)") }
  for place in concrete { expected.insert("none \(place)"); expected.insert("\(place) none") }
  var supported = Set<String>()
  for a in places { for b in places where ok(a, b) { supported.insert("\(a) \(b)") } }
  check(supported == expected, "phone microphone: the 20 supported pairs exactly: extra \(supported.subtracting(expected)), missing \(expected.subtracting(supported))")
  var withAirPods = Set<String>()
  for a in places { for b in places where ok(a, b, .airpods) { withAirPods.insert("\(a) \(b)") } }
  check(withAirPods == ["bothEars bothEars", "bothEars none", "none bothEars", "none none"], "AirPods microphone: both ears or none only: \(withAirPods.sorted())")

  func resolve(_ a: P, _ b: P, _ input: AudioPlaces.Input = .phone, earbuds: Bool = true, mic: Bool = true) -> AudioPlaces.Outcome {
    AudioPlaces.resolve(.init(owner: a, other: b, input: input), earbudsConnected: earbuds, airpodsMicAvailable: mic)
  }
  check(resolve(.auto, .auto) == .automatic, "both auto is automatic")
  let unsupported = resolve(.leftEar, .bothEars)
  check(unsupported.mode == nil && unsupported.input == .phone && unsupported.note.contains("can't play"), "an unsupported pair plays automatically and says so")
  check(resolve(.auto, .phone).mode == nil && !resolve(.auto, .phone).note.isEmpty, "one place auto alone is not supported")
  check(resolve(.auto, .auto, .airpods).mode == nil && resolve(.auto, .auto, .airpods).input == .phone, "automatic listens on the phone")
  // Modes.
  check(resolve(.bothEars, .phone).mode == .earsAndSpeaker && !resolve(.bothEars, .phone).ownerOnPhone, "English in the ears, Chinese on the phone")
  check(resolve(.phone, .leftEar).mode == .earsAndSpeaker && resolve(.phone, .leftEar).ownerOnPhone, "the swap: the owner's language on the phone")
  check(resolve(.leftEar, .rightEar).mode == .splitEars && resolve(.leftEar, .rightEar).ownerLeft, "left and right")
  check(resolve(.rightEar, .leftEar).mode == .splitEars && !resolve(.rightEar, .leftEar).ownerLeft, "right and left")
  check(resolve(.bothEars, .bothEars).mode == .bothEars, "both in both ears")
  check(resolve(.phone, .phone).mode == .speakerTurns, "both on the phone take turns")
  check(resolve(.none, .phone).mode == .speakerTurns && resolve(.phone, .none).mode == .speakerTurns, "one voice on the phone still takes turns")
  check(resolve(.none, .leftEar).mode == .splitEars && !resolve(.none, .leftEar).ownerLeft, "Chinese alone in the left ear")
  check(resolve(.rightEar, .none).mode == .splitEars && !resolve(.rightEar, .none).ownerLeft, "English alone in the right ear")
  check(resolve(.bothEars, .none).mode == .bothEars && resolve(.none, .none).mode == .bothEars, "one or no voice in both ears")
  // What is connected.
  let noBuds = resolve(.leftEar, .phone, earbuds: false)
  check(noBuds.mode == nil && noBuds.note.contains("AirPods aren't connected"), "an ear place without earbuds plays automatically until they connect")
  check(resolve(.phone, .none, earbuds: false).mode == .speakerTurns, "the phone needs no earbuds")
  check(resolve(.none, .none, earbuds: false).mode == .bothEars, "no sound needs no earbuds")
  let call = resolve(.bothEars, .none, .airpods)
  check(call.mode == .bothEars && call.input == .airpods && call.note.isEmpty, "the AirPods microphone")
  let noMic = resolve(.bothEars, .bothEars, .airpods, mic: false)
  check(noMic.mode == .bothEars && noMic.input == .phone && noMic.note.contains("phone listens"), "no AirPods microphone: the phone listens, the places stay")
  let nothing = resolve(.bothEars, .none, .airpods, earbuds: false, mic: false)
  check(nothing.mode == nil && nothing.input == .phone && nothing.note.contains("phone listens") && nothing.note.contains("aren't connected"), "AirPods gone: both reasons")

  // Plans for the places.
  let stereo = OutputPlan.Port(kind: .earbuds, channels: 2)
  let mono = OutputPlan.Port(kind: .earbuds, channels: 1)
  let speaker = OutputPlan.Port(kind: .speaker, channels: 1)
  let dual = OutputPlan.make(ports: [speaker, mono], requested: .earsAndSpeaker, ownerLeft: true, ownerGain: 0.9, otherGain: 0.7)
  check(dual.ownerGains == [0, 0.9] && dual.otherGains == [0.7, 0], "dual route: English in the earbud, Chinese on the speaker")
  // The swap is made with the gains exchanged, then the voices exchanged (LiveEngine.applyPlan).
  let swapped = OutputPlan.make(ports: [speaker, mono], requested: .earsAndSpeaker, ownerLeft: true, ownerGain: 0.7, otherGain: 0.9).swappingVoices()
  check(swapped.ownerGains == [0.9, 0] && swapped.otherGains == [0, 0.7], "the swap: English on the speaker at its own gain, Chinese in the earbud")
  check(AudioPlaces.playing(swapped.ownerGains, ports: [speaker, mono]) == .phone && AudioPlaces.playing(swapped.otherGains, ports: [speaker, mono]) == .bothEars,
        "the swap reads as English phone, Chinese in the (mono) earbud")
  let one = OutputPlan(channelCount: 2, ownerGains: [1, 1], otherGains: [1, 1], activeMode: .earsAndSpeaker, isDualUnavailable: false)
  let left = one.keeping(ownerVoice: true, toLeft: true, ports: [stereo])
  check(left.ownerGains == [1, 0] && left.otherGains == [1, 1], "switching tier: English kept to the left bud")
  check(one.keeping(ownerVoice: false, toLeft: false, ports: [stereo]).otherGains == [0, 1], "Chinese kept to the right bud")
  check(dual.keeping(ownerVoice: true, toLeft: true, ports: [speaker, mono]) == dual, "a mono earbud has no side to keep")
  check(one.keeping(ownerVoice: true, toLeft: true, ports: [speaker]) == one, "the speaker alone has no side")
  let muted = OutputPlan.make(ports: [stereo], requested: .bothEars, ownerLeft: true, ownerGain: 1, otherGain: 1).muting(owner: false, other: true)
  check(muted.ownerGains == [1, 1] && muted.otherGains == [0, 0], "Chinese placed none plays nowhere")
  let split = OutputPlan.make(ports: [stereo], requested: .splitEars, ownerLeft: resolve(.none, .leftEar).ownerLeft, ownerGain: 1, otherGain: 1)
  check(AudioPlaces.playing(split.otherGains, ports: [stereo]) == .leftEar, "Chinese alone, left ear")
  // Where each voice reads as playing.
  check(AudioPlaces.playing([1, 0], ports: [stereo]) == .leftEar && AudioPlaces.playing([0, 1], ports: [stereo]) == .rightEar, "sides")
  check(AudioPlaces.playing([1, 1], ports: [stereo]) == .bothEars && AudioPlaces.playing([0, 0], ports: [stereo]) == .none, "both and none")
  check(AudioPlaces.playing([1], ports: [mono]) == .bothEars, "one hands-free AirPod (mono) is both ears")
  check(AudioPlaces.playing([1, 1], ports: [OutputPlan.Port(kind: .speaker, channels: 2)]) == .phone, "the loudspeaker is the phone")
  check(AudioPlaces.playing([0], ports: [speaker]) == .none, "silent on the speaker")
  check(AudioPlaces.playing([1], ports: [OutputPlan.Port(kind: .receiver, channels: 1)]) == .phone, "the receiver is the phone too")
}

// EarbudPresence: the engine's own loudspeaker override does not read as "AirPods gone" (the owner's first phone run).
do {
  var presence = EarbudPresence()
  check(presence.connected(onRoute: true, headsetListed: false), "AirPods playing over A2DP")
  // Before the fix (A2DP only, nothing remembered): the switch to the speaker showed the speaker alone, no headset input.
  presence.override(true, connectedNow: true)
  check(presence.connected(onRoute: false, headsetListed: false), "speaker forced by the engine, hands-free not listed: still connected")
  check(presence.connected(onRoute: false, headsetListed: true), "with the hands-free listing: connected whatever the memory")
  presence.override(true, connectedNow: false)
  check(presence.connected(onRoute: false, headsetListed: false), "asking again while forced keeps what was connected first")
  presence.deviceLeft()
  check(!presence.connected(onRoute: false, headsetListed: false), "a device left while forced: the remembered AirPods may be it")
  check(presence.connected(onRoute: false, headsetListed: true), "unless the headset is still listed")
  presence.override(false, connectedNow: false)
  check(!presence.connected(onRoute: false, headsetListed: false), "not forced: only the route and the listing count")
  // Ting started before the bud was in: speaker turns force the speaker with nothing connected; the bud then appears
  // as a listed headset input (hands-free allowed) or on the route.
  var late = EarbudPresence()
  late.override(true, connectedNow: false)
  check(!late.connected(onRoute: false, headsetListed: false), "started with no AirPods")
  check(late.connected(onRoute: false, headsetListed: true), "the bud put in while the speaker is forced is seen")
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
  let fromOther = tracker.source(text: "Hey, did you", language: "en", sessionTarget: "zh-Hans", atMs: 3400).last
  check(fromOther?.text == "Hey, did you" && fromOther?.sessionTarget == "zh-Hans", "en source from zh session shown until the en session reports")
  check(tracker.source(text: "Hey, did you", language: "en", sessionTarget: "en", atMs: 3420).isEmpty, "same text from the matching session changes nothing")
  let first = tracker.source(text: " finish", language: "en", sessionTarget: "en", atMs: 3430).last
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
  let zhSource = tracker.source(text: "[zh-Already zh-Hans> 你好，今天", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 9430).last
  check(zhSource?.utteranceId == chinese.id && zhSource?.text == "你好，今天" && zhSource?.language == "zh-Hans", "zh source cleaned, simplified session preferred")
  // The zh-Hans session misses words the en session caught: the more complete text wins.
  _ = tracker.source(text: "晚上我們一起做飯吧", language: "zh-Hant", sessionTarget: "en", atMs: 10400)
  let fuller = tracker.source(text: "", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 10410).last
  check(fuller == nil && chinese.sourceSession == "en" && chinese.source == "你好,今天晚上我們一起做飯吧", "more complete transcript wins")
  let enTranslation = tracker.translation(text: "Hello,", language: "en", sessionTarget: "en", atMs: 9540)
  check(enTranslation.last?.utteranceId == chinese.id, "en translation goes to zh utterance, not the en one")
  let early = tracker.tick(nowMs: 7000)
  check(early.isEmpty, "nothing final 1 s after the speaker stopped")
  let finals = tracker.tick(nowMs: 8100)
  check(finals.contains { $0.utteranceId == english.id && $0.role == .source && $0.isFinal && $0.text == "Hey, did you finish the groceries?" }, "en source final after settle")
  check(finals.contains { $0.utteranceId == english.id && $0.role == .translation && $0.isFinal && $0.text == "嘿，你买完菜了吗？" }, "en translation final after settle")
}

// UtteranceTracker: two source pieces held between the same two lines are both kept, in arrival order, each decided by its
// own arrival (council round 7, Sol: a second held piece replaced the first, text and time).
do {
  let tracker = UtteranceTracker(runId: "h")
  let older = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  tracker.speechEnded(atMs: 1000, sample: 16000)
  let newer = tracker.speechStarted(atMs: 1500, sentAtMs: 1540, sample: 24000)
  check(tracker.source(text: " Hello.", language: "en", sessionTarget: "en", atMs: 2200).isEmpty, "the first piece is held (both lines qualify)")
  check(tracker.source(text: " Please", language: "en", sessionTarget: "en", atMs: 2600).isEmpty, "the second piece is held too")
  var firstDecidedMs: Double?
  for at in stride(from: 2700.0, through: 4200, by: 100) where !tracker.tick(nowMs: at).isEmpty && firstDecidedMs == nil { firstDecidedMs = at }
  check(firstDecidedMs == 3700, "the first piece is decided 1.5 s after its own arrival (\(String(describing: firstDecidedMs)))")
  let shown = (older.sourceBySession["en"] ?? "") + "|" + (newer.sourceBySession["en"] ?? "")
  check(shown.contains("Hello.") && shown.contains("Please") && shown.range(of: "Hello.")!.lowerBound < shown.range(of: "Please")!.lowerBound,
        "no held piece is lost, and they keep their order (\(shown))")
}

// UtteranceTracker: consecutive same-language utterances hand the translation over at a sentence end, once the translating
// session can have begun the newer line's translation: it began 850 ms before and the session has transcribed since its
// first words could be heard (council round 7: the handover no longer waits 1.5 s after the newer line began).
do {
  let tracker = UtteranceTracker(runId: "s")
  let a = tracker.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = tracker.source(text: "One.", language: "en", sessionTarget: "en", atMs: 1200)
  _ = tracker.source(text: "One.", language: "en", sessionTarget: "zh-Hans", atMs: 1200)
  tracker.speechEnded(atMs: 1500, sample: 24000)
  let b = tracker.speechStarted(atMs: 2200, sentAtMs: 2240, sample: 35200)
  _ = tracker.translation(text: "一。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 2600)
  _ = tracker.source(text: "Two", language: "en", sessionTarget: "zh-Hans", atMs: 2900)
  let handover = tracker.translation(text: "二", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 3100)
  check(handover.contains { $0.utteranceId == a.id && $0.isFinal && $0.text == "一。" }, "first translation closed")
  check(handover.last?.utteranceId == b.id && handover.last?.text == "二", "second translation starts on b 900 ms after it began")
  // Without the session's transcript of b, a new sentence cannot be b's yet: it goes on with a.
  let alone = UtteranceTracker(runId: "t")
  let a2 = alone.speechStarted(atMs: 0, sentAtMs: 40, sample: 0)
  _ = alone.source(text: "One.", language: "en", sessionTarget: "zh-Hans", atMs: 1200)
  alone.speechEnded(atMs: 1500, sample: 24000)
  _ = alone.speechStarted(atMs: 2200, sentAtMs: 2240, sample: 35200)
  _ = alone.translation(text: "一。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 2600)
  _ = alone.translation(text: "再说一遍。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 3900)
  check(a2.translation == "一。再说一遍。", "no handover to a line the session has not transcribed (\(a2.translation))")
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
  // came on time. Until round 4 the connection's known lag decided it was U5's; timing cannot tell this from a stall
  // (case A below), so it is held, and U3's question mark (the held sentence states) places it on U5, never under U3.
  // The Chinese session's decision passes only the lines it owes: U4, the Chinese line between, keeps the English
  // session's translation that comes at 70.3 s (until round 6 it was retired with U3 and that translation went on no
  // line: council round 6, Sol 1).
  let onTime: [(Double, Step)] = [(69_200, "当然，"), (70_100, "我今晚可以做饭。")].map { ($0.0, .translation("zh-Hans", $0.1, 2)) }
  let known: [(Double, Step)] = [(53_000, .start("U2")), (53_800, .source("zh-Hans", "Okay.", 2)), (54_000, .end), (54_900, .translation("zh-Hans", "好的。", 2))]
  let skipped = replay(before + known + lines.filter { $0.0 < 73_000 } + onTime)
  let placedOnTime = skipped.placed.filter { $0.1.contains("当然") }
  check(!placedOnTime.isEmpty && placedOnTime.allSatisfy { $0.0 == skipped.ids["U5"]! }, "a skipped line does not capture the newer line's translation; its question mark places it (\(placedOnTime.map(\.0)))")
  check(skipped.tracker.utterance(id: skipped.ids["U4"]!)?.translation.hasPrefix("Hello, tonight") == true && skipped.tracker.unplacedTranslations == 0,
        "the other session's line keeps its translation (\(skipped.tracker.utterance(id: skipped.ids["U4"]!)?.translation ?? "-"), \(skipped.tracker.unplacedTranslations) unplaced)")

  // Council round 4 (Sol A1, Opus P2): timing alone cannot tell a stalled connection from a skipped line.
  // Case A: a connection with a known lag (U2 translated 1.9 s after its speech) stalls; U3's translation comes 9.9 s
  // after U3 began, 4 s after the next owed line U5 began. Before: U3 was "too late" for the known lag and U5 "on time",
  // so U3's translation went under U5. Now: U3's own question mark decides (U5 has none), and nothing goes to U5.
  let stalledLines: [(Double, Step)] = [
    (55_100, .start("U3")), (56_700, .source("zh-Hans", "Hey, did you", 2)), (58_800, .source("zh-Hans", " finish the groceries? I bought milk", 2)),
    (59_800, .source("zh-Hans", " and eggs this morning.", 2)), (60_000, .end),
    (61_000, .start("U5")), (62_600, .source("zh-Hans", "Sure, I can", 2)), (63_800, .source("zh-Hans", " cook tonight.", 2)), (64_500, .end),
  ]
  let stalled: [(Double, Step)] = [(65_000, "嘿，你"), (66_000, "买完"), (67_000, "菜了吗？我"), (68_000, "今天"), (69_000, "早上买了牛奶"), (70_000, "和鸡蛋。")].map { ($0.0, .translation("zh-Hans", $0.1, 2)) }
  let caseA = replay(before + known + stalledLines + stalled)
  let caseAOnU5 = caseA.placed.filter { $0.0 == caseA.ids["U5"]! }
  check(caseAOnU5.isEmpty, "case A: a stalled connection's late translation is not given to the newer line (\(caseAOnU5))")
  check(caseA.tracker.utterance(id: caseA.ids["U3"]!)?.translation == "嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。", "case A: its question mark places it on the line it translates (\(caseA.tracker.utterance(id: caseA.ids["U3"]!)?.translation ?? "-"))")
  // The same stall when both lines ask something: the evidence does not decide, so the text goes on no line (its voice
  // is still heard), never under U5.
  let bothAsk = stalledLines.map { step -> (Double, Step) in
    if case .source(let session, let text, let connection) = step.1, text == " cook tonight." { return (step.0, .source(session, " cook tonight? Noodles?", connection)) }
    return step
  }
  let caseA2 = replay(before + known + bothAsk + stalled)
  check(!caseA2.placed.contains { $0.0 == caseA2.ids["U5"]! && $0.1.contains("嘿") }, "case A, both lines ask: nothing of U3's translation goes under U5 (\(caseA2.placed))")
  check(caseA2.tracker.unplacedTranslations >= 1, "and the undecided translation is counted (\(caseA2.tracker.unplacedTranslations))")
  // Case B: the session's first connection has no known lag (session start) and the model skips U3; U5's own translation
  // arrives on time for U5 and 8 s after U3 began. Before: order alone gave it to U3. Now: its question mark decides U5.
  let skipLines: [(Double, Step)] = [
    (300, .start("U3")), (1500, .source("zh-Hans", "Okay, so let me think about it.", 1)), (2500, .end),
    (5000, .start("U5")), (6200, .source("zh-Hans", "Do you want", 1)), (7200, .source("zh-Hans", " noodles tonight?", 1)), (7600, .end),
  ]
  let skipTranslation: [(Double, Step)] = [(8300, "你今晚"), (9300, "想吃面条吗？")].map { ($0.0, .translation("zh-Hans", $0.1, 1)) }
  let caseB = replay(skipLines + skipTranslation)
  let caseBOnU3 = caseB.placed.filter { $0.0 == caseB.ids["U3"]! }
  check(caseBOnU3.isEmpty, "case B: a skipped line does not capture the next line's translation (\(caseBOnU3))")
  check(caseB.tracker.utterance(id: caseB.ids["U5"]!)?.translation == "你今晚想吃面条吗？", "case B: it goes to its own line (\(caseB.tracker.utterance(id: caseB.ids["U5"]!)?.translation ?? "-"))")
  // Case B, a short skipped line followed at once by the next: the next line's first piece is longer than any translation
  // of "Okay." could be, so it is not U3's.
  let shortSkip: [(Double, Step)] = [
    (300, .start("U3")), (1300, .source("zh-Hans", "Okay.", 1)), (1000, .end),
    (1800, .start("U5")), (3000, .source("zh-Hans", "Sure, I can cook", 1)), (3900, .source("zh-Hans", " tonight.", 1)), (4200, .end),
    (4400, .translation("zh-Hans", "当然，我今晚可以", 1)), (5400, .translation("zh-Hans", "做饭。", 1)),
  ]
  let caseB2 = replay(shortSkip)
  check(caseB2.tracker.utterance(id: caseB2.ids["U5"]!)?.translation == "当然，我今晚可以做饭。" && caseB2.tracker.utterance(id: caseB2.ids["U3"]!)?.translation == "",
        "case B, short skipped line: its length rules it out (\(caseB2.placed))")
}

// UtteranceTracker, council round 5 (A-1): one odd event must not blank or shift the lines after it. Every constructed
// conversation of tests/fixtures/conversations.tsv (tests/conversations.ts: skips, stalls of 6 s, 8.5 s and 25 s, rotations,
// questions, short lines, two languages) ends with exactly its own translation on every line outside the event's touched
// lines, and nothing that belongs to another line on any line. The reviewer's three timelines are the first three.
do {
  let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("fixtures/conversations.tsv").path
  let results = try replayConversations(path: fixture)
  check(results.count >= 23, "conversations loaded (\(results.count))")
  for result in results {
    check(result.failed.isEmpty, "\(result.name): lines \(result.failed.map { $0 + 1 }) (\(result.failed.map { "want \(result.lines[$0].expected.debugDescription) got \(result.lines[$0].shown.debugDescription)" }))")
  }
}

// UtteranceTracker, council round 8: a reply in the same words as an earlier line is held as the owed line's possible
// translation with its voice heard, also while the owed line is still being spoken (Sol UX 1, Opus 1), shown at its sentence
// end when nothing else can own it (Opus 3); a line the model never translates no longer costs the next line its text
// (Opus 2). The same cases as the reviewers' probes in run/council/r8-probes and tests/kotlin/TrackerLateCheck.kt.
do {
  /// Owner "Good night." (en, 0-800 ms, translated 晚安。 at 2,100 ms), then a Chinese reply `reply` from `replyAt` for
  /// `replyMs`, its source 600 ms in; the English session's pieces `pieces` (time, text); the reply's line.
  func goodNight(reply: String, replyAt: Double, replyMs: Double, pieces: [(Double, String)], tracker t: UtteranceTracker,
                 voiced: inout [Bool], shownAt: inout Double?) -> Utterance {
    var clock = 0.0
    var reply_: Utterance?
    var events: [(Double, () -> Void)] = [
      (0, { _ = t.speechStarted(atMs: 0, sentAtMs: 40, sample: 0) }), (800, { t.speechEnded(atMs: 800, sample: 12800) }),
      (900, { for session in ["en", "zh-Hans"] { _ = t.source(text: "Good night.", language: "en", sessionTarget: session, atMs: 900) } }),
      (2100, { _ = t.translation(text: "晚安。", language: "zh", sessionTarget: "zh-Hans", atMs: 2100) }),
      (replyAt, { reply_ = t.speechStarted(atMs: replyAt, sentAtMs: replyAt + 40, sample: Int64(replyAt * 16)) }),
      (replyAt + 600, { for session in ["en", "zh-Hans"] { _ = t.source(text: reply, language: "zh", sessionTarget: session, atMs: replyAt + 600) } }),
      (replyAt + replyMs, { t.speechEnded(atMs: replyAt + replyMs, sample: Int64((replyAt + replyMs) * 16)) }),
    ]
    var heard: [Bool] = []
    for (at, text) in pieces { events.append((at, { _ = t.translation(text: text, language: "en", sessionTarget: "en", atMs: at); heard.append(t.lastTranslationUsable) })) }
    for (at, event) in events.sorted(by: { $0.0 < $1.0 }) {
      while clock + 50 < at { clock += 50; _ = t.tick(nowMs: clock); if shownAt == nil, reply_?.translation.isEmpty == false { shownAt = clock } }
      event()
      if shownAt == nil, reply_?.translation.isEmpty == false { shownAt = at }
    }
    voiced = heard
    return reply_!
  }
  // Sol UX 1: 晚安，明天见，记得带上钥匙。, " Good night." while it is still being said, then the rest.
  let sol = UtteranceTracker(runId: "r8a")
  var solVoiced: [Bool] = [], solShown: Double?
  let solReply = goodNight(reply: "晚安，明天见，记得带上钥匙。", replyAt: 1400, replyMs: 3600,
                           pieces: [(3000, " Good night."), (4000, " See you tomorrow, remember your keys.")], tracker: sol, voiced: &solVoiced, shownAt: &solShown)
  for at in stride(from: 5100.0, through: 15000.0, by: 100.0) { _ = sol.tick(nowMs: at) }
  check(solVoiced == [true, true] && solReply.translation == " Good night. See you tomorrow, remember your keys.",
        "a longer reply that opens with the earlier line's words keeps its opening, voice and text (\(solVoiced) \(solReply.translation.debugDescription))")
  // Opus 1: 晚安。 said for 1.4 s, " Good night." 900 ms after it began (speech still open); then the next line.
  let fast = UtteranceTracker(runId: "r8b")
  var fastVoiced: [Bool] = [], fastShown: Double?
  let fastReply = goodNight(reply: "晚安。", replyAt: 2600, replyMs: 1400, pieces: [(3500, " Good night.")], tracker: fast, voiced: &fastVoiced, shownAt: &fastShown)
  let next = fast.speechStarted(atMs: 9000, sentAtMs: 9040, sample: 144000)
  for at in stride(from: 3600.0, through: 9600.0, by: 100.0) { _ = fast.tick(nowMs: at) }
  for session in ["en", "zh-Hans"] { _ = fast.source(text: "垃圾我倒了。", language: "zh", sessionTarget: session, atMs: 9600) }
  fast.speechEnded(atMs: 10200, sample: 163200)
  for at in stride(from: 9700.0, through: 11000.0, by: 100.0) { _ = fast.tick(nowMs: at) }
  _ = fast.translation(text: " I took out the trash.", language: "en", sessionTarget: "en", atMs: 11000)
  for at in stride(from: 11100.0, through: 30000.0, by: 100.0) { _ = fast.tick(nowMs: at) }
  check(fastVoiced == [true] && fastReply.translation == " Good night." && next.translation == " I took out the trash.",
        "a fast reply while its line is still said is heard and placed, and the next line keeps its text (\(fastReply.translation.debugDescription) \(next.translation.debugDescription))")
  // Opus 3: 晚安。 ended, " Good night." 1.3 s after it began: shown with its voice, not at the horizon.
  let timely = UtteranceTracker(runId: "r8c")
  var timelyVoiced: [Bool] = [], timelyShown: Double?
  let timelyReply = goodNight(reply: "晚安。", replyAt: 2600, replyMs: 700, pieces: [(3900, " Good night.")], tracker: timely, voiced: &timelyVoiced, shownAt: &timelyShown)
  check(timelyReply.translation == " Good night." && timelyShown == 3900, "a reply in the same words is shown at its sentence end (\(String(describing: timelyShown)))")
  // Opus 2: 晚安。 never translated; a statement 15 s later and the line after it each get their own text.
  let skipped = UtteranceTracker(runId: "r8d")
  var clock = 0.0
  func until(_ at: Double) { while clock + 100 <= at { clock += 100; _ = skipped.tick(nowMs: clock) } }
  func line(_ start: Double, _ text: String, _ language: String, _ ms: Double) -> Utterance {
    until(start)
    let made = skipped.speechStarted(atMs: start, sentAtMs: start + 40, sample: Int64(start * 16))
    until(start + 600)
    for session in ["en", "zh-Hans"] { _ = skipped.source(text: text, language: language, sessionTarget: session, atMs: start + 600) }
    until(start + ms)
    skipped.speechEnded(atMs: start + ms, sample: Int64((start + ms) * 16))
    return made
  }
  _ = line(0, "Good night.", "en", 900)
  until(2000); _ = skipped.translation(text: "晚安。", language: "zh", sessionTarget: "zh-Hans", atMs: 2000)
  let never = line(2600, "晚安。", "zh", 800)
  let statement = line(15000, "垃圾我倒了。", "zh", 1200)
  until(17000); _ = skipped.translation(text: " I took out the trash.", language: "en", sessionTarget: "en", atMs: 17000)
  let after = line(19000, "你吃饭了吗？", "zh", 1200)
  until(21000); _ = skipped.translation(text: " Have you eaten?", language: "en", sessionTarget: "en", atMs: 21000)
  until(80000)
  check(never.translation.isEmpty && statement.translation == " I took out the trash." && after.translation == " Have you eaten?",
        "a line never translated does not cost the next line its text (\(statement.translation.debugDescription) \(after.translation.debugDescription))")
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
  let update = tracker.source(text: " so tired, man.", language: "en", sessionTarget: "zh-Hans", atMs: 2000).last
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
  check(tracker.source(text: " Hóa, sau tan đi học, tôi ra siêu thị mua thức ăn", language: "vi", sessionTarget: "en", atMs: 1300).isEmpty, "a Vietnamese mishearing is not shown")
  check(tracker.source(text: "はわ 、仕事 終わっ た 後スーパー で 買っ た 菜", language: "ja", sessionTarget: "zh-Hans", atMs: 1330).isEmpty, "a Japanese mishearing is not shown")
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
  check(yes.source(text: "是。", language: "zh-Hans", sessionTarget: "zh-Hans", atMs: 1500).last?.language == "zh-Hans", "source shown")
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
  // Reaction -> turn upgrade (council round 4, U1): "Yeah," called a reaction grows into "Yeah, but I think we should call
  // him again." The app then says turn: audio of the run from then on plays, and the late-burst drop for it ends. Audio
  // already dropped stays dropped. A reaction after a turn changes nothing.
  let (grew, _) = scene("hundred percent", voiceAt: nil)
  _ = released(grew, at: 3100)
  grew.resolve(reactionId: grew.book.entries[0].id, .reaction)
  check(grew.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3300) == .drop, "the reaction's late voice is dropped")
  grew.resolve(reactionId: grew.book.entries[0].id, .turn)
  check(grew.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3400) == .play, "after the upgrade to a turn, the run's voice plays (late-burst drop cleared)")
  check((grew.reactionDroppedMs["zh-Hans"] ?? 0) == 250, "audio dropped before the upgrade stays dropped")
  let (stays, _) = scene("her phone died", voiceAt: nil)
  _ = released(stays, at: 3100)
  stays.resolve(reactionId: stays.book.entries[0].id, .turn)
  stays.resolve(reactionId: stays.book.entries[0].id, .reaction)
  check(stays.audio(target: "zh-Hans", pcm: voice, voiced: true, receivedMs: 3300) == .play, "a reaction after a turn changes nothing")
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

// RotationRepeat (council rounds 4 and 5): a piece that matches the old connection's words waits for what follows; every
// held piece is dropped once the run reaches the end of the old words or is long, and all are delivered, in order,
// otherwise. Audio is cut only between dropped pieces. The same cases as tools/live-probe/tests/rotationRepeat.test.ts.
do {
  func out(_ text: String, _ language: String = "en") -> ServerEvent { .transcript(kind: .output, text: text, language: language) }
  func voice(_ ms: Int = 250) -> ServerEvent { .audio(pcm: [Int16](repeating: 8000, count: ms * 24)) }
  let silence = ServerEvent.audio(pcm: [Int16](repeating: 0, count: 6000))
  /// Feeds (label, event, received at) and returns the labels delivered, in order, after a final flush.
  func replay(_ filter: inout RotationRepeat<String>, _ events: [(String, ServerEvent, Double)]) -> [String] {
    var kept: [String] = []
    for (label, event, at) in events { kept += filter.deliver(event, item: label, receivedMs: at, atMs: at) }
    return kept + filter.flush(atMs: .infinity)
  }
  // Sol P1: old "I will wash the dishes.", fresh "I will wash the" + " clothes." Before: "clothes." alone.
  var fresh = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes."])
  let freshKept = replay(&fresh, [("t1", out("I will wash the"), 1), ("a1", voice(), 2), ("t2", out(" clothes."), 3), ("a2", voice(), 4)])
  check(freshKept == ["t1", "a1", "t2", "a2"] && fresh.droppedPieces == 0, "a fresh piece that matches the old words is delivered when what follows diverges (\(freshKept))")
  // Probe 2026-12-07T14-20-44 (deadline rotation mid-paragraph), as recorded: every held-back event seen at 21,011 ms.
  var probe = RotationRepeat<String>(switchedMs: 15_962, oldSaid: [" the kitchen and", " living room because"])
  for piece in [" the floor is really", " dirty.", " After I finish", " cleaning,"] { probe.oldSaid(piece) }
  let probeKept = replay(&probe, [
    ("kitchen", out("the kitchen and"), 21_011), ("k1", voice(), 21_011), ("k2", voice(120), 21_011),
    ("living", out(" living room,"), 21_011), ("l1", voice(), 21_011),
    ("because", out(" because we can walk"), 21_011), ("b1", voice(), 21_011), ("market", out(" to the market"), 21_011),
  ])
  // Five words said again in order is a replay; the last 850 ms of voice after it may be the next piece's: kept.
  check(probeKept == ["l1", "because", "b1", "market"] && probe.droppedText == "the kitchen and living room," && probe.state == .done,
        "probe 14-20-44: a run of five words said again is dropped with the voice between its pieces (\(probeKept))")
  // Probe 2026-12-07T14-07-39 (drain): the replacement's first two pieces are the old connection's last words.
  var drain = RotationRepeat<String>(switchedMs: 14_328, oldSaid: [" After I finish", " cleaning,"])
  let drainKept = replay(&drain, [
    ("after", out("After"), 19_356), ("a1", voice(240), 19_356), ("a2", voice(250), 19_356),
    ("finish", out(" I finish cleaning,"), 19_356), ("f1", voice(250), 19_356), ("f2", voice(250), 19_356), ("f3", voice(250), 19_356), ("f4", voice(250), 19_356),
    ("go", out(" I'll go to the market"), 19_356), ("g1", voice(), 19_356),
  ])
  check(drain.droppedText == "After I finish cleaning," && drainKept == ["f2", "f3", "f4", "go", "g1"],
        "a run that ends the old words is dropped; its trailing voice is cut except the last 850 ms before the new piece (\(drainKept))")
  // The hold is bounded.
  var bounded = RotationRepeat<String>(switchedMs: 0, oldSaid: ["we can watch a movie together"])
  check(bounded.deliver(out("we can watch"), item: "t", receivedMs: 100, atMs: 100).isEmpty && bounded.deliver(voice(), item: "a", receivedMs: 300, atMs: 300).isEmpty, "a possible repeat is held")
  check(bounded.deadlineMs == 100 + RotationRepeatRule.holdMs && bounded.flush(atMs: 1599).isEmpty && bounded.flush(atMs: 1600) == ["t", "a"], "and delivered once it has waited the hold")
  // Same words in a new order, Chinese made of characters already said, a one-word answer: delivered.
  var swapped = RotationRepeat<String>(switchedMs: 0, oldSaid: ["We can eat after we clean."])
  check(swapped.deliver(out("We can clean after we eat."), item: "t", receivedMs: 1, atMs: 1) == ["t"] && swapped.deliver(voice(), item: "a", receivedMs: 2, atMs: 2) == ["a"], "same words, new order: delivered at once")
  var zhNew = RotationRepeat<String>(switchedMs: 0, oldSaid: ["我们先吃饭，然后再打扫厨房。"])
  check(replay(&zhNew, [("t", out("然后我们再吃饭。", "zh"), 1)]) == ["t"], "Chinese made only of characters already said, new order: delivered")
  var zh = RotationRepeat<String>(switchedMs: 0, oldSaid: ["我今天早上买了牛奶和鸡蛋。"])
  check(replay(&zh, [("repeat", out("牛奶和鸡蛋。", "zh"), 1), ("new", out("你想吃什么？", "zh"), 2)]) == ["new"], "a Chinese repeat that ends the old words is dropped, the new line kept")
  var yes = RotationRepeat<String>(switchedMs: 0, oldSaid: ["Yes."])
  check(replay(&yes, [("t", out("Yes."), 1), ("a", voice(), 2)]) == ["t", "a"], "a one-word answer is not clearly a repeat")
  // Voice before any text waits for its text and shares its fate; silence and input pass.
  var ahead = RotationRepeat<String>(switchedMs: 0, oldSaid: [" the kitchen and", " living room because"])
  check(ahead.deliver(silence, item: "silence", receivedMs: 1, atMs: 1) == ["silence"] && ahead.deliver(voice(), item: "early", receivedMs: 1, atMs: 1).isEmpty
        && ahead.deliver(.transcript(kind: .input, text: "我們可以", language: "zh"), item: "input", receivedMs: 1, atMs: 1) == ["input"], "voice before text waits; silence and input pass")
  check(replay(&ahead, [("new", out("Hello,"), 2)]) == ["early", "new"], "and plays before a new piece")
  var repeated = RotationRepeat<String>(switchedMs: 0, oldSaid: [" the kitchen and", " living room because"])
  check(replay(&repeated, [("early", voice(), 1), ("kitchen", out("the kitchen and"), 2), ("living", out(" living room"), 3), ("new", out(" so we can eat"), 4)]) == ["new"], "or is dropped with a repeated piece")
  // A quiet rotation, the bounded tail, the window.
  var quiet = RotationRepeat<String>(switchedMs: 0, oldSaid: [])
  check(quiet.deliver(voice(), item: "a", receivedMs: 10, atMs: 10) == ["a"] && quiet.deliver(out("After cleaning,"), item: "t", receivedMs: 20, atMs: 20) == ["t"] && quiet.state == .done, "quiet rotation: untouched")
  let longTail = (0..<RotationRepeatRule.maxTailUnits).map { " w\($0)" }
  var tailBounded = RotationRepeat<String>(switchedMs: 0, oldSaid: [" we can eat after"] + longTail)
  check(tailBounded.deliver(out("we can eat after"), item: "t", receivedMs: 1, atMs: 1) == ["t"], "words older than the bounded tail are not a repeat")
  var late = RotationRepeat<String>(switchedMs: 0, oldSaid: ["we can watch a movie"])
  check(late.deliver(out("we can watch"), item: "held", receivedMs: 9_000, atMs: 9_000).isEmpty && late.deliver(out(" a movie"), item: "after", receivedMs: 10_001, atMs: 10_001) == ["held", "after"], "the window ends the filter and delivers what it held")
  check(RotationRepeatRule.units("I'll  sleep—in, 明天") == ["i'll", "sleep", "in", "明", "天"], "units: words and Han characters")

  // Sol, round 5 (a): the fresh prefix is heard however the model batches it. Every split of the same sentence, pieces
  // together, 300 ms and 1000 ms apart, each followed by voice: fresh words are delivered whole; a replay whose pieces come
  // together is never heard out of order, and is dropped whole when every piece but the last is distinctive.
  func splits(_ words: [String]) -> [[String]] {
    guard words.count > 1 else { return [words] }
    return splits(Array(words.dropFirst())).flatMap { rest in [[words[0]] + rest, [words[0] + rest[0]] + rest.dropFirst()] }
  }
  let hasWords = { (label: String) in label.unicodeScalars.contains { CharacterSet.letters.contains($0) } }
  let isHanPiece = { (piece: String) in piece.unicodeScalars.contains { ScriptRuns.isHan($0) } }
  var splitFailures: [String] = []
  let splitCases: [(String, [String], Bool)] = [
    ("I will wash the dishes.", ["I", " will", " wash", " the", " clothes."], false),
    ("我今天早上买了牛奶和鸡蛋。", "我今天早上买了面包。".map(String.init), false),
    ("I will wash the dishes.", ["I", " will", " wash", " the", " dishes."], true),
    ("我今天早上买了牛奶和鸡蛋。", "我今天早上买了牛奶和鸡蛋。".map(String.init), true),
  ]
  for (old, words, isRepeat) in splitCases {
    for pieces in splits(words) {
      for gap in [0.0, 300, 1000] {
        var filter = RotationRepeat<String>(switchedMs: 0, oldSaid: [old])
        var events: [(String, ServerEvent, Double)] = []
        for (index, piece) in pieces.enumerated() {
          let at = 100 + Double(index) * gap
          events.append((piece, out(piece, isHanPiece(piece) ? "zh" : "en"), at))
          events.append((piece + "~", voice(), at + 10))
        }
        let kept = replay(&filter, events)
        let texts = kept.filter { !$0.hasSuffix("~") }
        if !isRepeat {
          if texts.joined() != words.joined() { splitFailures.append("\(pieces) at \(gap) ms: \(texts)") }
        } else if gap == 0 {
          let strip = { (text: String) in text.filter { !"。.".contains($0) } }
          let heard = strip(texts.filter(hasWords).joined())
          let distinctive = pieces.dropLast().allSatisfy { (piece: String) -> Bool in
            isHanPiece(piece) ? piece.filter { $0 != "。" }.count >= 3 : piece.split(separator: " ").count >= 2
          }
          if !strip(words.joined()).hasPrefix(heard) || (distinctive && !heard.isEmpty) { splitFailures.append("\(pieces) replay: \(texts)") }
        }
      }
    }
  }
  check(splitFailures.isEmpty, "every split: fresh words whole, a replay in order (\(splitFailures.prefix(3)))")
  // Sol, round 5 (b): no item waits longer than the hold, counted from the oldest held piece.
  var oldest = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes."])
  check(oldest.deliver(out("I"), item: "i", receivedMs: 0, atMs: 0).isEmpty && oldest.deliver(out(" will"), item: "will", receivedMs: 1000, atMs: 1000).isEmpty
        && oldest.deadlineMs == RotationRepeatRule.holdMs && oldest.flush(atMs: RotationRepeatRule.holdMs) == ["i", "will"], "the hold counts from the oldest held piece")
  // Council round 5, S-1: a short Chinese piece far from the end of the old words is not held; near the end it may be.
  var far = RotationRepeat<String>(switchedMs: 0, oldSaid: ["我们先吃饭，然后再打扫厨房，最后一起看电影。"])
  check(far.deliver(out("我们", "zh"), item: "fresh", receivedMs: 1, atMs: 1) == ["fresh"], "a two-character piece far from the end is delivered at once")
  var near = RotationRepeat<String>(switchedMs: 0, oldSaid: ["我们先吃饭，然后再打扫厨房，最后一起看电影。"])
  check(near.deliver(out("电影。", "zh"), item: "held", receivedMs: 1, atMs: 1).isEmpty, "near the end it may start a run")
  // Council round 6 (Sol 3) and round 7 (A-1): matching words cannot tell a replay from new words that begin the same way
  // or say the same thing in other words; the replacement's own transcript can. A replay translates audio the replacement
  // never heard; new words are heard (input) first, at least 103 ms before their first translation piece.
  func heard(_ text: String, _ language: String = "zh") -> ServerEvent { .transcript(kind: .input, text: text, language: language) }
  // Sol's case: old "I will wash the dishes tonight." (it heard 我今晚洗碗。); after the switch the speaker says 我明天洗碗。.
  for pieces in [["I will wash the dishes", " tomorrow."], ["I", " will", " wash", " the", " dishes", " tomorrow."], ["I will wash the dishes tomorrow."]] {
    var again = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
    let said: [(String, ServerEvent, Double)] = pieces.enumerated().flatMap { index, piece -> [(String, ServerEvent, Double)] in
      [(piece, out(piece), 2400 + Double(index) * 300), ("\(piece)~", voice(), 2450 + Double(index) * 300)]
    }
    let events: [(String, ServerEvent, Double)] = [("i1", heard("我明天"), 1000), ("i2", heard("洗碗。"), 1900)] + said
    let kept = replay(&again, events)
    check(kept == events.map(\.0) && again.droppedPieces == 0, "new words said again are heard whole (\(pieces)): \(kept)")
  }
  // The reviewer's paraphrase (round 7): old heard 今晚我来洗碗, fresh 碗明天再刷吧 (no two characters in common) translated as
  // "I will wash the dishes" + " tomorrow.": heard whole.
  var paraphrase = RotationRepeat<String>(switchedMs: 0, oldSaid: [" I will wash the dishes tonight."])
  let paraphraseKept = replay(&paraphrase, [("in", heard("碗明天再刷吧"), 3000), ("out1", out(" I will wash the dishes"), 4500), ("out2", out(" tomorrow."), 5500)])
  check(paraphraseKept == ["in", "out1", "out2"], "a paraphrase of what was said before the switch is heard whole (\(paraphraseKept))")
  // Its translation 100 ms after the input (the measured minimum is 103 ms): heard; 50 ms after: taken as from before it.
  var quick = RotationRepeat<String>(switchedMs: 0, oldSaid: [" I will wash the dishes tonight."])
  check(replay(&quick, [("in", heard("碗明天再刷吧"), 3000), ("out1", out(" I will wash the dishes"), 3100), ("out2", out(" tomorrow."), 3600)]) == ["in", "out1", "out2"],
        "output from the minimum lead after the first input is heard")
  // The reviewer's late input (round 7, Sol round 8): the first output piece 300 ms before the input that it translates.
  // Absence of input is not proof of a replay: the confirmed run waits `inputGraceMs` (1,200 ms) with its voice, the input
  // comes in time, and everything is heard whole, in order.
  var lateInput = RotationRepeat<String>(switchedMs: 0, oldSaid: [" I will wash the dishes tonight."])
  let lateKept = replay(&lateInput, [("out1", out(" I will wash the dishes"), 2500), ("out1~", voice(500), 2550), ("in", heard("我明天会洗碗"), 2800), ("out2", out(" tomorrow."), 3500)])
  check(lateKept == ["out1", "out1~", "in", "out2"] && lateInput.droppedPieces == 0, "output 300 ms before its input is heard whole, voice first (\(lateKept))")
  // Sol's round 8 case: old "Please leave the door open tonight.", fresh "Please leave the door open", voice before text, its
  // input 300 ms later: heard whole.
  var doorOpen = RotationRepeat<String>(switchedMs: 0, oldSaid: [" Please leave the door open tonight."])
  let doorKept = replay(&doorOpen, [("v", voice(500), 2400), ("t", out(" Please leave the door open"), 2500), ("in", heard("请让门开着"), 2800)])
  check(doorKept == ["v", "t", "in"], "Sol's fresh words before their input are heard, voice and text (\(doorKept))")
  // The grace is counted from the piece that confirmed the run: input 1,300 ms later is too late, and the run is dropped.
  var tooLate = RotationRepeat<String>(switchedMs: 0, oldSaid: [" Please leave the door open tonight."])
  let tooLateKept = replay(&tooLate, [("t", out(" Please leave the door open"), 2500), ("in", heard("请让门开着"), 3800), ("next", out(" for the cat."), 4500)])
  check(tooLateKept == ["in", "next"] && tooLate.droppedText == " Please leave the door open", "input after the grace: the run is a replay (\(tooLateKept))")
  // What arrives behind a run waiting for its input waits with it, in order, and is decided as before once the grace ends.
  var behind = RotationRepeat<String>(switchedMs: 0, oldSaid: [" Please leave the door open tonight."])
  check(behind.deliver(out(" Please leave the door open"), item: "t", receivedMs: 2500, atMs: 2500).isEmpty
        && behind.deliver(out(" for the cat."), item: "cat", receivedMs: 2900, atMs: 2900).isEmpty
        && behind.deadlineMs == 2500 + RotationRepeatRule.inputGraceMs
        && behind.flush(atMs: 2500 + RotationRepeatRule.inputGraceMs) == ["cat"] && behind.droppedText == " Please leave the door open",
        "pieces behind a run that waits for its input wait with it; at the grace's end the run is dropped and they are delivered")
  // The other direction: the Chinese session heard "I will wash the dishes tonight." and said 我今晚洗碗。
  var againZh = RotationRepeat<String>(switchedMs: 0, oldSaid: ["我今晚洗碗。"])
  let againZhKept = replay(&againZh, [("i1", heard(" I will wash", "en"), 1000), ("t1", out("我今晚", "zh"), 2000), ("t2", out("洗碗。", "zh"), 2300)])
  check(againZhKept == ["i1", "t1", "t2"], "the same in Chinese (\(againZhKept))")
  // A replay before the replacement has heard anything, with no input within the grace, is dropped; what follows its first
  // input is heard. With the input 600 ms after it, inside the grace, the replay is heard (a repeat, the least harm).
  var replayed = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
  let replayedKept = replay(&replayed, [("t1", out("I will wash the dishes"), 2400), ("t2", out(" tonight."), 2700), ("i1", heard("我们一起"), 3700), ("t3", out(" Then we can go"), 4400)])
  check(replayedKept == ["i1", "t3"] && replayed.droppedText == "I will wash the dishes tonight.", "a replay is still dropped (\(replayedKept))")
  var replayedSoon = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
  let replayedSoonKept = replay(&replayedSoon, [("t1", out("I will wash the dishes"), 2400), ("t2", out(" tonight."), 2700), ("i1", heard("我们一起"), 3000), ("t3", out(" Then we can go"), 3700)])
  check(replayedSoonKept == ["t1", "t2", "i1", "t3"], "a replay followed by new input within the grace is heard (\(replayedSoonKept))")
  // The same replay after the replacement has heard new words: heard (a repeat, the least harm).
  var replayLate = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
  let replayLateKept = replay(&replayLate, [("i1", heard("我们一起"), 1000), ("t1", out("I will wash the dishes"), 2400), ("t2", out(" tonight."), 2700)])
  check(replayLateKept == ["i1", "t1", "t2"], "a replay after the first new input is heard (\(replayLateKept))")
  // A sentence that straddles the switch: begun before it (the old connection said "This weekend, let's go"), finished after
  // (超市买菜吧。). The part said again is heard twice when the replacement's input comes within the grace (100 ms after it:
  // it could have been new words), dropped when the input comes later; the new part is heard either way.
  var straddle = RotationRepeat<String>(switchedMs: 0, oldSaid: ["This weekend, let's go"])
  let straddleKept = replay(&straddle, [("t1", out("This weekend, let's go"), 2200), ("i1", heard("超市买菜吧。"), 2300), ("t2", out(" to the supermarket to buy groceries."), 2600)])
  check(straddleKept == ["t1", "i1", "t2"], "a sentence across the switch, input within the grace: all heard (\(straddleKept))")
  var straddleLate = RotationRepeat<String>(switchedMs: 0, oldSaid: ["This weekend, let's go"])
  let straddleLateKept = replay(&straddleLate, [("t1", out("This weekend, let's go"), 2200), ("i1", heard("超市买菜吧。"), 3500), ("t2", out(" to the supermarket to buy groceries."), 3800)])
  check(straddleLateKept == ["i1", "t2"], "a sentence across the switch, input after the grace: the said-again part dropped (\(straddleLateKept))")
  // A new sentence with the same opening a few seconds later: delivered whole.
  var sameOpening = RotationRepeat<String>(switchedMs: 0, oldSaid: [" I bought milk and eggs this morning."])
  let sameOpeningKept = replay(&sameOpening, [("i1", heard("我今天早上"), 3000), ("i2", heard("买了面包。"), 4000), ("t1", out("I bought"), 4400), ("t2", out(" bread this morning."), 5300)])
  check(sameOpeningKept == ["i1", "i2", "t1", "t2"], "the same opening said again is heard whole (\(sameOpeningKept))")
  // What is held when output comes after the replacement's first input is delivered at once, in order, and the filter ends.
  var held = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
  check(held.deliver(out("I will"), item: "t1", receivedMs: 1000, atMs: 1000).isEmpty && held.deliver(heard("洗碗"), item: "i1", receivedMs: 1100, atMs: 1100) == ["i1"]
        && held.deliver(out(" wash"), item: "t2", receivedMs: 1300, atMs: 1300) == ["t1", "t2"] && held.state == .done && held.firstInputMs == 1100,
        "held words are delivered with the first output after the replacement's input")
  // An input piece with no words (punctuation, noise) is not new speech.
  var empty = RotationRepeat<String>(switchedMs: 0, oldSaid: ["I will wash the dishes tonight."])
  check(empty.deliver(heard("。"), item: "i0", receivedMs: 500, atMs: 500) == ["i0"] && empty.firstInputMs == nil, "an input with no words starts nothing")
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

// Source placement (R6B-SOURCE), the recorded cases: steps are (ms, line start/end, or a piece of a session's transcript).
do {
  enum Step { case start(String, Double), end(Double), source(String, String), output(String, String) }
  func replay(_ steps: [(Double, Step)]) -> (UtteranceTracker, [String: String]) {
    let tracker = UtteranceTracker(runId: "p")
    var ids: [String: String] = [:]
    var clock = (steps.first?.0 ?? 0) - 100
    for (at, step) in steps {
      while clock + 100 <= at { clock += 100; _ = tracker.tick(nowMs: clock) }
      switch step {
      case .start(let name, let ms): ids[name] = tracker.speechStarted(atMs: ms, sentAtMs: ms + 40, sample: Int64(ms * 16)).id
      case .end(let ms): tracker.speechEnded(atMs: ms, sample: Int64(ms * 16))
      case .source(let session, let text): tracker.source(text: text, language: SpokenLanguage.family(of: text) == "zh" ? "zh-Hans" : "en", sessionTarget: session, atMs: at)
      case .output(let session, let text): _ = tracker.translation(text: text, language: session, sessionTarget: session, atMs: at)
      }
    }
    for _ in 0..<100 { clock += 100; _ = tracker.tick(nowMs: clock) }
    return (tracker, ids)
  }
  func text(_ result: (UtteranceTracker, [String: String]), _ line: String, _ session: String = "en") -> String {
    result.1[line].flatMap { result.0.utterance(id: $0)?.sourceBySession[session] } ?? ""
  }
  // ack-questions: one piece ends a Chinese question and begins the English answer ("钱? The"); it is split.
  let money = replay([(32310, .start("Q", 32310)), (33455, .source("en", "多少")), (33480, .end(33170)), (33790, .start("A", 33790)),
                      (34437, .source("en", "钱? The")), (35452, .source("en", " ticket was only")), (36260, .end(35660))])
  check(text(money, "Q") == "多少钱?" && text(money, "A") == " The ticket was only", "a piece split at its sentence end: \(text(money, "Q")) | \(text(money, "A"))")
  // ack-questions: " She" after 谁啊 that the Chinese session never transcribed (and the English one heard as Vietnamese):
  // held, then decided by the next pieces; the Chinese session's translation 她 waits for it and goes to the English line.
  let she = replay([(24660, .start("W", 24660)), (25680, .end(25080)), (25700, .start("S", 25700)), (26413, .source("zh-Hans", " She")),
                    (26474, .source("en", " Chị à, chị")), (26954, .output("zh-Hans", "她")), (27456, .source("en", " is staying with us for")),
                    (27471, .source("zh-Hans", " is staying with us for")), (27952, .output("zh-Hans", "要和我们")), (28300, .end(27600))])
  check(text(she, "S", "zh-Hans") == " She is staying with us for" && text(she, "W", "zh-Hans").isEmpty, "a held first word goes with the piece that continues it: \(text(she, "S", "zh-Hans"))")
  check(text(she, "W") == " Chị à, chị" && text(she, "S") == " is staying with us for", "a held mishearing goes to the line in its language: \(text(she, "W"))")
  check(she.1["S"].flatMap { she.0.utterance(id: $0)?.translation } == "她要和我们", "the translation that waited for its source is on that line")
  // ack-questions: " When?" is the short line's whole text; the next line turns out Chinese.
  let when = replay([(9790, .start("W", 9790)), (10770, .end(10170)), (10780, .start("C", 10780)), (11470, .source("zh-Hans", " When?")),
                     (11471, .source("en", " When?")), (11955, .output("zh-Hans", "什么时候？")), (12475, .source("zh-Hans", "这个星期六")),
                     (12476, .source("en", "这个星期六")), (14310, .end(13710))])
  check(text(when, "W") == " When?" && text(when, "C") == "这个星期六", "a held piece goes to the older line when the newer one is in another language")
  check(when.1["W"].flatMap { when.0.utterance(id: $0)?.translation } == "什么时候？", "and its translation follows it")
  // ack-en-spaced: a 220 ms reaction heard as " One,"; the next piece " he says" cannot also fit in it.
  let one = replay([(860, .start("L", 860)), (4417, .source("en", " washing machine.")), (4480, .end(3880)), (4600, .start("R", 4600)),
                    (5420, .end(4820)), (5450, .start("N", 5450)), (5475, .source("en", " One,")), (6449, .source("en", " he says")), (8460, .end(7860))])
  check(text(one, "R") == " One," && text(one, "N") == " he says", "a short line holds no more words than its speech allows: \(text(one, "R")) | \(text(one, "N"))")
  // A first word that ends its own short line and a new sentence after it (" Can" + " Please we…"): the older line.
  let can = replay([(1000, .start("A", 1000)), (2050, .end(1450)), (2450, .start("B", 2450)), (3100, .source("en", " Can")),
                    (4100, .source("en", " Please we should")), (4850, .end(4250))])
  check(text(can, "A") == " Can" && text(can, "B") == " Please we should", "a held piece followed by a new sentence stays with the older line")
  // ack-zh-spaced: the Chinese session says back a long Chinese line 1.7 s after it ended (4.5 s after it began).
  let late = replay([(6330, .start("Z", 6330)), (7516, .source("zh-Hans", "他说明天上午50点一定会来。")), (9740, .end(9140)),
                     (9860, .start("E", 9860)), (10797, .output("zh-Hans", "他说明天")), (11040, .end(10440)), (11396, .source("zh-Hans", " No way.")),
                     (14116, .output("zh-Hans", "不可能。"))])
  check(late.1["E"].flatMap { late.0.utterance(id: $0)?.translation } == "不可能。", "a late read-back of a long line is not a translation: \(late.1["E"].flatMap { late.0.utterance(id: $0)?.translation } ?? "")")
  // ack-questions: " $20." goes on with the read-back " The ticket was only"; " She's" says back "She is".
  let ticket = replay([(30000, .start("T", 30000)), (31200, .source("en", " The ticket was only $20.")), (32600, .end(32000)),
                       (33000, .output("en", " The ticket was only")), (34000, .output("en", " $20.")), (35500, .start("K", 35500)),
                       (36700, .source("en", " She is staying with us for two nights.")), (38000, .end(37500)), (38500, .output("en", " She's staying with us for two nights."))])
  check(ticket.0.utterances.allSatisfy { $0.translation.isEmpty }, "a letterless piece continues a read-back, and a contraction says back the same words")
}

print("\(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)
