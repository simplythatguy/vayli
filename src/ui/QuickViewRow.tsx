// Quick view (calm transcript 14.3): three icon toggles at the top of the ⋯ menu, 56 tall, 64 apart, glyph 22.
// On: the glyph in `ink` with a 16 × 2 bar 6 under it. Off: the glyph in `inkQuiet`, no bar. Two cues, readable in
// greyscale, no label. Pressed: a 44 circle on the glyph (13.3); the bar sits outside it. A tap toggles at once and
// the menu stays open. Each is a switch for VoiceOver ("What was said, on").

import { memo, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import { press, quickView } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { haptic } from './haptics'
import { Icon, type IconName } from './Icon'
import { usePress } from './press'

export interface QuickViewToggle {
  readonly key: string
  readonly label: string
  readonly icon: IconName
  readonly on: boolean
}

const Toggle = memo(function Toggle({ toggle, onToggle }: { readonly toggle: QuickViewToggle; readonly onToggle: (key: string) => void }) {
  const c = useColors()
  const latest = useRef(onToggle)
  latest.current = onToggle
  const key = toggle.key
  const layer = useRef(null)
  const recognizers = usePress({
    onPress: () => {
      haptic('selection')
      latest.current(key)
    },
    layer,
  })
  const ink = toggle.on ? c.ink : c.inkQuiet
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ width: quickView.pitch, height: quickView.row, alignItems: 'center', justifyContent: 'center' }}
      {...a11yProps({ label: toggle.label, role: 'switch', state: { checked: toggle.on } })}
    >
      <View
        ref={layer}
        layout={{ width: press.circle, height: press.circle, alignItems: 'center', justifyContent: 'center' }}
        style={{ cornerRadius: press.circle / 2 }}
      >
        <Icon name={toggle.icon} size={quickView.glyph} color={ink} />
      </View>
      {toggle.on ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            top: quickView.row / 2 + quickView.glyph / 2 + quickView.bar.gap,
            width: quickView.bar.width,
            height: quickView.bar.height,
          }}
          style={{ background: c.ink, cornerRadius: quickView.bar.height / 2 }}
        />
      ) : null}
    </View>
  )
})

export interface QuickViewRowProps {
  readonly toggles: readonly QuickViewToggle[]
  readonly onToggle: (key: string) => void
}

export const QuickViewRow = memo(function QuickViewRow({ toggles, onToggle }: QuickViewRowProps) {
  return (
    <View layout={{ height: quickView.row, flexDirection: 'row', justifyContent: 'center' }}>
      {toggles.map((t) => (
        <Toggle key={t.key} toggle={t} onToggle={onToggle} />
      ))}
    </View>
  )
})
