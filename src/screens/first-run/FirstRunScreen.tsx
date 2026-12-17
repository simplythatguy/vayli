// First run (design system 14.9): key → microphone → ear, then straight into listening. Shown once,
// before Live. Each step is one question, a centred composition (section 7) in the space between the
// status bar and the pill (the bottom safe area on the ear step, which has no pill). No step numbers.
//
// Motion (docs/MOTION.md, "First run and centred statements"): each block comes into focus where it sits,
// the title first and its supporting parts after it; moving on, the block defocuses away and the next one
// resolves in its place. The pill never moves.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { View, useKeyboardInset, useSafeAreaInsets, type TextInputRef } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { device } from '../../app/device'
import { checkGeminiKey, KEY_CHECK_COPY, looksLikeKey } from '../../app/geminiKey'
import { clipboardReader } from '../settings/clipboard'
import { firstRunFinished } from '../../app/firstRun'
import { flushLearning, openExternal, requestMicrophonePermission, settings } from '../../app/services'
import type { Ear } from '../../live/types'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { haptic, Icon, Pill, Reveal, stepOut, TextButton, TextField, usePress, type MotionView } from '../../ui'

export type FirstRunStep = 'key' | 'mic' | 'ear'
/** Development fixtures: first-01 … first-04 plus the error states. */
export type FirstRunFixture = FirstRunStep | 'checking' | 'rejected' | 'offline'

const GET_A_KEY = 'https://aistudio.google.com/apikey'
const COPY = KEY_CHECK_COPY

function Title({ text }: { text: string }) {
  const c = useColors()
  return (
    <Reveal step="message">
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} textAlign="center" iosRenderer="label">
        {text}
      </Text>
    </Reveal>
  )
}

/** The current step's block, so a step can send it away before the next one shows. */
const BlockContext = createContext<{ current: MotionView | null }>({ current: null })

/** Defocuses the current block away, then runs `next` (at once under Reduce Motion). */
function useLeave(): (next: () => void) => void {
  const block = useContext(BlockContext)
  return useCallback(
    (next: () => void) => {
      const ms = stepOut(block.current, 'leave')
      if (ms === 0) next()
      else setTimeout(next, ms)
    },
    [block],
  )
}

/** The block between the top area and the bottom action, centred both ways. */
function Centred({ children }: { children: ReactNode }) {
  const block = useContext(BlockContext)
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin }}>
      {/* Holds the block so it can leave as one; its parts bring themselves into focus. */}
      <Reveal ref={(view) => void (block.current = view)} play={false} layout={{ alignSelf: 'stretch', alignItems: 'center' }}>
        {children}
      </Reveal>
    </View>
  )
}

function useFinish() {
  return useCallback((patch: Parameters<typeof settings.set>[0] = {}) => {
    settings.set({ ...patch, firstRunDone: true })
    flushLearning()
    // The shell swaps to the app's navigator with Live as its root (src/app/firstRun.ts says why not reset).
    firstRunFinished()
  }, [])
}

function KeyStep({ onDone, fixture }: { onDone: () => void; fixture?: FirstRunFixture }) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const finish = useFinish()
  const input = useRef<TextInputRef>(null)
  const leave = useLeave()
  // The checking/error fixtures show a pasted key (a made-up one, never a real key).
  const text = useRef(fixture !== undefined && fixture !== 'key' && fixture !== 'mic' && fixture !== 'ear' ? 'AIzaSyD4••••••••••••••7Qx' : settings.get().apiKey)
  const [checking, setChecking] = useState(fixture === 'checking')
  const [error, setError] = useState<string | undefined>(fixture === 'rejected' ? COPY.rejected : fixture === 'offline' ? COPY.offline : undefined)

  const onChangeText = useCallback((value: string) => {
    text.current = value
    setError(undefined)
  }, [])

  const paste = useCallback(async () => {
    let key = text.current.trim()
    if (key === '') {
      // An empty field: take the key from the clipboard. Nothing usable there: focus the field instead.
      const read = clipboardReader()
      const pasted = read === null ? '' : ((await read())?.trim() ?? '')
      if (!looksLikeKey(pasted)) {
        input.current?.focus()
        setError(COPY.noKey)
        return
      }
      input.current?.setText(pasted)
      text.current = pasted
      key = pasted
    }
    setChecking(true)
    setError(undefined)
    const result = await checkGeminiKey(key)
    setChecking(false)
    if (result === 'rejected') {
      haptic('warning')
      setError(COPY.rejected)
      return
    }
    settings.set({ apiKey: key })
    if (result === 'offline') {
      // Say so before moving on: the key is kept and checked later.
      setError(COPY.offline)
      setTimeout(() => leave(onDone), 1600)
      return
    }
    leave(onDone)
  }, [onDone, leave])

  const getKey = useCallback(() => openExternal(GET_A_KEY), [])
  const tryDemo = useCallback(() => leave(() => finish()), [finish, leave])

  return (
    // The keyboard inset is what the keyboard covers of the safe area, so it adds to the bottom inset.
    <View layout={{ flex: 1, paddingBottom: keyboard > 0 ? insets.bottom + keyboard + space.s8 : insets.bottom + size.bottomBarLift }}>
      <Centred>
        <Title text="Paste your Gemini key" />
        <View layout={{ alignSelf: 'stretch', marginTop: 28 }}>
          <TextField placeholder="API key" defaultValue={text.current} onChangeText={onChangeText} inputRef={input} textAlign="center" invalid={error !== undefined && error !== COPY.offline} {...(checking ? { focused: true } : {})} />
        </View>
        <Reveal step="message" order={1} layout={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          {error !== undefined && error !== COPY.offline ? <Icon name="alert" size={18} color={c.error} /> : null}
          <Text
            fontSize={en.secondary.size}
            lineHeight={en.secondary.lineHeight}
            color={error === undefined ? c.inkTertiary : error === COPY.offline ? c.inkSecondary : c.error}
            textAlign="center"
            iosRenderer="label"
          >
            {error ?? `Stored only on this ${device.name}.`}
          </Text>
        </Reveal>
        <Reveal step="message" order={2} layout={{ marginTop: space.s20, flexDirection: 'row', justifyContent: 'center', gap: space.s32 }}>
          <TextButton label="Get a key" onPress={getKey} disabled={checking} />
          <TextButton label="Try the demo" tone="escape" onPress={tryDemo} disabled={checking} />
        </Reveal>
      </Centred>
      <View layout={{ paddingHorizontal: space.margin, flexDirection: 'row' }}>
        <Pill label={checking ? 'Checking' : 'Paste key'} icon="paste" loading={checking} onPress={checking ? undefined : () => void paste()} />
      </View>
    </View>
  )
}

