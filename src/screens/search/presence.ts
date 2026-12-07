// How Search's result list changes while the owner types (docs/MOTION.md; owner, 2026-12-07: text must
// never overlap, nothing slides). Pure; `bun test` runs it.
//
// - A row that stops matching goes at once: an exit that lingered would sit among the new results.
// - A row that keeps matching keeps its view and never replays.
// - New rows resolve in place (blur only) when every kept row stays where it was: the list grew or was
//   empty. When kept rows would have to move, the list changes without animating, because rows that
//   reflow while others resolve would pass over each other.

export interface ListChange {
  /** Keys of rows that are new in this update. */
  readonly arriving: ReadonlySet<string>
  /** Whether the new rows resolve in (true) or simply appear (false). */
  readonly animate: boolean
}

/** Rows arriving together are staggered; past this many they come in together. */
export const MAX_ORDER = 8

export function listChange(previous: readonly string[], next: readonly string[]): ListChange {
  const before = new Set(previous)
  const arriving = new Set(next.filter((key) => !before.has(key)))
  // Kept rows must keep their index: they are a prefix of the old list in the same order, and stay first.
  const kept = next.filter((key) => before.has(key))
  const keptInPlace = kept.every((key, i) => previous[i] === key && next[i] === key)
  return { arriving, animate: keptInPlace }
}
