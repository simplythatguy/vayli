// Live (design system 14.2): the home screen. The ear band, the transcript, and the bottom bar
// [Learn] [listen control] [⋯]. Everything comes from the engine's real state through the live session;
// captions reach only their own List row, and the meter is pushed to the control without React.
//
// Calm transcript (section 1, "What shows when"; section 10): the ear row shows only for 4 s after the route
// changes and while a guess, a problem or the demo lasts (its band is always reserved); the Learn count hides from
// the first speech of a conversation and returns when paused or after 2 minutes of quiet; the focus is the chunk
// being spoken, the last roommate turn at a pause, and everything while the owner scrolls. One transcript size.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import type { LiveAction, LiveView } from '../../app/liveStatus'
import type { LiveSession, Store, SuggestionData } from '../../app/liveSession'
import { device } from '../../app/device'
import { openRoute, openSettings, useAppNavigation } from '../../app/navigation'
import { ROOMMATE_SPEAKER } from '../../app/liveFeed'
import { DEFAULT_QUICK_VIEW, audioPatch, createSettingsStore, type SettingsStore } from '../../app/settings'
import { createMemorySecureStore } from '../../app/secureStore'
import { audioContext, spotOf, type RouteWithPlaces, type Spot } from '../../app/audioRoute'
import { renamedSpeakers } from '../../app/speakerNames'
import type { LearningCore } from '../../core'
import { appEvents, core, flushLearning, live, openExternal, settings, speakerName, useSetting } from '../../app/services'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import {
  EarStatus,
  Icon,
  closePeek,
  QuickViewRow,
  transcriptView,
  IconButton,
  setTranscriptTextScale,
  ListenControl,
  Menu,
  motionKit,
  Reveal,
  stepOut,
  TextButton,
  usePresence,
  type EarMode,
  type IconName,
  type LineWord,
  type MenuItem,
  type MotionView,
  type TranscriptAck,
  type TranscriptLineData,
} from '../../ui'
import { useTextScale } from '../../platform'
import { RECORD_FIXTURE, RECORD_LAUNCH } from '../../app/devLaunch'
import { lineText } from './wordSheetModel'
import { Feed } from './Feed'
import { SpeakerRename } from './SpeakerRename'
import { createFixtureSession, isLiveFixture, type FixtureScreen } from './fixtures'
import { WordSheet, type WordSheetTarget } from './WordSheet'
import { AudioSheet } from './AudioSheet'

function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}

const PLACES: readonly MenuItem[] = [
  { key: 'Search', label: 'Search', icon: 'search' },
  { key: 'Phrases', label: 'Phrases', icon: 'phrases' },
  { key: 'History', label: 'History', icon: 'history' },
  { key: 'Settings', label: 'Settings', icon: 'settings' },
]

/** The ⋯ menu's first row: where the languages play now, one touch from Settings at the ears (13.9). */
const routeRow = (): Readonly<Record<EarMode, { label: string; icon: IconName }>> => ({
  speaker: { label: `AirPod and ${device.name}`, icon: 'earLeft' },
  englishOnly: { label: `AirPod and ${device.name}`, icon: 'earLeft' },
  split: { label: 'One AirPod each', icon: 'route' },
  both: { label: 'Both ears hear both', icon: 'route' },
  turns: { label: `${device.title}, taking turns`, icon: 'phoneSpeaker' },
  demo: { label: 'Demo conversation', icon: 'phoneSpeaker' },
})

/** A language set to no sound changes what the route row says: the one that plays, or nothing. */
function silentRow(places: { readonly english: Spot; readonly chinese: Spot } | undefined): { label: string; icon: IconName } | undefined {
  if (places === undefined) return undefined
  const en = places.english === 'none'
  const zh = places.chinese === 'none'
  if (en && zh) return { label: 'No sound', icon: 'noSound' }
  if (zh) return { label: 'English only', icon: places.english === 'phone' ? 'phoneSpeaker' : 'earLeft' }
  if (en) return { label: '中文 only', icon: places.chinese === 'phone' ? 'phoneSpeaker' : 'route' }
  return undefined
}

