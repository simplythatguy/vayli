// Motion lab: plays every choreography in docs/MOTION.md on demand, loops a realistic live-caption
// stream, and measures main-thread frame pacing while it runs. Development only, like the Gallery:
// mount it in place of the app root (`registerApp(MotionLab)`). The small grey chrome at the top is lab
// chrome, not part of the design.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from './Text'
import type { Label } from 'nitro-ui-renderer/hybrids'
import { en, readingAid, size, space, zh } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { IconButton } from './IconButton'
import { ListenControl, type ListenState } from './ListenControl'
import type { MeterFrame } from './math'
import { ListRow } from './ListRow'
import { Menu, type MenuItem } from './Menu'
import { stepOut } from './motion/animate'
import { useCountUp } from './motion/hooks'
import { motionKit, type FrameStats, type MotionView } from './motion/native'
import { Reveal } from './motion/Reveal'
import { Pill } from './Pill'
import { usePress } from './press'
import { isReducedMotion, setReducedMotion } from './settings'
import { Sheet } from './Sheet'
import { Snackbar } from './Snackbar'
import { Spinner } from './Spinner'
import { TextButton } from './TextButton'
import { EnglishLine } from './transcript/EnglishLine'
import { PitchLine } from './transcript/PitchLine'
import { RespelledSyllables } from './transcript/ReadingAid'
import { TranscriptLine } from './transcript/TranscriptLine'
import { TranscriptTurn } from './transcript/TranscriptTurn'
import type { LineWord, TranscriptLineData, WordMark } from './transcript/types'
import { LAB_PARAGRAPH, LAB_TURNS, TurnStream } from './labStream'

const SCENES = ['Caption', 'Stress', 'Marks', 'Listen', 'Sheet', 'Message', 'Review', 'Search', 'Press'] as const
type Scene = (typeof SCENES)[number]

// ---------------------------------------------------------------------------------------------
// Lab chrome

function Chip({ label, on, onPress }: { readonly label: string; readonly on?: boolean; readonly onPress: () => void }) {
  const c = useColors()
  const recognizers = usePress({ onPress, scale: false })
  return (
    <View gestureRecognizers={recognizers} layout={{ paddingHorizontal: 8, paddingVertical: 6 }} style={{ cornerRadius: 8 }}>
      <Text fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight="semibold" color={on === true ? c.ink : c.inkQuiet} numberOfLines={1} iosRenderer="core-text">
        {label}
      </Text>
    </View>
  )
}

function Note({ children }: { readonly children: string }) {
  const c = useColors()
  return (
    <Text iosRenderer="label" fontSize={en.meta.size} lineHeight={en.meta.lineHeight} color={c.inkQuiet} layout={{ marginTop: space.s8 }}>
      {children}
    </Text>
  )
}

function formatStats(s: FrameStats): string {
  const f = (n: number) => n.toFixed(1)
  return `${s.frames} frames in ${(s.durationMs / 1000).toFixed(1)} s at ${f(s.expectedMs)} ms · hitches ${s.hitches} · dropped ${s.droppedFrames} · p50 ${f(s.p50Ms)} p95 ${f(s.p95Ms)} p99 ${f(s.p99Ms)} max ${f(s.longestMs)} ms`
}

// ---------------------------------------------------------------------------------------------
// Caption stream (loops) and stress paragraph

