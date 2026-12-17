// Text field (13.13): a label above (`en.meta`, `inkTertiary`), a 56-tall input with one hairline under
// it (1 `outline`; focused 2 `ink`; error 2 `error`), an optional trailing 22 icon, and the error line
// 8 below (an 18 triangle and `en.secondary` text in `error`), which replaces supporting text so nothing
// jumps.
//
// NitroUI 0.4.0 TextInput limits (docs/ui-kit.md, deviations): no focus/blur events, no text colour,
// font or placeholder colour props. Focus is inferred from the first selection change and cleared when
// the keyboard goes away; pass `focused` to control it. The text, placeholder and keyboard follow the
// system appearance, which the app also follows (never forced), so they match the page in both appearances.
//
// `textAlign="center"` centres the value and the placeholder on the field's centre line (section 7, "One
// statement sits in the centre"). NitroUI 0.4.0 TextInput has no alignment prop, so the input sizes to its
// own text (it re-measures as the text changes) and sits centred in the full-width row; a tap anywhere on
// the row focuses it, so the hit area stays the whole field. A trailing icon gets a matching empty slot on
// the leading side so the text stays on the centre line. The input measures the wider of its text and its
// placeholder, with the text at its start, so a centred field drops the placeholder while it holds text: a value
// shorter than the placeholder stays on the centre line too.

import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { TapGestureRecognizer, TextInput, View, useKeyboardInset, type TextInputRef } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { IconButton } from './IconButton'

export interface TextFieldProps {
  readonly label?: string
  /** The field's name for the screen reader when nothing visible names it but the screen's title (the key page). */
  readonly name?: string
  readonly placeholder?: string
  readonly defaultValue?: string
  readonly onChangeText?: (text: string) => void
  /** Shown under the hairline in `error`; turns the hairline red. */
  readonly error?: string
  /** Turns the hairline red without the error line (the screen shows the message itself). */
  readonly invalid?: boolean
  /** Quiet text under the field when there is no error. */
  readonly supporting?: string
  readonly trailingIcon?: IconName
  readonly trailingLabel?: string
  readonly onTrailingPress?: () => void
  /** Overrides focus inference. */
  readonly focused?: boolean
  readonly inputRef?: Ref<TextInputRef>
  /** `start` (default) or `center`: the value and placeholder on the field's centre line. */
  readonly textAlign?: 'start' | 'center'
}

const ERROR_ICON = 18

export const TextField = memo(function TextField(props: TextFieldProps) {
  const c = useColors()
  const { label, placeholder, defaultValue, onChangeText, error, supporting, trailingIcon, onTrailingPress } = props
  const centred = props.textAlign === 'center'
  const [inferredFocus, setInferredFocus] = useState(false)
  const [hasText, setHasText] = useState((defaultValue ?? '') !== '')
  const input = useRef<TextInputRef | null>(null)
  useImperativeHandle(props.inputRef, () => input.current as TextInputRef, [])
  // Centred: the input is only as wide as its text, so a tap beside it focuses it too.
  const focusTap = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => {
      input.current?.focus()
    }
    return tap
  }, [])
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
  const red = hasError || props.invalid === true
  const hairline = red ? c.error : focused ? c.ink : c.outline
  const hairlineWidth = red || focused ? size.field.focusedHairline : size.field.hairline

  return (
    <View layout={{ gap: 0 }}>
      {label !== undefined ? (
        <Text
          fontSize={en.meta.size}
          lineHeight={en.meta.lineHeight}
          fontWeight={en.meta.weight}
          color={c.inkTertiary}
          iosRenderer="label"
        >
          {label}
        </Text>
      ) : null}
      <View
        layout={{ height: size.field.height, flexDirection: 'row', alignItems: 'center' }}
        {...(centred ? { gestureRecognizers: [focusTap] } : {})}
      >
        {centred && trailingIcon !== undefined ? <View layout={{ width: 48, height: 48 }} /> : null}
        <View layout={{ flex: 1, height: size.field.height, flexDirection: 'row', alignItems: 'center', justifyContent: centred ? 'center' : 'flex-start' }}>
          <TextInput
            ref={input}
            placeholder={centred && hasText ? undefined : placeholder}
            defaultValue={defaultValue}
            layout={centred ? { flexShrink: 1, minWidth: 1, height: size.field.height } : { flex: 1, height: size.field.height }}
            onTextChanged={(change) => {
              if (!inferredFocus) setInferredFocus(true)
              if (hasText !== (change.text !== '')) setHasText(change.text !== '')
              onChangeText?.(change.text)
            }}
            onSelectionChanged={() => {
              if (!inferredFocus) setInferredFocus(true)
            }}
            {...a11yProps({ label: label ?? props.name ?? placeholder })}
          />
        </View>
        {trailingIcon !== undefined ? (
          <IconButton icon={trailingIcon} label={props.trailingLabel ?? label ?? ''} glyph={22} onPress={onTrailingPress} />
        ) : null}
      </View>
      {/* Fixed 2 pt slot so the 1 → 2 change never moves the text below. */}
      <View layout={{ height: size.field.focusedHairline, justifyContent: 'flex-start' }}>
        <View layout={{ height: hairlineWidth }} style={{ background: hairline }} />
      </View>
      {hasError ? (
        <View
          layout={{ marginTop: space.s8, flexDirection: 'row', alignItems: 'center', justifyContent: centred ? 'center' : 'flex-start', gap: 6 }}
          {...a11yProps({ label: error, live: 'polite' })}
        >
          <Icon name="alert" size={ERROR_ICON} color={c.error} />
          <Text
            fontSize={en.secondary.size}
            lineHeight={en.secondary.lineHeight}
            color={c.error}
            textAlign={centred ? 'center' : 'start'}
            layout={centred ? { flexShrink: 1 } : { flex: 1 }}
          >
            {error}
          </Text>
        </View>
      ) : supporting !== undefined ? (
        <Text
          fontSize={en.secondary.size}
          lineHeight={en.secondary.lineHeight}
          color={c.inkTertiary}
          textAlign={centred ? 'center' : 'start'}
          layout={{ marginTop: space.s8 }}
        >
          {supporting}
        </Text>
      ) : null}
    </View>
  )
})
