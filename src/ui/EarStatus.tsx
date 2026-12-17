// Ear status (13.6): a 32 pt row under the status bar. Each side names a language and where it plays (an
// AirPod or the phone), and turns `ink` while audio actually plays there (the engine's per-output activity),
// `inkQuiet` while silent. So the row also says which output mode is active:
//   split    [◖ English            中文 ◗]   one AirPod each
//   speaker  [◖ English          中文 iPhone]  English in the AirPod, Chinese from the phone speaker
//   turns    [iPhone English     中文 iPhone]  no AirPods: each translation from the phone after its speaker
//   both     [◖◗ Both ears hear both languages]
// When the engine guessed the mode from a bud count it cannot see, `onCorrect` adds one centred control,
// the two-AirPods symbol: a tap says "both are in" (one AirPod each). Symbols are Apple's own (section 11).
// With `places` (where each language actually plays, from the Audio choice) each side draws its own place, so a
// language set to no sound shows the slashed speaker [◖ English            中文 🔇].

import { memo, type ReactNode } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { Icon, type IconName } from './Icon'
import { IconButton } from './IconButton'
import { usePress } from './press'

export type EarMode =
  /** One ear English (the owner's), the other Chinese. */
  | 'split'
  /** English in the owner's AirPod, Chinese from the phone speaker (`earsAndSpeaker`). */
  | 'speaker'
  /** No AirPods: both translations from the phone, each after its speaker finishes (`speakerTurns`). */
  | 'turns'
  /** Older name of `speaker`, kept for callers. */
  | 'englishOnly'
  /** The split is impossible right now (mono audio, no AirPods, no stereo). */
  | 'both'
  /** No key: the built-in demo conversation is replaying. */
  | 'demo'

/** Where one language plays, as the Audio sheet names it. */
export type EarPlace = 'ownBud' | 'otherBud' | 'buds' | 'phone' | 'none'

export interface EarStatusProps {
  readonly mode: EarMode
  readonly ownerEar: 'left' | 'right'
  /** Audio is playing in the owner's ear (English) right now. */
  readonly englishActive: boolean
  /** Audio is playing in the roommate's ear (Chinese) right now. */
  readonly chineseActive: boolean
  readonly onPress?: () => void
  /** The bud count is a guess: show the one-tap correction ("both AirPods are in"). */
  readonly onCorrect?: () => void
  /** Where each language actually plays. Drawn per side unless the mode says it all (demo; both ears hear both). */
  readonly places?: { readonly english: EarPlace; readonly chinese: EarPlace }
}

const PLACE_WORDS: Readonly<Record<EarPlace, string>> = {
  ownBud: 'in your AirPod',
  otherBud: 'in the other AirPod',
  buds: 'in both AirPods',
  phone: 'from the phone',
  none: 'no sound',
}

function placeIcon(place: EarPlace, ownerEar: 'left' | 'right'): IconName {
  switch (place) {
    case 'ownBud':
      return ownerEar === 'left' ? 'earLeft' : 'earRight'
    case 'otherBud':
      return ownerEar === 'left' ? 'earRight' : 'earLeft'
    case 'buds':
      return 'route'
    case 'phone':
      return 'phoneSpeaker'
    case 'none':
      return 'noSound'
  }
}

/** The old modes draw these exactly; anything else (a silent language, a swap) is drawn from the places. */
function drawnByMode(mode: EarMode, places: NonNullable<EarStatusProps['places']>): boolean {
  const { english: en, chinese: zh } = places
  if (mode === 'split') return en === 'ownBud' && zh === 'otherBud'
  if (mode === 'speaker' || mode === 'englishOnly') return (en === 'ownBud' || en === 'buds') && zh === 'phone'
  if (mode === 'turns') return en === 'phone' && zh === 'phone'
  // "Both ears hear both" also stands for a split the route cannot play (mono): kept unless a language is silent.
  return en !== 'none' && zh !== 'none'
}

const ICON = 16
const CORRECT_HIT = 48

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
  const c = useColors()
  const ink = active ? c.ink : c.inkQuiet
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
  const c = useColors()
  const { mode, ownerEar, englishActive, chineseActive, onPress, onCorrect } = props
  const recognizers = usePress({ onPress, scale: false })

  const correction =
    onCorrect !== undefined ? (
      <View layout={{ position: 'absolute', top: (size.earStatusHeight - CORRECT_HIT) / 2, left: '50%', marginLeft: -CORRECT_HIT / 2 }}>
        <IconButton icon="budsBoth" label="Both AirPods are in" glyph={ICON + 4} color={c.inkSecondary} onPress={onCorrect} />
      </View>
    ) : null

  const row = (children: ReactNode, label: string) => (
    <View
      gestureRecognizers={recognizers}
      layout={{
        minHeight: size.earStatusHeight,
        paddingHorizontal: space.margin,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
      {...a11yProps({ label, role: 'button' })}
    >
      {children}
      {correction}
    </View>
  )

  const places = props.places
  if (mode !== 'demo' && places !== undefined && !drawnByMode(mode, places)) {
    // English on the owner's side, 中文 on the other, each with its place; a silent language is never "playing".
    const enFirst = ownerEar === 'left' || places.english !== 'ownBud'
    const english = <Side icon={placeIcon(places.english, ownerEar)} label="English" active={englishActive && places.english !== 'none'} iconFirst={enFirst} />
    const chinese = <Side icon={placeIcon(places.chinese, ownerEar)} label="中文" active={chineseActive && places.chinese !== 'none'} iconFirst={!enFirst} />
    const said = (name: string, place: EarPlace, active: boolean) => `${name} ${PLACE_WORDS[place]}${place === 'none' ? '' : `, ${active ? 'playing' : 'quiet'}`}`
    const spoken = `${said('English', places.english, englishActive)}. ${said('Chinese', places.chinese, chineseActive)}`
    return row(
      enFirst ? (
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
  }
  if (mode === 'demo') {
    return row(
      <Text
        fontSize={en.meta.size}
        lineHeight={en.meta.lineHeight}
        fontWeight={en.meta.weight}
        color={c.inkTertiary}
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
  if (mode === 'speaker' || mode === 'englishOnly' || mode === 'turns') {
    const turns = mode === 'turns'
    const english = <Side icon={turns ? 'phoneSpeaker' : ownerEar === 'left' ? 'earLeft' : 'earRight'} label="English" active={englishActive} iconFirst />
    const chinese = <Side icon="phoneSpeaker" label="中文" active={chineseActive} iconFirst={false} />
    const where = turns ? 'from the phone' : 'in your AirPod'
    const spoken =
      `English ${where}, ${englishActive ? 'playing' : 'quiet'}. ` +
      `Chinese from the phone${turns ? ' after each person finishes' : ''}, ${chineseActive ? 'playing' : 'quiet'}`
    return row(
      <>
        {english}
        {chinese}
      </>,
      spoken,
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
