// Ting's shell: one native stack, no native header (each screen draws the kit's header row), dark
// appearance forced, Live as the root. First run shows before Live until it is done.
import { useLayoutEffect, useState } from 'react'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { Appearance } from 'nitro-ui-renderer'
import { DEV_LAUNCH } from './app/devLaunch'
import { registerRouteNames, type AppRoutes, type ScreenRoute } from './app/navigation'
import { settings } from './app/services'
import firstRunRoutes from './screens/first-run/routes'
import historyRoutes from './screens/history/routes'
import learnRoutes from './screens/learn/routes'
import liveRoutes from './screens/live/routes'
import phrasesRoutes from './screens/phrases/routes'
import searchRoutes from './screens/search/routes'
import settingsRoutes from './screens/settings/routes'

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

const ROUTES = collect(liveRoutes, firstRunRoutes, learnRoutes, phrasesRoutes, searchRoutes, historyRoutes, settingsRoutes)
registerRouteNames(ROUTES.map((route) => route.name))

function forceDark(): void {
  try {
    Appearance.setColorScheme('dark')
  } catch {
    // Before the first window exists on iOS; the layout effect below sets it again.
  }
}
forceDark()

export function App() {
  useLayoutEffect(forceDark, [])
  const [initial] = useState<{ route: string; params?: object }>(() => {
    const launch = __DEV__ ? DEV_LAUNCH : undefined
    if (launch !== undefined && ROUTES.some((route) => route.name === launch.route)) return launch
    return { route: settings.get().firstRunDone ? 'Live' : 'FirstRun' }
  })
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName={initial.route} screenOptions={{ headerShown: false }}>
        {ROUTES.map((route) => (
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
