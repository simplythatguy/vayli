// Learn (DESIGN-SYSTEM 14.5, learn-01 and learn-02): today's queue as a wall of words with "Review N",
// or "Nothing due" with "Practise speaking". The header's search opens Search in every state.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { openRoute, useAppNavigation } from '../../app/navigation'
import { color, en, space, zh } from '../../theme/tokens'
import { HeaderRow, Pill } from '../../ui'
import { blankDeps, conversationDeps, queueDeps } from './fixtures'
import type { LearnRouteParams } from './params'
import { learnView, type LearnView } from './queue'
import { BottomBar } from './shared/BottomBar'
import { CenteredHeader } from './shared/CenteredHeader'
import { DepsProvider, useDeps, type ScreenDeps } from './shared/deps'
import { Statement } from './shared/Statement'

export function LearnScreen({ route }: { readonly route?: { readonly params?: LearnRouteParams } }) {
  const fixture = __DEV__ ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => {
    if (fixture === 'queue') return queueDeps()
    if (fixture === 'empty') return conversationDeps()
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
  const navigation = useAppNavigation()
  const view = useLearnView()
  const back = useCallback(() => navigation.goBack(), [navigation])
  const search = useMemo(() => ({ icon: 'search' as const, label: 'Search', onPress: () => openRoute(navigation, 'Search') }), [navigation])
  const review = useCallback(() => navigation.navigate('ReviewSession', { mode: 'review' }), [navigation])
  const practise = useCallback(() => navigation.navigate('ReviewSession', { mode: 'practice' }), [navigation])

  if (view.kind === 'empty') {
    return (
      <View layout={{ flex: 1 }} style={{ background: color.page }}>
        <CenteredHeader title="Learn" onBack={back} trailing={search} />
        <Statement title="Nothing due" line={view.line} />
        <BottomBar>{view.canPractise ? <Pill label="Practise speaking" icon="mic" onPress={practise} /> : null}</BottomBar>
      </View>
    )
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: color.page }}>
      <HeaderRow title="Learn" onBack={back} trailing={search} />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={{ paddingHorizontal: space.margin, paddingTop: space.s24, paddingBottom: space.s16 }}>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.s24, rowGap: space.s4 }}>
            {view.wall.map((item) => (
              <Text key={item.text} fontSize={zh.wall.size} lineHeight={zh.wall.lineHeight} color={item.ink} numberOfLines={1} iosRenderer="core-text">
                {item.text}
              </Text>
            ))}
          </View>
          <Text layout={{ marginTop: space.s16 }} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} iosRenderer="label">
            {view.line}
          </Text>
        </ScrollViewContent>
      </ScrollView>
      <BottomBar>
        <Pill label={`Review ${view.reviews}`} onPress={review} />
      </BottomBar>
    </View>
  )
}
