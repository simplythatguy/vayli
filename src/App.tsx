// Ting's shell: one native stack, no native header (each screen draws the kit's header row), dark
// appearance forced, Live as the root. First run shows before Live until it is done.
import { useEffect, useLayoutEffect, useState } from 'react'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Appearance } from 'nitro-ui-renderer'
import { DEV_LAUNCH, DEV_SURFACE } from './app/devLaunch'
import { onFirstRunFinished } from './app/firstRun'
import { registerRouteNames, type AppRoutes, type ScreenRoute } from './app/navigation'
import { settings } from './app/services'
import { installPlatform } from './platform/install'
import firstRunRoutes from './screens/first-run/routes'
import historyRoutes from './screens/history/routes'
import { registerWordSheet } from './screens/history/wordSheet'
import { HistoryWordSheet } from './screens/live/WordSheet'
import learnRoutes from './screens/learn/routes'
import liveRoutes from './screens/live/routes'
import phrasesRoutes from './screens/phrases/routes'
import searchRoutes from './screens/search/routes'
import settingsRoutes from './screens/settings/routes'
import { setSurfaceMode, startGlassTrial } from './ui'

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

const ROUTES = collect(liveRoutes, firstRunRoutes, learnRoutes, phrasesRoutes, searchRoutes, historyRoutes, settingsRoutes)
registerRouteNames(ROUTES.map((route) => route.name))
const FIRST_RUN = ROUTES.filter((route) => route.name === 'FirstRun')
const MAIN = ROUTES.filter((route) => route.name !== 'FirstRun')

function forceDark(): void {
  try {
    Appearance.setColorScheme('dark')
  } catch {
    // Before the first window exists on iOS; the layout effect below sets it again.
  }
}
forceDark()

if (__DEV__ && DEV_SURFACE !== 'material') {
  // Development comparison only (docs/design/built/glass/README.md).
  setSurfaceMode(DEV_SURFACE)
  if (DEV_SURFACE === 'glass') startGlassTrial(LiquidGlassView, isLiquidGlassSupported)
}

export function App() {
  useLayoutEffect(forceDark, [])
  const launch = __DEV__ ? DEV_LAUNCH : undefined
  const launchable = launch !== undefined && ROUTES.some((route) => route.name === launch.route) ? launch : undefined
  // Two navigators: first run alone, then the app with Live as its root. Finishing first run swaps them
  // (a fresh native stack), because resetting a one-route native stack leaves the old screen showing.
  const [phase, setPhase] = useState<'firstRun' | 'main'>(() =>
    launchable?.route === 'FirstRun' || (launchable === undefined && !settings.get().firstRunDone) ? 'firstRun' : 'main',
  )
  useEffect(() => onFirstRunFinished(() => setPhase('main')), [])
  const initial = phase === 'firstRun' ? { route: 'FirstRun', params: launchable?.params } : launchable?.route !== undefined && launchable.route !== 'FirstRun' ? launchable : { route: 'Live' }
  const routes = phase === 'firstRun' ? FIRST_RUN : MAIN
  return (
    <NavigationContainer key={phase}>
      <Stack.Navigator initialRouteName={initial.route} screenOptions={{ headerShown: false }}>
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
