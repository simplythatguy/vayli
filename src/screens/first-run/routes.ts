// First run for the app shell's stack: shown before Live until `firstRunDone`.
import type { ScreenRoute } from '../../app/navigation'
import { FirstRunScreen } from './FirstRunScreen'

export const firstRunRoutes: readonly ScreenRoute[] = [{ name: 'FirstRun', component: FirstRunScreen }]

export default firstRunRoutes
