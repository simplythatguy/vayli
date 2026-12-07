// History area routes (run/BRIEF-SCREENS.md). The shell registers each on its native stack with the
// header hidden: these screens draw their own header row.
import type { ComponentType } from 'react'
import ConversationScreen from './ConversationScreen'
import HistoryScreen from './HistoryScreen'

export const historyRoutes: readonly { readonly name: 'History' | 'Conversation'; readonly component: ComponentType<any> }[] = [
  { name: 'History', component: HistoryScreen },
  { name: 'Conversation', component: ConversationScreen },
]
export default historyRoutes
