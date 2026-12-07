// Needs a person or agent-device to leave and reopen the app while it runs (docs/platform.md):
//   bun run nitro-ui test --platform ios --device <udid> Lifecycle
// The test waits up to 90 s for the app to go to the background and come back.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { AppEvents, AppFiles, type LifecycleEvent } from 'app-platform'

describe('AppEvents lifecycle', () => {
  it('reports leaving and returning, in order', async () => {
    const events = new AppEvents()
    const seen: LifecycleEvent[] = []
    let activeInListener: boolean | undefined
    events.addOnLifecycleListener((event) => {
      seen.push(event)
      if (event === 'didEnterBackground') activeInListener = events.isActive
    })
    await AppFiles.writeCachedClip('harness-lifecycle-ready', new Uint8Array(1).buffer)
    await waitFor(() => expect(seen).toContain('didBecomeActive'), { timeout: 90_000, interval: 200 })
    expect(seen.slice(0, 2)).toEqual(['willResignActive', 'didEnterBackground'])
    expect(seen.slice(-2)).toEqual(['willEnterForeground', 'didBecomeActive'])
    expect(activeInListener).toBe(false)
  }, 100_000)
})
