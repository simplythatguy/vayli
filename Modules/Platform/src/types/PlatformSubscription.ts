/** Returned by every `addOn…Listener`; `remove()` stops further calls. */
export interface PlatformSubscription {
  remove: () => void
}
