// Ting's shell: one native stack, no native header (each screen draws the kit's header row), Live as the root.
// First run shows before Live until it is done. The app follows the phone's appearance and never forces one
// (docs/design/light-appearance.md): src/theme/scheme.ts holds it, fed here by NitroUI's one listener.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Appearance } from 'nitro-ui-renderer'
import { DEV_LAUNCH, DEV_SURFACE, DEV_TOUR, RECORD_LAUNCH } from './app/devLaunch'
import { onFirstRunFinished } from './app/firstRun'
import { registerRouteNames, type AppRoutes, type ScreenRoute } from './app/navigation'
import { appEvents, live, settings } from './app/services'
import { runTour, tourSteps, type TourNavigation } from './app/tour'
import { installPlatform, installToneRecorder } from './platform/install'
import firstRunRoutes from './screens/first-run/routes'
import historyRoutes from './screens/history/routes'
import { registerWordSheet } from './screens/history/wordSheet'
import { HistoryWordSheet } from './screens/live/WordSheet'
import learnRoutes from './screens/learn/routes'
import liveRoutes from './screens/live/routes'
import phrasesRoutes from './screens/phrases/routes'
import searchRoutes from './screens/search/routes'
import settingsRoutes from './screens/settings/routes'
import { followSystemAppearance } from './theme/scheme'
import { choreo } from './theme/tokens'
import { motionKit, setSurfaceMode, startGlassTrial } from './ui'
import { overlayBack } from './ui/overlayBack'
import { setUiTextScale } from './ui/textSize'
import { timingOf } from './ui/motion/timing'

const Stack = createStackNavigator<AppRoutes>()

function collect(...areas: readonly (readonly ScreenRoute[])[]): ScreenRoute[] {
  const seen = new Set<string>()
  const out: ScreenRoute[] = []
  for (const area of areas) {
    for (const route of area) {
      if (seen.has(route.name)) continue
      seen.add(route.name)
      out.push(route)
    }
  }
  return out
}

// One word sheet in the app: History opens the same sheet as Live, Search and Phrases.
registerWordSheet(HistoryWordSheet)
// Haptics, the clipboard for "Paste key", clip files (docs/platform.md).
installPlatform()
// Tone practice on the speaking card (iOS): an attempt borrows the microphone from live listening, which keeps its
// translation sessions open meanwhile (docs/platform.md §10.4).
installToneRecorder({ pauseLive: () => live.lendMicrophone() })

const ROUTES = collect(liveRoutes, firstRunRoutes, learnRoutes, phrasesRoutes, searchRoutes, historyRoutes, settingsRoutes)
registerRouteNames(ROUTES.map((route) => route.name))
const FIRST_RUN = ROUTES.filter((route) => route.name === 'FirstRun')
const MAIN = ROUTES.filter((route) => route.name !== 'FirstRun')

// When the appearance changes while the app is open (Automatic at sunset, Control Centre), the window is
// snapshotted in the old colours and faded out over the re-render: one 360 ms colour cross-fade, nothing re-lays out.
// NitroUI keeps a forced scheme for the life of the process and applies it to every window it creates. Clear any
// left by earlier code in this process (a development reload of a build that forced dark), so the window follows the
// phone. This is the only call to setColorScheme the guard allows.
Appearance.setColorScheme('auto')
const appearance = followSystemAppearance(Appearance, () => motionKit.crossfadeWindow(timingOf(choreo.mark)))
// Labels outside the transcript follow the system text size (src/ui/textSize.ts): read before the first render, then
// every change redraws them in place.
setUiTextScale(appEvents.textScale())
appEvents.onTextScale(setUiTextScale)

if (__DEV__ && DEV_SURFACE !== 'material') {
  // Development comparison only (docs/design/built/glass/README.md).
  setSurfaceMode(DEV_SURFACE)
  if (DEV_SURFACE === 'glass') startGlassTrial(LiquidGlassView, isLiquidGlassSupported)
}

/** The appearance was read for the first render. */
let appearanceRead = false

export function App() {
  // The first frame must be drawn in the phone's scheme: read it before the first render, not in an effect after it
  // (the first commit was drawn in the default dark scheme, so light appearance launched through a dip to black). The
  // read is right this early because the scene delegate gives NitroUI a window that mirrors the scene's appearance to
  // read (ios/NitroUI/SceneDelegate.swift); NitroUI's own window reads as light until it is visible. Rendering the tree
  // later instead (after the window is visible) made the new native views flash white in dark appearance.
  if (!appearanceRead) {
    appearanceRead = true
    appearance.read()
  }
  useLayoutEffect(appearance.read, [])
  const launch = __DEV__ ? DEV_LAUNCH : RECORD_LAUNCH
  const launchable = launch !== undefined && ROUTES.some((route) => route.name === launch.route) ? launch : undefined
  // Two navigators: first run alone, then the app with Live as its root. Finishing first run swaps them
  // (a fresh native stack), because resetting a one-route native stack leaves the old screen showing.
  const [phase, setPhase] = useState<'firstRun' | 'main'>(() =>
    launchable?.route === 'FirstRun' || (launchable === undefined && !settings.get().firstRunDone) ? 'firstRun' : 'main',
  )
  useEffect(() => onFirstRunFinished(() => setPhase('main')), [])
  const container = useRef<TourNavigation>(null)
  useEffect(() => {
    if (!__DEV__ || !DEV_TOUR || phase !== 'main' || container.current === null) return
    return runTour(container.current, tourSteps())
  }, [phase])
  const initial = phase === 'firstRun' ? { route: 'FirstRun', params: launchable?.params } : launchable?.route !== undefined && launchable.route !== 'FirstRun' ? launchable : { route: 'Live' }
  const routes = phase === 'firstRun' ? FIRST_RUN : MAIN
  // Android's Back closes an open sheet or menu first (src/ui/overlayBack.ts); otherwise the stack handles it.
  const overlayOpen = useSyncExternalStore(overlayBack.subscribe, overlayBack.isOpen)
  return (
    <NavigationContainer key={phase} ref={container as never}>
      <Stack.Navigator initialRouteName={initial.route} screenOptions={{ headerShown: false, ...(overlayOpen ? { onAndroidBackPress: overlayBack.closeNewest } : {}) }}>
        {routes.map((route) => (
          <Stack.Screen
            key={route.name}
            name={route.name}
            component={route.component}
            {...(route.options === undefined ? {} : { options: route.options })}
            {...(route.name === initial.route && initial.params !== undefined ? { initialParams: initial.params } : {})}
          />
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  )
}