function CaptionScene({ stress, run }: { readonly stress: boolean; readonly run: number }) {
  const [turns, setTurns] = useState<TranscriptLineData[]>([])
  const [stats, setStats] = useState<string>('')
  const [generation, setGeneration] = useState(0)
  const page = useRef<MotionView | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const script = stress ? [LAB_PARAGRAPH] : LAB_TURNS
    let turnIndex = 0
    let stream = new TurnStream(`g${generation}t0`, script[0]!, Date.now())
    const done: TranscriptLineData[] = []
    // Realistic pace: a word every 180–320 ms. Stress: every 60 ms (about 16 events a second).
    const pace = () => (stress ? 60 : 180 + Math.random() * 140)
    if (stress) motionKit.startFrameMeter()
    const tick = () => {
      if (cancelled) return
      stream.step()
      setTurns([...done, stream.line()])
      if (!stream.done) {
        timer = setTimeout(tick, pace())
        return
      }
      done.push(stream.line())
      if (stress) {
        setStats(formatStats(motionKit.stopFrameMeter()))
        return
      }
      turnIndex++
      if (turnIndex >= script.length) {
        // Loop: the page leaves, then the conversation starts again.
        timer = setTimeout(() => {
          const ms = stepOut(page.current, 'leave')
          timer = setTimeout(() => !cancelled && setGeneration((g) => g + 1), ms + 400)
        }, 2200)
        return
      }
      timer = setTimeout(() => {
        stream = new TurnStream(`g${generation}t${turnIndex}`, script[turnIndex]!, Date.now())
        tick()
      }, 900)
    }
    timer = setTimeout(tick, 500)
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      if (stress) motionKit.stopFrameMeter()
    }
  }, [stress, run, generation])

  return (
    <View layout={{ flex: 1 }}>
      <Reveal key={`${run}-${generation}`} ref={page} play={false} layout={{ flex: 1 }}>
        {turns.map((line, i) => (
          <TranscriptTurn key={line.id} line={line} mode="soundItOut" spacing={i === turns.length - 1 ? 0 : size.turnGap} />
        ))}
      </Reveal>
      {stats.length > 0 ? <Note>{stats}</Note> : null}
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Word marks: a word changing state, the aid arriving, the dots drawing

const MARK_ORDER: (WordMark | 'partial')[] = ['partial', 'new', 'heard', 'practising', 'known']

function MarksScene({ run }: { readonly run: number }) {
  const [step, setStep] = useState(0)
  useEffect(() => setStep(0), [run])
  const mark = MARK_ORDER[step % MARK_ORDER.length]!
  const words: LineWord[] = useMemo(
    () => [
      { id: 'w0', text: '我', state: 'known', isPartial: false },
      { id: 'w1', text: '做了', state: 'heard', isPartial: false },
      {
        id: 'w2',
        text: '红烧肉',
        state: mark === 'partial' ? 'new' : mark,
        aid: LAB_TURNS[1]!.words[2]!.aid,
        isPartial: mark === 'partial',
        trailing: '。',
      },
    ],
    [mark],
  )
  return (
    <View>
      <TranscriptLine words={words} mode="soundItOut" />
      <View layout={{ flexDirection: 'row', gap: 16, marginTop: space.s24 }}>
        <TextButton label={`Next: ${MARK_ORDER[(step + 1) % MARK_ORDER.length]}`} onPress={() => setStep((n) => n + 1)} />
      </View>
      <Note>{`Now: ${mark}`}</Note>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Listen control: every state, with a speech-like input level

const LISTEN_STATES: ListenState[] = ['listening', 'connecting', 'reconnecting', 'paused', 'action']

function ListenScene() {
  const [state, setState] = useState<ListenState>('connecting')
  const [speaking, setSpeaking] = useState(false)
  const subscribe = useCallback(
    (set: (frame: MeterFrame) => void) => {
      if (!speaking) return () => {}
      let t = 0
      const id = setInterval(() => {
        t += 1
        // Syllables at about 5 a second with a slower phrase envelope.
        const envelope = 0.55 + 0.45 * Math.sin(t / 9)
        const syllable = Math.max(0, Math.sin(t / 1.9))
        set({ bands: [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.min(1, envelope * syllable * (0.6 + 0.4 * Math.sin(t / 2 + i * 1.3)) + Math.random() * 0.08))), voice: true })
      }, 33)
      return () => clearInterval(id)
    },
    [speaking],
  )
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: size.bottomBarGap, marginTop: space.s48 }}>
        <IconButton icon="learn" label="Learn" hit={56} badge={12} />
        <ListenControl
          state={state}
          subscribeMeter={subscribe}
          actionLabel="Add your key"
          actionIcon="key"
          onPress={() => setState((s) => (s === 'listening' ? 'paused' : 'listening'))}
        />
        <IconButton icon="more" label="More" hit={56} />
      </View>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: space.s32 }}>
        {LISTEN_STATES.map((s) => (
          <Chip key={s} label={s} on={s === state} onPress={() => setState(s)} />
        ))}
        <Chip label={speaking ? 'speech on' : 'speech off'} on={speaking} onPress={() => setSpeaking((v) => !v)} />
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: space.s32 }}>
        <Pill label="Checking" icon="paste" loading width={180} />
        <Spinner />
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Word sheet and menu over a transcript

