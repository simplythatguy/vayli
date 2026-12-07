// Learn's screens for the app shell's stack (BRIEF-SCREENS.md route names).
import type { ComponentType } from 'react'
import { LearnScreen } from './LearnScreen'
import { ReviewSessionScreen } from './ReviewSessionScreen'

export type { LearnRouteParams, ReviewSessionParams } from './params'

export const learnRoutes: readonly { readonly name: 'Learn' | 'ReviewSession'; readonly component: ComponentType<any> }[] = [
  { name: 'Learn', component: LearnScreen },
  { name: 'ReviewSession', component: ReviewSessionScreen },
]

export default learnRoutes
