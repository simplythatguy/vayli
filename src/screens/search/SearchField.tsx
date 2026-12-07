// Search field (DESIGN-SYSTEM 13.21), in place of the header row: magnifier 20 `inkTertiary`, 8, the query
// in `en.body`, the clear button when there is text, a 2 pt `ink` hairline (focused), then 12 and
// "Cancel". It opens focused with the keyboard up.
//
// NitroUI 0.4.0 TextInput has no return-key type, submit event, text colour or placeholder colour
// (docs/ui-kit.md, deviations): the keyboard's return key is the system default and the colours follow
// the system appearance, as the app does.

import { memo, useEffect, useRef, type RefObject } from 'react'
import { TextInput, View, useSafeAreaInsets, type TextInputRef } from 'nitro-ui-renderer'
import { size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { a11yProps, Icon, IconButton, TextButton } from '../../ui'

const MAGNIFIER = 20
const CLEAR = 18

export interface SearchFieldProps {
  readonly inputRef: RefObject<TextInputRef | null>
  readonly defaultValue: string
  readonly hasText: boolean
  readonly onChangeText: (text: string) => void
  readonly onClear: () => void
  readonly onCancel: () => void
  /** Development fixtures that show the keyboard down. */
  readonly autoFocus?: boolean
}

export const SearchField = memo(function SearchField(props: SearchFieldProps) {
  const c = useColors()
  const { inputRef, defaultValue, hasText, onChangeText, onClear, onCancel, autoFocus = true } = props
  const insets = useSafeAreaInsets()
  const latest = useRef(onChangeText)
  latest.current = onChangeText
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus, inputRef])
  return (
    <View layout={{ paddingTop: insets.top, height: size.headerHeight + insets.top, paddingLeft: space.margin, paddingRight: space.margin, flexDirection: 'row', alignItems: 'center', gap: space.s12 }}>
      <View layout={{ flex: 1, height: size.field.height, justifyContent: 'center' }}>
        <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s8 }}>
          <Icon name="search" size={MAGNIFIER} color={c.inkTertiary} />
          <TextInput
            ref={inputRef}
            placeholder="English or 中文"
            defaultValue={defaultValue}
            layout={{ flex: 1, height: size.field.height }}
            onTextChanged={(change) => latest.current(change.text)}
            {...a11yProps({ label: 'Search', role: 'search' })}
          />
          {hasText ? <IconButton icon="clearField" label="Clear" glyph={CLEAR} color={c.inkQuiet} onPress={onClear} /> : null}
        </View>
        <View layout={{ height: size.field.focusedHairline }} style={{ background: c.ink }} />
      </View>
      <TextButton label="Cancel" onPress={onCancel} />
    </View>
  )
})
