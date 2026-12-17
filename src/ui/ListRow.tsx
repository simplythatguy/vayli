// List row (13.10): one line 56, two lines 72. Label `en.body` (or `zh.row`) in `ink`; second line
// `en.secondary` in `inkTranslation`; trailing value `en.body` `inkSecondary` with a 16 chevron in
// `inkQuiet` for rows that open a screen. No dividers, no fills; pressed = `ink` at 10% across the full width.
//
// Option rows (`selected` set, settings-04 / settings-07): selected is `ink` medium with a trailing check;
// unselected is `inkQuiet`, with its trailing value also `inkQuiet`.
//
// Screen reader: a row is one element read "title, subtitle, value". A row that acts (`onPress`) also acts for its
// trailing control, which the screen reader then skips (one stop, on Android too). A row whose trailing control is
// the thing to use and that does nothing itself is not an element: its title is read, then the control.

import { memo, type ReactNode } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { scaled, useUiTextScale } from './textSize'
import { en, size, space, zh } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps, type A11y } from './a11y'
import { Icon, type IconName } from './Icon'
import { forcedPressStyle, usePress } from './press'

export interface ListRowProps {
  readonly title: string
  /** 'zh' sets the title in `zh.row` (phrase and conversation rows). */
  readonly titleLang?: 'en' | 'zh'
  readonly subtitle?: string
  readonly value?: string
  /** A fixed width for the value, end-aligned, so a changing number never moves the row (Latency). */
  readonly valueWidth?: number
  /** Opens another screen: draws the chevron. */
  readonly chevron?: boolean
  /** Makes this an option row. */
  readonly selected?: boolean
  readonly leadingIcon?: IconName
  /** A control at the trailing edge (switch, segmented choice). The row's title names it. */
  readonly trailing?: ReactNode
  readonly disabled?: boolean
  readonly onPress?: () => void
  readonly onLongPress?: () => void
  readonly forcePressed?: boolean
  readonly a11y?: A11y
}

const CHEVRON = 16

export const ListRow = memo(function ListRow(props: ListRowProps) {
  const c = useColors()
  const textScale = useUiTextScale()
  const { title, titleLang = 'en', subtitle, value, valueWidth, chevron = false, selected, leadingIcon, trailing, disabled = false } = props
  const option = selected !== undefined
  const press = { onPress: props.onPress, onLongPress: props.onLongPress, disabled, scale: false, mode: 'tap' as const }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined

  const titleInk = disabled ? c.inkDisabled : option && selected !== true ? c.inkQuiet : c.ink
  const valueInk = disabled ? c.inkDisabled : option ? c.inkQuiet : c.inkSecondary
  const titleType = titleLang === 'zh' ? zh.row : en.body
  const titleWeight = option && selected === true ? 'medium' : titleType.weight
  const spokenValue = [subtitle, value].filter((v) => v !== undefined && v.length > 0).join(', ')
  const pressable = props.onPress !== undefined || props.onLongPress !== undefined
  const element = props.a11y !== undefined || pressable || trailing === undefined

  return (
    <View
      gestureRecognizers={pressable ? recognizers : undefined}
      layout={{
        minHeight: subtitle !== undefined ? size.rowTwo : size.rowOne,
        paddingHorizontal: space.margin,
        // A large system text size wraps the title and value: the row grows, never cuts a word.
        paddingVertical: space.s8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s12,
      }}
      style={{ background: forced?.background }}
      {...a11yProps(
        !element
          ? undefined
          : (props.a11y ?? {
              label: title,
              value: spokenValue.length > 0 ? spokenValue : undefined,
              role: option ? 'button' : props.onPress !== undefined ? 'button' : 'text',
              state: { selected: option ? selected : undefined, disabled },
            }),
      )}
    >
      {leadingIcon !== undefined ? <Icon name={leadingIcon} size={22} color={titleInk} /> : null}
      <View layout={{ flex: 1, gap: 2 }}>
        <Text
          fontSize={titleType.size}
          lineHeight={titleType.lineHeight}
          fontWeight={titleWeight}
          color={titleInk}
          iosRenderer="label"
        >
          {title}
        </Text>
        {subtitle !== undefined ? (
          <Text
            fontSize={en.secondary.size}
            lineHeight={en.secondary.lineHeight}
            color={disabled ? c.inkDisabled : c.inkTranslation}
            iosRenderer="label"
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value !== undefined ? (
        <Text
          fontSize={en.body.size}
          lineHeight={en.body.lineHeight}
          color={valueInk}
          textAlign="end"
          iosRenderer="label"
          layout={valueWidth === undefined ? { flexShrink: 1, maxWidth: '50%' } : { width: scaled(valueWidth, textScale) }}
        >
          {value}
        </Text>
      ) : null}
      {trailing !== undefined && element ? <View layout={{ flexShrink: 1 }} {...a11yProps({ hidden: true })}>{trailing}</View> : trailing}
      {chevron ? <Icon name="forward" size={CHEVRON} color={c.inkQuiet} /> : null}
      {option ? (
        <View layout={{ width: 20, alignItems: 'center' }}>
          {selected === true ? <Icon name="check" size={CHEVRON} color={c.ink} /> : null}
        </View>
      ) : null}
    </View>
  )
})