function menuFor(mode: EarMode, places?: { readonly english: Spot; readonly chinese: Spot }): readonly MenuItem[] {
  const row = (mode === 'demo' ? undefined : silentRow(places)) ?? routeRow()[mode]
  return [{ key: 'Route', ...row }, ...PLACES]
}

/** How long the ear row shows after the route changes. */
const EAR_ROW_MS = 4000
const EAR_ROW_LEAVE_MS = 220

function openSystemSettings(): void {
  openExternal('app-settings:')
}

/** One centred line above the bar: a route or connection problem, with its fix (live-08). */
function Notice({ message, fix, onFix }: { message: string; fix?: string; onFix: () => void }) {
  // Keyed by its message where it is used, so a new problem resolves in rather than swapping text in place.
  const c = useColors()
  return (
    <Reveal step="message" layout={{ alignSelf: 'stretch', paddingHorizontal: space.margin, marginBottom: space.s8 }}>
      <View layout={{ alignItems: 'center' }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Icon name="alert" size={18} color={c.error} />
          <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.ink} textAlign="center" iosRenderer="label">
            {message}
          </Text>
        </View>
        {fix !== undefined ? <TextButton label={fix} onPress={onFix} align="center" /> : null}
      </View>
    </Reveal>
  )
}

/** The feed replaced by one centred statement when the microphone is off (live-09). */
function MicrophoneNeeded() {
  const c = useColors()
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin, gap: 6 }}>
      <Reveal step="message">
        <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} textAlign="center" iosRenderer="label">
          Ting can’t hear the room
        </Text>
      </Reveal>
      <Reveal step="message" order={1}>
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} textAlign="center" iosRenderer="label">
          Microphone access is off for Ting.
        </Text>
      </Reveal>
    </View>
  )
}

/** "Listening", centred in the feed until the first line arrives (live-01). */
function ListeningPlaceholder() {
  const c = useColors()
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center' }}
    >
      <Reveal step="message">
        <Text fontSize={en.translation.size} lineHeight={en.translation.lineHeight} color={c.inkQuiet} numberOfLines={1} iosRenderer="core-text">
          Listening
        </Text>
      </Reveal>
    </View>
  )
}

/** A key that changes when where the languages play changes. */
function routeKeyOf(session: LiveSession): string {
  const route = session.snapshot.get().route
  return route === undefined ? '' : `${route.activeMode}|${route.output}|${route.warning}`
}

/**
 * The ear row, in its always-reserved 32 pt band (13.6). It shows for 4 s after the route changes and while
 * the bud count is a guess, the split is impossible or the demo runs; it comes into focus and defocuses away.
 * Subscribed to per-ear activity by itself so Live does not re-render when audio starts or stops.
 */
