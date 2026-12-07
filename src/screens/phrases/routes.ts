// Phrases for the app shell's stack (BRIEF-SCREENS.md route names).
import type { ComponentType } from 'react'
import { PhrasesScreen } from './PhrasesScreen'

export const phrasesRoutes: readonly { readonly name: 'Phrases'; readonly component: ComponentType<any> }[] = [
  { name: 'Phrases', component: PhrasesScreen },
]

export default phrasesRoutes
