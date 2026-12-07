// First run ends by swapping the app's navigator, not by resetting the stack: NitroUI 0.4.0's native
// stack keeps showing the old root when `navigation.reset` replaces the only route (seen on the
// simulator 2026-12-07: the JS state was ["Live"] while FirstRun stayed on screen). The shell listens here
// and mounts a fresh navigator with Live as its root.

const listeners = new Set<() => void>()

/** First run is finished (key, microphone and ear steps, or "Try the demo"). */
export function firstRunFinished(): void {
  for (const listener of [...listeners]) listener()
}

export function onFirstRunFinished(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
