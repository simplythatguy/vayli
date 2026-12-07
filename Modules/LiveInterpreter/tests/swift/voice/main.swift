// Sustained hold (docs/live-engine.md §4.2, "Held audio"): the real TranslationVoice on macOS, in an
// AVAudioEngine rendering offline. A voice is held for 10 minutes of real translated speech (a
// roommate's paragraphs in speakerTurns, or a busy switching route), then released and played out.
// Prints memory (process footprint) while holding and while draining, and checks that every held
// chunk is played.
// Run: sh Modules/LiveInterpreter/tests/swift/voice/run.sh <raw-translation-24k.wav> [minutes]
import AVFoundation
import Darwin

func footprintMB() -> Double {
  var info = task_vm_info_data_t()
  var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
  let result = withUnsafeMutablePointer(to: &info) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
  }
  return result == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
}

let arguments = CommandLine.arguments
guard arguments.count >= 2, let data = FileManager.default.contents(atPath: arguments[1]),
      let audio = try? WavDecoder.decode(data), audio.sampleRate == LiveProtocol.outputSampleRate else {
  print("usage: run.sh <24 kHz wav> [minutes]"); exit(2)
}
let minutes = arguments.count > 2 ? Double(arguments[2]) ?? 10 : 10
let chunkSamples = 6000 // 250 ms, the size Gemini sends
var source: [[Int16]] = []
var offset = 0
while offset + chunkSamples <= audio.samples.count {
  let chunk = Array(audio.samples[offset..<(offset + chunkSamples)])
  if AudioLevel.voicedSpan(chunk, sampleRate: LiveProtocol.outputSampleRate) != nil { source.append(chunk) }
  offset += chunkSamples
}
let total = Int(minutes * 60 * 4)
print("source: \(source.count) voiced 250 ms chunks from \(arguments[1].split(separator: "/").suffix(2).joined(separator: "/")); holding \(total) chunks (\(minutes) min)")

let queue = DispatchQueue(label: "engine")
let engine = AVAudioEngine()
let outputFormat = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2)!
try! engine.enableManualRenderingMode(.offline, format: outputFormat, maximumFrameCount: 4800)
TranslationVoice.completionType = .dataRendered
let voice = TranslationVoice(queue: queue, name: "en")
voice.attach(to: engine)
voice.connect(in: engine)
try! engine.start()
voice.play()
let start = footprintMB()

var peakHold = start
queue.sync { voice.hold() }
for index in 0..<total {
  queue.sync {
    let pcm = source[index % source.count]
    _ = voice.enqueue(pcm, voiced: 0..<pcm.count, outputLatencyMs: 0)
  }
  if index % 240 == 0 { peakHold = max(peakHold, footprintMB()) }
}
peakHold = max(peakHold, footprintMB())
let held = queue.sync { (voice.heldContentMs, voice.pendingMemoryBytes, voice.pendingSpilledBytes) }
print(String(format: "holding %.1f min: footprint %.1f MB → %.1f MB (+%.1f MB); waiting audio in memory %.2f MB, spilled to file %.1f MB",
             held.0 / 60_000, start, peakHold, peakHold - start, Double(held.1) / 1_048_576, Double(held.2) / 1_048_576))

// Release and render until everything has played.
queue.sync { _ = voice.release() }
let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: 4800)!
var renderedFrames = 0
var voicedFrames = 0
var peakDrain = footprintMB()
var silentRun = 0
var blocks = 0
while silentRun < 100 {
  let status = try! engine.renderOffline(4800, to: buffer)
  guard status == .success else { print("render status \(status.rawValue)"); break }
  renderedFrames += Int(buffer.frameLength)
  let left = buffer.floatChannelData![0]
  var voiced = false
  for frame in 0..<Int(buffer.frameLength) where abs(left[frame]) > 0.003 { voiced = true; break }
  if voiced { voicedFrames += Int(buffer.frameLength); silentRun = 0 } else { silentRun += 1 }
  // Completion callbacks hop to the engine queue, which refills the player from the backlog.
  queue.sync {}
  blocks += 1
  if blocks % 600 == 0 { peakDrain = max(peakDrain, footprintMB()) }
}
let after = queue.sync { (voice.heldContentMs, voice.pendingMemoryBytes, voice.pendingSpilledBytes, voice.stats) }
let heldSeconds = Double(total) * 0.25
let heldContentSeconds = held.0 / 1000
// Everything rendered before the final 10 s of silence is the held audio playing out.
let playedSeconds = Double(renderedFrames - silentRun * 4800) / 48_000
print(String(format: "released: played out %.1f s (the %.1f s of speech held, %.1f s at the rate it was scheduled); peak footprint while draining %.1f MB; left waiting %.0f ms, %d B",
             playedSeconds, heldSeconds, heldContentSeconds, peakDrain, after.0, after.1 + after.2))
let complete = abs(playedSeconds - heldContentSeconds) <= max(1, heldContentSeconds * 0.01) && after.1 + after.2 == 0
// Bounded: holding must not grow memory with the length of the hold (20 s in memory is under 1 MB).
let bounded = peakHold - start < 8 && peakDrain - start < 8
print(complete ? "every held chunk played" : "FAIL: held audio missing (played \(playedSeconds) s of \(heldContentSeconds) s)")
print(bounded ? "memory bounded" : "FAIL: memory grew with the hold")
let ok = complete && bounded
print(ok ? "PASSED" : "FAILED")
exit(ok ? 0 : 1)
