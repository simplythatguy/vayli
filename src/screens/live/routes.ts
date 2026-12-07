// Live's screens for the app shell's stack (BRIEF-SCREENS.md route names). The word sheet is not a
// route: it is presented over the current screen (`useWordSheet` in ./WordSheet).
import type { ScreenRoute } from '../../app/navigation'
import { LiveScreen } from './LiveScreen'

export const liveRoutes: readonly ScreenRoute[] = [{ name: 'Live', component: LiveScreen }]

export default liveRoutes
