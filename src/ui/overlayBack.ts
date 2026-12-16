// Android's Back closes the newest open sheet or menu before it reaches the screen under it. Overlays register here
// while they are open; the app shell gives the focused screen a Back handler only while one is (src/App.tsx), so
// otherwise Back pops the screen, or leaves the app at the root, as usual. iOS has no Back; nothing reads this there.

import { useEffect, useRef } from 'react'

type Close = () => void

const open: Close[] = []
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

export const overlayBack = {
  /** True while a sheet or menu is open. */
  isOpen(): boolean {
    return open.length > 0
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  /** Back: closes the newest overlay. */
  closeNewest(): void {
    open.at(-1)?.()
  },
  /** Registers an open overlay's close; returns the call that removes it. */
  add(close: Close): () => void {
    open.push(close)
    changed()
    return () => {
      const index = open.lastIndexOf(close)
      if (index < 0) return
      open.splice(index, 1)
      changed()
    }
  },
}

/** While `isOpen`, Back calls `close` (the latest one passed). */
export function useOverlayBack(isOpen: boolean, close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!isOpen) return
    return overlayBack.add(() => latest.current())
  }, [isOpen])
}