const MENU: MenuItem[] = [
  { key: 'phrases', label: 'Phrases', icon: 'phrases' },
  { key: 'history', label: 'History', icon: 'history' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
]

function SheetScene({ snack }: { readonly snack: (message: string) => void }) {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [saved, setSaved] = useState(false)
  const behind = LAB_TURNS.map((t, i) => {
    const s = new TurnStream(`sheet${i}`, t, 0)
    while (!s.done) s.step()
    return s.line()
  })
  return (
    <View layout={{ flex: 1 }}>
      <View layout={{ flex: 1, paddingHorizontal: space.margin }}>
      {behind.map((line) => (
        <TranscriptTurn key={line.id} line={line} mode="soundItOut" onWordPress={() => setOpen(true)} />
      ))}
      <View layout={{ position: 'absolute', bottom: 60, left: space.margin, right: space.margin, flexDirection: 'row', justifyContent: 'space-between' }}>
        <TextButton label="Open sheet" onPress={() => setOpen(true)} />
        <IconButton icon="more" label="More" hit={56} active={menu} onPress={() => setMenu(true)} />
      </View>
      </View>
      <Menu visible={menu} items={MENU} onChoose={(k) => snack(`Chose ${k}`)} onClose={() => setMenu(false)} right={space.margin} bottom={124} />
      <Sheet visible={open} onClose={() => setOpen(false)} label="红烧肉">
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text iosRenderer="label" fontSize={zh.word.size} lineHeight={zh.word.lineHeight} color={c.ink} layout={{ flex: 1 }}>
            红烧肉
          </Text>
          <IconButton icon="replay" label="Play" />
          <IconButton icon="slower" label="Play slowly" />
        </View>
        <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 4 }}>
          <RespelledSyllables
            syllables={LAB_TURNS[1]!.words[2]!.aid!.map((s) => ({ text: s.respelling, tone: s.tone }))}
            ink={c.inkSecondary}
            size="large"
            type={readingAid.inline}
            drawIn
            drawDelay={0.25}
          />
          <Text iosRenderer="label" fontSize={readingAid.inlineSecond.size} lineHeight={readingAid.inlineSecond.lineHeight} color={c.inkTertiary}>
            hóngshāoròu
          </Text>
        </View>
        <Text iosRenderer="label" fontSize={en.meaning.size} lineHeight={en.meaning.lineHeight} color={c.ink} layout={{ marginTop: 16 }}>
          braised pork
        </Text>
        <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
          literally “red-cooked meat”
        </Text>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 32 }}>
          <TextButton label="Mark known" tone="escape" onPress={() => setOpen(false)} />
          <Pill label={saved ? 'Saved' : 'Save'} toggled={saved} onPress={() => setSaved((v) => !v)} />
        </View>
      </Sheet>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Centred statements: first-run steps and single-message states

const STEPS = [
  { title: 'Paste your Gemini key', line: 'Stored only on this iPhone.' },
  { title: 'Allow the microphone', line: undefined },
  { title: 'Which ear is yours?', line: undefined },
  { title: 'Nothing due', line: 'Next review on Tuesday, 9 words' },
] as const

function MessageScene({ run }: { readonly run: number }) {
  const c = useColors()
  const [index, setIndex] = useState(0)
  const [shown, setShown] = useState(0)
  const block = useRef<MotionView | null>(null)
  useEffect(() => {
    setIndex(0)
    setShown((n) => n + 1)
  }, [run])
  const next = () => {
    const ms = stepOut(block.current, 'leave')
    setTimeout(() => {
      setIndex((i) => (i + 1) % STEPS.length)
      setShown((n) => n + 1)
    }, ms)
  }
  const step = STEPS[index]!
  return (
    <View layout={{ flex: 1 }}>
      <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <Reveal key={shown} ref={block} play={false} layout={{ alignItems: 'center' }}>
          <Reveal step="message" order={0}>
            <Text iosRenderer="label" fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} textAlign="center">
              {step.title}
            </Text>
          </Reveal>
          {step.line !== undefined ? (
            <Reveal step="message" order={1} layout={{ marginTop: 6 }}>
              <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} textAlign="center">
                {step.line}
              </Text>
            </Reveal>
          ) : null}
        </Reveal>
      </View>
      <Pill label="Next" onPress={next} />
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Review: answer revealed, next card, tone trace, session end

