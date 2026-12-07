// Speakers (settings-03): the people Ting has learned to tell apart, passively, most recently heard
// first. Tap a name to edit it in place; the name is saved as typed and editing ends when the keyboard
// goes away. Clearing a name returns it to "Speaker N".

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { View, useKeyboardInset, type TextInputRef } from 'nitro-ui-renderer'
import { ListRow, TextField } from '../../ui'
import { size, space } from '../../theme/tokens'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { CentredStatement } from '../history/rows'
import { defaultSpeakerName } from '../history/model'
import { Group, Page, useDeferred, useSetting } from './common'
import { listSpeakers, renameSpeaker } from './model'

function SpeakersScreen(_: ScreenProps) {
  const { settings, history, now } = useDeps()
  const names = useSetting(settings, 'speakerNames')
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  // Names are left out of the dependencies on purpose: renaming must not reorder or rescan the list.
  const speakers = useDeferred(() => listSpeakers({ days: history.days, byDay: history.visibleOn }, () => true, {}, now()), [version])
  const [editing, setEditing] = useState<string | null>(null)
  const field = useRef<TextInputRef | null>(null)

  const keyboard = useKeyboardInset()
  const wasUp = useRef(false)
  useEffect(() => {
    if (editing === null) return
    if (keyboard > 0) wasUp.current = true
    else if (wasUp.current) {
      wasUp.current = false
      setEditing(null)
    }
  }, [keyboard, editing])
  useEffect(() => {
    if (editing !== null) field.current?.focus()
  }, [editing])

  if (speakers !== undefined && speakers.length === 0) {
    return (
      <Page title="Speakers" centred>
        <CentredStatement text="No speakers yet" />
      </Page>
    )
  }

  return (
    <Page title="Speakers">
      <Group>
        {(speakers ?? []).map((speaker) =>
          speaker.id === editing ? (
            <View key={speaker.id} layout={{ minHeight: size.rowTwo, paddingHorizontal: space.margin, justifyContent: 'center' }}>
              <TextField
                inputRef={field}
                defaultValue={names[speaker.id] ?? ''}
                placeholder={defaultSpeakerName(speaker.id)}
                focused
                onChangeText={(text) => settings.set({ speakerNames: renameSpeaker(settings.get().speakerNames, speaker.id, text) })}
              />
            </View>
          ) : (
            <ListRow
              key={speaker.id}
              title={names[speaker.id] ?? defaultSpeakerName(speaker.id)}
              subtitle={speaker.heard}
              onPress={() => setEditing(speaker.id)}
            />
          ),
        )}
      </Group>
    </Page>
  )
}

export default withDevState(SpeakersScreen)
