// First run (design system 14.9): key → microphone → ear, then straight into listening. Shown once,
// before Live. Each step is one question, a centred composition (section 7) in the space between the
// status bar and the pill (the bottom safe area on the ear step, which has no pill). No step numbers.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Linking } from 'nitro-ui-core'
import { Text, View, useKeyboardInset, useSafeAreaInsets, type TextInputRef } from 'nitro-ui-renderer'
import { checkGeminiKey } from '../../app/geminiKey'
import { useAppNavigation } from '../../app/navigation'
import { requestMicrophonePermission, settings } from '../../app/services'
import type { Ear } from '../../live/types'
import { color, en, size, space } from '../../theme/tokens'
import { haptic, Icon, Pill, TextButton, TextField, usePress } from '../../ui'

export type FirstRunStep = 'key' | 'mic' | 'ear'
/** Development fixtures: first-01 … first-04 plus the error states. */
export type FirstRunFixture = FirstRunStep | 'checking' | 'rejected' | 'offline'

const GET_A_KEY = 'https://aistudio.google.com/apikey'
const COPY = {
  rejected: 'Google rejected this key. Paste a new one.',
  offline: 'No internet. The key is saved and will be checked when you’re online.',
  empty: 'Paste your key into the field.',
} as const

function Title({ text }: { text: string }) {
  return (
    <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={color.ink} textAlign="center" iosRenderer="label">
      {text}
    </Text>
  )
}

/** The block between the top area and the bottom action, centred both ways. */
function Centred({ children }: { children: ReactNode }) {
  return <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin }}>{children}</View>
}

function useFinish() {
  const navigation = useAppNavigation()
  return useCallback(
    (patch: Parameters<typeof settings.set>[0] = {}) => {
      settings.set({ ...patch, firstRunDone: true })
      navigation.reset({ index: 0, routes: [{ name: 'Live' }] })
    },
    [navigation],
  )
}

function KeyStep({ onDone, fixture }: { onDone: () => void; fixture?: FirstRunFixture }) {
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const finish = useFinish()
  const input = useRef<TextInputRef>(null)
  const text = useRef(settings.get().apiKey)
  const [checking, setChecking] = useState(fixture === 'checking')
  const [error, setError] = useState<string | undefined>(fixture === 'rejected' ? COPY.rejected : fixture === 'offline' ? COPY.offline : undefined)

  const onChangeText = useCallback((value: string) => {
    text.current = value
    setError(undefined)
  }, [])

  const paste = useCallback(async () => {
    const key = text.current.trim()
    if (key === '') {
      // NitroUI 0.4.0 has no clipboard API: focus the field so the system Paste menu is one tap away.
      input.current?.focus()
      setError(COPY.empty)
      return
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
    if (result === 'offline') setError(COPY.offline)
    onDone()
  }, [onDone])

  const getKey = useCallback(() => {
    Linking.openURL(GET_A_KEY).catch(() => {})
  }, [])
  const tryDemo = useCallback(() => finish(), [finish])

  return (
    <View layout={{ flex: 1, paddingBottom: Math.max(insets.bottom + size.bottomBarLift, keyboard + space.s8) }}>
      <Centred>
        <Title text="Paste your Gemini key" />
        <View layout={{ alignSelf: 'stretch', marginTop: 28 }}>
          <TextField placeholder="API key" defaultValue={text.current} onChangeText={onChangeText} inputRef={input} />
        </View>
        <View layout={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          {error !== undefined && error !== COPY.offline ? <Icon name="alert" size={18} color={color.error} /> : null}
          <Text
            fontSize={en.secondary.size}
            lineHeight={en.secondary.lineHeight}
            color={error === undefined ? color.inkTertiary : error === COPY.offline ? color.inkSecondary : color.error}
            textAlign="center"
            iosRenderer="label"
          >
            {error ?? 'Stored only on this iPhone.'}
          </Text>
        </View>
        <View layout={{ marginTop: space.s20, flexDirection: 'row', justifyContent: 'center', gap: space.s32 }}>
          <TextButton label="Get a key" onPress={getKey} disabled={checking} />
          <TextButton label="Try the demo" tone="escape" onPress={tryDemo} disabled={checking} />
        </View>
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
  const allow = useCallback(async () => {
    const granted = await requestMicrophonePermission()
    if (granted) onDone()
    else {
      haptic('warning')
      finish() // Live opens in the microphone-needed state
    }
  }, [finish, onDone])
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
  const recognizers = usePress({ onPress: () => onChoose(ear) })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ flex: 1, height: EAR_TARGET, alignItems: 'center', justifyContent: 'center', gap: space.s16 }}
    >
      <Icon name={ear === 'left' ? 'earLeft' : 'earRight'} size={EAR_ICON} color={color.ink} rendering="hierarchical" />
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={color.ink} numberOfLines={1} iosRenderer="core-text">
        {ear === 'left' ? 'Left' : 'Right'}
      </Text>
    </View>
  )
}

function EarStep() {
  const insets = useSafeAreaInsets()
  const finish = useFinish()
  const choose = useCallback(
    (ear: Ear) => {
      haptic('selection')
      finish({ ownerEar: ear })
    },
    [finish],
  )
  // The targets' extra height (176 around a 64 icon and a 34 label) hangs past the centred block, so the
  // visible gap from the title to the symbols is 40.
  const slack = (EAR_TARGET - (EAR_ICON + space.s16 + en.title.lineHeight)) / 2
  return (
    <View layout={{ flex: 1, paddingBottom: insets.bottom }}>
      <Centred>
        <Title text="Which ear is yours?" />
        <View layout={{ alignSelf: 'stretch', flexDirection: 'row', marginTop: space.s40 - slack, marginBottom: -slack }}>
          <EarTarget ear="left" onChoose={choose} />
          <EarTarget ear="right" onChoose={choose} />
        </View>
      </Centred>
    </View>
  )
}

export interface FirstRunScreenProps {
  readonly route?: { readonly params?: { readonly step?: string } }
}

export function FirstRunScreen({ route }: FirstRunScreenProps) {
  const insets = useSafeAreaInsets()
  const requested = __DEV__ ? (route?.params?.step as FirstRunFixture | undefined) : undefined
  const initial: FirstRunStep = requested === 'mic' || requested === 'ear' ? requested : 'key'
  const [step, setStep] = useState<FirstRunStep>(initial)
  useEffect(() => setStep(initial), [initial])
  const toMic = useCallback(() => setStep('mic'), [])
  const finish = useFinish()
  // "Which ear is yours?" only matters when one AirPod each is the chosen mode. The default mode plays
  // English in the owner's AirPod and Chinese from the phone speaker, so first run ends after the microphone.
  const afterMic = useCallback(() => (settings.get().outputMode === 'split' ? setStep('ear') : finish()), [finish])
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: color.page }}>
      {step === 'key' ? <KeyStep onDone={toMic} {...(requested === undefined ? {} : { fixture: requested })} /> : null}
      {step === 'mic' ? <MicStep onDone={afterMic} /> : null}
      {step === 'ear' ? <EarStep /> : null}
    </View>
  )
}
