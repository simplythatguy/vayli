// Header row (13.17): 56 tall under the status bar: the back icon button (48, chevron.left 22) then the
// title (`en.title`) on the same line, never stacked. At most one trailing icon button. The back button's
// 48 hit area starts 6 pt from the edge so the glyph lines up with the 20 pt text edge. At a large system text size the
// title wraps and the row grows (56 is its floor); the back button stays on the title's first line.

import { memo, type ReactNode } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from './Text'
import { scaled, useUiTextScale } from './textSize'
import { en, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { IconButton } from './IconButton'
import type { IconName } from './Icon'

const BACK_INSET = 6
const BACK_GLYPH = 22

export interface HeaderRowProps {
  readonly title: string
  readonly onBack?: () => void
  readonly trailing?: { readonly icon: IconName; readonly label: string; readonly onPress: () => void }
  /** Pad for the status bar. Default true; the Gallery turns it off. */
  readonly insetTop?: boolean
  /** Replaces the title (history search puts its field here). */
  readonly children?: ReactNode
  /** A text control at the row's end, on the title's first line (Settings › Audio's Automatic). */
  readonly end?: ReactNode
}

export const HeaderRow = memo(function HeaderRow({ title, onBack, trailing, insetTop = true, children, end }: HeaderRowProps) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  // The title's first line at the current text size: the back and trailing buttons sit on it when the title wraps.
  const titlePad = (size.headerHeight - en.title.lineHeight) / 2
  const firstLine = titlePad * 2 + scaled(en.title.lineHeight, useUiTextScale())
  const own = children === undefined
  const onFirstLine = (button: ReactNode) => (own ? <View layout={{ height: firstLine, justifyContent: 'center' }}>{button}</View> : button)
  return (
    <View
      layout={{
        paddingTop: insetTop ? insets.top : 0,
        minHeight: size.headerHeight + (insetTop ? insets.top : 0),
        paddingLeft: onBack !== undefined ? BACK_INSET : space.margin,
        paddingRight: trailing !== undefined ? BACK_INSET : space.margin,
        flexDirection: 'row',
        alignItems: own ? 'flex-start' : 'center',
      }}
    >
      {onBack !== undefined ? onFirstLine(<IconButton icon="back" label="Back" glyph={BACK_GLYPH} onPress={onBack} />) : null}
      <View layout={{ flex: 1 }}>
        {children ?? (
          <Text
            fontSize={en.title.size}
            lineHeight={en.title.lineHeight}
            fontWeight={en.title.weight}
            color={c.ink}
            layout={{ paddingVertical: titlePad }}
            iosRenderer="label"
            {...a11yProps({ label: title, role: 'header' })}
          >
            {title}
          </Text>
        )}
      </View>
      {end !== undefined ? onFirstLine(end) : null}
      {trailing !== undefined ? onFirstLine(<IconButton icon={trailing.icon} label={trailing.label} onPress={trailing.onPress} />) : null}
    </View>
  )
})
