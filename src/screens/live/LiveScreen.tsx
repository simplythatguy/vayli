// Live (design system 14.2): the home screen. Ear status, the transcript, and the bottom bar
// [Learn] [listen control] [⋯]. Everything comes from the engine's real state through the live session;
// captions reach only their own List row, and the meter is pushed to the control without React.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Linking } from 'nitro-ui-core'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import type { LiveAction, LiveView } from '../../app/liveStatus'
import { meterLevels } from '../../app/liveStatus'
import type { LiveSession, Store, SuggestionData } from '../../app/liveSession'
import { openRoute, openSettings, useAppNavigation } from '../../app/navigation'
import { core, live, speakerName, useSetting } from '../../app/services'
import { color, en, size, space } from '../../theme/tokens'
import { EarStatus, Icon, IconButton, ListenControl, Menu, TextButton, type LineWord, type MenuItem, type TranscriptLineData } from '../../ui'
import { Feed } from './Feed'
import { createFixtureSession, isLiveFixture, type FixtureScreen } from './fixtures'
import { WordSheet, type WordSheetTarget } from './WordSheet'

function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}

const MENU: readonly MenuItem[] = [
  { key: 'Search', label: 'Search', icon: 'search' },
  { key: 'Phrases', label: 'Phrases', icon: 'phrases' },
  { key: 'History', label: 'History', icon: 'history' },
  { key: 'Settings', label: 'Settings', icon: 'settings' },
]

function openSystemSettings(): void {
  Linking.openURL('app-settings:').catch(() => {})
}

/** One centred line above the bar: a route or connection problem, with its fix (live-08). */
function Notice({ message, fix, onFix }: { message: string; fix?: string; onFix: () => void }) {
  return (
    <View layout={{ alignItems: 'center', paddingHorizontal: space.margin, marginBottom: space.s8 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Icon name="alert" size={18} color={color.error} />
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.ink} textAlign="center" iosRenderer="label">
          {message}
        </Text>
      </View>
      {fix !== undefined ? <TextButton label={fix} onPress={onFix} /> : null}
    </View>
  )
}

/** The feed replaced by one centred statement when the microphone is off (live-09). */
function MicrophoneNeeded() {
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin, gap: 6 }}>
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={color.ink} textAlign="center" iosRenderer="label">
        Ting can’t hear the room
      </Text>
      <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} textAlign="center" iosRenderer="label">
        Microphone access is off for Ting.
      </Text>
    </View>
  )
}

/** "Listening", centred in the feed until the first line arrives (live-01). */
function ListeningPlaceholder() {
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center' }}
    >
      <Text fontSize={en.translation.size} lineHeight={en.translation.lineHeight} color={color.inkQuiet} numberOfLines={1} iosRenderer="core-text">
        Listening
      </Text>
    </View>
  )
}

/** The ear row, subscribed to per-ear activity by itself so Live does not re-render when audio starts or stops. */
function EarRow({ session, mode, onPress }: { session: LiveSession; mode: LiveView['ears']; onPress: () => void }) {
  const ears = useStore(session.ears)
  const ownerEar = useSetting('ownerEar')
  return <EarStatus mode={mode} ownerEar={ownerEar} englishActive={ears.english} chineseActive={ears.chinese} onPress={onPress} />
}

/** Reviews due now, for the Learn badge. Read when Live gains focus and when a word changes state. */
function useDueCount(enabled: boolean): number {
  const navigation = useAppNavigation()
  const [due, setDue] = useState(() => (enabled ? core.summary().dueNow : 0))
  useEffect(() => {
    if (!enabled) return
    const read = () => setDue(core.summary().dueNow)
    read()
    const stopFocus = navigation.addListener('focus', read)
    const stopStates = core.onWordStateChange(read)
    return () => {
      stopFocus()
      stopStates()
    }
  }, [enabled, navigation])
  return due
}

export interface LiveScreenProps {
  readonly route?: { readonly params?: { readonly fixture?: string } }
}

export function LiveScreen({ route }: LiveScreenProps) {
  const fixtureName = __DEV__ ? route?.params?.fixture : undefined
  const fixture = useMemo(() => (isLiveFixture(fixtureName) ? createFixtureSession(core, fixtureName) : undefined), [fixtureName])
  useEffect(() => () => fixture?.session.dispose(), [fixture])
  return <Live session={fixture?.session ?? live} fixture={fixture?.screen} />
}

