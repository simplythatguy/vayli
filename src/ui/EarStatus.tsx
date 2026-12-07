// Ear status (13.6): a 32 pt row under the status bar. Each side names the language in that ear and
// turns white while audio actually plays there (the engine's per-ear output activity), `inkQuiet` while
// silent. Earbuds are Apple's own symbols in hierarchical rendering (section 11).

import { memo, type ReactNode } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, size, space } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { usePress } from './press'

export type EarMode =
  /** One ear English (the owner's), the other Chinese. */
  | 'split'
  /** "Both ears in English" is on: the owner wears both buds. */
  | 'englishOnly'
  /** The split is impossible right now (mono audio, no AirPods, no stereo). */
  | 'both'
  /** No key: the built-in demo conversation is replaying. */
  | 'demo'

export interface EarStatusProps {
  readonly mode: EarMode
  readonly ownerEar: 'left' | 'right'
  /** Audio is playing in the owner's ear (English) right now. */
  readonly englishActive: boolean
  /** Audio is playing in the roommate's ear (Chinese) right now. */
  readonly chineseActive: boolean
  readonly onPress?: () => void
}

const ICON = 16

function Side({
  icon,
  label,
  active,
  iconFirst,
}: {
  readonly icon: IconName
  readonly label: string
  readonly active: boolean
  readonly iconFirst: boolean
}) {
  const ink = active ? color.ink : color.inkQuiet
  const glyph = <Icon name={icon} size={ICON} color={ink} rendering="hierarchical" />
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {iconFirst ? glyph : null}
      <Text
        fontSize={en.secondary.size}
        lineHeight={en.secondary.lineHeight}
        color={ink}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
      {iconFirst ? null : glyph}
    </View>
  )
}

export const EarStatus = memo(function EarStatus(props: EarStatusProps) {
  const { mode, ownerEar, englishActive, chineseActive, onPress } = props
  const recognizers = usePress({ onPress, scale: false })

  const row = (children: ReactNode, label: string) => (
    <View
      gestureRecognizers={recognizers}
      layout={{
        height: size.earStatusHeight,
        paddingHorizontal: space.margin,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
      {...a11yProps({ label, role: 'button' })}
    >
      {children}
    </View>
  )

  if (mode === 'demo') {
    return row(
      <Text
        fontSize={en.meta.size}
        lineHeight={en.meta.lineHeight}
        fontWeight={en.meta.weight}
        color={color.inkTertiary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        Demo conversation
      </Text>,
      'Demo conversation',
    )
  }
  if (mode === 'both') {
    return row(<Side icon="route" label="Both ears hear both languages" active={false} iconFirst />, 'Both ears hear both languages')
  }
  if (mode === 'englishOnly') {
    return row(
      <Side icon="route" label="English" active={englishActive} iconFirst />,
      `English in both ears, ${englishActive ? 'playing' : 'quiet'}`,
    )
  }

  const english = <Side icon={ownerEar === 'left' ? 'earLeft' : 'earRight'} label="English" active={englishActive} iconFirst={ownerEar === 'left'} />
  const chinese = <Side icon={ownerEar === 'left' ? 'earRight' : 'earLeft'} label="中文" active={chineseActive} iconFirst={ownerEar !== 'left'} />
  const spoken =
    `English in your ${ownerEar} ear, ${englishActive ? 'playing' : 'quiet'}. ` +
    `Chinese in the ${ownerEar === 'left' ? 'right' : 'left'} ear, ${chineseActive ? 'playing' : 'quiet'}`
  return row(
    ownerEar === 'left' ? (
      <>
        {english}
        {chinese}
      </>
    ) : (
      <>
        {chinese}
        {english}
      </>
    ),
    spoken,
  )
})
