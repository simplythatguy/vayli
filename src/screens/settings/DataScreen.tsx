// Data and privacy (settings-05, settings-08): save clips on or off, saved clips with their size and
// "Delete clips", conversations with their count and "Delete all conversations", and the one privacy
// boundary. Each delete asks first in the confirm sheet (coral Delete, the design system's exception).
// Deleting clips can be undone for 6 s from the snackbar; the files go only after that.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { device } from '../../app/device'
import { ListRow, Snackbar, Switch } from '../../ui'
import { motion, size, space } from '../../theme/tokens'
import { ConfirmSheet } from '../history/ConfirmSheet'
import { useDeps } from '../history/deps'
import { devStateOf, withDevState, type ScreenProps } from '../history/devState'
import { Group, Note, Page, useSetting, useStorage } from './common'
import { bytes, count } from './model'

// Accurate to what leaves the phone: the Live audio, and transcript and search text for meanings, refinement and reply
// suggestions (src/core/gemini.ts). Only with a key; nothing is sent in the demo. Voices are numbers that never leave
// the phone (docs/speaker-id.md §11). The last clause is Google's Gemini API Additional Terms (effective 2026-03-23,
// "Unpaid Services"): on unpaid quota Google uses what is submitted to improve its products, and human reviewers may
// read it; the API is paid only through a Cloud project with active billing.
const boundary = () =>
  `History, clips and your key are kept on this ${device.name}. Google receives the audio while Ting listens, and the text of conversations and searches for translations, meanings and replies. On a key without billing, Google may use it to improve its products, and reviewers may read it.`
const voicesBoundary = () => `Voices Ting learns are kept on this ${device.name} as numbers and never sent.`

interface PendingClips {
  readonly ids: readonly string[]
  readonly paths: readonly string[]
}

function DataScreen({ route }: ScreenProps) {
  const { settings, history, clipFiles, voices } = useDeps()
  const speakers = useSyncExternalStore(voices.subscribe, voices.speakers)
  const voiceCount = speakers.filter((s) => s.status === 'confirmed').length
  const devState = devStateOf(route)
  const insets = useSafeAreaInsets()
  const saveClips = useSetting(settings, 'saveClips')
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const storage = useStorage(history, clipFiles, version)
  const [confirm, setConfirm] = useState<'clips' | 'conversations' | 'voices' | null>(devState === 'deleteConfirm' ? 'conversations' : null)
  const [pending, setPending] = useState<PendingClips | null>(devState === 'clipsDeleted' ? { ids: [], paths: [] } : null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const commit = useCallback(
    (clips: PendingClips) => {
      history.deleteClips(clips.ids)
      void clipFiles.remove(clips.paths)
    },
    [history, clipFiles],
  )

  // Leaving the page within the undo window still deletes.
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current)
      if (pendingRef.current !== null && devState === undefined) commit(pendingRef.current)
    },
    [commit, devState],
  )

  const stats = storage?.stats
  const clipCount = pending !== null ? 0 : (stats?.clipPaths.length ?? 0)
  // Nothing kept shows no value (no "0 B", no "0"): the disabled delete row under it already says there is nothing.
  const clipValue =
    stats === undefined || clipCount === 0
      ? undefined
      : storage?.clipBytes != null && storage.clipBytes > 0
        ? bytes(storage.clipBytes)
        : `${count(clipCount)} ${clipCount === 1 ? 'clip' : 'clips'}`
  const conversations = stats?.conversations ?? 0
  const shown = (n: number) => (n === 0 ? undefined : count(n))

  return (
    <View layout={{ flex: 1 }}>
      <Page title="Data and privacy">
        <Group first>
          {/* The row is the switch for the screen reader ("Save audio clips, switch, On"): a row is one element, so the
              switch inside it is never reached on its own, and a double tap lands on the row, which toggles it. */}
          <ListRow
            title="Save audio clips"
            trailing={<Switch value={saveClips} label="Save audio clips" onChange={(on) => settings.set({ saveClips: on })} />}
            onPress={() => settings.set({ saveClips: !saveClips })}
            a11y={{ label: 'Save audio clips', role: 'switch', state: { checked: saveClips } }}
          />
          <ListRow title="Saved clips" value={clipValue} />
          <ListRow title="Delete clips" leadingIcon="trash" disabled={clipCount === 0} onPress={() => setConfirm('clips')} />
        </Group>
        <Group>
          <ListRow title="Conversations" value={shown(conversations)} />
          <ListRow title="Delete all conversations" leadingIcon="trash" disabled={conversations === 0 && speakers.length === 0} onPress={() => setConfirm('conversations')} />
        </Group>
        {voices.active ? (
          <Group>
            <ListRow title="Voices" value={shown(voiceCount)} />
            <ListRow title="Forget voices" leadingIcon="trash" disabled={speakers.length === 0} onPress={() => setConfirm('voices')} />
          </Group>
        ) : null}
        <Note text={voices.active ? `${boundary()} ${voicesBoundary()}` : boundary()} top={size.groupGap} />
      </Page>
      {pending !== null ? (
        <View layout={{ position: 'absolute', left: space.margin, right: space.margin, bottom: insets.bottom + size.bottomBarLift }}>
          <Snackbar
            message="Clips deleted"
            actionLabel="Undo"
            onAction={() => {
              if (timer.current !== undefined) clearTimeout(timer.current)
              setPending(null)
            }}
          />
        </View>
      ) : null}
      <ConfirmSheet
        visible={confirm === 'clips'}
        title="Delete all clips?"
        message={`${count(clipCount)} ${clipCount === 1 ? 'clip' : 'clips'} will be deleted. The transcripts stay.`}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (stats === undefined) return
          const clips = { ids: stats.clipUtteranceIds, paths: stats.clipPaths }
          setPending(clips)
          if (timer.current !== undefined) clearTimeout(timer.current)
          timer.current = setTimeout(() => {
            commit(clips)
            setPending(null)
          }, motion.snackbarAutoDismiss * 1000)
        }}
      />
      <ConfirmSheet
        visible={confirm === 'conversations'}
        title="Delete all conversations?"
        message={`${count(conversations)} ${conversations === 1 ? 'conversation and its' : 'conversations and their'} clips${voices.active ? ', and the voices Ting learned,' : ''} will be deleted. This can't be undone.`}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void clipFiles.remove(history.removeAll())
          // All data means the voiceprints too (docs/speaker-id.md §11).
          void voices.forgetAll()
        }}
      />
      <ConfirmSheet
        visible={confirm === 'voices'}
        title="Forget all voices?"
        message="Ting learns them again as it hears them. Conversations stay."
        action="Forget"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void voices.forgetAll()
        }}
      />
    </View>
  )
}

export default withDevState(DataScreen)
