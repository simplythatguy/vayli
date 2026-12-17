// Gallery: every kit component in every state, for checking on the simulator against
// docs/design/mockups/. Development only; not mounted by the app. Mount it in place of the app root:
//   registerApp(Gallery)   (or render <Gallery /> as a screen)
// The small grey captions name what each sample shows; they are Gallery chrome, not part of the design.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, readingAid, size, space, zh, type ReadingAid } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { Badge } from './Badge'
import { EarStatus } from './EarStatus'
import { HeaderRow } from './HeaderRow'
import { Icon } from './Icon'
import { IconButton } from './IconButton'
import { ListenControl, type ListenState } from './ListenControl'
import type { MeterFrame } from './math'
import { ListRow } from './ListRow'
import { Menu, MenuSurface, type MenuItem } from './Menu'
import { Pill } from './Pill'
import { Progress } from './Progress'
import { Segmented } from './Segmented'
import { isReducedMotion, setReducedMotion } from './settings'
import { Sheet, SheetSurface } from './Sheet'
import { Snackbar } from './Snackbar'
import { Spinner } from './Spinner'
import { Switch } from './Switch'
import { TextButton } from './TextButton'
import { TextField } from './TextField'
import { EnglishLine } from './transcript/EnglishLine'
import { PitchLine } from './transcript/PitchLine'
import { RespelledSyllables } from './transcript/ReadingAid'
import { Suggestion } from './transcript/Suggestion'
import { SoundPair, type SoundPairPlaying } from './SoundPair'
import { TranscriptLine } from './transcript/TranscriptLine'
import { TranscriptTurn } from './transcript/TranscriptTurn'
import type { AidSyllable, LineWord, TranscriptLineData, WordMark } from './transcript/types'

// ---------------------------------------------------------------------------------------------
// Sample data. Respellings are placeholders in the new plain-letter style; the learning core owns them.

const A = {
  hongshaorou: [
    { respelling: 'hoong', pinyin: 'hóng', tone: 2 },
    { respelling: 'shaow', pinyin: 'shāo', tone: 1 },
    { respelling: 'roh', pinyin: 'ròu', tone: 4 },
  ],
  bingxiang: [
    { respelling: 'bing', pinyin: 'bīng', tone: 1 },
    { respelling: 'shyahng', pinyin: 'xiāng', tone: 1 },
  ],
  guoqi: [
    { respelling: 'gwoh', pinyin: 'guò', tone: 4 },
    { respelling: 'chee', pinyin: 'qī', tone: 1 },
  ],
  nihao: [
    { respelling: 'nee', pinyin: 'nǐ', tone: 3 },
    { respelling: 'haow', pinyin: 'hǎo', tone: 3 },
  ],
  xiexie: [
    { respelling: 'shyeh', pinyin: 'xiè', tone: 4 },
    { respelling: 'shyeh', pinyin: 'xie', tone: 5 },
  ],
  niunai: [
    { respelling: 'nyoh', pinyin: 'niú', tone: 2 },
    { respelling: 'nai', pinyin: 'nǎi', tone: 3 },
  ],
  shi: [{ respelling: 'shir', pinyin: 'shì', tone: 4 }],
  wode: [
    { respelling: 'waw', pinyin: 'wǒ', tone: 3 },
    { respelling: 'duh', pinyin: 'de', tone: 5 },
  ],
  mingtian: [
    { respelling: 'ming', pinyin: 'míng', tone: 2 },
    { respelling: 'tyen', pinyin: 'tiān', tone: 1 },
  ],
  hewan: [
    { respelling: 'huh', pinyin: 'hē', tone: 1 },
    { respelling: 'wahn', pinyin: 'wán', tone: 2 },
  ],
} satisfies Record<string, AidSyllable[]>

function w(
  id: string,
  text: string,
  state: WordMark | null,
  aid?: readonly AidSyllable[],
  trailing?: string,
  isPartial = false,
): LineWord {
  return { id, text, state, aid, trailing, isPartial }
}