function Live({ session, fixture }: { session: LiveSession; fixture: FixtureScreen | undefined }) {
  const navigation = useAppNavigation()
  const insets = useSafeAreaInsets()
  const view = useStore(session.view)
  const kind = useStore(session.snapshot).kind
  const settingAid = useSetting('readingAid')
  const mode = fixture?.readingAid ?? settingAid
  const due = useDueCount(kind === 'native')

  const [menuOpen, setMenuOpen] = useState(fixture?.menuOpen ?? false)
  const [following, setFollowing] = useState(!(fixture?.scrolledBack ?? false))
  const [empty, setEmpty] = useState(session.feed.size === 0)
  const [sheet, setSheet] = useState<WordSheetTarget | null>(null)

  // Listening is the default: start when Live first shows (no-op for fixtures and before first run).
  useEffect(() => {
    void session.start()
  }, [session])

  // Fixture: open the sheet on a word of the scripted conversation.
  useEffect(() => {
    const word = fixture?.sheetWord
    if (word === undefined) return
    for (const line of session.feed.getLines()) {
      const hit = line.words.find((item) => item.text === word)
      if (hit !== undefined) {
        setSheet({ text: hit.text, word: hit, source: { line, speaker: line.source === 'owner' ? 'You' : 'Lin' } })
        return
      }
    }
  }, [fixture, session])

  const run = useCallback(
    (action: LiveAction) => {
      switch (action) {
        case 'toggle':
        case 'retry':
          void session.toggle()
          return
        case 'addKey':
          openSettings(navigation, 'Key')
          return
        case 'allowMic':
          void session.allowMicrophone()
          return
        case 'openSettings':
          openSystemSettings()
          return
        case 'openBluetooth':
          Linking.openURL('App-prefs:Bluetooth').catch(openSystemSettings)
          return
      }
    },
    [navigation, session],
  )

  const onControl = useCallback(() => run(session.view.get().control.action), [run, session])
  const subscribeLevels = useCallback(
    (set: (levels: readonly number[] | number) => void) => session.subscribeLevel((level) => set(meterLevels(level))),
    [session],
  )

  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => {
    setSheet({ text: word.text, word, source: { line, speaker: line.source === 'owner' ? 'You' : speakerName('S1') } })
  }, [])
  const onWordLongPress = useCallback((word: LineWord) => core.markKnown(word.text), [])
  const onSuggestionWordPress = useCallback((word: LineWord, _suggestion: SuggestionData) => setSheet({ text: word.text, word }), [])
  const closeSheet = useCallback(() => setSheet(null), [])
  const onScrolledBack = useCallback(() => setFollowing(false), [])
  const followLatest = useCallback(() => setFollowing(true), [])

  const openLearn = useCallback(() => openRoute(navigation, 'Learn'), [navigation])
  const toggleMenu = useCallback(() => setMenuOpen((open) => !open), [])
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const choose = useCallback(
    (key: string) => {
      setMenuOpen(false)
      if (key === 'Settings') openSettings(navigation)
      else openRoute(navigation, key)
    },
    [navigation],
  )
  const openEarSetting = useCallback(() => openSettings(navigation), [navigation])

  const barBottom = insets.bottom + size.bottomBarLift
  const micNeeded = view.page === 'micNeeded'
  const notice = view.notice

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: color.page }}>
      {micNeeded ? (
        <MicrophoneNeeded />
      ) : (
        <>
          <EarRow session={session} mode={view.ears} onPress={openEarSetting} />
          <View layout={{ flex: 1 }}>
            <Feed
              session={session}
              mode={mode}
              following={following}
              onWordPress={onWordPress}
              onWordLongPress={onWordLongPress}
              onSuggestionWordPress={onSuggestionWordPress}
              onScrolledBack={onScrolledBack}
              onEmptyChange={setEmpty}
            />
            {empty && view.control.state === 'listening' ? <ListeningPlaceholder /> : null}
          </View>
          {!following ? (
            <View layout={{ alignItems: 'center', marginBottom: space.s8 }}>
              <TextButton label="Latest" icon="latest" onPress={followLatest} />
            </View>
          ) : null}
          {notice !== undefined ? (
            <Notice message={notice.message} fix={notice.fix?.label} onFix={() => notice.fix !== undefined && run(notice.fix.action)} />
          ) : null}
        </>
      )}

      <View
        layout={{
          height: size.bottomBarHeight,
          marginBottom: barBottom,
          paddingHorizontal: space.margin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: size.bottomBarGap,
        }}
      >
        <IconButton icon="learn" label="Learn" hit={56} badge={kind === 'native' && !micNeeded ? due : 0} onPress={openLearn} />
        <View layout={{ flex: 1 }}>
          <ListenControl
            state={view.control.state}
            subscribeLevels={subscribeLevels}
            onPress={onControl}
            {...(view.control.label === undefined ? {} : { actionLabel: view.control.label })}
            {...(view.control.icon === undefined ? {} : { actionIcon: view.control.icon })}
          />
        </View>
        <IconButton icon="more" label="More" hit={56} active={menuOpen} onPress={toggleMenu} />
      </View>

      <Menu
        visible={menuOpen}
        items={MENU}
        onChoose={choose}
        onClose={closeMenu}
        right={space.margin}
        bottom={barBottom + size.bottomBarHeight + space.s8}
      />
      <WordSheet target={sheet} onClose={closeSheet} {...(fixture?.sheetSaved ? { forceSaved: true } : {})} />
    </View>
  )
}
