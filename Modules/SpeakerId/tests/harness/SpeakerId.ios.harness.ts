// Runs inside the app on the iOS simulator: the real SpeakerId module (Core ML model, worker queue,
// store). Needs `sh tools/speaker-probe/run.sh replay ascend` and `bun tools/speaker-probe/harness-server.ts`.
// 1. Load: model load time, memory before and after, model size.
// 2. Parity: the probe's household replayed call by call; every decision must equal the Mac's.
// 3. Streaming: the same calls paced like live speech for 60 s; the worker's CPU share.
import { describe, expect, it } from 'nitro-ui-harness'
import { SpeakerId, type SpeakerChange, type SpeakerDecision } from 'app-speakerid'

const server = 'http://127.0.0.1:9878'

type Call = {
  path: string
  toMs: number
  isFinal: boolean
  utteranceId: string
  language: 'en' | 'zh'
  speaker: string
  probeSpeakerId: string
  probeStatus: string
  probeReason: string
  probeConfidence: number
  durationMs: number
}

const results: Record<string, unknown> = {}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('SpeakerId on the simulator', () => {
  it('loads the model and reports its cost', async () => {
    const speakers = new SpeakerId()
    expect(speakers.isAvailable).toBe(true)
    const stats = await speakers.prepare()
    expect(stats.isModelLoaded).toBe(true)
    results.load = stats
  })

  it('makes the same decisions as the probe on the Mac', async () => {
    const { calls } = (await (await fetch(`${server}/replay`)).json()) as { calls: Call[] }
    const speakers = new SpeakerId()
    await speakers.forgetAll()
    const changes: SpeakerChange[] = []
    const subscription = speakers.addOnChangeListener((change) => changes.push(change))
    speakers.beginSession()
    const mismatches: unknown[] = []
    const latencies: number[] = []
    let confidenceGap = 0
    for (const call of calls) {
      const started = performance.now()
      const decision: SpeakerDecision = await speakers.addSegmentFromFile(call.path, 0, call.toMs, {
        utteranceId: call.utteranceId, language: call.language, isFinal: call.isFinal, overlap: false, budsInEar: false,
      })
      latencies.push(performance.now() - started)
      confidenceGap = Math.max(confidenceGap, Math.abs(decision.confidence - call.probeConfidence))
      if ((decision.speakerId ?? '') !== call.probeSpeakerId || decision.status !== call.probeStatus || decision.reason !== call.probeReason) {
        mismatches.push({ call: call.utteranceId, isFinal: call.isFinal, device: [decision.speakerId, decision.status, decision.reason], probe: [call.probeSpeakerId, call.probeStatus, call.probeReason] })
      }
    }
    subscription.remove()
    latencies.sort((a, b) => a - b)
    results.parity = {
      calls: calls.length,
      mismatches,
      maxConfidenceGap: confidenceGap,
      callMsP50: latencies[Math.floor(latencies.length / 2)],
      callMsP95: latencies[Math.floor(latencies.length * 0.95)],
      speakers: speakers.getSpeakers(),
      changes: changes.map((c) => c.kind),
      stats: speakers.getStats(),
    }
    expect(mismatches.length).toBe(0)
  }, 300_000)

  it('streams like live speech for 60 s at a small CPU share', async () => {
    const { calls } = (await (await fetch(`${server}/replay`)).json()) as { calls: Call[] }
    const speakers = new SpeakerId()
    const before = speakers.getStats()
    const started = performance.now()
    let fed = 0
    // Engine timing: the early call 1.5 s into an utterance, the final one at its end, 300 ms between utterances.
    for (const call of calls) {
      if (performance.now() - started > 60_000) break
      await sleep(call.isFinal ? Math.max(0, call.durationMs - (call.durationMs > 2500 ? 1500 : 0)) + 300 : 1500)
      void speakers.addSegmentFromFile(call.path, 0, call.toMs, {
        utteranceId: `${call.utteranceId}-live`, language: call.language, isFinal: call.isFinal, overlap: false, budsInEar: true,
      })
      fed++
    }
    await sleep(1000)
    const after = speakers.getStats()
    const wallMs = performance.now() - started
    results.streaming = {
      wallMs,
      calls: fed,
      workerCpuMs: after.workerCpuMs - before.workerCpuMs,
      cpuShareOfOneCore: (after.workerCpuMs - before.workerCpuMs) / wallMs,
      embeddings: after.embeddings - before.embeddings,
      embedMsP50: after.embedMsP50,
      embedMsP95: after.embedMsP95,
      dropped: after.segmentsDropped - before.segmentsDropped,
      footprintMb: after.footprintMb,
    }
    await fetch(`${server}/result`, { method: 'POST', body: JSON.stringify(results) })
    expect(after.segmentsDropped - before.segmentsDropped).toBe(0)
  }, 120_000)
})