function EarRow({ session, mode, guessed, onPress, ear, always, reason }: { session: LiveSession; mode: LiveView['ears']; guessed: boolean; onPress: () => void; ear?: 'left' | 'right'; always?: boolean; reason?: string }) {
  const c = useColors()
  const ears = useStore(session.ears)
  const ownerEar = useSetting('ownerEar')
  const correct = useCallback(() => session.correctBuds(), [session])
  const route = useSyncExternalStore(session.snapshot.subscribe, () => session.snapshot.get().route) as RouteWithPlaces | undefined
  // Where each language actually plays (the engine's places, or its mode on an older engine).
  const ctx = audioContext(route, ear ?? ownerEar)
  const places = route === undefined ? undefined : { english: spotOf(ctx.playing.english, ctx), chinese: spotOf(ctx.playing.chinese, ctx) }
  const routeKey = useSyncExternalStore(session.snapshot.subscribe, () => routeKeyOf(session))
  const [recent, setRecent] = useState(false)
  useEffect(() => {
    if (routeKey === '') return
    setRecent(true)
    const timer = setTimeout(() => setRecent(false), EAR_ROW_MS)
    return () => clearTimeout(timer)
  }, [routeKey])
  const visible = always === true || recent || guessed || mode === 'demo' || mode === 'both' || reason !== undefined
  const mounted = usePresence(visible, EAR_ROW_LEAVE_MS)
  const row = useRef<MotionView | null>(null)
  useLayoutEffect(() => {
    if (!visible && mounted) stepOut(row.current, 'leave')
  }, [visible, mounted])
  return (
    <View layout={{ height: size.earStatusHeight }}>
      {mounted ? (
        <Reveal ref={row} step="snackbar">
          {reason !== undefined ? (
            // A blocked reason is the one text the ear row carries (calm transcript 11.9).
            <View layout={{ height: size.earStatusHeight, alignItems: 'center', justifyContent: 'center' }}>
              <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkSecondary} numberOfLines={1}>
                {reason}
              </Text>
            </View>
          ) : (
          <EarStatus
            mode={mode}
            ownerEar={ear ?? ownerEar}
            englishActive={ears.english}
            chineseActive={ears.chinese}
            {...(places === undefined ? {} : { places })}
            onPress={onPress}
            {...(guessed ? { onCorrect: correct } : {})}
          />
          )}
        </Reveal>
      ) : null}
    </View>
  )
}

/** Reviews due now, for the Learn badge. Read when Live gains focus and when a word changes state. */
function useDueCount(learning: LearningCore, enabled: boolean): number {
  const navigation = useAppNavigation()
  const [due, setDue] = useState(() => (enabled ? learning.summary().dueNow : 0))
  useEffect(() => {
    if (!enabled) return
    const read = () => setDue(learning.summary().dueNow)
    read()
    const stopFocus = navigation.addListener('focus', read)
    const stopStates = learning.onWordStateChange(read)
    return () => {
      stopFocus()
      stopStates()
    }
  }, [enabled, navigation, learning])
  return due
}

export interface LiveScreenProps {
  readonly route?: { readonly params?: { readonly fixture?: string } }
}

/**
 * Release recordings only (`RECORD_FIXTURE`): the frame meter runs for the fixture's first 48 s and its numbers show in
 * the top corner afterwards, for the screenshot (docs/MOTION.md, "Measured").
 */
function RecordMeter() {
  const c = useColors()
  const [stats, setStats] = useState('')
  useEffect(() => {
    motionKit.startFrameMeter()
    const timer = setTimeout(() => {
      const s = motionKit.stopFrameMeter()
      setStats(`${s.frames} frames ${(s.durationMs / 1000).toFixed(1)} s · hitches ${s.hitches} · dropped ${s.droppedFrames} · p50 ${s.p50Ms.toFixed(1)} p95 ${s.p95Ms.toFixed(1)} p99 ${s.p99Ms.toFixed(1)} max ${s.longestMs.toFixed(1)} ms`)
    }, 48_000)
    return () => clearTimeout(timer)
  }, [])
  // The app's own clock, in the corner while the meter runs: the screen recorder can drop a stretch of frames under
  // load and keep its timeline continuous, which shows as text "arriving at once". A jump in this clock between two
  // frames says the recording skipped; the app did not.
  const [clock, setClock] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setClock(performance.now() / 1000), 50)
    return () => clearInterval(timer)
  }, [])
  if (stats === '') {
    return (
      <View layout={{ position: 'absolute', top: 60, left: 12 }} isUserInteractionEnabled={false}>
        <Text fontSize={11} lineHeight={14} color={c.accent}>
          {clock.toFixed(2)}
        </Text>
      </View>
    )
  }
  return (
    <View layout={{ position: 'absolute', top: 60, left: 12, right: 12 }} isUserInteractionEnabled={false}>
      <Text fontSize={11} lineHeight={14} color={c.accent}>
        {stats}
      </Text>
    </View>
  )
}