const NOW = Date.UTC(2026, 11, 6, 21, 40)

/** One roommate turn with all four marks, a particle, punctuation and a partial tail. */
const ROOMMATE: TranscriptLineData = {
  id: 't1',
  source: 'roommate',
  speaker: 'Speaker 2',
  words: [
    w('a', '冰箱', 'new', A.bingxiang),
    w('b', '里', 'known'),
    w('c', '的', null),
    { ...w('d', '牛奶', 'heard', A.niunai), spotlight: true, meaning: 'milk' },
    w('e', '是', 'known'),
    { ...w('f', '谁', 'practising', undefined), dots: true },
    w('g', '的', null, undefined, '？'),
    w('h', '快', 'practising'),
    w('i', '过期', 'new', A.guoqi),
    w('j', '了', null, undefined, '。', true),
  ],
  english: 'Whose milk is in the fridge? It’s about to',
  englishPartial: 'expire.',
  startedAt: NOW,
  gloss: { wordId: 'd', meaning: 'milk' },
  glossVisible: true,
}

/** The same turn as two chunks: each sentence with its own English under it. */
const ROOMMATE_CHUNKED: TranscriptLineData = {
  ...ROOMMATE,
  id: 't1c',
  chunks: [
    { id: 't1c#0', words: ROOMMATE.words.slice(0, 7), english: 'Whose milk is in the fridge?', closed: true },
    { id: 't1c#1', words: ROOMMATE.words.slice(7), english: 'It’s about to', englishPartial: 'expire.', closed: false },
  ],
}

const OWNER: TranscriptLineData = {
  id: 't2',
  source: 'owner',
  words: [w('a', '好啊', 'known', undefined, '，'), w('b', '我', 'known'), w('c', '想', 'known'), w('d', '吃', 'known'), w('e', '一点', 'practising', undefined, '。')],
  english: 'Sure, I’d love some.',
  startedAt: NOW,
}

const LONG_AID: TranscriptLineData = {
  id: 't3',
  source: 'roommate',
  speaker: 'Lin',
  words: [w('a', '我', 'known'), w('b', '做了', 'heard'), w('c', '红烧肉', 'new', A.hongshaorou, '，'), w('d', '做', 'heard'), w('e', '多了', 'known', undefined, '。')],
  english: 'I made braised pork, and made too much.',
  startedAt: NOW,
}

const SUGGESTION: LineWord[] = [
  w('a', '是', null, A.shi),
  w('b', '我的', null, A.wode, '，'),
  w('c', '我', null, [{ respelling: 'waw', pinyin: 'wǒ', tone: 3 }]),
  w('d', '明天', null, A.mingtian),
  w('e', '喝完', null, A.hewan, '。'),
]

const SENTENCE: LineWord[] = [
  w('a', '我', 'known'),
  w('b', '做了', 'heard'),
  w('c', '红烧肉', 'new', A.hongshaorou, '，'),
  w('d', '做', 'heard'),
  w('e', '多了', 'known', undefined, '。'),
]

const MODES: readonly { readonly mode: ReadingAid; readonly label: string }[] = [
  { mode: 'soundItOut', label: 'Reading aid: sound it out (band 25)' },
  { mode: 'pinyin', label: 'Reading aid: pinyin (band 18)' },
  { mode: 'both', label: 'Reading aid: both (band 41)' },
  { mode: 'none', label: 'Reading aid: none (band 8)' },
]

