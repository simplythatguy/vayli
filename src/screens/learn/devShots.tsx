// TEMPORARY (INT-LEARN-DATA simulator pass): mounts one fixture state for a screenshot. Deleted before
// the build lock is released; src/index.tsx is restored to registerApp(App).
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { Appearance } from 'nitro-ui-renderer'
import historyRoutes from '../history/routes'
import phrasesRoutes from '../phrases/routes'
import searchRoutes from '../search/routes'
import settingsRoutes from '../settings/routes'
import { registerRouteNames } from '../../app/navigation'
import learnRoutes from './routes'

export const SHOT: { route: string; params?: object } = { route: 'Search', params: { fixture: 'phraseSaved' } }

const Stack = createStackNavigator<Record<string, object | undefined>>()
const ROUTES = [...learnRoutes, ...phrasesRoutes, ...searchRoutes, ...historyRoutes, ...settingsRoutes] as readonly { name: string; component: any; options?: any }[]
registerRouteNames(ROUTES.map((r) => r.name))

export function Shots() {
  try {
    Appearance.setColorScheme('dark')
  } catch {}
  return (
    <NavigationContainer key={JSON.stringify(SHOT)}>
      <Stack.Navigator initialRouteName={SHOT.route} screenOptions={{ headerShown: false }}>
        {ROUTES.map((r) => (
          <Stack.Screen
            key={r.name}
            name={r.name}
            component={r.component}
            {...(r.options === undefined ? {} : { options: r.options })}
            {...(r.name === SHOT.route && SHOT.params !== undefined ? { initialParams: SHOT.params } : {})}
          />
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  )
}
