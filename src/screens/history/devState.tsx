// Wraps a History or Settings screen so a `devState` route param (development builds only) swaps every
// dependency for the fixture of that state. See fixtures.ts for the state names.

import { useMemo, type ComponentType } from 'react'
import { RECORD_LAUNCH } from '../../app/devLaunch'
import { DepsProvider } from './deps'
import { createFixtureDeps, isDevState, type DevState } from './fixtures'

export interface ScreenRoute<P extends object = object> {
  readonly params?: P & { readonly devState?: DevState }
}

export interface ScreenProps<P extends object = object> {
  readonly route?: ScreenRoute<P>
}

/** The dev state a screen was opened with, or undefined in release builds and normal use. */
export function devStateOf(route: ScreenRoute | undefined): DevState | undefined {
  const state = route?.params?.devState
  return (__DEV__ || RECORD_LAUNCH !== undefined) && isDevState(state) ? state : undefined
}

export function withDevState<P extends ScreenProps<any>>(Screen: ComponentType<P>): ComponentType<P> {
  function DevStateScreen(props: P) {
    const state = devStateOf(props.route)
    const deps = useMemo(() => (state === undefined ? null : createFixtureDeps(state)), [state])
    if (deps === null) return <Screen {...props} />
    return (
      <DepsProvider value={deps}>
        <Screen {...props} />
      </DepsProvider>
    )
  }
  DevStateScreen.displayName = `withDevState(${Screen.displayName ?? Screen.name})`
  return DevStateScreen
}
