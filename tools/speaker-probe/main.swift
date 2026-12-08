// speaker-probe: the app's speaker identity (the Swift core of Modules/SpeakerId, the same Core ML
// model) run on audio files on the Mac. See README.md in this folder.
import Foundation

let here = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
let root = URL(fileURLWithPath: ProcessInfo.processInfo.environment["PROBE_ROOT"] ?? FileManager.default.currentDirectoryPath)
let dataDir = root.appendingPathComponent("data")
let resultsDir = root.appendingPathComponent("results")
let modelURL = ProcessInfo.processInfo.environment["MODEL"].map { URL(fileURLWithPath: $0) }
  ?? root.appendingPathComponent("../../Modules/SpeakerId/resources/SpeakerEmbedding.mlmodelc").standardizedFileURL
let tag = ProcessInfo.processInfo.environment["TAG"].map { "-\($0)" } ?? ""
try? FileManager.default.createDirectory(at: resultsDir, withIntermediateDirectories: true)

// MARK: Input

struct Clip: Codable {
  var id: String
  var speaker: String
  var language: String
  var gender: String?
  var path: String
}

func loadClips(_ set: String) throws -> [Clip] {
  let index = try JSONSerialization.jsonObject(with: Data(contentsOf: dataDir.appendingPathComponent("\(set)/index.json"))) as! [[String: Any]]
  return index.compactMap { row in
    let file = (row["file"] as? String) ?? "wav/\(row["id"]!).wav"
    let path = dataDir.appendingPathComponent("\(set)/\(file)").path
    guard FileManager.default.fileExists(atPath: path) else { return nil }
    let language = row["language"] as! String
    guard language == "en" || language == "zh" else { return nil }
    return Clip(id: (row["id"] as? String) ?? (file as NSString).deletingPathExtension, speaker: "\(row["speaker"]!)",
                language: language, gender: row["gender"] as? String, path: path)
  }
}

func readWav(_ path: String) -> [Float] {
  let data = try! Data(contentsOf: URL(fileURLWithPath: path))
  var offset = 12
  while offset + 8 <= data.count {
    let id = String(data: data[offset..<(offset + 4)], encoding: .ascii)
    let size = Int(data[offset + 4]) | Int(data[offset + 5]) << 8 | Int(data[offset + 6]) << 16 | Int(data[offset + 7]) << 24
    if id == "data" {
      let body = data[(offset + 8)..<min(data.count, offset + 8 + size)]
      return body.withUnsafeBytes { raw in raw.bindMemory(to: Int16.self).map { Float($0) / 32768 } }
    }
    offset += 8 + size + (size & 1)
  }
  return []
}

/// Median F0 over voiced 40 ms frames (normalised autocorrelation, 60–400 Hz). Used only to label
/// corpus speakers by voice pitch when the corpus has no gender field.
func medianPitch(_ samples: [Float]) -> Double? {
  let frame = 640, hop = 320
  var pitches: [Double] = []
  var start = 0
  while start + frame <= samples.count {
    let x = Array(samples[start..<(start + frame)])
    let energy = x.reduce(0) { $0 + $1 * $1 }
    if energy / Float(frame) > 1e-4 {
      var bestLag = 0
      var best: Float = 0
      for lag in 40...266 {
        var num: Float = 0, a: Float = 0, b: Float = 0
        for i in 0..<(frame - lag) {
          num += x[i] * x[i + lag]; a += x[i] * x[i]; b += x[i + lag] * x[i + lag]
        }
        let r = num / max(sqrtf(a * b), 1e-9)
        if r > best { best = r; bestLag = lag }
      }
      if best > 0.6 { pitches.append(16000 / Double(bestLag)) }
    }
    start += hop
  }
  guard pitches.count >= 5 else { return nil }
  return pitches.sorted()[pitches.count / 2]
}

// MARK: Observations (embeddings cached per set)

struct Record: Codable {
  var clip: Clip
  var seconds: Double
  var speechSeconds: Double
  var snrDb: Double
  var embedding: [Float]?
  var windows: [[Float]]
  /// The first 1.5 s only, for the early decision the engine asks for while someone is still talking.
  var early: [Float]?
  var pitchHz: Double?
}

struct Mixture: Codable {
  var a: String
  var b: String
  var seconds: Double
  var embedding: [Float]?
  var speechSeconds: Double
  var snrDb: Double
}

struct ObservationSet: Codable {
  var records: [Record]
  var mixtures: [Mixture]
}

