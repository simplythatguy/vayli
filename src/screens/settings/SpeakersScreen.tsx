// Speakers (settings-03): the people Ting has learned to tell apart, passively, most recently heard
// first. Tap a name to edit it in place; the name is saved as typed and editing ends when the keyboard
// goes away. Clearing a name returns it to "Speaker N".
//
// Long press (14.8): "Merge with…" when two voices are one person (the voices then share one name, which
// is what Live, History and Learn show), and "Forget", which removes the name and the row until Ting
// hears that voice again. The lines stay in History.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Text, View, useKeyboardInset, type TextInputRef, type ViewRef } from 'nitro-ui-renderer'
import { ListRow, Sheet, TextField, type MenuItem } from '../../ui'
import { en, size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { ConfirmSheet } from '../history/ConfirmSheet'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { CentredStatement } from '../history/rows'
import { defaultSpeakerName } from '../history/model'
import { useRowMenu } from '../learn/shared/useRowMenu'
import { Group, Page, useDeferred, useSetting } from './common'
import { forgetPerson, listSpeakers, mergeSpeakers, renamePerson, type SpeakerRow } from './model'

const MERGE: MenuItem = { key: 'merge', label: 'Merge with…' }
const FORGET: MenuItem = { key: 'forget', label: 'Forget', icon: 'trash', destructive: true }

function SpeakersScreen(_: ScreenProps) {
  const c = useColors()
  const { core, settings, history, now } = useDeps()
  const names = useSetting(settings, 'speakerNames')
  const version = useSyncExternalStore(history.subscribe, () => history.version)
  const [editing, setEditing] = useState<string | null>(null)
  // While a name is typed the list keeps the names it had: a name that matches another person must not
  // fold the row being edited into theirs mid-word.
  const listedNames = useRef(names)
  if (editing === null) listedNames.current = names
  const speakers = useDeferred(() => listSpeakers(core.log, listedNames.current, now(), history.forgotten()), [version, editing === null ? names : null])
  const field = useRef<TextInputRef | null>(null)
  const container = useRef<ViewRef | null>(null)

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

  const [merging, setMerging] = useState<SpeakerRow | null>(null)
  const [forgetting, setForgetting] = useState<SpeakerRow | null>(null)
  const people = speakers ?? []
  const byId = useCallback((id: string) => people.find((p) => p.id === id), [people])
  const menu = useRowMenu<string>(container, people.length > 1 ? [MERGE, FORGET] : [FORGET], (choice, id) => {
    const person = byId(id)
    if (person === undefined) return
    if (choice === 'merge') setMerging(person)
    else setForgetting(person)
  })

  if (speakers !== undefined && speakers.length === 0) {
    return (
      <Page title="Speakers" centred>
        <CentredStatement text="No speakers yet" />
      </Page>
    )
  }

  return (
    <View ref={container} layout={{ flex: 1 }}>
      <Page title="Speakers">
        <Group first>
          {people.map((person) =>
            person.id === editing ? (
              <View key={person.id} layout={{ minHeight: size.rowTwo, paddingHorizontal: space.margin, justifyContent: 'center' }}>
                <TextField
                  inputRef={field}
                  defaultValue={names[person.id] ?? ''}
                  placeholder={defaultSpeakerName(person.id)}
                  focused
                  onChangeText={(text) => settings.set({ speakerNames: renamePerson(settings.get().speakerNames, person, text) })}
                />
              </View>
            ) : (
              <PersonRow key={person.id} person={person} onEdit={setEditing} onLongPress={menu.open} />
            ),
          )}
        </Group>
      </Page>
      {menu.element}
      <Sheet visible={merging !== null} onClose={() => setMerging(null)} label={merging === null ? undefined : `Merge ${merging.name} with`}>
        {merging !== null ? (
          <View>
            <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} numberOfLines={1} iosRenderer="label">
              {`Merge ${merging.name} with`}
            </Text>
            <View layout={{ marginTop: space.s16, marginHorizontal: -space.margin }}>
              {people
                .filter((p) => p.id !== merging.id)
                .map((p) => (
                  <ListRow
                    key={p.id}
                    title={p.name}
                    subtitle={p.heard}
                    onPress={() => {
                      settings.set({ speakerNames: mergeSpeakers(settings.get().speakerNames, merging, p) })
                      setMerging(null)
                    }}
                  />
                ))}
            </View>
          </View>
        ) : null}
      </Sheet>
      <ConfirmSheet
        visible={forgetting !== null}
        title={forgetting === null ? '' : `Forget ${forgetting.name}?`}
        message="They leave this list until Ting hears them again. Their lines stay in History."
        action="Forget"
        onClose={() => setForgetting(null)}
        onConfirm={() => {
          if (forgetting === null) return
          settings.set({ speakerNames: forgetPerson(settings.get().speakerNames, forgetting) })
          history.forget(forgetting.ids, now())
        }}
      />
    </View>
  )
}

/** A person's row; the wrapper's view anchors the long-press menu above it. */
function PersonRow({ person, onEdit, onLongPress }: { readonly person: SpeakerRow; readonly onEdit: (id: string) => void; readonly onLongPress: (id: string, row: ViewRef | null) => void }) {
  const ref = useRef<ViewRef | null>(null)
  return (
    <View ref={ref}>
      <ListRow title={person.name} subtitle={person.heard} onPress={() => onEdit(person.id)} onLongPress={() => onLongPress(person.id, ref.current)} />
    </View>
  )
}

export default withDevState(SpeakersScreen)
