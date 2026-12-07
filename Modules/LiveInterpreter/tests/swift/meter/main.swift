// Prints the meter feed for a clip. See run.sh.
import Foundation

var args = Array(CommandLine.arguments.dropFirst())
func option(_ name: String) -> Double? {
  guard let index = args.firstIndex(of: name), index + 1 < args.count else { return nil }
  return Double(args[index + 1])
}
guard let path = args.first else { print("usage: run.sh <clip.wav> [--gain-db G] [--noise-db N] [--rows] [--json out.json]"); exit(2) }
let audio = try WavDecoder.decode(Data(contentsOf: URL(fileURLWithPath: path)))
precondition(audio.sampleRate == 16000, "16 kHz clips only")
let samples = MeterRoom.mix(audio.samples, gainDb: option("--gain-db") ?? 0, noiseDb: option("--noise-db"))
let muted = option("--muted-from-ms").flatMap { from in option("--muted-to-ms").map { from..<$0 } }
let (events, floors) = MeterRoom.feedWithFloors(samples, muted: muted)
func f(_ value: Double) -> String { String(format: "%.2f", value) }
if let index = args.firstIndex(of: "--json"), index + 1 < args.count {
  // The simulator harness's result shape, for tools/live-probe/meter-follow.ts.
  let rows = events.map { event -> [String: Any] in
    ["t": event.atMs, "ts": event.atMs, "b": event.reading.bands, "l": event.reading.level, "v": event.isVoice, "p": event.isMuted]
  }
  let body: [String: Any] = ["kind": "meter-follow-core", "events": rows, "arrivalGapMs": ["p50": MeterPacer.intervalMs, "p95": MeterPacer.intervalMs]]
  try JSONSerialization.data(withJSONObject: body).write(to: URL(fileURLWithPath: args[index + 1]))
}
if args.contains("--rows") {
  for event in events {
    let bars = event.reading.bands.map { String(repeating: "#", count: Int(($0 * 8).rounded())).padding(toLength: 8, withPad: " ", startingAt: 0) }.joined(separator: "|")
    print(String(format: "%7.0f", event.atMs), bars, f(event.reading.level), event.isVoice ? "voice" : "     ", event.isMuted ? "muted" : "")
  }
}
func percentile(_ values: [Double], _ p: Double) -> Double {
  guard !values.isEmpty else { return 0 }
  let sorted = values.sorted()
  return sorted[min(sorted.count - 1, Int(Double(sorted.count - 1) * p))]
}
let voiced = events.filter(\.isVoice)
let quiet = events.filter { !$0.isVoice }
let peaks = voiced.map { $0.reading.bands.max() ?? 0 }
let duration = (events.last?.atMs ?? 0) / 1000
print("events \(events.count) over \(String(format: "%.1f", duration)) s (\(String(format: "%.1f", Double(events.count) / max(duration, 0.001))) /s); voice \(voiced.count), no voice \(quiet.count)")
print("voice: tallest bar p50 \(f(percentile(peaks, 0.5))) p90 \(f(percentile(peaks, 0.9))) max \(f(peaks.max() ?? 0)); share of events at 1.0: \(f(Double(peaks.filter { $0 >= 0.999 }.count) / Double(max(1, peaks.count))))")
let perBar = (0..<5).map { bar in f(percentile(voiced.map { $0.reading.bands[bar] }, 0.5)) + "/" + f(percentile(voiced.map { $0.reading.bands[bar] }, 0.9)) }
print("voice: per bar p50/p90 \(perBar.joined(separator: "  "))")
print("voice: level p50 \(f(percentile(voiced.map(\.reading.level), 0.5))) p90 \(f(percentile(voiced.map(\.reading.level), 0.9)))")
print("no voice: tallest bar max \(f(quiet.map { $0.reading.bands.max() ?? 0 }.max() ?? 0)), level p50 \(f(percentile(quiet.map(\.reading.level), 0.5))) p90 \(f(percentile(quiet.map(\.reading.level), 0.9)))")
print("floors dBFS (bands low to high, broadband): \(floors.map { String(format: "%.0f", $0) }.joined(separator: " "))")