func observe(_ set: String) throws {
  let clips = try loadClips(set)
  let analyzer = SegmentAnalyzer(embedder: try Embedder(compiledModelURL: modelURL))
  var records: [Record] = []
  var audio: [String: [Float]] = [:]
  for (n, clip) in clips.enumerated() {
    let samples = readWav(clip.path)
    audio[clip.id] = samples
    let hints = SegmentContext(utteranceId: clip.id, language: SpokenLanguage(rawValue: clip.language))
    let o = try analyzer.observe(samples[...], startMs: 0, endMs: Double(samples.count) / 16, hints: hints)
    var early: [Float]? = nil
    if samples.count > 40_000 {
      let span = SpeechSpan.measure(samples[...])
      let prefix = samples[span.range].prefix(24_000)
      early = try analyzer.embedder.embed(prefix)
    }
    records.append(Record(clip: clip, seconds: Double(samples.count) / 16000, speechSeconds: o.speechSeconds,
                          snrDb: o.snrDb, embedding: o.embedding, windows: o.windows, early: early,
                          pitchHz: clip.gender == nil ? medianPitch(samples) : nil))
    if n % 200 == 0 { print("observed \(n)/\(clips.count)") }
  }
  // Two people at once: pairs of different speakers, each at least 2 s, summed at equal level.
  var mixtures: [Mixture] = []
  var generator = SeededGenerator(seed: 7)
  let long = records.filter { $0.speechSeconds >= 2 }
  for _ in 0..<min(300, long.count) {
    let x = long.randomElement(using: &generator)!
    guard let y = long.filter({ $0.clip.speaker != x.clip.speaker }).randomElement(using: &generator) else { continue }
    let a = audio[x.clip.id]!, b = audio[y.clip.id]!
    let count = min(a.count, b.count)
    let rmsA = sqrtf(a[0..<count].reduce(0) { $0 + $1 * $1 } / Float(count))
    let rmsB = sqrtf(b[0..<count].reduce(0) { $0 + $1 * $1 } / Float(count))
    let mixed = (0..<count).map { 0.5 * a[$0] + 0.5 * b[$0] * rmsA / max(rmsB, 1e-6) }
    let o = try analyzer.observe(mixed[...], startMs: 0, endMs: Double(count) / 16, hints: SegmentContext())
    mixtures.append(Mixture(a: x.clip.speaker, b: y.clip.speaker, seconds: Double(count) / 16000,
                            embedding: o.embedding, speechSeconds: o.speechSeconds, snrDb: o.snrDb))
  }
  let out = resultsDir.appendingPathComponent("\(set)\(tag)-observations.json")
  try JSONEncoder().encode(ObservationSet(records: records, mixtures: mixtures)).write(to: out)
  let ms = analyzer.embedMs.sorted()
  print("\(records.count) clips, \(mixtures.count) mixtures, \(analyzer.embeddings) embeddings; per embedding p50 \(fmt(ms[ms.count / 2])) ms, p95 \(fmt(ms[ms.count * 95 / 100])) ms (Mac) → \(out.path)")
}

// MARK: Simulation

struct SeededGenerator: RandomNumberGenerator {
  var state: UInt64
  init(seed: UInt64) { state = seed &* 0x9E3779B97F4A7C15 | 1 }
  mutating func next() -> UInt64 {
    state ^= state << 13; state ^= state >> 7; state ^= state << 17
    return state
  }
}

func fmt(_ x: Double, _ digits: Int = 1) -> String { String(format: "%.\(digits)f", x) }
func pct(_ a: Int, _ b: Int) -> String { b == 0 ? "–" : "\(fmt(100 * Double(a) / Double(b)))%" }

struct Tally {
  var total = 0, correct = 0, wrong = 0, unknown = 0
  mutating func add(_ outcome: String) {
    total += 1
    if outcome == "correct" { correct += 1 } else if outcome == "wrong" { wrong += 1 } else { unknown += 1 }
  }
  var line: String { "n \(total): right \(pct(correct, total)), wrong \(pct(wrong, total)), unknown \(pct(unknown, total))" }
}

/// Mean embedding per language over many speakers (for the probe: everyone outside the household).
func languageMeans(_ records: [Record]) -> LanguageMeans {
  func mean(_ language: String) -> [Float] {
    var sum = [Float](repeating: 0, count: Embedder.dimension)
    var n: Float = 0
    for r in records where r.clip.language == language {
      guard let e = r.embedding, r.speechSeconds >= 1 else { continue }
      for i in 0..<sum.count { sum[i] += e[i] }
      n += 1
    }
    return sum.map { $0 / max(n, 1) }
  }
  return LanguageMeans(en: mean("en"), zh: mean("zh"))
}

