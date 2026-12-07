// The listen control's meter feed (docs/live-engine.md §4g) from the real engine on the simulator.
// Replays a clip offline (Debug builds: the key "offline-replay" runs no translation sessions):
//   CLIP=conversation bun tools/live-probe/harness-server.ts
//   bun run nitro-ui test --platform ios --device <udid> Meter
// 1. Logs every MeterEvent while the clip plays and posts it to the harness server, so it can be lined
//    up with the clip (`bun tools/live-probe/meter-follow.ts <result.json> <clip.wav>`).
// 2. Mounts the real ListenControl fed by `addOnMeterListener` while the demo engine streams captions
//    into text views, and measures the main thread: time per meter update and the frame meter, against
//    the same run without the meter.
import { useEffect, useState } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Text, View } from 'nitro-ui-renderer'
import { LiveInterpreter, type LiveConfig, type MeterEvent, type StateEvent } from 'app-liveinterpreter'
import { MotionKit } from 'app-motionkit'
import { DemoLiveEngine } from '../../../../src/live/demoEngine'
import { DEFAULT_LIVE_CONFIG } from '../../../../src/live/types'
import { ListenControl } from '../../../../src/ui/ListenControl'
import type { MeterFrame } from '../../../../src/ui/math'

const server = 'http://127.0.0.1:9877'
const motionKit = new MotionKit()
const CONFIG: LiveConfig = { ...DEFAULT_LIVE_CONFIG, apiKey: 'offline-replay', outputMode: 'splitEars', enableClipSaving: false }

type Logged = { arrivedMs: number; event: MeterEvent }

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]!
}

/** A stand-in for the Live feed: the demo conversation's captions as growing text lines. */
function Captions({ engine }: { readonly engine: DemoLiveEngine }) {
  const [lines, setLines] = useState<Record<string, string>>({})
  useEffect(
    () =>
      engine.subscribe((event) => {
        if (event.type !== 'transcript') return
        setLines((current) => ({ ...current, [`${event.event.utteranceId}-${event.event.role}`]: event.event.text }))
      }),
    [engine],
  )
  return (
    <View layout={{ flex: 1, padding: 16, gap: 8 }}>
      {Object.entries(lines).slice(-6).map(([key, text]) => (
        <Text key={key} fontSize={28} lineHeight={36}>{text}</Text>
      ))}
    </View>
  )
}

describe('meter feed', () => {
  it('follows the replayed clip at about 30 a second', async () => {
    const { clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { clip: string; clipSeconds: number }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const logged: Logged[] = []
    engine.addOnStateListener((event) => states.push(event))
    const subscription = engine.addOnMeterListener((event) => logged.push({ arrivedMs: performance.now(), event }))
    await engine.startFromFile(clip, CONFIG)
    expect(states.at(-1)?.state).toBe('listening')
    const startedAt = performance.now()
    await waitFor(() => expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 1500), { timeout: 120_000, interval: 500 })
    subscription.remove()
    await engine.stop()
    const gaps = logged.slice(1).map((item, index) => item.arrivedMs - logged[index]!.arrivedMs)
    const moving = logged.filter((item) => item.event.isVoice)
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({
        kind: 'meter-follow', clip, clipSeconds, states,
        events: logged.map(({ arrivedMs, event }) => ({ t: Math.round(arrivedMs - startedAt), ts: event.timestampMs, b: event.bands.map((v) => Math.round(v * 1000) / 1000), l: Math.round(event.level * 1000) / 1000, v: event.isVoice, p: event.isPhoneSpeaking })),
        arrivalGapMs: { p50: percentile(gaps, 0.5), p95: percentile(gaps, 0.95), max: Math.max(...gaps) },
      }),
    })
    expect(moving.length).toBeGreaterThan(clipSeconds * 10)
    // Delivered at the native cadence while something moves (still readings are sent once).
    const movingGaps = gaps.filter((_, index) => logged[index]!.event.isVoice && logged[index + 1]!.event.isVoice)
    expect(percentile(movingGaps, 0.5)).toBeGreaterThan(25)
    expect(percentile(movingGaps, 0.5)).toBeLessThan(45)
  }, 180_000)

  it('costs the main thread little next to streaming captions', async () => {
    const { clip } = (await (await fetch(`${server}/config`)).json()) as { clip: string }
    const run = async (withMeter: boolean) => {
      const native = new LiveInterpreter()
      const demo = new DemoLiveEngine()
      const costs: number[] = []
      let updates = 0
      const subscribeMeter = (set: (frame: MeterFrame) => void) => {
        const subscription = native.addOnMeterListener((event) => {
          const start = performance.now()
          set({ bands: event.bands, voice: event.isVoice && !event.isPhoneSpeaking })
          costs.push(performance.now() - start)
          updates += 1
        })
        return () => subscription.remove()
      }
      const tree = await render(
        <View layout={{ flex: 1, justifyContent: 'flex-end', padding: 16, gap: 16 }} style={{ background: 0xff000000 }}>
          <Captions engine={demo} />
          <View layout={{ height: 64, flexDirection: 'row' }}>
            <ListenControl state="listening" {...(withMeter ? { subscribeMeter } : {})} />
          </View>
        </View>,
      )
      await demo.start({ ...CONFIG, apiKey: '' })
      if (withMeter) await native.startFromFile(clip, CONFIG)
      await new Promise((resolve) => setTimeout(resolve, 1500))
      motionKit.startFrameMeter()
      await new Promise((resolve) => setTimeout(resolve, 20_000))
      const frames = motionKit.stopFrameMeter()
      await demo.stop()
      if (withMeter) await native.stop()
      await tree.unmount()
      return { withMeter, frames, updates, costMs: { p50: percentile(costs, 0.5), p95: percentile(costs, 0.95), max: costs.length ? Math.max(...costs) : 0 } }
    }
    const baseline = await run(false)
    const metered = await run(true)
    await fetch(`${server}/result`, { method: 'POST', body: JSON.stringify({ kind: 'meter-cost', baseline, metered }) })
    expect(metered.updates).toBeGreaterThan(20 * 10)
    expect(metered.costMs.p95).toBeLessThan(4)
  }, 120_000)
})
