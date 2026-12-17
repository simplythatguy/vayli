// Sound pair (13.19): play at normal speed, then play slowly, as two bare icon buttons on one centre line.
// Regular: each hit area 52 × 48, glyph 24, no gap between hit areas. Large (front of the listening card
// only): 72 × 72, glyph 32. At a text edge the pair is pulled out by its hit slack (`align`), so the glyph,
// not the hit area, lines up with the edge.
//
// The kit draws the pair; the app decides what plays. Pass `onPlay(slow)` and, while one of the two is
// playing, `playing` with the clip's length: a 2 pt line under that glyph draws across at the speed of the
// audio (docs/MOTION.md, "Search, saving and sound"), so normal and slow are told apart by how fast it runs.
//
// A play that could make no sound (`notice`): the pair goes out and the notice resolves in its place, one short line in
// `en.secondary` `inkTertiary` inside the pair's own footprint, lined up with the same edge; when the notice is gone the
// pair comes back. Strictly out then in, and nothing around it moves. Where the phone has its own screen to add a voice
// (Android), the notice carries `action`: its line is then a quiet text button ("Get voice") that opens that screen.

import { memo, useCallback } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size as tokens } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { iconDrawnWidth } from './Icon'
import { IconButton } from './IconButton'
import { Swap } from './motion/Swap'
import { TextButton } from './TextButton'

export interface SoundPairPlaying {
  readonly slow: boolean
  readonly durationMs: number
  /** Changes on every play, so a replay draws the line again. */
  readonly id: number | string
}

export interface SoundPairProps {
  /** `slow` false plays at normal speed, true at 0.75×. */
  readonly onPlay?: (slow: boolean) => void
  /** What this pair is playing now, if anything. */
  readonly playing?: SoundPairPlaying
  /** `ink` by default; `inkSecondary` inside the reply suggestion. Disabled draws `inkDisabled`. */
  readonly ink?: number
  readonly size?: 'regular' | 'large'
  /** Pull the pair out by its hit slack so the glyph lines up with a text edge. */
  readonly align?: 'start' | 'end'
  /** What plays, for the spoken names ("Play 饺子", "Play 饺子 slowly"). */
  readonly label: string
  /** While the microphone records on a speaking card. */
  readonly disabled?: boolean
  /** Shown in the pair's place while its last play could make no sound: `text` on screen, `spoken` to VoiceOver. */
  readonly notice?: SoundPairNotice
}

export interface SoundPairNotice {
  readonly text: string
  readonly spoken: string
  /** The system's way to get the missing voice, where there is one: the line becomes a text button. */
  readonly action?: () => void
}

const REGULAR = { width: 52, height: 48, glyph: tokens.icon } as const
const LARGE = { width: 72, height: 72, glyph: 32 } as const

export const SoundPair = memo(function SoundPair({ onPlay, playing, ink: inkProp, size = 'regular', align, label, disabled = false, notice }: SoundPairProps) {
  const c = useColors()
  const ink = inkProp ?? c.ink
  const box = size === 'large' ? LARGE : REGULAR
  // The glyph at the edge, not its hit area, lines up with the text edge: play at the start, the tortoise at the end.
  const slack = (box.width - iconDrawnWidth(align === 'end' ? 'slower' : 'replay', box.glyph)) / 2
  const normal = useCallback(() => onPlay?.(false), [onPlay])
  const slowly = useCallback(() => onPlay?.(true), [onPlay])
  const pull = align === 'start' ? { marginLeft: -slack } : align === 'end' ? { marginRight: -slack } : {}
  const pair = (
    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
      <IconButton
        icon="replay"
        label={`Play ${label}`}
        hit={box.height === 72 ? 72 : 48}
        hitWidth={box.width}
        glyph={box.glyph}
        color={ink}
        disabled={disabled}
        onPress={normal}
        {...(playing !== undefined && !playing.slow ? { playback: { durationMs: playing.durationMs, id: playing.id } } : {})}
      />
      <IconButton
        icon="slower"
        label={`Play ${label} slowly`}
        hit={box.height === 72 ? 72 : 48}
        hitWidth={box.width}
        glyph={box.glyph}
        color={ink}
        disabled={disabled}
        onPress={slowly}
        {...(playing?.slow === true ? { playback: { durationMs: playing.durationMs, id: playing.id } } : {})}
      />
    </View>
  )
  return (
    // The footprint stays the pair's whichever is shown.
    // At a large system text size the notice may need more than the pair's width: it takes it (min, not fixed).
    <Swap contentKey={notice === undefined ? 'pair' : 'notice'} layout={{ minWidth: box.width * 2, minHeight: box.height, ...pull }}>
      {notice === undefined ? (
        pair
      ) : (
        <View
          layout={{
            flex: 1,
            justifyContent: 'center',
            alignItems: align === 'start' ? 'flex-start' : align === 'end' ? 'flex-end' : 'center',
            // On the glyphs' edge, as the pair's glyphs are.
            ...(align === 'start' ? { paddingLeft: slack } : align === 'end' ? { paddingRight: slack } : {}),
          }}
          {...a11yProps(notice.action === undefined ? { label: notice.spoken, live: 'polite' } : undefined)}
        >
          {notice.action === undefined ? (
            <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
              {notice.text}
            </Text>
          ) : (
            <TextButton label={notice.text} tone="escape" pressMode="tap" onPress={notice.action} a11y={{ label: notice.spoken, role: 'button', live: 'polite' }} />
          )}
        </View>
      )}
    </Swap>
  )
})