function ReviewScene({ run }: { readonly run: number }) {
  const c = useColors()
  const [phase, setPhase] = useState<'front' | 'answer' | 'tone' | 'done'>('front')
  const [card, setCard] = useState(0)
  const cardView = useRef<MotionView | null>(null)
  useEffect(() => {
    setPhase('front')
    setCard((c) => c + 1)
  }, [run])
  const nextCard = (to: typeof phase) => {
    const ms = stepOut(cardView.current, 'recede')
    setTimeout(() => {
      setPhase(to)
      setCard((c) => c + 1)
    }, ms)
  }
  const sentence = useMemo(() => {
    const s = new TurnStream('review', LAB_TURNS[2]!, 0)
    while (!s.done) s.step()
    return s.line()
  }, [])
  return (
    <View layout={{ flex: 1 }}>
      <Reveal key={`${card}-${phase}`} ref={cardView} step={phase === 'answer' ? { look: {}, duration: 0, ease: 'settle' } : card === 1 ? 'message' : 'advance'} layout={{ flex: 1 }}>
        {phase === 'front' ? (
          <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <View layout={{ width: 96, height: 96, borderWidth: 2, alignItems: 'center', justifyContent: 'center' }} style={{ borderColor: c.outline, cornerRadius: 48 }}>
              <IconButton icon="replay" label="Play" glyph={32} />
            </View>
            <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} layout={{ marginTop: 14 }}>
              Speaker 2, Tuesday
            </Text>
          </View>
        ) : null}
        {phase === 'answer' ? (
          <View>
            <Reveal step="answer" order={0}>
              <Text iosRenderer="label" fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight="semibold" color={c.inkTertiary}>
                Speaker 2, Tuesday
              </Text>
            </Reveal>
            <Reveal step="answer" order={1}>
              <TranscriptLine words={sentence.words} mode="soundItOut" />
            </Reveal>
            <Reveal step="answer" order={2}>
              <EnglishLine text={sentence.english} />
            </Reveal>
          </View>
        ) : null}
        {phase === 'tone' ? <ToneResult /> : null}
        {phase === 'done' ? <SessionEnd /> : null}
      </Reveal>
      <View layout={{ flexDirection: 'row', gap: 8 }}>
        {phase === 'front' ? (
          <Pill
            label="Show"
            onPress={() => {
              // The front defocuses away, then the answer comes into focus in its place.
              const ms = stepOut(cardView.current, 'leave')
              setTimeout(() => setPhase('answer'), ms)
            }}
          />
        ) : null}
        {phase === 'answer' ? <Pill label="Good" onPress={() => nextCard('tone')} /> : null}
        {phase === 'tone' ? <Pill label="Next" onPress={() => nextCard('done')} /> : null}
        {phase === 'done' ? <Pill label="Done" onPress={() => nextCard('front')} /> : null}
      </View>
    </View>
  )
}

const TONE = [
  { glyph: '你', aid: 'nee', target: 3, said: 2 },
  { glyph: '好', aid: 'how', target: 3, said: 3 },
  { glyph: '谢', aid: 'shyeh', target: 4, said: 4 },
  { glyph: '谢', aid: 'shyeh', target: 5, said: 5 },
]

function ToneResult() {
  const c = useColors()
  return (
    <View layout={{ flex: 1, justifyContent: 'center' }}>
      <View layout={{ flexDirection: 'row', gap: 4 }}>
        {TONE.map((t, i) => (
          <View key={i} layout={{ width: 52, alignItems: 'center', gap: 6 }}>
            <View layout={{ width: 40, height: 22, alignItems: 'center', justifyContent: 'center' }}>
              <View layout={{ position: 'absolute' }} style={{ opacity: 0.45 }}>
                <PitchLine tone={t.target} size="large" color={c.inkQuiet} />
              </View>
              <Reveal step="trace" order={i} delay={0.2}>
                <PitchLine tone={t.said} size="large" color={c.ink} />
              </Reveal>
            </View>
            <Text iosRenderer="label" fontSize={readingAid.syllable.size} lineHeight={readingAid.syllable.lineHeight} color={c.inkSecondary}>
              {t.aid}
            </Text>
            <Text iosRenderer="label" fontSize={zh.live.size} lineHeight={zh.live.lineHeight} color={c.ink}>
              {t.glyph}
            </Text>
            <Reveal step="trace" order={i} delay={0.45} layout={{ height: 18 }}>
              {t.said !== t.target ? (
                <Text iosRenderer="label" fontSize={13} lineHeight={18} color={c.inkTertiary}>
                  you: nee
                </Text>
              ) : null}
            </Reveal>
          </View>
        ))}
      </View>
      <Reveal step="answer" delay={0.9} layout={{ marginTop: 24 }}>
        <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkSecondary}>
          3 of 4 tones. 你 dips, then rises.
        </Text>
      </Reveal>
    </View>
  )
}