func simulate(_ set: String, households: Int, size: Int, config: SpeakerConfig, verbose: Bool) throws {
  let data = try JSONDecoder().decode(ObservationSet.self, from: Data(contentsOf: resultsDir.appendingPathComponent("\(set)\(tag)-observations.json")))
  var bySpeaker: [String: [Record]] = [:]
  for r in data.records { bySpeaker[r.clip.speaker, default: []].append(r) }
  var gender: [String: String] = [:]
  for (speaker, records) in bySpeaker {
    if let g = records.first?.clip.gender { gender[speaker] = g; continue }
    let pitches = records.compactMap(\.pitchHz).sorted()
    if !pitches.isEmpty { gender[speaker] = pitches[pitches.count / 2] >= 165 ? "f" : "m" }
  }
  let people = bySpeaker.keys.filter { bySpeaker[$0]!.count >= 10 }.sorted()
  if verbose {
    for p in people {
      let pitches = bySpeaker[p]!.compactMap(\.pitchHz).sorted()
      let en = bySpeaker[p]!.filter { $0.clip.language == "en" }.count
      print("speaker \(p): \(gender[p] ?? "?") \(pitches.isEmpty ? "" : "median F0 \(Int(pitches[pitches.count / 2])) Hz") clips en \(en) zh \(bySpeaker[p]!.count - en)")
    }
  }
  var generator = SeededGenerator(seed: 42)
  var byLength = ["<1s": Tally(), "1-2s": Tally(), ">2s": Tally()]
  var byLanguage = ["first language": Tally(), "other language": Tally()]
  var early = Tally(), revisedAfterEarly = 0, earlyCount = 0
  var sameGenderWrong = 0, crossGenderWrong = 0, sameGenderDecided = 0, crossGenderDecided = 0
  var confirmSeconds: [Double] = []
  var neverConfirmed = 0, peopleTotal = 0
  var extraConfirmed = 0, provisionalCreated = 0, speechHours = 0.0
  var ownerFoundAfter: [Double] = [], ownerNever = 0, falseOwnerAssert = 0, ownerAsserts = 0
  var roommateFlaggedOwner = 0, roommateDecided = 0, ownerFlagged = 0, ownerDecided = 0
  /// The owner's final, decided segments by what was known when each was decided (why `isOwner` is or is not set).
  var ownerSegments: [String: Int] = [:]
  var ownerSegmentsSure = 0
  /// Roommates' final segments named as the owner's cluster once the owner was known, by match confidence (a wrong mute).
  var roommateAsOwner: [String: Int] = [:]
  var roommateKnownDecided = 0
  var overlapOutcomes: [String: Int] = [:], overlapFlagged: [String: Int] = [:]

  for h in 0..<households {
    // The owner speaks English at length: pick one who has plenty in the corpus, then the roommates.
    let shuffled = people.shuffled(using: &generator)
    let owner = shuffled.first { p in bySpeaker[p]!.filter { $0.clip.language == "en" }.count >= min(40, bySpeaker[p]!.count / 2) } ?? shuffled[0]
    var members = [owner] + Array(shuffled.filter { $0 != owner }.prefix(size - 1))
    members.sort()
    var book = SpeakerBook(config: config)
    if compensate { book.languageMeans = languageMeans(data.records.filter { !members.contains($0.clip.speaker) }) }
    // The owner speaks English mostly (all their English, a quarter of their Chinese); roommates speak
    // Chinese mostly (all their Chinese, an eighth of their English).
    var stream: [(Record, String)] = []
    for m in members {
      for r in bySpeaker[m]! {
        let isOwner = m == owner
        let keep = r.clip.language == (isOwner ? "en" : "zh") || Double.random(in: 0..<1, using: &generator) < (isOwner ? 0.25 : 0.125)
        if keep { stream.append((r, m)) }
      }
    }
    stream.shuffle(using: &generator)
    let sessions = 8
    let perSession = max(1, stream.count / sessions)
    var assigned: [String: [String: Double]] = [:]  // speaker id → truth → seconds
    var decisions: [(Decision, String, Record)] = []
    /// For each decision: the owner as known right after it, and the id it named then (merges rename `decisions` later).
    var ownerAtDecision: [(id: String?, confidence: Double, named: String?, status: VoiceStatus?)] = []
    var fed: [String: Double] = [:]
    var confirmedAt: [String: Double] = [:]
    var firstLanguage: [String: String] = [:]
    var ownerFound = false
    var mixtures = data.mixtures.filter { members.contains($0.a) && members.contains($0.b) }.shuffled(using: &generator).prefix(12).makeIterator()
    var now = 0.0
    for (i, (record, truth)) in stream.enumerated() {
      if i % perSession == 0 {
        _ = book.beginSession(id: "h\(h)-s\(i / perSession)", nowMs: now)
      }
      now += 20_000
      let session = i / perSession
      let buds = session % 3 != 2  // AirPods in for two sessions out of three
      let hints = SegmentContext(utteranceId: record.clip.id, language: SpokenLanguage(rawValue: record.clip.language),
                               isFinal: true, overlap: false, budsInEar: buds)
      if let e = record.early {
        var partial = hints
        partial.isFinal = false
        let (d, _) = book.observe(Observation(embedding: e, speechSeconds: 1.5, snrDb: record.snrDb, startMs: 0, endMs: 1500, hints: partial), nowMs: now)
        earlyCount += 1
        decisions.append((d, truth, record))
        ownerAtDecision.append((book.owner?.id, book.owner?.confidence ?? 0, d.speakerId, nil))
      }
      let (d, events) = book.observe(Observation(embedding: record.embedding, windows: record.windows, speechSeconds: record.speechSeconds,
                                                 snrDb: record.snrDb, startMs: 0, endMs: record.seconds * 1000, hints: hints), nowMs: now)
      fed[truth, default: 0] += record.speechSeconds
      speechHours += record.speechSeconds / 3600
      if record.early != nil, d.revisesEarlier { revisedAfterEarly += 1 }
      for event in events {
        if case .created = event { provisionalCreated += 1 }
        if case let .merged(from, into) = event {
          let moved = assigned.removeValue(forKey: from) ?? [:]
          for (k, v) in moved { assigned[into, default: [:]][k, default: 0] += v }
          for j in decisions.indices where decisions[j].0.speakerId == from { decisions[j].0.speakerId = into }
        }
      }
      if let id = d.speakerId {
        assigned[id, default: [:]][truth, default: 0] += record.speechSeconds
        if firstLanguage[id] == nil { firstLanguage[id] = record.clip.language }
      }
      decisions.append((d, truth, record))
      ownerAtDecision.append((book.owner?.id, book.owner?.confidence ?? 0, d.speakerId,
                              d.speakerId.flatMap { id in book.speakers.first { $0.id == id }?.status }))
      // Confirmation: the first moment a confirmed speaker mostly made of this person exists.
      for s in book.speakers where s.status == .confirmed {
        if let top = assigned[s.id]?.max(by: { $0.value < $1.value })?.key, confirmedAt[top] == nil {
          confirmedAt[top] = fed[top] ?? 0
        }
      }
      if !ownerFound, let (id, confidence) = book.owner, confidence >= config.ownerAssertConfidence {
        let top = assigned[id]?.max(by: { $0.value < $1.value })?.key
        if top == owner { ownerFound = true; ownerFoundAfter.append(fed[owner] ?? 0) }
      }
      if let (id, confidence) = book.owner, confidence >= config.ownerAssertConfidence {
        ownerAsserts += 1
        if assigned[id]?.max(by: { $0.value < $1.value })?.key != owner { falseOwnerAssert += 1 }
      }
      // Now and then, two people at once.
      if i % 25 == 24, let m = mixtures.next() {
        for flagged in [false, true] {
          var copy = book
          let (md, mevents) = copy.observe(Observation(embedding: m.embedding, speechSeconds: m.speechSeconds, snrDb: m.snrDb,
                                                       startMs: 0, endMs: m.seconds * 1000,
                                                       hints: SegmentContext(utteranceId: nil, language: nil, isFinal: true, overlap: flagged)), nowMs: now)
          let key: String
          if let id = md.speakerId {
            let top = assigned[id]?.max(by: { $0.value < $1.value })?.key
            key = mevents.contains(where: { if case .created = $0 { return true } else { return false } }) ? "new speaker created"
              : (top == m.a || top == m.b) ? "one of the two" : "a third person"
          } else {
            key = "unknown (\(md.reason.rawValue))"
          }
          if flagged { overlapFlagged[key, default: 0] += 1 } else { overlapOutcomes[key, default: 0] += 1 }
        }
      }
    }
    if !ownerFound { ownerNever += 1 }
    // Score every decision against the final majority truth of the speaker it named.
    let truthOf = assigned.mapValues { $0.max(by: { $0.value < $1.value })!.key }
    for (index, (d, truth, record)) in decisions.enumerated() {
      if d.isFinal, truth != owner, d.speakerId != nil, ownerAtDecision[index].confidence >= config.ownerAssertConfidence {
        roommateKnownDecided += 1
        if ownerAtDecision[index].named == ownerAtDecision[index].id {
          roommateAsOwner[d.confidence >= 0.8 ? "≥0.8" : d.confidence >= 0.7 ? "0.7-0.8" : d.confidence >= 0.5 ? "0.5-0.7" : "<0.5", default: 0] += 1
        }
      }
      if d.isFinal, truth == owner, d.speakerId != nil {
        let known = ownerAtDecision[index]
        let key: String
        if known.confidence < config.ownerAssertConfidence { key = "a owner not known yet" }
        else if known.named != known.id { key = truthOf[d.speakerId!] == owner ? "d known; matched to another cluster of the owner" : "e known; matched to someone else" }
        else if d.isOwner { key = "b known; owner's cluster; isOwner" }
        else if known.status != .confirmed { key = "c known; owner's cluster; not set: voice provisional" }
        else { key = "c known; owner's cluster; not set: match confidence \(d.confidence < 0.5 ? "<0.5" : "0.5-0.7")" }
        ownerSegments[key, default: 0] += 1
        if known.confidence >= config.ownerAssertConfidence, known.named == known.id, d.confidence >= 0.8 { ownerSegmentsSure += 1 }
      }
      let outcome = d.speakerId == nil ? "unknown" : truthOf[d.speakerId!] == truth ? "correct" : "wrong"
      if !d.isFinal {
        early.add(outcome)
        continue
      }
      let s = record.speechSeconds
      byLength[s < 1 ? "<1s" : s < 2 ? "1-2s" : ">2s"]!.add(outcome)
      if let id = d.speakerId, let lang = firstLanguage[id], d.reason == .match {
        byLanguage[lang == record.clip.language ? "first language" : "other language"]!.add(outcome)
      }
      if let id = d.speakerId, let other = truthOf[id] {
        let housemates = members.filter { $0 != truth }
        let hasSame = housemates.contains { gender[$0] == gender[truth] }
        let hasCross = housemates.contains { gender[$0] != gender[truth] }
        if hasSame { sameGenderDecided += 1 }
        if hasCross { crossGenderDecided += 1 }
        if other != truth {
          if gender[other] == gender[truth] { sameGenderWrong += 1 } else { crossGenderWrong += 1 }
        }
        if truth == owner { ownerDecided += 1; if d.isOwner { ownerFlagged += 1 } }
        else { roommateDecided += 1; if d.isOwner { roommateFlaggedOwner += 1 } }
      }
    }
    for m in members {
      peopleTotal += 1
      if let s = confirmedAt[m] { confirmSeconds.append(s) } else { neverConfirmed += 1 }
    }
    let confirmedClusters = book.speakers.filter { $0.status == .confirmed }.count
    extraConfirmed += max(0, confirmedClusters - Set(book.speakers.filter { $0.status == .confirmed }.compactMap { truthOf[$0.id] }).count)
    if verbose {
      let confirmed = book.speakers.filter { $0.status == .confirmed }
      for s in confirmed {
        let mix = (assigned[s.id] ?? [:]).sorted { $0.value > $1.value }.map { "\($0.key):\(fmt($0.value))s" }.joined(separator: " ")
        let twins = confirmed.filter { $0.id != s.id && truthOf[$0.id] == truthOf[s.id] }.map { "\($0.id) cos \(fmt(Double(Vector.dot($0.all.mean, s.all.mean)), 2))" }
        print("  \(s.id) #\(s.number ?? 0) clean \(fmt(s.cleanSeconds))s [\(mix)] \(twins.isEmpty ? "" : "split from \(twins)")")
      }
      print("household \(h): members \(members) owner \(owner) → \(confirmedClusters) confirmed, owner \(book.owner.map { "\($0.id) \(fmt($0.confidence, 2))" } ?? "none") (truth \(book.owner.flatMap { truthOf[$0.id] } ?? "–"))")
    }
  }
  print("\n== \(set): \(households) households of \(size), speech \(fmt(speechHours * 60)) min ==")
  for key in ["<1s", "1-2s", ">2s"] { print("length \(key): \(byLength[key]!.line)") }
  print("early decision on the first 1.5 s: \(early.line); final changed it: \(pct(revisedAfterEarly, earlyCount))")
  print("matched in the speaker's first language: \(byLanguage["first language"]!.line)")
  print("matched in their other language: \(byLanguage["other language"]!.line)")
  print("given to a same-gender housemate: \(sameGenderWrong) of \(sameGenderDecided) decided segments of people who have one (\(pct(sameGenderWrong, sameGenderDecided))); to an other-gender housemate: \(crossGenderWrong) of \(crossGenderDecided) (\(pct(crossGenderWrong, crossGenderDecided)))")
  let cs = confirmSeconds.sorted()
  if !cs.isEmpty {
    print("speech before a person is confirmed: p50 \(fmt(cs[cs.count / 2])) s, p90 \(fmt(cs[min(cs.count - 1, cs.count * 9 / 10)])) s; never confirmed \(neverConfirmed) of \(peopleTotal)")
  }
  print("extra confirmed speakers (one person split in two): \(extraConfirmed) over \(households) households; provisional voices created: \(provisionalCreated) (\(fmt(Double(provisionalCreated) / max(speechHours, 1e-9), 0)) per hour of speech)")
  let of = ownerFoundAfter.sorted()
  print("owner found (confidence ≥ \(config.ownerAssertConfidence)) in \(households - ownerNever) of \(households) households" + (of.isEmpty ? "" : ", after p50 \(fmt(of[of.count / 2])) s of the owner's speech"))
  print("owner asserted for the wrong person: \(falseOwnerAssert) of \(ownerAsserts) checks")
  print("isOwner on the owner's decided segments: \(pct(ownerFlagged, ownerDecided)); on a roommate's (must be ~0): \(roommateFlaggedOwner) of \(roommateDecided)")
  let ownerTotal = ownerSegments.values.reduce(0, +)
  print("the owner's final decided segments (\(ownerTotal)), by what was known when each was decided:")
  for (key, n) in ownerSegments.sorted(by: { $0.key < $1.key }) { print("  \(key.dropFirst(2)): \(n) (\(pct(n, ownerTotal)))") }
  print("  of all: owner known, owner's cluster, match ≥ 0.8 (the mute rule's bar): \(ownerSegmentsSure) (\(pct(ownerSegmentsSure, ownerTotal)))")
  print("roommates' final decided segments once the owner was known: \(roommateKnownDecided); named as the owner's cluster, by match confidence: \(roommateAsOwner.isEmpty ? "none" : roommateAsOwner.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))")
  print("two people at once, engine did not flag: \(overlapOutcomes.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))")
  print("two people at once, engine flagged: \(overlapFlagged.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", "))")
}

