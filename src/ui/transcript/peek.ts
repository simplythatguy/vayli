// One peek at a time (13.7): holding a word opens its peek and closes any other; a scroll or a tap anywhere
// else closes it. Lines register the peek they open; screens call `closePeek()` on scroll and outside taps.

let open: { readonly owner: object; readonly close: () => void } | undefined

/** A line opened a peek: any other line's peek closes. */
export function claimPeek(owner: object, close: () => void): void {
  if (open !== undefined && open.owner !== owner) open.close()
  open = { owner, close }
}

/** The line closed its own peek. */
export function releasePeek(owner: object): void {
  if (open?.owner === owner) open = undefined
}

/** Closes whatever peek is open (a scroll, a tap elsewhere, the sheet opening). */
export function closePeek(): void {
  const current = open
  open = undefined
  current?.close()
}

export function isPeekOpen(): boolean {
  return open !== undefined
}