const LEARNED = [
  { glyph: '打扫', aid: 'dah-sao', meaning: 'to clean' },
  { glyph: '厨房', aid: 'choo-fahng', meaning: 'kitchen' },
  { glyph: '晚上', aid: 'wahn-shahng', meaning: 'evening' },
  { glyph: '冰箱', aid: 'bing-shyahng', meaning: 'fridge' },
]

function SessionEnd() {
  const c = useColors()
  const count = useRef<Label | null>(null)
  const reviewed = useRef<Label | null>(null)
  useCountUp(count, 4, { delayMs: 150 })
  useCountUp(reviewed, 14, { delayMs: 700 })
  return (
    <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Reveal step="message" layout={{ flexDirection: 'row' }}>
        <Text iosRenderer="label" fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink}>
          You know{' '}
        </Text>
        <Text iosRenderer="label" ref={count} fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} layout={{ minWidth: 16 }} textAlign="center">
          4
        </Text>
        <Text iosRenderer="label" fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink}>
          {' '}more words
        </Text>
      </Reveal>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 20, rowGap: 32, marginTop: 40, width: 300 }}>
        {LEARNED.map((w, i) => (
          <Reveal key={w.glyph} step="wordInOrder" order={i} layout={{ width: 140, alignItems: 'center' }}>
            <Text iosRenderer="label" fontSize={readingAid.ruby.size} lineHeight={readingAid.ruby.lineHeight} color={c.inkTertiary}>
              {w.aid}
            </Text>
            <Text iosRenderer="label" fontSize={zh.wall.size} lineHeight={zh.wall.lineHeight} color={c.ink}>
              {w.glyph}
            </Text>
            <Text iosRenderer="label" fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.inkSecondary}>
              {w.meaning}
            </Text>
          </Reveal>
        ))}
      </View>
      <Reveal step="answer" delay={0.8} layout={{ flexDirection: 'row', marginTop: 40 }}>
        <Text iosRenderer="label" ref={reviewed} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} layout={{ minWidth: 18 }} textAlign="end">
          14
        </Text>
        <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
          {' '}more reviewed. Next review on Tuesday.
        </Text>
      </Reveal>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Search: results arriving as the owner types, a row saved, the two sound controls

const RESULTS = [
  { id: 'r1', zh: '厨房', aid: 'choo-fahng', en: 'kitchen' },
  { id: 'r2', zh: '厨师', aid: 'choo-shr', en: 'cook, chef' },
  { id: 'r3', zh: '厨具', aid: 'choo-jyoo', en: 'kitchenware' },
  { id: 'r4', zh: '下厨', aid: 'shyah-choo', en: 'to cook a meal' },
]

function SearchScene({ run }: { readonly run: number }) {
  const c = useColors()
  const query = 'kitchen'
  const [typed, setTyped] = useState(0)
  const [saved, setSaved] = useState<string | null>(null)
  const [playing, setPlaying] = useState<{ slow: boolean; id: number } | null>(null)
  const savedIcon = useRef<MotionView | null>(null)
  useEffect(() => {
    setTyped(0)
    setSaved(null)
    let n = 0
    const id = setInterval(() => {
      n++
      setTyped(n)
      if (n >= query.length) clearInterval(id)
    }, 140)
    return () => clearInterval(id)
  }, [run])
  const text = query.slice(0, typed)
  // Results narrow as the query grows; rows that stay never replay.
  const results = text.length < 2 ? [] : text.length < 4 ? RESULTS : text.length < 6 ? RESULTS.slice(0, 3) : RESULTS.slice(0, 1).concat(RESULTS.slice(2, 3))
  const play = (slow: boolean) => {
    const id = Date.now()
    setPlaying({ slow, id })
    setTimeout(() => setPlaying((p) => (p?.id === id ? null : p)), slow ? 1600 : 900)
  }
  return (
    <View>
      <View layout={{ height: 56, justifyContent: 'center', borderWidth: 0 }}>
        <Text iosRenderer="label" fontSize={en.body.size} lineHeight={en.body.lineHeight} color={text.length > 0 ? c.ink : c.inkQuiet}>
          {text.length > 0 ? text : 'Search'}
        </Text>
        <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 }} style={{ background: c.ink }} />
      </View>
      {results.map((r, i) => (
        <Reveal key={r.id} step="row" order={i} layout={{ flexDirection: 'row', alignItems: 'center', height: 72 }}>
          <View layout={{ flex: 1 }}>
            <View layout={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
              <Text iosRenderer="label" fontSize={zh.row.size} lineHeight={zh.row.lineHeight} color={c.ink}>
                {r.zh}
              </Text>
              <Text iosRenderer="label" fontSize={readingAid.row.size} lineHeight={readingAid.row.lineHeight} color={c.inkTertiary}>
                {r.aid}
              </Text>
            </View>
            <Text iosRenderer="label" fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTranslation}>
              {r.en}
            </Text>
          </View>
          {saved === r.id ? (
            <Reveal ref={savedIcon} step="stateChange">
              <IconButton icon="check" label="Saved" onPress={() => setSaved(null)} />
            </Reveal>
          ) : (
            <IconButton icon="phrases" label="Save" color={c.inkQuiet} onPress={() => setSaved(r.id)} />
          )}
        </Reveal>
      ))}
      <View layout={{ flexDirection: 'row', justifyContent: 'center', marginTop: space.s32 }}>
        <IconButton icon="replay" label="Play" playback={playing !== null && !playing.slow ? { durationMs: 900, id: playing.id } : undefined} onPress={() => play(false)} />
        <IconButton icon="slower" label="Play slowly" playback={playing?.slow === true ? { durationMs: 1600, id: playing.id } : undefined} onPress={() => play(true)} />
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Press feedback