// MARK: Replay (the same household on the simulator; Modules/SpeakerId/tests/harness)

/// One household as a sequence of engine-like calls (an early 1.5 s call, then the final one), run
/// through the same analysis and book as the app with the shipped language means. Writes the calls
/// and the probe's decisions, which the simulator harness repeats and compares.
func replay(_ set: String, count: Int) throws {
  let clips = try loadClips(set)
  var bySpeaker: [String: [Clip]] = [:]
  for c in clips { bySpeaker[c.speaker, default: []].append(c) }
  var generator = SeededGenerator(seed: 2026)
  let people = bySpeaker.keys.filter { bySpeaker[$0]!.count >= 40 }.sorted().shuffled(using: &generator).prefix(3)
  var stream = people.flatMap { p in bySpeaker[p]!.shuffled(using: &generator).prefix(count / 3) }
  stream.shuffle(using: &generator)
  let means = try JSONDecoder().decode(LanguageMeans.self, from: Data(contentsOf: root.appendingPathComponent("../../Modules/SpeakerId/resources/LanguageMeans.json").standardizedFileURL))
  var book = SpeakerBook()
  book.languageMeans = means
  _ = book.beginSession(id: "replay", nowMs: 0)
  let analyzer = SegmentAnalyzer(embedder: try Embedder(compiledModelURL: modelURL))
  var calls: [[String: Any]] = []
  for (i, clip) in stream.enumerated() {
    let samples = readWav(clip.path)
    let durationMs = Double(samples.count) / 16
    var steps: [(Double, Bool)] = []
    if durationMs > 2500 { steps.append((1500, false)) }
    steps.append((durationMs, true))
    for (toMs, isFinal) in steps {
      let hints = SegmentContext(utteranceId: "u\(i)", language: SpokenLanguage(rawValue: clip.language), isFinal: isFinal, overlap: false, budsInEar: false)
      let o = try analyzer.observe(samples[0..<Int(toMs * 16)], startMs: 0, endMs: toMs, hints: hints)
      let (d, _) = book.observe(o, nowMs: Double(i) * 1000)
      calls.append(["path": clip.path, "toMs": toMs, "isFinal": isFinal, "utteranceId": "u\(i)", "language": clip.language,
                    "speaker": clip.speaker, "probeSpeakerId": d.speakerId ?? "", "probeStatus": d.status.rawValue,
                    "probeReason": d.reason.rawValue, "probeConfidence": d.confidence, "durationMs": durationMs])
    }
  }
  let out = resultsDir.appendingPathComponent("replay-\(set).json")
  try JSONSerialization.data(withJSONObject: ["calls": calls]).write(to: out)
  print("\(calls.count) calls from \(stream.count) utterances of speakers \(Array(people)) → \(out.path)")
}

