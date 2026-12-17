// Gemini key (settings-02). The key is pasted, checked with one real cheap request to Google (list one
// model, key in a header), and saved on the device only when Google accepts it, or when the phone is
// offline (then it is checked the next time the engine connects). The page never shows the key itself:
// the field shows its first 8 and last 3 characters with dots between.

import { useEffect, useRef, useState } from 'react'
import { Linking } from 'nitro-ui-core'
import { View, type TextInputRef } from 'nitro-ui-renderer'
import { device } from '../../app/device'
import { checkGeminiKey, KEY_CHECK_COPY, looksLikeKey } from '../../app/geminiKey'
import { Pill, TextButton, TextField } from '../../ui'
import { space } from '../../theme/tokens'
import { ConfirmSheet } from '../history/ConfirmSheet'
import { useDeps } from '../history/deps'
import { devStateOf, withDevState, type ScreenProps } from '../history/devState'
import { clipboardReader } from './clipboard'
import { Note, Page, useSetting } from './common'
import { maskKey } from './model'

const GET_A_KEY = 'https://aistudio.google.com/apikey'
/** What the empty field holds: the shape of a key (every Gemini key starts "AIza"), not its name a second time. */
const KEY_SHAPE = 'AIza…'

type Problem = keyof typeof KEY_CHECK_COPY | null

function KeyScreen({ route }: ScreenProps) {
  const { settings } = useDeps()
  const devState = devStateOf(route)
  const apiKey = useSetting(settings, 'apiKey')
  const [checking, setChecking] = useState(devState === 'keyChecking')
  const [problem, setProblem] = useState<Problem>(
    devState === 'keyRejected' ? 'rejected' : devState === 'keyOffline' ? 'offline' : devState === 'keyNoClipboard' ? 'noKey' : null,
  )
  /** The key being checked or just rejected, shown masked in the field. */
  const [candidate, setCandidate] = useState<string | null>(devState === 'keyRejected' ? 'AIzaSyD4-rejected-fixture-key-xx7Qx' : null)
  const [fieldKey, setFieldKey] = useState(0)
  const [removing, setRemoving] = useState(false)
  const input = useRef<TextInputRef | null>(null)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )

  const check = async (raw: string) => {
    const key = raw.trim()
    setCandidate(key)
    setProblem(null)
    setChecking(true)
    const result = await checkGeminiKey(key)
    if (!alive.current) {
      if (result !== 'rejected') settings.set({ apiKey: key })
      return
    }
    setChecking(false)
    setFieldKey((n) => n + 1)
    if (result === 'rejected') {
      setProblem('rejected')
      return
    }
    settings.set({ apiKey: key })
    setCandidate(null)
    setProblem(result === 'offline' ? 'offline' : null)
  }

  const paste = async () => {
    const read = clipboardReader()
    if (read === null) {
      input.current?.focus()
      return
    }
    const text = (await read())?.trim() ?? ''
    if (!looksLikeKey(text)) {
      setProblem('noKey')
      return
    }
    await check(text)
  }

  const shown = candidate ?? (apiKey.length > 0 ? apiKey : null)
  return (
    <Page
      title="Gemini key"
      footer={<Pill label={checking ? 'Checking' : 'Paste key'} icon="paste" loading={checking} onPress={() => void paste()} />}
    >
      <View layout={{ paddingHorizontal: space.margin, paddingTop: space.s24 }}>
        <TextField
          key={fieldKey}
          inputRef={input}
          name="Gemini key"
          placeholder={shown !== null ? maskKey(shown) : KEY_SHAPE}
          error={problem !== null ? KEY_CHECK_COPY[problem] : undefined}
          onChangeText={(text) => {
            if (!checking && looksLikeKey(text)) void check(text)
          }}
        />
      </View>
      <Note text={`Stored only on this ${device.name}.`} top={space.s24} />
      {/* A text button's label sits at its own edge (its capsule hangs out by its padding), so the row is on the margin. */}
      <View layout={{ marginTop: space.s16, paddingHorizontal: space.margin, flexDirection: 'row', gap: space.s16 }}>
        <TextButton label="Get a key" disabled={checking} onPress={() => void Linking.openURL(GET_A_KEY)} />
        {apiKey.length > 0 ? <TextButton label="Remove key" tone="escape" disabled={checking} onPress={() => setRemoving(true)} /> : null}
      </View>
      <ConfirmSheet
        visible={removing}
        title="Remove the key?"
        message="Live translation stops until you paste a key again."
        action="Remove"
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          settings.set({ apiKey: '' })
          setCandidate(null)
          setProblem(null)
          setFieldKey((n) => n + 1)
        }}
      />
    </Page>
  )
}

export default withDevState(KeyScreen)
