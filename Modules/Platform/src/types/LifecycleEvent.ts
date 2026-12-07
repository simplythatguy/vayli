/**
 * App lifecycle moments, in the order they happen.
 *
 * - `willResignActive`: a call, Control Centre or the app switcher took focus. Flush here.
 * - `didEnterBackground`: the app is no longer visible and may be suspended in seconds. Flush here.
 * - `willTerminate`: the system is ending the app (rare; not sent when it is suspended first).
 * - `willEnterForeground`, `didBecomeActive`: on the way back.
 */
export type LifecycleEvent = 'willResignActive' | 'didEnterBackground' | 'willTerminate' | 'willEnterForeground' | 'didBecomeActive'