// MARK: Self-test of the owner's corrections (merge, forget, rename, this is me) and the store

func selftest() throws {
  func check(_ ok: Bool, _ what: String) { print(ok ? "ok   \(what)" : "FAIL \(what)"); if !ok { exit(1) } }
  let data = try JSONDecoder().decode(ObservationSet.self, from: Data(contentsOf: resultsDir.appendingPathComponent("ascend-observations.json")))
  let long = data.records.filter { $0.speechSeconds >= 2.5 && $0.embedding != nil }
  let a = long.filter { $0.clip.speaker == "12" }, b = long.filter { $0.clip.speaker == "20" }
  var book = SpeakerBook()
  book.languageMeans = languageMeans(data.records)
  func feed(_ r: Record, buds: Bool = false) -> (Decision, [BookEvent]) {
    book.observe(Observation(embedding: r.embedding, windows: r.windows, speechSeconds: r.speechSeconds, snrDb: r.snrDb, startMs: 0, endMs: 1,
                             hints: SegmentContext(utteranceId: r.clip.id, language: SpokenLanguage(rawValue: r.clip.language), budsInEar: buds)), nowMs: 0)
  }
  _ = book.beginSession(id: "s", nowMs: 0)
  for r in a.prefix(12) { _ = feed(r, buds: true) }
  for r in b.prefix(12) { _ = feed(r) }
  let confirmed = book.speakers.filter { $0.status == .confirmed }
  check(confirmed.count == 2, "two voices confirmed (\(book.speakers.map { "\($0.id):\($0.status)" }))")
  let idA = book.speakers.max { $0.englishWithBudsSeconds < $1.englishWithBudsSeconds }!.id
  let idB = confirmed.first { $0.id != idA }!.id
  check(book.rename(idB, to: "  Lin ") == [.renamed(idB)] && book.speakers.first { $0.id == idB }!.name == "Lin", "rename trims")
  var events = book.setOwner(idB)
  check(book.owner?.id == idB && book.owner?.confidence == 1 && events.contains(.ownerChanged(idB, 1)), "this is me wins over inference")
  events = book.setOwner(nil)
  check(book.owner?.id != idB, "not me: that voice is not inferred as the owner again")
  let encoded = try JSONEncoder().encode(book.state)
  check(try JSONDecoder().decode(SpeakerBookState.self, from: encoded) == book.state, "store round-trip (\(encoded.count) bytes)")
  check(!String(decoding: encoded, as: UTF8.self).contains(a[0].clip.id), "store holds no utterance ids or audio")
  events = book.merge(from: idB, into: idA)
  check(events.first == .merged(from: idB, into: idA) && book.speakers.count == 1 && book.speakers[0].name == "Lin", "merge keeps one voice and the name")
  let (d, _) = feed(b[13])
  check(d.speakerId == idA, "a merged voice's speech now names the survivor")
  check(book.forget(idA).first == .forgotten(idA) && book.speakers.isEmpty, "forget")
  let (short, _) = feed(Record(clip: a[0].clip, seconds: 0.4, speechSeconds: 0.4, snrDb: 20, embedding: a[0].embedding, windows: [], early: nil, pitchHz: nil))
  check(short.speakerId == nil && short.reason == .tooShort && book.speakers.isEmpty, "a short segment neither decides nor creates")
  var overlapped = Observation(embedding: a[1].embedding, speechSeconds: 3, snrDb: 20, startMs: 0, endMs: 1, hints: SegmentContext())
  overlapped.hints.overlap = true
  let (o, _) = book.observe(overlapped, nowMs: 0)
  check(o.reason == .overlap && book.speakers.isEmpty, "flagged overlap neither decides nor creates")
  _ = book.forgetAll()
  check(book.state == SpeakerBookState(), "forget all")
}

