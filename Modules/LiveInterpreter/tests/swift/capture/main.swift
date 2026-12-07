// Stress test for microphone capture (docs/live-engine.md §7, "Capture"): many start/stop and
// route-change cycles with a slow engine queue and a loaded CPU. Checks that
//   1. the audio thread's write never waits (longest write, writes over 1 ms),
//   2. no audio from a stopped capture reaches the engine after a newer capture began,
//   3. capture never stalls: every capture that ran delivered audio.
// Run: sh Modules/LiveInterpreter/tests/swift/capture/run.sh [seconds]
import Foundation

let seconds = Double(CommandLine.arguments.dropFirst().first ?? "4") ?? 4
let queue = DispatchQueue(label: "engine", qos: .userInitiated)
let generations = CaptureGenerations()

// Engine-queue state of the test.
var currentGen = 0
var staleDelivered = 0
var deliveredByGen: [Int: Int] = [:]
var deliveries = 0
var lifetimeByGen: [Int: (start: Double, end: Double)] = [:]

// The "audio thread" reads the current capture under a test-only lock; only the write is timed.
let handleLock = NSLock()
var handle: CaptureUnderTest?
var running = true

func nowNs() -> UInt64 { DispatchTime.now().uptimeNanoseconds }

func attach(rate: Double) {
  currentGen += 1
  let gen = currentGen
  let capture = CaptureUnderTest(rate: rate, queue: queue, generations: generations) { samples in
    deliveries += 1
    if gen != currentGen { staleDelivered += 1 }
    deliveredByGen[gen, default: 0] += samples.count
    // A slow reader: the engine queue stalls now and then (a long caption burst, a GC'd main thread).
    if deliveries % 7 == 0 { usleep(4_000) }
  }
  lifetimeByGen[gen] = (Double(nowNs()) / 1e6, .infinity)
  capture.start()
  handleLock.lock(); handle = capture; handleLock.unlock()
}

func detach() {
  handleLock.lock(); let old = handle; handle = nil; handleLock.unlock()
  old?.stop()
  if let life = lifetimeByGen[currentGen] { lifetimeByGen[currentGen] = (life.start, Double(nowNs()) / 1e6) }
}

// CPU load so threads are preempted at awkward moments.
for _ in 0..<ProcessInfo.processInfo.activeProcessorCount {
  Thread { while running { var x = 0.0; for i in 0..<10_000 { x += sin(Double(i)) }; if x == 42 { print("") } } }.start()
}

var writes = 0
var writesOver1ms = 0
var writesOver100us = 0
var longestWriteNs: UInt64 = 0
let producerDone = DispatchSemaphore(value: 0)
let producer = Thread {
  let frames = 512
  let block = UnsafeMutablePointer<Float>.allocate(capacity: frames)
  for i in 0..<frames { block[i] = Float(sin(Double(i) * 0.05) * 0.3) }
  let start = nowNs()
  var tick = 0
  while Double(nowNs() - start) / 1e9 < seconds {
    handleLock.lock(); let capture = handle; handleLock.unlock()
    if let capture {
      let t0 = nowNs()
      capture.write(block, count: frames, endMs: Double(t0) / 1e6)
      let took = nowNs() - t0
      capture.notify()
      writes += 1
      longestWriteNs = max(longestWriteNs, took)
      if took > 1_000_000 { writesOver1ms += 1 }
      if took > 100_000 { writesOver100us += 1 }
    }
    tick += 1
    // Hardware buffers of 512 frames at 48 kHz arrive every 10.7 ms; run 4x faster to stress.
    usleep(2_600)
  }
  producerDone.signal()
}
producer.qualityOfService = .userInteractive
producer.start()

// Route changes and start/stop cycles on the engine queue, every 15–40 ms.
var cycles = 0
let rates: [Double] = [48_000, 44_100, 48_000, 24_000]
queue.sync { attach(rate: 48_000) }
let cycleStart = nowNs()
while Double(nowNs() - cycleStart) / 1e9 < seconds {
  usleep(UInt32(15_000 + (cycles * 7919) % 25_000))
  queue.sync {
    detach()
    attach(rate: rates[cycles % rates.count])
  }
  cycles += 1
}
producerDone.wait()
queue.sync { detach() }
usleep(300_000)
queue.sync {}

// Phase 2: a reader that falls behind. The worker is descheduled for 150–400 ms at a time, so each
// read drains a full ring (2 s at 48 kHz, 96,000 samples) while the audio thread keeps writing.
let ring = RingUnderTest(capacity: 96_000)
var ringWrites = 0
var ringLongestNs: UInt64 = 0
var ringOver100us = 0
var ringRead = 0
var readerRunning = true
let reader = Thread {
  var pause: UInt32 = 150_000
  while readerRunning {
    usleep(pause)
    pause = pause >= 400_000 ? 150_000 : pause + 50_000
    ringRead += ring.readAll()
  }
}
reader.start()
let phase2 = nowNs()
let block2 = UnsafeMutablePointer<Float>.allocate(capacity: 512)
block2.initialize(repeating: 0.1, count: 512)
while Double(nowNs() - phase2) / 1e9 < seconds / 2 {
  let t0 = nowNs()
  ring.write(block2, count: 512, endMs: Double(t0) / 1e6)
  let took = nowNs() - t0
  ringWrites += 1
  ringLongestNs = max(ringLongestNs, took)
  if took > 100_000 { ringOver100us += 1 }
  usleep(1_000)
}
readerRunning = false
running = false

let ran = lifetimeByGen.filter { $0.value.end - $0.value.start >= 15 }.keys
let silent = ran.filter { (deliveredByGen[$0] ?? 0) == 0 }
print("cycles \(cycles), writes \(writes), deliveries \(deliveries)")
print("audio thread: longest write \(String(format: "%.1f", Double(longestWriteNs) / 1000)) µs, over 100 µs \(writesOver100us), over 1 ms \(writesOver1ms)")
print("stale deliveries reaching the engine: \(staleDelivered)")
print("captures that ran ≥ 15 ms: \(ran.count), of which delivered nothing: \(silent.count)")
print("slow reader: \(ringWrites) writes, longest \(String(format: "%.1f", Double(ringLongestNs) / 1000)) µs, over 100 µs \(ringOver100us); \(ringRead) samples read")
var failed = false
if ringOver100us > 0 { print("FAIL: the audio thread waited for a slow reader"); failed = true }
if staleDelivered > 0 { print("FAIL: audio from a stopped capture reached the engine"); failed = true }
if writesOver1ms > 0 { print("FAIL: the audio thread waited over 1 ms"); failed = true }
if !silent.isEmpty { print("FAIL: a capture stalled"); failed = true }
print(failed ? "FAILED" : "PASSED")
exit(failed ? 1 : 0)
