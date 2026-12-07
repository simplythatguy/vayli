// The bottom bar (DESIGN-SYSTEM 7): 64 tall, its bottom edge 12 above the bottom safe area, 20 from
// the sides. Holds the screen's one primary action and at most a bare icon or two beside it.

import type { ReactNode } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { size, space } from '../../../theme/tokens'

export function BottomBar({ children, gap = size.bottomBarGap }: { readonly children?: ReactNode; readonly gap?: number }) {
  const insets = useSafeAreaInsets()
  return (
    <View
      layout={{
        height: size.bottomBarHeight,
        marginBottom: insets.bottom + size.bottomBarLift,
        paddingHorizontal: space.margin,
        flexDirection: 'row',
        alignItems: 'center',
        gap,
      }}
    >
      {children}
    </View>
  )
}
