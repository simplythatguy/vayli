// One statement on the centre line (DESIGN-SYSTEM 7, "One statement sits in the centre"): a title and
// at most one short line under it, centred horizontally and in the free space vertically. It comes into
// focus where it sits (MOTION.md, "centred statements"): the title, then the line 80 ms later.

import { View } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import { en } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { Reveal } from '../../../ui'

export function Statement({ title, line }: { readonly title: string; readonly line?: string }) {
  const c = useColors()
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, gap: 6 }}>
      <Reveal step="message">
        <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} textAlign="center" iosRenderer="label">
          {title}
        </Text>
      </Reveal>
      {line !== undefined ? (
        <Reveal step="message" order={1}>
          <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} textAlign="center" iosRenderer="label">
            {line}
          </Text>
        </Reveal>
      ) : null}
    </View>
  )
}
