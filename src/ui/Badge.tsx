// Badge (13.16): 18 tall, at least 18 wide, fully round, white with black digits. Hidden at 0; "99+" above 99.

import { memo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, size } from '../theme/tokens'
import { badgeText } from './math'

export const Badge = memo(function Badge({ count }: { readonly count: number }) {
  const text = badgeText(count)
  if (text === null) return null
  return (
    <View
      layout={{
        height: size.badge.height,
        minWidth: size.badge.minWidth,
        paddingHorizontal: 5,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      style={{ background: color.primary, cornerRadius: size.badge.height / 2 }}
      isUserInteractionEnabled={false}
    >
      <Text
        fontSize={en.badge.size}
        lineHeight={en.badge.lineHeight}
        fontWeight={en.badge.weight}
        color={color.onPrimary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {text}
      </Text>
    </View>
  )
})
