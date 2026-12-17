// Search (DESIGN-SYSTEM 14.11, search-01 … search-09): the owner types English, Chinese, pinyin or what
// they heard, and gets words and phrases to learn. The field row replaces the header; results are
// result rows (13.20) that open the word sheet, which plays them (normal and slow) and saves them.
// The logic is src/core/search.ts driven by searchModel.ts; this file only draws it.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Keyboard,
  ScrollView,
  ScrollViewContent,
  View,
  useKeyboardInset,
  useSafeAreaInsets,
  type TextInputRef,
  type ViewRef,
} from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { useSetting } from '../../app/services'
import { useAppNavigation } from '../../app/navigation'
import type { Search } from '../../core/search'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { a11yProps, Icon, Reveal, SoftEdges, usePress } from '../../ui'
import { useScrollEdges } from '../learn/shared/scrollEdges'
import { DepsProvider, useDeps } from '../learn/shared/deps'
import { ItemSheet, type SheetItem } from '../learn/shared/ItemSheet'
import type { ResultRowData } from '../learn/shared/ResultRow'
import { Statement } from '../learn/shared/Statement'
import { useRowMenu } from '../learn/shared/useRowMenu'
import { searchFixture, type SearchFixture, type SearchFixtureSetup } from './fixtures'
import { ResultList } from './ResultList'
import { SearchField } from './SearchField'
import { createSearchModel } from './searchModel'
import { searchFor } from './searchService'

export type SearchRouteParams = { readonly fixture?: SearchFixture } | undefined

const RECENT_ICON = 18
const NOTICE_ICON = 18

export function SearchScreen({ route }: { readonly route?: { readonly params?: SearchRouteParams } }) {
  const fixture = __DEV__ ? route?.params?.fixture : undefined
  const setup = useMemo<SearchFixtureSetup | null>(() => (fixture === undefined ? null : searchFixture(fixture)), [fixture])
  if (setup === null) return <SearchBody />
  return (
    <DepsProvider value={setup.deps}>
      <SearchBody setup={setup} />
    </DepsProvider>
  )
}