const MENU: readonly MenuItem[] = [
  { key: 'phrases', label: 'Phrases', icon: 'phrases' },
  { key: 'history', label: 'History', icon: 'history' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
]

// A simulated caption: words arrive as partial text, then turn final; the line wraps and later turns
// final. Earlier words must never move.
const SCRIPT: readonly LineWord[] = [
  w('s1', '周末', 'new', [
    { respelling: 'joh', pinyin: 'zhōu', tone: 1 },
    { respelling: 'maw', pinyin: 'mò', tone: 4 },
  ]),
  w('s2', '我们', 'known'),
  w('s3', '一起', 'practising'),
  w('s4', '打扫', 'new', [
    { respelling: 'dah', pinyin: 'dǎ', tone: 3 },
    { respelling: 'saow', pinyin: 'sǎo', tone: 3 },
  ]),
  w('s5', '一下', 'known'),
  w('s6', '厨房', 'heard'),
  w('s7', '吧', null, undefined, '。'),
]

// ---------------------------------------------------------------------------------------------
// Gallery chrome

function Caption({ children }: { readonly children: string }) {
  const c = useColors()
  return (
    <Text
      fontSize={en.meta.size}
      lineHeight={en.meta.lineHeight}
      fontWeight={en.meta.weight}
      color={c.inkQuiet}
      layout={{ marginTop: space.s24, marginBottom: space.s8 }}
    >
      {children}
    </Text>
  )
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const c = useColors()
  return (
    <View layout={{ marginTop: space.s40 }}>
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink}>
        {title}
      </Text>
      {children}
    </View>
  )
}

function Row({ children, gap = space.s16 }: { readonly children: ReactNode; readonly gap?: number }) {
  return <View layout={{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: 'wrap' }}>{children}</View>
}

/** Full-bleed wrapper: undoes the page margin for components that pad themselves (rows, ear status). */
function Bleed({ children }: { readonly children: ReactNode }) {
  return <View layout={{ marginHorizontal: -space.margin }}>{children}</View>
}

// ---------------------------------------------------------------------------------------------
// Live demos

function useLevels(active: boolean) {
  return useCallback(
    (set: (frame: MeterFrame) => void) => {
      if (!active) return () => {}
      let t = 0
      const id = setInterval(() => {
        t += 1
        const speaking = Math.floor(t / 30) % 2 === 0
        set({ bands: [0, 1, 2, 3, 4].map((i) => (speaking ? Math.abs(Math.sin(t / 3 + i * 1.3)) * (0.4 + 0.6 * Math.random()) : 0)), voice: speaking })
      }, 33)
      return () => clearInterval(id)
    },
    [active],
  )
}

