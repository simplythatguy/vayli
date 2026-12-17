// Badge (13.16): 18 tall, at least 18 wide, fully round, `primary` with `onPrimary` digits. Hidden at 0; "99+" above 99.

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { badgeText } from './math'

export const Badge = memo(function Badge({ count }: { readonly count: number }) {
  const c = useColors()
  const text = badgeText(count)
  if (text === null) return null
  return (
    <View
      layout={{
        minHeight: size.badge.height,
        minWidth: size.badge.minWidth,
        paddingHorizontal: 5,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      style={{ background: c.primary, cornerRadius: size.badge.height / 2, cornerCurve: 'continuous' }}
      isUserInteractionEnabled={false}
    >
      <Text
        fontSize={en.badge.size}
        lineHeight={en.badge.lineHeight}
        fontWeight={en.badge.weight}
        color={c.onPrimary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {text}
      </Text>
    </View>
  )
})
