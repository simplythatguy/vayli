import type { LiveEvent } from './types'

/** A plain fan-out list of event listeners. */
export class LiveListeners {
  private readonly listeners = new Set<(event: LiveEvent) => void>()

  add(listener: (event: LiveEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  emit(event: LiveEvent): void {
    for (const listener of [...this.listeners]) listener(event)
  }
}