// MARK: Bench

func bench() throws {
  let started = DispatchTime.now().uptimeNanoseconds
  let embedder = try Embedder(compiledModelURL: modelURL)
  let wall = Double(DispatchTime.now().uptimeNanoseconds - started) / 1e6
  print("model load \(fmt(embedder.loadMs)) ms (wall \(fmt(wall)) ms)")
  var generator = SeededGenerator(seed: 1)
  for seconds in [1.0, 1.5, 3.0, 10.0] {
    let samples = (0..<Int(seconds * 16000)).map { _ in Float.random(in: -0.1...0.1, using: &generator) }
    var times: [Double] = []
    for _ in 0..<20 {
      let t = DispatchTime.now().uptimeNanoseconds
      _ = try embedder.embed(samples[...])
      times.append(Double(DispatchTime.now().uptimeNanoseconds - t) / 1e6)
    }
    times.sort()
    print("embed \(seconds) s: p50 \(fmt(times[10])) ms, max \(fmt(times.last!)) ms")
  }
}

// MARK: Fbank check (against kaldi-native-fbank, written by fbank-ref.py)

func checkFbank() throws {
  let ref = try JSONSerialization.jsonObject(with: Data(contentsOf: resultsDir.appendingPathComponent("fbank-ref.json"))) as! [[String: Any]]
  let fbank = Fbank()
  var worst: Float = 0
  for item in ref {
    let samples = readWav(item["path"] as! String)
    let mine = fbank.compute(samples)
    let theirs = (item["fbank"] as! [[Double]]).flatMap { $0.map(Float.init) }
    precondition(mine.count == theirs.count, "frame count \(mine.count / 80) vs \(theirs.count / 80)")
    let diff = zip(mine, theirs).map { abs($0 - $1) }.max()!
    worst = max(worst, diff)
  }
  print("fbank vs kaldi-native-fbank on \(ref.count) clips: max abs difference \(worst)")
}

