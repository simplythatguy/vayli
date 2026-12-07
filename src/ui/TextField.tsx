// Text field (13.13): a label above (`en.meta`, `inkTertiary`), a 56-tall input with one hairline under
// it (1 `outline`; focused 2 `ink`; error 2 `error`), an optional trailing 22 icon, and the error line
// 8 below (an 18 triangle and `en.secondary` text in `error`), which replaces supporting text so nothing
// jumps.
//
// NitroUI 0.4.0 TextInput limits (docs/ui-kit.md, deviations): no focus/blur events, no text colour,
// font or placeholder colour props. Focus is inferred from the first selection change and cleared when
// the keyboard goes away; pass `focused` to control it. The text and placeholder colours follow the
// system appearance, so the app must run in dark appearance (Appearance.setColorScheme('dark')).

import { memo, useEffect, useRef, useState, type Ref } from 'react'
import { Text, TextInput, View, useKeyboardInset, type TextInputRef } from 'nitro-ui-renderer'
import { color, en, size, space } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { IconButton } from './IconButton'

export interface TextFieldProps {
  readonly label?: string
  readonly placeholder?: string
  readonly defaultValue?: string
  readonly onChangeText?: (text: string) => void
  /** Shown under the hairline in `error`; turns the hairline red. */
  readonly error?: string
  /** Quiet text under the field when there is no error. */
  readonly supporting?: string
  readonly trailingIcon?: IconName
  readonly trailingLabel?: string
  readonly onTrailingPress?: () => void
  /** Overrides focus inference. */
  readonly focused?: boolean
  readonly inputRef?: Ref<TextInputRef>
}

const ERROR_ICON = 18

export const TextField = memo(function TextField(props: TextFieldProps) {
  const { label, placeholder, defaultValue, onChangeText, error, supporting, trailingIcon, onTrailingPress } = props
  const [inferredFocus, setInferredFocus] = useState(false)
  const keyboard = useKeyboardInset()
  const keyboardWasUp = useRef(false)
  useEffect(() => {
    if (keyboard > 0) keyboardWasUp.current = true
    else if (keyboardWasUp.current) {
      keyboardWasUp.current = false
      setInferredFocus(false)
    }
  }, [keyboard])

  const focused = props.focused ?? inferredFocus
  const hasError = error !== undefined && error.length > 0
  const hairline = hasError ? color.error : focused ? color.ink : color.outline
  const hairlineWidth = hasError || focused ? size.field.focusedHairline : size.field.hairline

  return (
    <View layout={{ gap: 0 }}>
      {label !== undefined ? (
        <Text
          fontSize={en.meta.size}
          lineHeight={en.meta.lineHeight}
          fontWeight={en.meta.weight}
          color={color.inkTertiary}
          numberOfLines={1}
          iosRenderer="core-text"
        >
          {label}
        </Text>
      ) : null}
      <View layout={{ height: size.field.height, flexDirection: 'row', alignItems: 'center' }}>
        <TextInput
          ref={props.inputRef}
          placeholder={placeholder}
          defaultValue={defaultValue}
          layout={{ flex: 1, height: size.field.height }}
          onTextChanged={(change) => {
            if (!inferredFocus) setInferredFocus(true)
            onChangeText?.(change.text)
          }}
          onSelectionChanged={() => {
            if (!inferredFocus) setInferredFocus(true)
          }}
          {...a11yProps({ label: label ?? placeholder })}
        />
        {trailingIcon !== undefined ? (
          <IconButton icon={trailingIcon} label={props.trailingLabel ?? label ?? ''} glyph={22} onPress={onTrailingPress} />
        ) : null}
      </View>
      {/* Fixed 2 pt slot so the 1 → 2 change never moves the text below. */}
      <View layout={{ height: size.field.focusedHairline, justifyContent: 'flex-start' }}>
        <View layout={{ height: hairlineWidth }} style={{ background: hairline }} />
      </View>
      {hasError ? (
        <View layout={{ marginTop: space.s8, flexDirection: 'row', alignItems: 'center', gap: 6 }} {...a11yProps({ label: error, live: 'polite' })}>
          <Icon name="alert" size={ERROR_ICON} color={color.error} />
          <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.error} layout={{ flex: 1 }}>
            {error}
          </Text>
        </View>
      ) : supporting !== undefined ? (
        <Text
          fontSize={en.secondary.size}
          lineHeight={en.secondary.lineHeight}
          color={color.inkTertiary}
          layout={{ marginTop: space.s8 }}
        >
          {supporting}
        </Text>
      ) : null}
    </View>
  )
})