function CaptionSimulator({ mode }: { readonly mode: ReadingAid }) {
  const [step, setStep] = useState(0)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setStep((s) => (s + 1) % (SCRIPT.length * 2 + 4)), 350)
    return () => clearInterval(id)
  }, [running])

  // Step k: the first ceil(k/2) words exist; every word but the newest is final; past the end all are final.
  const words = useMemo(() => {
    const count = Math.min(SCRIPT.length, Math.ceil(step / 2))
    const allFinal = step >= SCRIPT.length * 2
    return SCRIPT.slice(0, count).map((word, i) => (allFinal || i < count - 1 ? word : { ...word, isPartial: true }))
  }, [step])
  const english = step >= SCRIPT.length * 2 ? 'This weekend let’s clean the kitchen.' : 'This weekend let’s'
  const partial = step >= SCRIPT.length * 2 ? undefined : step > 4 ? 'clean the kitchen' : undefined

  return (
    <View>
      <TranscriptLine words={words} mode={mode} />
      <View layout={{ height: size.chunk.inner }} />
      <EnglishLine text={english} partial={partial} />
      <View layout={{ marginTop: space.s12 }}>
        <TextButton label={running ? 'Stop captions' : 'Simulate captions'} onPress={() => setRunning((r) => !r)} />
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------

export function Gallery() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const [toggled, setToggled] = useState(false)
  const [loading, setLoading] = useState(false)
  const [listen, setListen] = useState<ListenState>('listening')
  const [ear, setEar] = useState<'left' | 'right'>('left')
  const [english, setEnglish] = useState(false)
  const [reduced, setReduced] = useState(isReducedMotion())
  const [sheet, setSheet] = useState(false)
  const [menu, setMenu] = useState(false)
  const [aidMode, setAidMode] = useState<ReadingAid>('soundItOut')
  const [lastTap, setLastTap] = useState('Tap or long-press a word')
  // The sound pair's playing state: the line under the glyph runs for a made-up clip length.
  const [pairPlaying, setPairPlaying] = useState<SoundPairPlaying | undefined>(undefined)
  const playPair = useCallback((slow: boolean) => {
    const durationMs = slow ? 1600 : 900
    const id = Date.now()
    setPairPlaying({ slow, durationMs, id })
    setTimeout(() => setPairPlaying((now) => (now?.id === id ? undefined : now)), durationMs)
  }, [])
  const liveLevels = useLevels(listen === 'listening')

  const onWordPress = useCallback((word: LineWord) => setLastTap(`Tapped ${word.text}`), [])
  const onPeek = useCallback((word: LineWord | null) => setLastTap(word === null ? 'Peek closed' : `Holding ${word.text}`), [])
  const interactive = useMemo<TranscriptLineData>(() => ({ ...LONG_AID, id: 'tap', words: LONG_AID.words.map((x) => (x.text === '红烧肉' ? { ...x, meaning: 'braised pork' } : x)) }), [])

  return (
    <View layout={{ flex: 1 }} style={{ background: c.page }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{ paddingTop: insets.top, paddingBottom: insets.bottom + space.s64, paddingHorizontal: space.margin }}
        >
          <Bleed>
            <HeaderRow title="Gallery" onBack={() => {}} trailing={{ icon: 'search', label: 'Search', onPress: () => {} }} insetTop={false} />
          </Bleed>

          {/* ------------------------------------------------------------------ transcript */}
          <Section title="Transcript">
            <Caption>Calm: plain text, the spotlight (牛奶) in accent, practising dots on first appearance, partial tail, the gloss</Caption>
            <TranscriptTurn line={ROOMMATE} mode="soundItOut" />
            <Caption>The same turn in chunks: each sentence with its own English</Caption>
            <TranscriptTurn line={ROOMMATE_CHUNKED} mode="soundItOut" />
            <Caption>Owner turn: English first (quieter), then Chinese; no "You"</Caption>
            <TranscriptTurn line={OWNER} mode="soundItOut" />
            <Caption>Tap a word; hold one (0.35 s) for its peek: 红烧肉 held</Caption>
            <TranscriptTurn line={interactive} mode="soundItOut" onWordPress={onWordPress} onPeek={onPeek} holdWord="红烧肉" />
            <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
              {lastTap}
            </Text>
            {MODES.map(({ mode, label }) => (
              <View key={mode}>
                <Caption>{label}</Caption>
                <TranscriptTurn line={ROOMMATE} mode={mode} spacing={0} />
              </View>
            ))}
            <Caption>Live captions: words arrive partial, then final; earlier words must not move</Caption>
            <Segmented
              options={[
                { value: 'soundItOut', label: 'Sound' },
                { value: 'pinyin', label: 'Pinyin' },
                { value: 'both', label: 'Both' },
                { value: 'none', label: 'None' },
              ]}
              value={aidMode}
              onChange={setAidMode}
            />
            <CaptionSimulator mode={aidMode} />
            <Caption>Reply suggestion (lightbulb only, quiet aid over every word)</Caption>
            <Suggestion
              words={SUGGESTION}
              english="It’s mine, I’ll finish it tomorrow."
              mode="soundItOut"
              onWordPress={onWordPress}
              onPlay={playPair}
              {...(pairPlaying === undefined ? {} : { playing: pairPlaying })}
            />
            <Caption>Speaker name tappable (rename in place on Live)</Caption>
            <TranscriptTurn line={ROOMMATE} mode="none" spacing={0} onSpeakerPress={() => setLastTap('speaker name')} />
            <Caption>Word sheet sentence: target word in ink with a solid underline</Caption>
            <TranscriptLine words={SENTENCE} mode="none" variant="sentence" highlightId="c" onWordPress={onWordPress} />
          </Section>

          {/* ------------------------------------------------------------------ pitch lines */}
          <Section title="Pitch lines">
            <Caption>Ruby 10 × 5: tones 1, 2, 3, 4, neutral (accent, then tertiary)</Caption>
            <Row gap={space.s24}>
              {[1, 2, 3, 4, 5].map((tone) => (
                <View key={tone} layout={{ alignItems: 'center', gap: space.s4 }}>
                  <PitchLine tone={tone} color={c.accent} />
                  <PitchLine tone={tone} color={c.inkTertiary} />
                </View>
              ))}
            </Row>
            <Caption>Large 16 × 8 (speaking cards, word sheet): tones 1, 2, 3, 4, neutral</Caption>
            <Row gap={space.s24}>
              {[1, 2, 3, 4, 5].map((tone) => (
                <PitchLine key={tone} tone={tone} size="large" color={c.inkSecondary} />
              ))}
            </Row>
            <Caption>Respelling with pitch lines, ruby and large</Caption>
            <RespelledSyllables syllables={A.hongshaorou.map((s) => ({ text: s.respelling, tone: s.tone }))} ink={c.accent} />
            <View layout={{ height: space.s12 }} />
            <RespelledSyllables
              syllables={A.xiexie.map((s) => ({ text: s.respelling, tone: s.tone }))}
              ink={c.inkSecondary}
              size="large"
              type={readingAid.inline}
            />
          </Section>

          {/* ------------------------------------------------------------------ live controls */}
          <Section title="Listen control">
            <Caption>Listening (live levels), tap toggles paused</Caption>
            <Row gap={space.s8}>
              <IconButton icon="learn" label="Learn" hit={56} badge={12} onPress={() => {}} />
              <ListenControl
                state={listen}
                subscribeMeter={liveLevels}
                onPress={() => setListen((s) => (s === 'paused' ? 'listening' : 'paused'))}
              />
              <IconButton icon="more" label="More" hit={56} active={menu} onPress={() => setMenu(true)} />
            </Row>
            <Caption>Static levels, quiet, connecting, reconnecting, paused, add key, allow microphone, pressed</Caption>
            <View layout={{ gap: space.s12 }}>
              <ListenControl state="listening" meter={{ bands: [0.2, 0.7, 1, 0.5, 0.1], voice: true }} />
              <ListenControl state="listening" />
              <ListenControl state="connecting" />
              <ListenControl state="reconnecting" />
              <ListenControl state="paused" />
              <ListenControl state="action" actionLabel="Add your key" actionIcon="key" />
              <ListenControl state="action" actionLabel="Allow microphone" actionIcon="mic" />
              <ListenControl state="listening" forcePressed />
            </View>
          </Section>

          <Section title="Ear status">
            <Caption>Split, owner left: both playing / English only / nothing</Caption>
            <Bleed>
              <EarStatus mode="split" ownerEar="left" englishActive chineseActive />
              <EarStatus mode="split" ownerEar="left" englishActive chineseActive={false} />
              <EarStatus mode="split" ownerEar="left" englishActive={false} chineseActive={false} />
            </Bleed>
            <Caption>Owner right, Chinese playing; both ears English; split impossible; demo</Caption>
            <Bleed>
              <EarStatus mode="split" ownerEar="right" englishActive={false} chineseActive />
              <EarStatus mode="speaker" ownerEar="left" englishActive chineseActive={false} />
              <EarStatus mode="speaker" ownerEar="left" englishActive={false} chineseActive={false} onCorrect={() => {}} />
              <EarStatus mode="turns" ownerEar="left" englishActive={false} chineseActive />
              <EarStatus mode="both" ownerEar="left" englishActive chineseActive />
              <EarStatus mode="demo" ownerEar="left" englishActive={false} chineseActive={false} />
            </Bleed>
          </Section>

          {/* ------------------------------------------------------------------ buttons */}
          <Section title="Pills">
            <Caption>Primary, with icon, pressed</Caption>
            <View layout={{ gap: space.s12 }}>
              <Pill label="Review 18" onPress={() => {}} />
              <Pill label="Paste key" icon="paste" onPress={() => {}} />
              <Pill label="Show" forcePressed />
            </View>
            <Caption>Loading (tap), toggle Save ↔ Saved (tap), destructive, disabled</Caption>
            <View layout={{ gap: space.s12 }}>
              <Pill
                label={loading ? 'Checking' : 'Paste key'}
                icon="paste"
                loading={loading}
                onPress={() => {
                  setLoading(true)
                  setTimeout(() => setLoading(false), 2500)
                }}
              />
              <Pill label={toggled ? 'Saved' : 'Save'} toggled={toggled} onPress={() => setToggled((t) => !t)} />
              <Pill label="Saved" toggled forcePressed />
              <Pill label="Delete" destructive onPress={() => {}} />
              <Pill label="Next" disabled />
            </View>
            <Caption>Actions row: text button, then the pill filling the rest</Caption>
            <Row>
              <TextButton label="Mark known" tone="escape" onPress={() => {}} />
              <Pill label="Save" onPress={() => {}} />
            </Row>
          </Section>

          <Section title="Icon buttons">
            <Caption>Bar (56) with badge, 99+, default, active (menu open), pressed, disabled, 48 back</Caption>
            <Row gap={space.s8}>
              <IconButton icon="learn" label="Learn" hit={56} badge={12} />
              <IconButton icon="learn" label="Learn" hit={56} badge={140} />
              <IconButton icon="more" label="More" hit={56} />
              <IconButton icon="more" label="More" hit={56} active />
              <IconButton icon="replay" label="Play Lin saying it" forcePressed />
              <IconButton icon="replay" label="Play Lin saying it" disabled />
              <IconButton icon="back" label="Back" glyph={22} />
            </Row>
          </Section>

          <Section title="Sound pair">
            <Caption>Regular (52 × 48 hits, no gap), playing slowly, quiet ink, disabled, large (72)</Caption>
            <Row gap={space.s16}>
              <SoundPair label="饺子" onPlay={playPair} {...(pairPlaying === undefined ? {} : { playing: pairPlaying })} />
              <SoundPair label="饺子" playing={{ slow: true, durationMs: 60000, id: 'gallery' }} />
              <SoundPair label="饺子" ink={c.inkSecondary} />
              <SoundPair label="饺子" disabled />
            </Row>
            <SoundPair label="饺子" size="large" onPlay={playPair} />
          </Section>

          <Section title="Text buttons">
            <Caption>Action, escape, with icon, pressed, disabled</Caption>
            <Row gap={space.s24}>
              <TextButton label="Get a key" />
              <TextButton label="Try the demo" tone="escape" />
              <TextButton label="Latest" icon="latest" />
              <TextButton label="Fix" forcePressed />
              <TextButton label="Undo" disabled />
            </Row>
          </Section>

          {/* ------------------------------------------------------------------ surfaces */}
          <Section title="Sheet">
            <Caption>Surface in place over a dimmed page (open the real sheet below)</Caption>
            <Bleed>
              <View>
                <View layout={{ paddingHorizontal: space.margin, paddingVertical: space.s16 }}>
                  <TranscriptTurn line={LONG_AID} mode="soundItOut" spacing={space.s16} />
                </View>
                <View layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} style={{ background: c.scrim }} />
                <SheetSurface>
                  <WordSheetSample onWordPress={onWordPress} toggled={toggled} onSave={() => setToggled((t) => !t)} />
                </SheetSurface>
              </View>
            </Bleed>
            <View layout={{ marginTop: space.s12 }}>
              <TextButton label="Open sheet" onPress={() => setSheet(true)} />
            </View>
          </Section>

          <Section title="Menu">
            <Caption>Surface with the middle row pressed; tap ⋯ beside the listen control for the live one</Caption>
            <MenuSurface items={MENU} onChoose={() => {}} pressedKey="history" />
          </Section>

          <Section title="Snackbar">
            <Caption>With an action, without</Caption>
            <View layout={{ gap: space.s12 }}>
              <Snackbar message="Clips deleted" actionLabel="Undo" onAction={() => {}} static />
              <Snackbar message="Saved to phrases" static />
            </View>
          </Section>

          {/* ------------------------------------------------------------------ settings */}
          <Section title="List rows">
            <Caption>Value with chevron, segmented, switch, two lines, leading icon, disabled, pressed, Chinese</Caption>
            <Bleed>
              <ListRow title="Gemini key" value="•••• 7Qx" chevron onPress={() => {}} />
              <ListRow
                title="Your ear"
                trailing={
                  <Segmented
                    options={[
                      { value: 'left', label: 'Left' },
                      { value: 'right', label: 'Right' },
                    ]}
                    value={ear}
                    onChange={setEar}
                  />
                }
              />
              <ListRow title="Save audio clips" trailing={<Switch value={english} onChange={setEnglish} label="Save audio clips" />} />
              <ListRow
                title="Reduce motion (kit setting)"
                trailing={
                  <Switch
                    value={reduced}
                    onChange={(v) => {
                      setReducedMotion(v)
                      setReduced(v)
                    }}
                    label="Reduce motion"
                  />
                }
              />
              <ListRow title="Speaker 2" subtitle="Heard today" onPress={() => {}} />
              <ListRow title="Delete all conversations" leadingIcon="trash" onPress={() => {}} />
              <ListRow title="Delete clips" leadingIcon="trash" disabled onPress={() => {}} />
              <ListRow title="Latency" value="0.62 s behind" chevron forcePressed />
              <ListRow title="冰箱里的牛奶是谁的？" titleLang="zh" subtitle="Lin and Speaker 2, 14 min" onPress={() => {}} />
            </Bleed>
            <Caption>Option rows: selected, unselected with value</Caption>
            <Bleed>
              <ListRow title="Sound it out" value="shyeh-shyeh" selected onPress={() => {}} />
              <ListRow title="Pinyin" value="xièxie" selected={false} onPress={() => {}} />
              <ListRow title="HSK 2" value="300" selected onPress={() => {}} />
            </Bleed>
          </Section>

          <Section title="Switch">
            <Caption>Off, on, pressed off, pressed on, disabled</Caption>
            <Row gap={space.s24}>
              <Switch value={false} onChange={() => {}} label="Off" />
              <Switch value onChange={() => {}} label="On" />
              <Switch value={false} onChange={() => {}} label="Pressed" forcePressed />
              <Switch value onChange={() => {}} label="Pressed" forcePressed />
              <Switch value={false} onChange={() => {}} label="Disabled" disabled />
            </Row>
          </Section>

          <Section title="Text field">
            <Caption>Placeholder only, labelled with reveal icon, focused, error</Caption>
            <View layout={{ gap: space.s24 }}>
              <TextField placeholder="API key" supporting="Stored only on this iPhone." />
              <TextField placeholder="API key" supporting="Stored only on this iPhone." textAlign="center" />
              <TextField label="API key" defaultValue="AIzaSyD4•••••••••••••7Qx" trailingIcon="reveal" trailingLabel="Show key" />
              <TextField label="Name" defaultValue="Lin" focused />
              <TextField label="API key" defaultValue="AIzaSyD4•••••••••••••7Qx" error="Google rejected this key. Paste a new one." />
            </View>
          </Section>

          <Section title="Progress, badge, spinner">
            <Caption>0 of 18, 4 of 18, 18 of 18</Caption>
            <View layout={{ gap: space.s16 }}>
              <Progress done={0} total={18} label="Review progress" />
              <Progress done={4} total={18} label="Review progress" />
              <Progress done={18} total={18} label="Review progress" />
            </View>
            <Caption>Badge: 1, 12, 99+, 0 (hidden)</Caption>
            <Row>
              <Badge count={1} />
              <Badge count={12} />
              <Badge count={120} />
              <Badge count={0} />
            </Row>
            <Caption>Spinner on the page, in a pill</Caption>
            <Row gap={space.s24}>
              <Spinner delayMs={0} />
              <View layout={{ width: 200 }}>
                <Pill label="Connecting" loading width={200} />
              </View>
            </Row>
          </Section>

          <Section title="Icons">
            <Caption>Every symbol in tokens.icon (real SF Symbols; empty boxes on Android)</Caption>
            <Row gap={space.s16}>
              {(
                [
                  'back', 'learn', 'more', 'phrases', 'history', 'settings', 'search', 'close', 'play', 'replay',
                  'slower', 'mic', 'micOff', 'stop', 'retry', 'check', 'suggestion', 'earLeft', 'earRight', 'route',
                  'alert', 'key', 'trash', 'latest', 'reveal', 'conceal', 'paste', 'forward',
                ] as const
              ).map((name) => (
                <Icon key={name} name={name} color={name === 'alert' ? c.error : c.ink} />
              ))}
            </Row>
          </Section>
        </ScrollViewContent>
      </ScrollView>

      <Menu visible={menu} items={MENU} onChoose={() => {}} onClose={() => setMenu(false)} right={space.margin} bottom={insets.bottom + 100} />
      <Sheet visible={sheet} onClose={() => setSheet(false)} label="红烧肉">
        <WordSheetSample onWordPress={onWordPress} toggled={toggled} onSave={() => setToggled((t) => !t)} />
      </Sheet>
    </View>
  )
}

