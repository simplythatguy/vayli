// Needs the simulator driven from outside while it runs (agent-device; docs/platform.md):
//   bun run nitro-ui test --platform ios --device <udid> Interactive
// It writes harness-phase-N markers into the app's TingAudioCache folder; at each one, the driver
//   1: goes to the home screen, then opens the app again
//   2: changes Settings › Text size
//   3: (clipboard already holds text) accepts the system paste prompt
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { AppEvents, AppFiles, Pasteboard, type LifecycleEvent } from 'app-platform'

const marker = (name: string) => AppFiles.writeCachedClip(name, new Uint8Array(1).buffer)
const results: Record<string, unknown> = {}

describe('Interactive', () => {
  const events = new AppEvents()

  it('reports leaving and returning, in order, with the app inactive in the background', async () => {
    const seen: LifecycleEvent[] = []
    let activeInBackground: boolean | undefined
    const subscription = events.addOnLifecycleListener((event) => {
      seen.push(event)
      if (event === 'didEnterBackground') activeInBackground = events.isActive
    })
    await marker('harness-phase-1')
    await waitFor(() => expect(seen).toContain('didBecomeActive'), { timeout: 90_000, interval: 200 })
    subscription.remove()
    results.lifecycle = seen
    expect(seen.slice(0, 2)).toEqual(['willResignActive', 'didEnterBackground'])
    expect(seen.slice(-2)).toEqual(['willEnterForeground', 'didBecomeActive'])
    expect(activeInBackground).toBe(false)
  }, 100_000)

  it('reports a new system text size', async () => {
    const before = events.getTextScale()
    const changes: number[] = []
    events.addOnTextScaleListener((scale) => changes.push(scale))
    await marker('harness-phase-2')
    await waitFor(() => expect(changes.length).toBeGreaterThan(0), { timeout: 90_000, interval: 200 })
    results.textScale = { before, changes, after: events.getTextScale() }
    expect(changes.at(-1)).toBe(events.getTextScale())
    expect(changes.at(-1)).not.toBe(before)
  }, 100_000)

  it('reads the clipboard text once', async () => {
    await marker('harness-phase-3')
    const text = await Pasteboard.readText()
    results.clipboard = text
    expect(text).toBe('AIzaHarnessClipboardKey123')
    await AppFiles.writeCachedClip('harness-interactive.json', new Uint8Array([...JSON.stringify(results)].map((c) => c.charCodeAt(0))).buffer)
  }, 100_000)
})
