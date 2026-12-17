// Learn (DESIGN-SYSTEM 14.5, learn-01 and learn-02): today's queue as a wall of words with "Review N",
// or "Nothing due" with "Practise speaking". The header's search opens Search in every state.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { openRoute, useAppNavigation } from '../../app/navigation'
import { RECORD_LAUNCH } from '../../app/devLaunch'
import { space, zh } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { HeaderRow, Pill, SoftEdges } from '../../ui'
import { useScrollEdges } from './shared/scrollEdges'
import { blankDeps, queueDeps, scheduledDeps } from './fixtures'
import type { LearnRouteParams } from './params'
import { learnView, type LearnView } from './queue'
import { BottomBar } from './shared/BottomBar'
import { CenteredHeader } from './shared/CenteredHeader'
import { DepsProvider, useDeps, type ScreenDeps } from './shared/deps'
import { Statement } from './shared/Statement'

export function LearnScreen({ route }: { readonly route?: { readonly params?: LearnRouteParams } }) {
  const fixture = __DEV__ || RECORD_LAUNCH !== undefined ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => {
    if (fixture === 'queue') return queueDeps()
    if (fixture === 'empty') return scheduledDeps()
    if (fixture === 'emptyNothingToPractise') return blankDeps()
    return null
  }, [fixture])
  if (deps === null) return <LearnBody />
  return (
    <DepsProvider value={deps}>
      <LearnBody />
    </DepsProvider>
  )
}

function useLearnView(): LearnView {
  const { core, now } = useDeps()
  const navigation = useAppNavigation()
  const [view, setView] = useState(() => learnView(core, now()))
  const refresh = useCallback(() => setView(learnView(core, now())), [core, now])
  useEffect(() => navigation.addListener('focus', refresh), [navigation, refresh])
  useEffect(() => core.onWordStateChange(refresh), [core, refresh])
  return view
}

function LearnBody() {
  const c = useColors()
  const navigation = useAppNavigation()
  const view = useLearnView()
  // Content beyond the top or bottom fades into the page (the kit's soft edges).
  const soft = useScrollEdges([view])
  const back = useCallback(() => navigation.goBack(), [navigation])
  const search = useMemo(() => ({ icon: 'search' as const, label: 'Search', onPress: () => openRoute(navigation, 'Search') }), [navigation])
  const review = useCallback(() => navigation.navigate('ReviewSession', { mode: 'review' }), [navigation])
  const practise = useCallback(() => navigation.navigate('ReviewSession', { mode: 'practice' }), [navigation])

  if (view.kind === 'empty') {
    return (
      <View layout={{ flex: 1 }} style={{ background: c.page }}>
        <CenteredHeader title="Learn" onBack={back} trailing={search} />
        <Statement title="Nothing due" line={view.line} />
        <BottomBar>{view.canPractise ? <Pill label="Practise speaking" icon="mic" onPress={practise} /> : null}</BottomBar>
      </View>
    )
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: c.page }}>
      <HeaderRow title="Learn" onBack={back} trailing={search} />
      <SoftEdges edges={soft.edges} layout={{ flex: 1 }}>
      <ScrollView ref={soft.scroll} onScroll={soft.edges.onScroll} layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        <ScrollViewContent ref={soft.content} layout={{ paddingHorizontal: space.margin, paddingTop: space.s24, paddingBottom: space.s16 }}>
          {/* The screen as a whole resolves as the push lands (the stack's transition, docs/MOTION.md). */}
          <View>
            {/* One full character between words (a full-width space): at 0.6 em a one-character word read as part of its
                neighbour (round 1 review: 在家 快 read as 在家快). */}
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: zh.wall.size, rowGap: space.s4 }}>
              {view.wall.map((item) => (
                <Text key={item.text} fontSize={zh.wall.size} lineHeight={zh.wall.lineHeight} color={c[item.ink]} numberOfLines={1} iosRenderer="core-text">
                  {item.text}
                </Text>
              ))}
            </View>
          </View>
        </ScrollViewContent>
      </ScrollView>
      </SoftEdges>
      <BottomBar>
        <Pill label={`Review ${view.reviews}`} onPress={review} />
      </BottomBar>
    </View>
  )
}
