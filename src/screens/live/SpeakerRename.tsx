// Renaming a speaker in place (14.2): tapping the speaker name above a turn swaps it for a field holding
// the name, with Done beside it. NitroUI 0.4.0's TextInput has no return-key event, so the name is kept
// when Done is tapped or the keyboard goes away. An empty name, or "Speaker N" again, removes the custom name.
import { memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { TextInput, View, useKeyboardInset, type TextInputRef } from 'nitro-ui-renderer'
import { size } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { TextButton } from '../../ui'

export interface SpeakerRenameProps {
  readonly name: string
  /** Called once, with the trimmed text. */
  readonly onDone: (name: string) => void
}

const FIELD_WIDTH = 200

export const SpeakerRename = memo(function SpeakerRename({ name, onDone }: SpeakerRenameProps) {
  const c = useColors()
  const input = useRef<TextInputRef | null>(null)
  const text = useRef(name)
  const done = useRef(false)
  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    onDone(text.current.trim())
  }, [onDone])

  useLayoutEffect(() => {
    input.current?.focus()
  }, [])

  // The keyboard going away ends the edit.
  const keyboard = useKeyboardInset()
  const wasUp = useRef(false)
  useEffect(() => {
    if (keyboard > 0) wasUp.current = true
    else if (wasUp.current) finish()
  }, [keyboard, finish])

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View layout={{ width: FIELD_WIDTH }}>
        <TextInput
          ref={input}
          defaultValue={name}
          layout={{ height: 40 }}
          onTextChanged={(change) => {
            text.current = change.text
          }}
        />
        <View layout={{ height: size.field.focusedHairline }} style={{ background: c.ink }} />
      </View>
      <TextButton label="Done" onPress={finish} />
    </View>
  )
})
