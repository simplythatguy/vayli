// Header row (13.17): 56 tall under the status bar: the back icon button (48, chevron.left 22) then the
// title (`en.title`) on the same line, never stacked. At most one trailing icon button. The back button's
// 48 hit area starts 6 pt from the edge so the glyph lines up with the 20 pt text edge.

import { memo, type ReactNode } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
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
}

export const HeaderRow = memo(function HeaderRow({ title, onBack, trailing, insetTop = true, children }: HeaderRowProps) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  return (
    <View
      layout={{
        paddingTop: insetTop ? insets.top : 0,
        height: size.headerHeight + (insetTop ? insets.top : 0),
        paddingLeft: onBack !== undefined ? BACK_INSET : space.margin,
        paddingRight: trailing !== undefined ? BACK_INSET : space.margin,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      {onBack !== undefined ? <IconButton icon="back" label="Back" glyph={BACK_GLYPH} onPress={onBack} /> : null}
      <View layout={{ flex: 1 }}>
        {children ?? (
          <Text
            fontSize={en.title.size}
            lineHeight={en.title.lineHeight}
            fontWeight={en.title.weight}
            color={c.ink}
            numberOfLines={1}
            iosRenderer="core-text"
            {...a11yProps({ label: title, role: 'header' })}
          >
            {title}
          </Text>
        )}
      </View>
      {trailing !== undefined ? <IconButton icon={trailing.icon} label={trailing.label} onPress={trailing.onPress} /> : null}
    </View>
  )
})
