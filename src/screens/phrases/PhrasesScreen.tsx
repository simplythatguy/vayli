// Phrases (DESIGN-SYSTEM 14.6, phrases-01 and phrases-02): phrases from real conversations as result
// rows. Tapping one opens it in the word sheet layout with the sound pair and "Practise" (adds it to the
// speaking deck). Long press offers Delete. The header's search opens Search; it hides on an empty list.
//
// Delete hides the phrase for as long as the app runs: the core has no call to remove a phrase from its
// bank yet (docs/screens-learn.md asks for `deletePhrase`).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { useSetting } from '../../app/services'
import { openRoute, useAppNavigation } from '../../app/navigation'
import { color, space } from '../../theme/tokens'
import { HeaderRow } from '../../ui'
import { blankDeps, conversationDeps } from '../learn/fixtures'
import { CenteredHeader } from '../learn/shared/CenteredHeader'
import { DepsProvider, useDeps, type ScreenDeps } from '../learn/shared/deps'
import { ItemSheet, type SheetItem } from '../learn/shared/ItemSheet'
import { setPhraseSaved } from '../learn/shared/phraseSaved'
import { ResultRow, type ResultRowData } from '../learn/shared/ResultRow'
import { Statement } from '../learn/shared/Statement'
import { useRowMenu } from '../learn/shared/useRowMenu'
import { phraseRows } from './phrasesModel'

export type PhrasesRouteParams = { readonly fixture?: 'list' | 'empty' | 'sheet' } | undefined

/** Deleted phrases, until the core can delete them itself. */
const hidden = new Set<string>()

export function PhrasesScreen({ route }: { readonly route?: { readonly params?: PhrasesRouteParams } }) {
  const fixture = __DEV__ ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => {
    if (fixture === 'empty') return blankDeps()
    if (fixture === undefined) return null
    const d = conversationDeps()
    for (const p of ['你好', '做多了', '辛苦了', '慢慢来']) setPhraseSaved(d.core, p, true)
    return d
  }, [fixture])
  const body = <PhrasesBody openFirst={fixture === 'sheet'} />
  return deps === null ? body : <DepsProvider value={deps}>{body}</DepsProvider>
}

function PhrasesBody({ openFirst }: { readonly openFirst: boolean }) {
  const { core, now, speakerName } = useDeps()
  const navigation = useAppNavigation()
  const mode = useSetting('readingAid')
  const insets = useSafeAreaInsets()
  const container = useRef<ViewRef | null>(null)

  const load = useCallback(() => phraseRows(core, now(), speakerName, hidden), [core, now, speakerName])
  const [rows, setRows] = useState(load)
  const refresh = useCallback(() => setRows(load()), [load])
  useEffect(() => navigation.addListener('focus', refresh), [navigation, refresh])

  const [sheet, setSheet] = useState<SheetItem | null>(() => (openFirst && rows[0] !== undefined ? { text: rows[0].text, kind: 'phrase' } : null))
  const open = useCallback((row: ResultRowData) => setSheet({ text: row.text, kind: 'phrase' }), [])
  const close = useCallback(() => setSheet(null), [])
  const back = useCallback(() => navigation.goBack(), [navigation])
  const search = useMemo(() => ({ icon: 'search' as const, label: 'Search', onPress: () => openRoute(navigation, 'Search') }), [navigation])

  const menu = useRowMenu<string>(container, [{ key: 'delete', label: 'Delete', icon: 'trash', destructive: true }], (_, text) => {
    hidden.add(text)
    setPhraseSaved(core, text, false)
    refresh()
  })
  const longPress = useCallback((row: ResultRowData, view: ViewRef | null) => menu.open(row.text, view), [menu])

  if (rows.length === 0) {
    return (
      <View layout={{ flex: 1, paddingBottom: insets.bottom }} style={{ background: color.page }}>
        <CenteredHeader title="Phrases" onBack={back} />
        <Statement title="No phrases yet" />
      </View>
    )
  }

  return (
    <View ref={container} layout={{ flex: 1 }} style={{ background: color.page }}>
      <HeaderRow title="Phrases" onBack={back} trailing={search} />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        {/* Rows pad 12 above and below, so they sit 24 apart (13.20). */}
        <ScrollViewContent layout={{ paddingTop: space.s12, paddingBottom: insets.bottom + space.s16 }}>
          {rows.map((row) => (
            <ResultRow key={row.key} row={row} mode={mode} onPress={open} onLongPress={longPress} />
          ))}
        </ScrollViewContent>
      </ScrollView>
      {menu.element}
      <ItemSheet item={sheet} onClose={close} primary="practise" mode={mode} onChanged={refresh} />
    </View>
  )
}
