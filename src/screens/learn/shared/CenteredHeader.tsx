// The header row of a centred screen (DESIGN-SYSTEM 7 and 13.17): the title sits on the screen's
// centre line while the back chevron stays at the leading edge. The kit's HeaderRow puts the title
// beside the chevron, which is right for running screens only, so the centred form lives here.

import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import { en, size, space } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { IconButton, a11yProps, type IconName } from '../../../ui'

const BACK_INSET = 6
const BACK_GLYPH = 22

export interface CenteredHeaderProps {
  readonly title: string
  readonly onBack?: () => void
  readonly trailing?: { readonly icon: IconName; readonly label: string; readonly onPress: () => void }
}

export function CenteredHeader({ title, onBack, trailing }: CenteredHeaderProps) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ paddingTop: insets.top, height: size.headerHeight + insets.top, justifyContent: 'center' }}>
      <View
        layout={{ position: 'absolute', left: space.margin + size.minTarget, right: space.margin + size.minTarget, top: insets.top, height: size.headerHeight, justifyContent: 'center' }}
        isUserInteractionEnabled={false}
      >
        <Text
          fontSize={en.title.size}
          lineHeight={en.title.lineHeight}
          fontWeight={en.title.weight}
          color={c.ink}
          textAlign="center"
          numberOfLines={1}
          iosRenderer="core-text"
          {...a11yProps({ label: title, role: 'header' })}
        >
          {title}
        </Text>
      </View>
      {onBack !== undefined ? (
        <View layout={{ paddingLeft: BACK_INSET, alignSelf: 'flex-start' }}>
          <IconButton icon="back" label="Back" glyph={BACK_GLYPH} onPress={onBack} />
        </View>
      ) : null}
      {trailing !== undefined ? (
        <View layout={{ position: 'absolute', right: BACK_INSET, top: insets.top + (size.headerHeight - size.minTarget) / 2 }}>
          <IconButton icon={trailing.icon} label={trailing.label} onPress={trailing.onPress} />
        </View>
      ) : null}
    </View>
  )
}
