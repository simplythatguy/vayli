// Quick view (calm transcript 14.3): three icon toggles at the top of the ⋯ menu, glyph 22 with one word under it
// (the glyphs alone could be misread; tokens `quickView`). On: glyph and word in `ink` with a 16 × 2 bar under the
// word. Off: both in `inkQuiet`, no bar. Two cues, readable in greyscale. Pressed: a 44 circle on the glyph (13.3).
// A tap toggles at once and the menu stays open. Each is a switch for VoiceOver ("What was said, on").

import { memo, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { scaled, useUiTextScale } from './textSize'
import { press, quickView } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { haptic } from './haptics'
import { Icon, type IconName } from './Icon'
import { usePress } from './press'

export interface QuickViewToggle {
  readonly key: string
  /** The VoiceOver name ("What was said"). */
  readonly label: string
  /** The one word under the glyph ("Said"). */
  readonly word: string
  readonly icon: IconName
  readonly on: boolean
}

const WORD_TOP = quickView.glyphCenter + quickView.glyph / 2 + quickView.wordGap

/** The row's height and each toggle's width at a system text size: the word under the glyph grows, the glyph does not. */
function geometry(textScale: number): { row: number; pitch: number; wordLine: number } {
  const wordLine = scaled(quickView.word.lineHeight, textScale)
  return {
    wordLine,
    row: Math.max(quickView.row, WORD_TOP + wordLine + quickView.bar.gap + quickView.bar.height + 8),
    pitch: Math.max(quickView.pitch, Math.min(MAX_PITCH, scaled(quickView.pitch, textScale))),
  }
}
/** Three toggles inside the widest menu (350 − 2 × 8). */
const MAX_PITCH = 110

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
  const g = geometry(useUiTextScale())
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ width: g.pitch, height: g.row, alignItems: 'center' }}
      {...a11yProps({ label: toggle.label, role: 'switch', state: { checked: toggle.on } })}
    >
      <View
        ref={layer}
        layout={{ position: 'absolute', top: quickView.glyphCenter - press.circle / 2, width: press.circle, height: press.circle, alignItems: 'center', justifyContent: 'center' }}
        style={{ cornerRadius: press.circle / 2 }}
      >
        <Icon name={toggle.icon} size={quickView.glyph} color={ink} />
      </View>
      <Text
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: WORD_TOP }}
        fontSize={quickView.word.size}
        lineHeight={quickView.word.lineHeight}
        color={ink}
        textAlign="center"
        iosRenderer="label"
        {...a11yProps({ hidden: true })}
      >
        {toggle.word}
      </Text>
      {toggle.on ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            top: WORD_TOP + g.wordLine + quickView.bar.gap,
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
  const g = geometry(useUiTextScale())
  return (
    <View layout={{ height: g.row, flexDirection: 'row', justifyContent: 'center' }}>
      {toggles.map((t) => (
        <Toggle key={t.key} toggle={t} onToggle={onToggle} />
      ))}
    </View>
  )
})
