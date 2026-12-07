// Search for the app shell's stack (BRIEF-SCREENS.md route names).
import type { ComponentType } from 'react'
import { SearchScreen } from './SearchScreen'

export const searchRoutes: readonly { readonly name: 'Search'; readonly component: ComponentType<any> }[] = [
  { name: 'Search', component: SearchScreen },
]

export default searchRoutes