export function LiveScreen({ route }: LiveScreenProps) {
  const fixtureName = __DEV__ || RECORD_LAUNCH !== undefined ? route?.params?.fixture ?? RECORD_FIXTURE : RECORD_FIXTURE
  // Fixtures run on their own memory core, so screenshots never touch the owner's learning data.
  const fixture = useMemo(() => (isLiveFixture(fixtureName) ? createFixtureSession(fixtureName) : undefined), [fixtureName])
  useEffect(() => () => fixture?.session.dispose(), [fixture])
  return (
    <>
      <Live session={fixture?.session ?? live} learning={fixture?.core ?? core} fixture={fixture?.screen} />
      {!__DEV__ && RECORD_FIXTURE !== undefined ? <RecordMeter /> : null}
    </>
  )
}

/** A fixture's Audio choice lives in its own memory store, so screenshots never change the owner's settings. */
function fixtureSettings(fixture: FixtureScreen | undefined): SettingsStore {
  const map = new Map<string, string>()
  const store = createSettingsStore({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v) }, createMemorySecureStore())
  if (fixture?.audio !== undefined) store.set(audioPatch(fixture.audio, 'left'))
  return store
}

function Live({ session, learning, fixture }: { session: LiveSession; learning: LearningCore; fixture: FixtureScreen | undefined }) {
  const c = useColors()
  const audioSettings = useMemo(() => (fixture === undefined ? settings : fixtureSettings(fixture)), [fixture])
  const [audioOpen, setAudioOpen] = useState(fixture?.audioOpen ?? false)
  const closeAudio = useCallback(() => setAudioOpen(false), [])
  const navigation = useAppNavigation()
  const insets = useSafeAreaInsets()
  const view = useStore(session.view)
  // The system text size scales the transcript (capped, TRANSCRIPT_SCALE). A change remounts the feed once.
  const textScale = useTextScale(appEvents)
  setTranscriptTextScale(textScale)
  const snap = useStore(session.snapshot)
  const kind = snap.kind
  const menuOwnerEar = useSetting('ownerEar')
  const menuPlaces = useMemo(() => {
    if (snap.route === undefined) return undefined
    const ctx = audioContext(snap.route as RouteWithPlaces, menuOwnerEar)
    return { english: spotOf(ctx.playing.english, ctx), chinese: spotOf(ctx.playing.chinese, ctx) }
  }, [snap.route, menuOwnerEar])
  const settingAid = useSetting('readingAid')
  // Quick view (14): three toggles at the top of the ⋯ menu; the choice persists and applies to History too.
  const storedView = useSetting('view') ?? DEFAULT_QUICK_VIEW
  const quick = transcriptView(fixture?.view ?? storedView)
  const toggleQuick = useCallback((key: string) => {
    const current = settings.get().view ?? DEFAULT_QUICK_VIEW
    const name = key as keyof typeof current
    settings.set({ view: { ...current, [name]: !current[name] } })
  }, [])
  const quickRow = useMemo(
    () => (
      <QuickViewRow
        toggles={[
          { key: 'sound', label: 'Spelling', word: 'Spelling', icon: 'quickSound', on: quick.sound },
          { key: 'marks', label: 'Word marks', word: 'Marks', icon: 'quickMarks', on: quick.marks },
          { key: 'said', label: 'What was said', word: 'Said', icon: 'quickSaid', on: quick.said },
        ]}
        onToggle={toggleQuick}
      />
    ),
    [quick, toggleQuick],
  )
  const [newChunks, setNewChunks] = useState(0)
  const mode = fixture?.readingAid ?? settingAid
  const due = useDueCount(learning, kind === 'native')
  const activity = useStore(session.activity)

  const [menuOpen, setMenuOpen] = useState(fixture?.menuOpen ?? false)
  const [following, setFollowing] = useState(!(fixture?.scrolledBack ?? false))
  const [empty, setEmpty] = useState(session.feed.size === 0)
  const [sheet, setSheet] = useState<WordSheetTarget | null>(null)
  /** The turn a sheet was opened from: kept in view above the sheet. */
  const [sheetTurn, setSheetTurn] = useState<string | undefined>(undefined)
  const [renaming, setRenaming] = useState<string | undefined>(undefined)

  // Leaving Live (a pushed screen, or the app going quiet behind it): write what was learned.
  useEffect(() => navigation.addListener('blur', flushLearning), [navigation])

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
        setSheetTurn(line.id)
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
          openExternal('App-prefs:Bluetooth', openSystemSettings)
          return
      }
    },
    [navigation, session],
  )

  const onControl = useCallback(() => run(session.view.get().control.action), [run, session])

  const speakerOf = (line: TranscriptLineData) => (line.source === 'owner' ? 'You' : (session.voiceName(line.id) ?? speakerName(ROOMMATE_SPEAKER)))
  const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => {
    setSheet({ text: word.text, word, source: { line, speaker: speakerOf(line) } })
    setSheetTurn(line.id)
  }, [])
  // Tapping the English opens the whole sentence in the sheet's phrase layout (Save phrase).
  const onSentencePress = useCallback((line: TranscriptLineData) => {
    const sentence = lineText(line)
    if (sentence === '') return
    setSheet({ text: sentence, source: { line, speaker: speakerOf(line) } })
    setSheetTurn(line.id)
  }, [])
  // An acknowledgement (11.11): a Chinese one opens the word sheet, an English one the phrase sheet.
  const onAckPress = useCallback((ack: TranscriptAck, line: TranscriptLineData) => {
    closePeek()
    setSheet({ text: ack.text, source: { line, speaker: speakerOf(line) } })
    setSheetTurn(line.id)
  }, [])
  const onSuggestionWordPress = useCallback((word: LineWord, _suggestion: SuggestionData) => setSheet({ text: word.text, word }), [])
  const closeSheet = useCallback(() => {
    setSheet(null)
    setSheetTurn(undefined)
  }, [])
  const onScrolledBack = useCallback(() => setFollowing(false), [])
  // With speaker recognition a rename goes to the turn's voice; without it every roommate turn is speaker S1.
  const onSpeakerPress = useCallback((line: TranscriptLineData) => {
    if (line.source === 'roommate') setRenaming(line.id)
  }, [])
  const finishRename = useCallback((name: string) => {
    const turnId = renaming
    setRenaming(undefined)
    if (turnId !== undefined && session.renameVoice(turnId, name)) return
    const names = settings.get().speakerNames
    const next = renamedSpeakers(names, ROOMMATE_SPEAKER, name)
    if (JSON.stringify(next) !== JSON.stringify(names)) settings.set({ speakerNames: next })
  }, [renaming, session])
  const renameField = useMemo(
    () =>
      renaming === undefined
        ? undefined
        : { lineId: renaming, editor: <SpeakerRename key={renaming} name={session.voiceName(renaming) ?? speakerName(ROOMMATE_SPEAKER)} onDone={finishRename} /> },
    [renaming, finishRename, session],
  )
  const followLatest = useCallback(() => setFollowing(true), [])

  const openLearn = useCallback(() => openRoute(navigation, 'Learn'), [navigation])
  const toggleMenu = useCallback(() => setMenuOpen((open) => !open), [])
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const choose = useCallback(
    (key: string) => {
      setMenuOpen(false)
      if (key === 'Settings') openSettings(navigation)
      else if (key === 'Route') setAudioOpen(true)
      else openRoute(navigation, key)
    },
    [navigation],
  )
  const openEarSetting = useCallback(() => setAudioOpen(true), [])

  const barBottom = insets.bottom + size.bottomBarLift
  const micNeeded = view.page === 'micNeeded'
  const notice = view.notice

  return (
    <View layout={{ flex: 1 }} style={{ background: c.page }}>
      {/* Live comes into focus once, when it first shows (after first run, at launch); never again on return. */}
      <Reveal step="screenContent" layout={{ flex: 1, paddingTop: insets.top }}>
      {micNeeded ? (
        <MicrophoneNeeded />
      ) : (
        <>
          <EarRow
            session={session}
            mode={view.ears}
            guessed={view.budsGuessed}
            onPress={openEarSetting}
            {...(fixture === undefined ? {} : { ear: 'left' as const })}
            {...(fixture?.earRow === true ? { always: true } : {})}
            {...(view.reason === undefined ? {} : { reason: view.reason })}
          />
          <View layout={{ flex: 1 }}>
            <Feed
              key={textScale}
              session={session}
              mode={mode}
              onReturnToLive={followLatest}
              following={following}
              onWordPress={onWordPress}
              onSentencePress={onSentencePress}
              {...(sheetTurn === undefined ? {} : { focusTurnId: sheetTurn })}
              {...(fixture?.holdWord === undefined ? {} : { holdWord: fixture.holdWord })}
              onSuggestionWordPress={onSuggestionWordPress}
              onScrolledBack={onScrolledBack}
              onEmptyChange={setEmpty}
              onSpeakerPress={onSpeakerPress}
              {...(renameField === undefined ? {} : { renaming: renameField })}
              view={quick}
              {...(sheet?.word === undefined ? {} : { pressedWordId: sheet.word.id })}
              onNewChunks={setNewChunks}
              onAckPress={onAckPress}
            />
            {empty && view.control.state === 'listening' ? <ListeningPlaceholder /> : null}
          </View>
          {!following ? (
            <Reveal step="row" layout={{ alignSelf: 'stretch', marginBottom: space.s8 }}>
              <View layout={{ alignItems: 'center' }}>
                <TextButton label={newChunks > 0 ? `${newChunks} new` : 'Latest'} icon="latest" onPress={followLatest} align="center" surface />
              </View>
            </Reveal>
          ) : null}
          {notice !== undefined ? (
            <Notice key={notice.message} message={notice.message} fix={notice.fix?.label} onFix={() => notice.fix !== undefined && run(notice.fix.action)} />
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
        <IconButton icon="learn" label="Learn" hit={56} surface badge={kind === 'native' && !micNeeded && !activity.conversation ? due : 0} onPress={openLearn} />
        <View layout={{ flex: 1, flexDirection: 'row' }}>
          <ListenControl
            state={view.control.state}
            subscribeMeter={session.subscribeMeter}
            onPress={onControl}
            {...(view.control.label === undefined ? {} : { actionLabel: view.control.label })}
            {...(view.control.icon === undefined ? {} : { actionIcon: view.control.icon })}
          />
        </View>
        <IconButton icon="more" label="More" hit={56} surface active={menuOpen} onPress={toggleMenu} />
      </View>

      <Menu
        visible={menuOpen}
        items={menuFor(view.ears, menuPlaces)}
        onChoose={choose}
        onClose={closeMenu}
        top={quickRow}
        right={space.margin}
        bottom={barBottom + size.bottomBarHeight + space.s8}
      />
      {/* The ⋯ button stays in front of the receding page while its menu is open (live-11: its pressed circle shows). */}
      {menuOpen ? (
        <View
          layout={{ position: 'absolute', right: space.margin, bottom: barBottom, height: size.bottomBarHeight, justifyContent: 'center' }}
        >
          <IconButton icon="more" label="More" hit={56} surface active onPress={closeMenu} />
        </View>
      ) : null}
      <WordSheet target={sheet} onClose={closeSheet} {...(fixture?.sheetSaved ? { forceSaved: true } : {})} />
      <AudioSheet visible={audioOpen} onClose={closeAudio} session={session} settings={audioSettings} />
      </Reveal>
    </View>
  )
}
