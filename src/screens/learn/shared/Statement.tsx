// One statement on the centre line (DESIGN-SYSTEM 7, "One statement sits in the centre"): a title and
// at most one short line under it, centred horizontally and in the free space vertically.

import { Text, View } from 'nitro-ui-renderer'
import { color, en } from '../../../theme/tokens'

export function Statement({ title, line }: { readonly title: string; readonly line?: string }) {
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, gap: 6 }}>
      <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={color.ink} textAlign="center" iosRenderer="label">
        {title}
      </Text>
      {line !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} textAlign="center" iosRenderer="label">
          {line}
        </Text>
      ) : null}
    </View>
  )
}
