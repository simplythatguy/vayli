// One peek at a time (13.7): holding a word opens its peek and closes any other; a scroll or a tap anywhere
// else closes it. Lines register the peek they open; screens call `closePeek()` on scroll and outside taps.

let open: { readonly owner: object; readonly close: () => void } | undefined
const listeners = new Set<(open: boolean) => void>()
let announced = false
let claiming = false

function announce(): void {
  if (claiming) return
  const now = open !== undefined
  if (now === announced) return
  announced = now
  for (const listener of [...listeners]) listener(now)
}

/** Called when a peek opens (none was open) or the last one closes. Returns the unsubscribe. */
export function onPeekChange(listener: (open: boolean) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** A line opened a peek: any other line's peek closes. */
export function claimPeek(owner: object, close: () => void): void {
  claiming = true
  if (open !== undefined && open.owner !== owner) open.close()
  claiming = false
  open = { owner, close }
  announce()
}

/** The line closed its own peek. */
export function releasePeek(owner: object): void {
  if (open?.owner === owner) open = undefined
  announce()
}

/** Closes whatever peek is open (a scroll, a tap elsewhere, the sheet opening). */
export function closePeek(): void {
  const current = open
  open = undefined
  current?.close()
  announce()
}

export function isPeekOpen(): boolean {
  return open !== undefined
}
