// Development only (`DEV_TOUR` in devLaunch.ts): walks every screen change once, at a steady pace, so a screen
// recording shows each push and each back (docs/app-shell.md, "Moving between screens"). History and Settings
// open on their fixtures, so the tour never shows the owner's data.
import { createFixtureDeps } from '../screens/history/fixtures'

declare function setTimeout(callback: () => void, ms: number): unknown
declare function clearTimeout(handle: unknown): void

export interface TourNavigation {
  navigate(name: string, params?: object): void
  goBack(): void
  canGoBack(): boolean
}

export type TourStep = { readonly go: string; readonly params?: object } | 'back'

export function tourSteps(): TourStep[] {
  const history = createFixtureDeps('populated').history
  const day = history.days()[0]
  const conversation = day === undefined ? undefined : history.conversationsOn(day)[0]
  return [
    { go: 'Learn' },
    'back',
    { go: 'Search' },
    'back',
    { go: 'Phrases' },
    'back',
    { go: 'History', params: { devState: 'populated' } },
    ...(conversation === undefined ? [] : [{ go: 'Conversation', params: { conversationId: conversation.id, devState: 'populated' } }, 'back' as const]),
    'back',
    { go: 'Settings', params: { devState: 'populated' } },
    { go: 'SettingsOutput', params: { devState: 'populated' } },
    'back',
    'back',
  ]
}

/** Runs the tour; returns a stop function. */
export function runTour(navigation: TourNavigation, steps: readonly TourStep[], { startMs = 6000, everyMs = 3000 } = {}): () => void {
  // Once per process: a development reload or a remount must not start a second walk over the first.
  const flags = globalThis as { __tingTourStarted?: boolean }
  if (flags.__tingTourStarted === true) return () => {}
  flags.__tingTourStarted = true
  let index = 0
  let timer: unknown
  const next = () => {
    const step = steps[index++]
    if (step === undefined) return
    if (step === 'back') {
      if (navigation.canGoBack()) navigation.goBack()
    } else {
      navigation.navigate(step.go, step.params)
    }
    timer = setTimeout(next, everyMs)
  }
  timer = setTimeout(next, startMs)
  return () => {
    clearTimeout(timer)
    flags.__tingTourStarted = false
  }
}
