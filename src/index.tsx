// TEMPORARY (R6-NATIVE-UI accessibility check): opens one screen state; restored after the check.
import { registerApp } from 'nitro-ui-renderer'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import './App'
import firstRunRoutes from './screens/first-run/routes'
import learnRoutes from './screens/learn/routes'
import liveRoutes from './screens/live/routes'
import searchRoutes from './screens/search/routes'
import settingsRoutes from './screens/settings/routes'

const LAUNCH: { route: string; params?: object } = { route: 'Search' }
const Stack = createStackNavigator<any>()
const ROUTES = [...liveRoutes, ...firstRunRoutes, ...learnRoutes, ...searchRoutes, ...settingsRoutes]

function Harness() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName={LAUNCH.route} screenOptions={{ headerShown: false }}>
        {ROUTES.map((r) => (
          <Stack.Screen key={r.name} name={r.name} component={r.component} {...(r.name === LAUNCH.route && LAUNCH.params !== undefined ? { initialParams: LAUNCH.params } : {})} />
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  )
}

registerApp(Harness)
