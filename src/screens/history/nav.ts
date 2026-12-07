// Navigation for History and Settings. The shell owns the stack and its route types; these screens only
// push named routes from the shared list in run/BRIEF-SCREENS.md.

import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import type { DevState } from './fixtures'

type AnyRoutes = Record<string, object | undefined>

export type Stack = StackNavigationProp<AnyRoutes>

export function useStack(): Stack {
  return useNavigation<Stack>()
}

export interface ConversationParams {
  readonly conversationId: string
  /** Scroll to this line (from a search result). */
  readonly focusUtteranceId?: string
  readonly devState?: DevState
}
