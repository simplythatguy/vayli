/** Returned by every `addOn…Listener` method of `LiveInterpreter`. */
export interface ListenerSubscription {
  /** Stops future events for this listener. */
  remove: () => void
}