/** Word-sheet content built from kit parts, to check the sheet against sheet-01-word / sheet-02-word-saved. */
function WordSheetSample({
  onWordPress,
  toggled,
  onSave,
}: {
  readonly onWordPress: (word: LineWord) => void
  readonly toggled: boolean
  readonly onSave: () => void
}) {
  const c = useColors()
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text fontSize={zh.word.size} lineHeight={zh.word.lineHeight} color={c.ink} layout={{ flex: 1 }}>
          红烧肉
        </Text>
        <IconButton icon="replay" label="Play Lin saying it" />
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s12, flexWrap: 'wrap' }}>
        <RespelledSyllables
          syllables={A.hongshaorou.map((s) => ({ text: s.respelling, tone: s.tone }))}
          ink={c.inkSecondary}
          size="large"
          type={readingAid.inline}
        />
        <Text fontSize={readingAid.inlineSecond.size} lineHeight={readingAid.inlineSecond.lineHeight} color={c.inkTertiary}>
          hóngshāoròu
        </Text>
      </View>
      <Text fontSize={en.meaning.size} lineHeight={en.meaning.lineHeight} color={c.ink} layout={{ marginTop: space.s16 }}>
        braised pork
      </Text>
      <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
        literally “red-cooked meat”
      </Text>
      <Text
        fontSize={en.meta.size}
        lineHeight={en.meta.lineHeight}
        fontWeight={en.meta.weight}
        color={c.inkTertiary}
        layout={{ marginTop: size.turnGap, marginBottom: space.s4 }}
      >
        Lin, 21:40
      </Text>
      <TranscriptLine words={SENTENCE} mode="none" variant="sentence" highlightId="c" onWordPress={onWordPress} />
      <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTranslation}>
        I made braised pork, and made too much.
      </Text>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.s16, marginTop: space.s32 }}>
        <TextButton label="Mark known" tone="escape" />
        <Pill label={toggled ? 'Saved' : 'Save'} toggled={toggled} onPress={onSave} />
      </View>
    </View>
  )
}
