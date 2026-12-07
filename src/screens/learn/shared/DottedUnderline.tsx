// The Practising mark (section 5) under Chinese outside the transcript: 2 pt dots at a 5 pt pitch,
// in `ink`, under the glyphs. Positions come from the kit's own math (Han is 1 em per character).

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { dottedUnderline } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { dotOffsets, glyphWidth } from '../../../ui/transcript/layout'

export const DottedUnderline = memo(function DottedUnderline({ text, fontSize }: { readonly text: string; readonly fontSize: number }) {
  const c = useColors()
  const { dot } = dottedUnderline
  const color = c[dottedUnderline.color]
  const offsets = dotOffsets(glyphWidth(text, fontSize))
  return (
    <View layout={{ height: dot, marginTop: -dot }} isUserInteractionEnabled={false}>
      {offsets.map((left) => (
        <View key={left} layout={{ position: 'absolute', left, top: 0, width: dot, height: dot }} style={{ background: color, cornerRadius: dot / 2 }} />
      ))}
    </View>
  )
})
