// The "Paste key" reader (`setClipboardReader`, src/screens/settings/clipboard.ts). A second call while
// a read is in flight (a double tap) shares the first read, so one tap reads the clipboard once.

import { Pasteboard } from 'app-platform'

export type NativePasteboard = Pick<typeof Pasteboard, 'readText'>

export function createClipboardReader(native: NativePasteboard = Pasteboard): () => Promise<string | null> {
  let inFlight: Promise<string | null> | undefined
  return () => {
    if (inFlight !== undefined) return inFlight
    const read = native.readText().then(
      (text) => text ?? null,
      () => null,
    )
    inFlight = read
    void read.then(() => {
      inFlight = undefined
    })
    return read
  }
}