// MARK: Main

var args = Array(CommandLine.arguments.dropFirst())
var config = SpeakerConfig()
var verbose = false
var households = 30, size = 3
var compensate = true
args = args.filter { arg in
  if arg == "-v" { verbose = true; return false }
  guard arg.contains("=") else { return true }
  let parts = arg.split(separator: "=").map(String.init)
  switch parts[0] {
  case "households": households = Int(parts[1])!
  case "compensate": compensate = parts[1] == "1"
  case "size": size = Int(parts[1])!
  case "matchBase": config.matchBase = Float(parts[1])!
  case "matchShortExtra": config.matchShortExtra = Float(parts[1])!
  case "margin": config.margin = Float(parts[1])!
  case "newVoice": config.newVoiceThreshold = Float(parts[1])!
  case "merge": config.mergeThreshold = Float(parts[1])!
  case "confirm": config.confirmSeconds = Double(parts[1])!
  case "minDecide": config.minDecideSeconds = Double(parts[1])!
  case "learnConfidence": config.learnConfidence = Double(parts[1])!
  case "langCentroid": config.languageCentroidSeconds = Double(parts[1])!
  case "window": config.windowMatchThreshold = Float(parts[1])!
  case "snr": config.minSnrDb = Double(parts[1])!
  default: fatalError("unknown setting \(parts[0])")
  }
  return false
}
switch args.first {
case "observe": try observe(args[1])
case "simulate": try simulate(args[1], households: households, size: size, config: config, verbose: verbose)
case "bench": try bench()
case "selftest": try selftest()
case "replay": try replay(args[1], count: args.count > 2 ? Int(args[2])! : 120)
case "means":
  let data = try JSONDecoder().decode(ObservationSet.self, from: Data(contentsOf: resultsDir.appendingPathComponent("\(args[1])\(tag)-observations.json")))
  let out = root.appendingPathComponent("../../Modules/SpeakerId/resources/LanguageMeans.json").standardizedFileURL
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys]
  try encoder.encode(languageMeans(data.records)).write(to: out)
  print("wrote \(out.path) from \(Set(data.records.map(\.clip.speaker)).count) speakers")
case "check-fbank": try checkFbank()
default:
  print("usage: speaker-probe observe <set> | simulate <set> [households=30 size=3 key=value…] [-v] | bench | check-fbank")
}
