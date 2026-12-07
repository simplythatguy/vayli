// Navigation contract shared by every screen area (run/BRIEF-SCREENS.md):
// - each area exports `routes: readonly ScreenRoute[]` from `src/screens/<area>/routes.ts`;
// - route names: Live, FirstRun, Learn, ReviewSession, Phrases, Search, History, Conversation,
//   Settings and `Settings<Page>` for its sub-pages;
// - one native stack, no native header (screens draw the kit's HeaderRow); Live is the root.
import type { ComponentType } from 'react'
import { useNavigation } from 'nitro-ui-navigation'
import type { StackNavigationOptions, StackNavigationProp } from 'nitro-ui-navigation'

export interface ScreenRoute {
  readonly name: string
  // Screens receive `{ route, navigation }`; areas type their own params.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly component: ComponentType<any>
  readonly options?: StackNavigationOptions
}

/** Parameters of the routes this unit owns; other areas' routes take whatever their screens read. */
export type AppRoutes = {
  Live: { fixture?: string } | undefined
  FirstRun: { step?: 'key' | 'mic' | 'ear' } | undefined
} & Record<string, object | undefined>

export type AppNavigation = StackNavigationProp<AppRoutes>

export function useAppNavigation(): AppNavigation {
  return useNavigation<AppNavigation>()
}

const registered = new Set<string>()

/** Called by the shell with every route it mounted. */
export function registerRouteNames(names: Iterable<string>): void {
  registered.clear()
  for (const name of names) registered.add(name)
}

export function hasRoute(name: string): boolean {
  return registered.has(name)
}

/**
 * Opens a Settings page (`Settings<page>`, e.g. "Key"), or Settings itself when that page is not
 * registered, or does nothing when Settings is not there yet.
 */
export function openSettings(navigation: AppNavigation, page?: string): void {
  const name = page === undefined ? 'Settings' : `Settings${page}`
  if (hasRoute(name)) navigation.navigate(name)
  else if (hasRoute('Settings')) navigation.navigate('Settings', page === undefined ? undefined : { page })
}

/** Pushes another area's screen when it is registered. */
export function openRoute(navigation: AppNavigation, name: string, params?: object): void {
  if (hasRoute(name)) navigation.navigate(name, params)
}