function PressScene() {
  const [on, setOn] = useState(false)
  return (
    <View layout={{ gap: 16 }}>
      <Pill label="Review 18" width="100%" onPress={() => {}} />
      <Pill label={on ? 'Saved' : 'Save'} width="100%" toggled={on} onPress={() => setOn((v) => !v)} />
      <View layout={{ flexDirection: 'row', gap: 8 }}>
        <IconButton icon="learn" label="Learn" hit={56} badge={3} onPress={() => {}} />
        <IconButton icon="more" label="More" hit={56} onPress={() => {}} />
        <IconButton icon="replay" label="Play" onPress={() => {}} />
      </View>
      <TextButton label="Mark known" tone="escape" onPress={() => {}} />
      <ListRow title="Spelling" value="Sound it out" chevron onPress={() => {}} />
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// The lab

export function MotionLab() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const [scene, setScene] = useState<Scene>('Caption')
  const [run, setRun] = useState(0)
  const [slow, setSlow] = useState(false)
  const [reduced, setReduced] = useState(isReducedMotion())
  const [snack, setSnack] = useState<string | null>(null)

  useEffect(() => {
    motionKit.setAnimationSpeed(slow ? 0.1 : 1)
  }, [slow])

  const body: Record<Scene, () => ReactNode> = {
    Caption: () => <CaptionScene key={`c${run}`} stress={false} run={run} />,
    Stress: () => <CaptionScene key={`s${run}`} stress run={run} />,
    Marks: () => <MarksScene run={run} />,
    Listen: () => <ListenScene />,
    Sheet: () => <SheetScene snack={setSnack} />,
    Message: () => <MessageScene run={run} />,
    Review: () => <ReviewScene run={run} />,
    Search: () => <SearchScene run={run} />,
    Press: () => <PressScene />,
  }

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + space.s12 }} style={{ background: c.page }}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 }}>
        {SCENES.map((s) => (
          <Chip
            key={s}
            label={s}
            on={s === scene}
            onPress={() => {
              setScene(s)
              setRun((r) => r + 1)
            }}
          />
        ))}
        <Chip label="Replay" onPress={() => setRun((r) => r + 1)} />
        <Chip label={slow ? 'Slow ×10' : 'Speed 1×'} on={slow} onPress={() => setSlow((v) => !v)} />
        <Chip
          label={reduced ? 'Reduce Motion' : 'Full motion'}
          on={reduced}
          onPress={() => {
            setReducedMotion(!reduced)
            setReduced(!reduced)
            setRun((r) => r + 1)
          }}
        />
      </View>
      {/* The sheet scene runs edge to edge (a sheet spans the screen); every other scene sits at the margins. */}
      <View
        key={`${scene}-${run}-${reduced ? 1 : 0}`}
        layout={{ flex: 1, paddingHorizontal: scene === 'Sheet' ? 0 : space.margin, paddingTop: space.s24, marginBottom: scene === 'Sheet' ? -(insets.bottom + space.s12) : 0 }}
      >
        {body[scene]()}
      </View>
      {snack !== null ? (
        <View layout={{ position: 'absolute', left: space.margin, right: space.margin, bottom: insets.bottom + 80 }}>
          <Snackbar message={snack} onTimeout={() => setSnack(null)} />
        </View>
      ) : null}
    </View>
  )
}
