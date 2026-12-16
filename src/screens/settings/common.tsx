// Pieces every Settings page shares: the page frame (header row, scrolling content on the 20 pt edge,
// an optional bottom action), group spacing, and narrow subscriptions to the settings store and the
// engine so a page re-renders only for what it shows.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, Text, View, useKeyboardInset, useSafeAreaInsets } from 'nitro-ui-renderer'
import type { Settings, SettingsStore } from '../../app/settings'
import type { AudioRouteInfo } from '../../live/types'
import { HeaderRow, SoftEdges } from '../../ui'
import { useScrollEdges } from '../learn/shared/scrollEdges'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import type { EngineLike } from '../history/deps'
import type { MeaningState } from './model'
import type { ClipFiles, HistoryStats, HistoryStore } from '../history/store'
import { CenteredHeader } from '../history/rows'
import { useStack } from '../history/nav'
import { latencyView, type LatencyView } from './model'

export function useSetting<K extends keyof Settings>(store: SettingsStore, key: K): Settings[K] {
  return useSyncExternalStore(store.subscribe, () => store.get()[key])
}

/** Groups sit 24 apart; the first sits 16 under the header row (as every settings mockup draws it). */
export function Group({ children, first = false }: { readonly children: ReactNode; readonly first?: boolean }) {
  return <View layout={{ marginTop: first ? space.s16 : size.groupGap }}>{children}</View>
}

export interface PageProps {
  readonly title: string
  readonly children: ReactNode
  /** Docked at the bottom, 12 above the safe area (the Gemini key page's "Paste key"). */
  readonly footer?: ReactNode
  /** One statement instead of content: the title is centred too (section 7). */
  readonly centred?: boolean
}

export function Page({ title, children, footer, centred = false }: PageProps) {
  const c = useColors()
  const navigation = useStack()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const back = () => navigation.goBack()
  // Content beyond the top or bottom fades into the page (the kit's soft edges).
  const soft = useScrollEdges([children])
  return (
    <View layout={{ flex: 1 }} style={{ background: c.page }}>
      {centred ? <CenteredHeader title={title} onBack={back} /> : <HeaderRow title={title} onBack={back} />}
      {centred ? (
        <View layout={{ flex: 1, paddingBottom: insets.bottom }}>{children}</View>
      ) : (
        <SoftEdges edges={soft.edges} layout={{ flex: 1 }}>
        <ScrollView ref={soft.scroll} onScroll={soft.edges.onScroll} layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
          <ScrollViewContent ref={soft.content} layout={{ paddingBottom: (footer === undefined ? insets.bottom : 0) + space.s24 }}>
            {children}
          </ScrollViewContent>
        </ScrollView>
        </SoftEdges>
      )}
      {footer !== undefined ? (
        <View
          layout={{
            paddingHorizontal: space.margin,
            paddingTop: space.s8,
            // The keyboard inset is what the keyboard covers of the safe area: it adds to the bottom inset.
            paddingBottom: keyboard > 0 ? insets.bottom + keyboard + space.s8 : insets.bottom + size.bottomBarLift,
            flexDirection: 'row',
          }}
        >
          {footer}
        </View>
      ) : null}
    </View>
  )
}

/** Quiet running text on the 20 pt edge: a boundary line, a notice. */
export function Note({ text, top = space.s16 }: { readonly text: string; readonly top?: number }) {
  const c = useColors()
  return (
    <Text
      fontSize={en.secondary.size}
      lineHeight={en.secondary.lineHeight}
      color={c.inkTertiary}
      layout={{ marginTop: top, paddingHorizontal: space.margin }}
    >
      {text}
    </Text>
  )
}

/** A value in a fixed-width, end-aligned frame so changing numbers never move the row. */
export function FixedValue({ text, width = 96 }: { readonly text: string; readonly width?: number }) {
  const c = useColors()
  return (
    <Text
      fontSize={en.body.size}
      lineHeight={en.body.lineHeight}
      color={c.inkSecondary}
      textAlign="end"
      numberOfLines={1}
      iosRenderer="core-text"
      layout={{ width }}
    >
      {text}
    </Text>
  )
}

/** Runs `compute` after the first frame (for whole-log scans) and again when `deps` change. */
export function useDeferred<T>(compute: () => T, deps: readonly unknown[]): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined)
  const latest = useRef(compute)
  latest.current = compute
  useEffect(() => {
    const id = setTimeout(() => setValue(latest.current()), 0)
    return () => clearTimeout(id)
  }, deps)
  return value
}

const LATENCY_POLL_MS = 1000

/** The engine's rolling latency summary, refreshed while the page is open (the engine swaps with the key). Re-renders only on change. */
export function useLatency(engine: EngineLike): LatencyView {
  const [view, setView] = useState(() => latencyView(engine.getLatencySummary(), engine.kind))
  useEffect(() => {
    let last = JSON.stringify(view)
    const refresh = () => {
      const next = latencyView(engine.getLatencySummary(), engine.kind)
      const key = JSON.stringify(next)
      if (key !== last) {
        last = key
        setView(next)
      }
    }
    const timer = setInterval(refresh, LATENCY_POLL_MS)
    const stop = engine.subscribe((event) => {
      if (event.type === 'timing') refresh()
    })
    return () => {
      clearInterval(timer)
      stop()
    }
  }, [engine])
  return view
}

/** Why the meaning check cannot judge short lines now, polled like the latency (its limits clear on their own). */
export function useMeaningState(acks: { meaningState(): MeaningState | undefined }): MeaningState | undefined {
  const [state, setState] = useState(() => acks.meaningState())
  useEffect(() => {
    const timer = setInterval(() => setState(acks.meaningState()), LATENCY_POLL_MS)
    return () => clearInterval(timer)
  }, [acks])
  return state
}

/** The engine's audio route, live. */
export function useAudioRoute(engine: EngineLike): AudioRouteInfo | undefined {
  const [route, setRoute] = useState<AudioRouteInfo | undefined>(() => {
    try {
      return engine.getRoute()
    } catch {
      return undefined
    }
  })
  useEffect(
    () =>
      engine.subscribe((event) => {
        if (event.type === 'route') setRoute(event.event)
      }),
    [engine],
  )
  return route
}

export interface StorageUse {
  readonly stats: HistoryStats
  /** Bytes of saved clips, or null when the platform cannot size files yet. */
  readonly clipBytes: number | null
}

/** What History keeps on the phone. Scans the log after the first frame; clip sizes come from the platform. */
export function useStorage(history: HistoryStore, clipFiles: ClipFiles, version: number): StorageUse | undefined {
  const [use, setUse] = useState<StorageUse | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    const id = setTimeout(() => {
      const stats = history.stats()
      setUse((previous) => ({ stats, clipBytes: previous?.clipBytes ?? null }))
      void clipFiles.sizeOf(stats.clipPaths).then((clipBytes) => {
        if (!cancelled) setUse({ stats, clipBytes })
      })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [history, clipFiles, version])
  return use
}
