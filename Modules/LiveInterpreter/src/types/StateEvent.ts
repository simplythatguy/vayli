import type { LiveIssue } from './LiveIssue'
import type { LiveState } from './LiveState'

/** A change of {@linkcode LiveState}, with the {@linkcode LiveIssue} behind it. */
export interface StateEvent {
  state: LiveState
  issue: LiveIssue
  /** Short English detail for logs; the UI words its own copy from `issue`. Never contains the key. */
  detail: string
  /** Monotonic milliseconds (same clock as every other event). */
  timestampMs: number
}
