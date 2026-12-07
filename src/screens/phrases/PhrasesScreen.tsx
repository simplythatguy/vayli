// Phrases (DESIGN-SYSTEM 14.6, phrases-01 and phrases-02): phrases from real conversations as result
// rows. Tapping one opens it in the word sheet layout with the sound pair and "Practise" (adds it to the
// speaking deck). Long press offers Delete. The header's search opens Search; it hides on an empty list.
// Delete forgets the phrase in the core (`deletePhrase`): its counts, meaning, saved flag and cards.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { useSetting } from '../../app/services'
import { openRoute, useAppNavigation } from '../../app/navigation'
import { space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { HeaderRow, Reveal, SoftEdges } from '../../ui'
import { useScrollEdges } from '../learn/shared/scrollEdges'
import { blankDeps, conversationDeps } from '../learn/fixtures'
import { CenteredHeader } from '../learn/shared/CenteredHeader'
import { DepsProvider, useDeps, type ScreenDeps } from '../learn/shared/deps'
import { ItemSheet, type SheetItem } from '../learn/shared/ItemSheet'
import { ResultRow, type ResultRowData } from '../learn/shared/ResultRow'
import { Statement } from '../learn/shared/Statement'
import { useRowMenu } from '../learn/shared/useRowMenu'
import { phraseRows } from './phrasesModel'

const PHRASES: readonly (readonly [string, string])[] = [
  ['慢慢来', 'take your time'],
  ['辛苦了', 'thanks for all your work'],
  ['快过期了', 'about to go off'],
  ['做多了', 'made too much'],
  ['吃了吗？', 'Hi, how’s it going?'],
  ['你好', 'Hello'],
]

export type PhrasesRouteParams = { readonly fixture?: 'list' | 'empty' | 'sheet' } | undefined

export function PhrasesScreen({ route }: { readonly route?: { readonly params?: PhrasesRouteParams } }) {
  const fixture = __DEV__ ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => {
    if (fixture === 'empty') return blankDeps()
    if (fixture === undefined) return null
    const d = conversationDeps()
    // The mockup's phrases, with the meanings Gemini gives them (the fixture core is offline).
    for (const [p, meaning] of PHRASES) d.core.savePhrase(p, { literal: meaning, meaning })
    return d
  }, [fixture])
  const body = <PhrasesBody openFirst={fixture === 'sheet'} />
  return deps === null ? body : <DepsProvider value={deps}>{body}</DepsProvider>
}

function PhrasesBody({ openFirst }: { readonly openFirst: boolean }) {
  const c = useColors()
  const { core } = useDeps()
  const navigation = useAppNavigation()
  const mode = useSetting('readingAid')
  const insets = useSafeAreaInsets()
  const container = useRef<ViewRef | null>(null)

  const load = useCallback(() => phraseRows(core), [core])
  const [rows, setRows] = useState(load)
  const refresh = useCallback(() => setRows(load()), [load])
  // Content beyond the top or bottom fades into the page (the kit's soft edges).
  const soft = useScrollEdges([rows])
  useEffect(() => navigation.addListener('focus', refresh), [navigation, refresh])

  const [sheet, setSheet] = useState<SheetItem | null>(() => (openFirst && rows[0] !== undefined ? { text: rows[0].text, kind: 'phrase' } : null))
  const open = useCallback((row: ResultRowData) => setSheet({ text: row.text, kind: 'phrase' }), [])
  const close = useCallback(() => setSheet(null), [])
  const back = useCallback(() => navigation.goBack(), [navigation])
  const search = useMemo(() => ({ icon: 'search' as const, label: 'Search', onPress: () => openRoute(navigation, 'Search') }), [navigation])

  const menu = useRowMenu<string>(container, [{ key: 'delete', label: 'Delete', icon: 'trash', destructive: true }], (_, text) => {
    core.deletePhrase(text)
    refresh()
  })
  const longPress = useCallback((row: ResultRowData, view: ViewRef | null) => menu.open(row.text, view), [menu])

  if (rows.length === 0) {
    return (
      <View layout={{ flex: 1, paddingBottom: insets.bottom }} style={{ background: c.page }}>
        <CenteredHeader title="Phrases" onBack={back} />
        <Statement title="No phrases yet" />
      </View>
    )
  }

  return (
    <View ref={container} layout={{ flex: 1 }} style={{ background: c.page }}>
      <HeaderRow title="Phrases" onBack={back} trailing={search} />
      <SoftEdges edges={soft.edges} layout={{ flex: 1 }}>
      <ScrollView ref={soft.scroll} onScroll={soft.edges.onScroll} layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        {/* Rows pad 12 above and below, so they sit 24 apart (13.20). */}
        <ScrollViewContent ref={soft.content} layout={{ paddingTop: space.s12, paddingBottom: insets.bottom + space.s16 }}>
          <Reveal step="screenContent">
            {rows.map((row) => (
              <ResultRow key={row.key} row={row} mode={mode} onPress={open} onLongPress={longPress} />
            ))}
          </Reveal>
        </ScrollViewContent>
      </ScrollView>
      </SoftEdges>
      {menu.element}
      <ItemSheet item={sheet} onClose={close} primary="practise" mode={mode} onChanged={refresh} />
    </View>
  )
}