function SearchBody({ setup }: { readonly setup?: SearchFixtureSetup }) {
  const c = useColors()
  const deps = useDeps()
  const navigation = useAppNavigation()
  const mode = useSetting('readingAid')
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const search: Search = setup?.search ?? searchFor(deps)

  const model = useMemo(() => createSearchModel({ search, now: deps.now, speakerName: deps.speakerName }), [search, deps])
  useEffect(() => () => model.dispose(), [model])
  const view = useSyncExternalStore(model.subscribe, model.getView)

  const input = useRef<TextInputRef | null>(null)
  const container = useRef<ViewRef | null>(null)
  const initial = setup?.query ?? ''
  useEffect(() => {
    if (initial !== '') model.setQuery(initial)
  }, [model, initial])

  const setQuery = useCallback((text: string) => model.setQuery(text), [model])
  const clear = useCallback(() => {
    input.current?.setText('')
    model.setQuery('')
  }, [model])
  const runRecent = useCallback(
    (query: string) => {
      input.current?.setText(query)
      model.setQuery(query)
      model.submit()
    },
    [model],
  )
  const cancel = useCallback(() => {
    void Keyboard.dismiss()
    navigation.goBack()
  }, [navigation])

  const [sheet, setSheet] = useState<SheetItem | null>(null)
  const open = useCallback(
    (row: ResultRowData) => {
      void Keyboard.dismiss()
      model.opened()
      const translated = view.translated !== null && row.key === view.translated.key
      setSheet(
        translated
          ? { text: row.text, kind: 'phrase', meaning: row.meaning, literal: row.literal }
          : { text: row.text, kind: row.key.startsWith('phrase:') ? 'phrase' : 'word' },
      )
    },
    [model, view.translated],
  )
  const closeSheet = useCallback(() => setSheet(null), [])
  const refresh = useCallback(() => model.refresh(), [model])

  // A fixture may open a result's sheet once the list shows it.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || setup?.open === undefined) return
    const row = view.translated?.text === setup.open ? view.translated : view.rows.find((r) => r.text === setup.open)
    if (row === undefined) return
    opened.current = true
    open(row)
  }, [setup, view, open])

  const recentMenu = useRowMenu<string>(container, [{ key: 'remove', label: 'Remove', icon: 'trash' }], (_, query) => model.forget(query))

  // The keyboard inset is what the keyboard covers of the safe area, so it adds to the bottom inset.
  const bottom = insets.bottom + keyboard
  const empty = view.query.trim() === ''
  const results = useMemo(() => (view.translated === null ? view.rows : [view.translated, ...view.rows]), [view.translated, view.rows])
  // Results beyond the top or bottom fade into the page (the kit's soft edges).
  const soft = useScrollEdges([results, view.recents, view.notice, keyboard])

  return (
    <View ref={container} layout={{ flex: 1 }} style={{ background: c.page }}>
      <SearchField
        inputRef={input}
        defaultValue={initial}
        hasText={!empty}
        onChangeText={setQuery}
        onClear={clear}
        onCancel={cancel}
        autoFocus={setup === undefined || setup.keyboard}
      />
      {view.noMatch ? (
        <View layout={{ flex: 1, paddingBottom: bottom }}>
          <Statement title={`No match for “${view.query.trim()}”`} />
        </View>
      ) : (
        <SoftEdges edges={soft.edges} layout={{ flex: 1 }}>
        <ScrollView
          ref={soft.scroll}
          layout={{ flex: 1 }}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          onScroll={(event) => {
            soft.edges.onScroll(event)
            if (keyboard > 0 && event.contentOffset.y > space.s8) void Keyboard.dismiss({ keepFocus: false })
          }}
        >
          {/* Results start 16 under the field row; result rows carry 12 of it themselves, recent rows none. */}
          <ScrollViewContent ref={soft.content} layout={{ paddingTop: empty ? space.s16 : space.s16 - space.s12, paddingBottom: bottom + space.s16 }}>
            {empty
              ? view.recents.map((query, i) => (
                  <Reveal key={query} step="row" order={i}>
                    <RecentRow query={query} onRun={runRecent} onLongPress={recentMenu.open} />
                  </Reveal>
                ))
              : null}
            {view.notice !== null ? (
              <Reveal key={view.notice} step="row">
                <Notice kind={view.notice} />
              </Reveal>
            ) : null}
            {/* Rows pad 12 above and below, so they sit 24 apart (13.20). */}
            <ResultList rows={results} mode={mode} onPress={open} />
          </ScrollViewContent>
        </ScrollView>
        </SoftEdges>
      )}
      {recentMenu.element}
      <ItemSheet item={sheet} onClose={closeSheet} mode={mode} onChanged={refresh} />
    </View>
  )
}

function RecentRow({ query, onRun, onLongPress }: { readonly query: string; readonly onRun: (q: string) => void; readonly onLongPress: (q: string, view: ViewRef | null) => void }) {
  const c = useColors()
  const ref = useRef<ViewRef | null>(null)
  const recognizers = usePress({ onPress: () => onRun(query), onLongPress: () => onLongPress(query, ref.current), scale: false, mode: 'tap' })
  return (
    <View
      ref={ref}
      gestureRecognizers={recognizers}
      layout={{ height: size.rowOne, paddingHorizontal: space.margin, flexDirection: 'row', alignItems: 'center', gap: 14 }}
      {...a11yProps({ label: query, role: 'button', hint: 'Recent search' })}
    >
      <Icon name="recentSearch" size={RECENT_ICON} color={c.inkQuiet} />
      <Text layout={{ flex: 1 }} fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.inkSecondary} numberOfLines={1} iosRenderer="core-text">
        {query}
      </Text>
    </View>
  )
}

const NOTICE_TEXT = {
  offline: 'Translating a sentence needs a connection.',
  'no-key': 'Translating a sentence needs your Gemini key.',
} as const

function Notice({ kind }: { readonly kind: keyof typeof NOTICE_TEXT }) {
  const c = useColors()
  return (
    <View layout={{ paddingHorizontal: space.margin, paddingVertical: space.s12, flexDirection: 'row', alignItems: 'center', gap: space.s12 }} {...a11yProps({ label: NOTICE_TEXT[kind], live: 'polite' })}>
      <Icon name="offline" size={NOTICE_ICON} color={c.inkTertiary} />
      <Text layout={{ flex: 1 }} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkSecondary} iosRenderer="label">
        {NOTICE_TEXT[kind]}
      </Text>
    </View>
  )
}
