// The speaking card's primary (DESIGN-SYSTEM 14.5, 8): a 96 `primary` circle with a microphone. While
// recording it morphs to radius 28 with stop.fill (`listenMorph`, the one bouncy motion).

import { memo, useRef } from 'react'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { motion, radius } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { a11yProps, Icon, useMorph, usePress } from '../../../ui'

const SIZE = 96
const GLYPH = 32

export const MicButton = memo(function MicButton({ recording, onPress }: { readonly recording: boolean; readonly onPress: () => void }) {
  const c = useColors()
  const ref = useRef<ViewRef | null>(null)
  const cornerRadius = recording ? radius.extraLarge : SIZE / 2
  useMorph(ref, { radius: cornerRadius, fill: c.primary }, motion.listenMorph, motion.fastEffects)
  const recognizers = usePress({ onPress, rest: c.primary, lightFill: true })
  return (
    <View
      ref={ref}
      gestureRecognizers={recognizers}
      layout={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: c.primary, cornerRadius, cornerCurve: 'continuous' }}
      {...a11yProps({ label: recording ? 'Stop recording' : 'Record your reply', role: 'button' })}
    >
      <Icon name={recording ? 'stop' : 'mic'} size={GLYPH} color={c.onPrimary} />
    </View>
  )
})