function MicStep({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets()
  const finish = useFinish()
  const leave = useLeave()
  const allow = useCallback(async () => {
    const granted = await requestMicrophonePermission()
    if (granted) leave(onDone)
    else {
      haptic('warning')
      leave(() => finish()) // Live opens in the microphone-needed state
    }
  }, [finish, onDone, leave])
  return (
    <View layout={{ flex: 1, paddingBottom: insets.bottom + size.bottomBarLift }}>
      <Centred>
        <Title text="Allow the microphone" />
      </Centred>
      <View layout={{ paddingHorizontal: space.margin, flexDirection: 'row' }}>
        <Pill label="Allow" icon="mic" onPress={() => void allow()} />
      </View>
    </View>
  )
}

const EAR_TARGET = 176
const EAR_ICON = 64

function EarTarget({ ear, onChoose }: { ear: Ear; onChoose: (ear: Ear) => void }) {
  const c = useColors()
  const recognizers = usePress({ onPress: () => onChoose(ear) })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ flex: 1, height: EAR_TARGET, alignItems: 'center', justifyContent: 'center', gap: space.s16 }}
    >
      <Icon name={ear === 'left' ? 'earLeft' : 'earRight'} size={EAR_ICON} color={c.ink} rendering="hierarchical" />
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
        {ear === 'left' ? 'Left' : 'Right'}
      </Text>
    </View>
  )
}

function EarStep() {
  const insets = useSafeAreaInsets()
  const finish = useFinish()
  const leave = useLeave()
  const choose = useCallback(
    (ear: Ear) => {
      haptic('selection')
      leave(() => finish({ ownerEar: ear }))
    },
    [finish, leave],
  )
  // The targets' extra height (176 around a 64 icon and a 34 label) hangs past the centred block, so the
  // visible gap from the title to the symbols is 40.
  const slack = (EAR_TARGET - (EAR_ICON + space.s16 + en.title.lineHeight)) / 2
  return (
    <View layout={{ flex: 1, paddingBottom: insets.bottom }}>
      <Centred>
        <Title text="Which ear is yours?" />
        <Reveal step="message" order={1} layout={{ alignSelf: 'stretch', flexDirection: 'row', marginTop: space.s40 - slack, marginBottom: -slack }}>
          <EarTarget ear="left" onChoose={choose} />
          <EarTarget ear="right" onChoose={choose} />
        </Reveal>
      </Centred>
    </View>
  )
}

export interface FirstRunScreenProps {
  readonly route?: { readonly params?: { readonly step?: string } }
}

export function FirstRunScreen({ route }: FirstRunScreenProps) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const requested = __DEV__ ? (route?.params?.step as FirstRunFixture | undefined) : undefined
  const initial: FirstRunStep = requested === 'mic' || requested === 'ear' ? requested : 'key'
  const [step, setStep] = useState<FirstRunStep>(initial)
  useEffect(() => setStep(initial), [initial])
  const toMic = useCallback(() => setStep('mic'), [])
  const finish = useFinish()
  // "Which ear is yours?" only matters while one AirPod each is the chosen mode. The default (`auto`) picks
  // by the AirPods in the ears, so first run ends after the microphone.
  const afterMic = useCallback(() => (settings.get().outputMode === 'splitEars' ? setStep('ear') : finish()), [finish])
  const block = useRef<MotionView | null>(null)
  return (
    <BlockContext.Provider value={block}>
      <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: c.page }}>
        {step === 'key' ? <KeyStep key="key" onDone={toMic} {...(requested === undefined ? {} : { fixture: requested })} /> : null}
        {step === 'mic' ? <MicStep key="mic" onDone={afterMic} /> : null}
        {step === 'ear' ? <EarStep key="ear" /> : null}
      </View>
    </BlockContext.Provider>
  )
}
