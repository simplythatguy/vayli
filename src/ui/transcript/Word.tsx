// One Chinese word in a transcript line (13.7). The hot path: live captions re-render the last words of
// the last line several times a second on the main thread. Rules this component keeps:
// - memoised on the word's own fields, so an earlier word never re-renders when later words arrive;
// - its box is sized for its reading aid from the first frame (the aid is laid out but invisible while
//   partial) and then locked: it never shrinks while its line is on screen, so a state change moves nothing;
// - the lock is read from the native frame in a layout effect and kept in a ref (no extra render);
// - gesture recognizers are created once, the first time the word becomes tappable;
// - motion (docs/MOTION.md) runs natively on the word's own MotionView and never moves the box:
//   a word arriving in a live turn resolves from a soft blur (legible in about 40 ms), a revised partial
//   word refocuses, partial grey settles to its final ink, and a state change cross-fades in place.
//   Words already on screen are never touched by a later word.

import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { color, dottedUnderline, type ReadingAid } from '../../theme/tokens'
import { a11yProps } from '../a11y'
import { haptic } from '../haptics'
import { crossfade, stepIn } from '../motion/animate'
import { useChange } from '../motion/hooks'
import { MotionViewHost, type MotionView } from '../motion/native'
import { entranceOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import {
  aidContent,
  dotOffsets,
  glyphWidth,
  lockedMinWidth,
  lockKey,
  nextLock,
  planWordBox,
  wordAppearance,
  type LineMetrics,
  type WidthLock,
} from './layout'
import { AidStack } from './ReadingAid'
import type { AidSyllable, LineVariant, LineWord } from './types'

/** Stable callbacks the line hands to its words. Receives the latest word object. */
export interface WordEvents {
  press(word: LineWord): void
  longPress(word: LineWord): void
}

export interface WordProps {
  readonly word: LineWord
  readonly mode: ReadingAid
  readonly variant: LineVariant
  readonly metrics: LineMetrics
  readonly events: WordEvents
  readonly highlighted: boolean
  /** The word is arriving in a live turn: it resolves into focus when it mounts. Read once, at mount. */
  readonly arrive?: boolean
}

const STATE_NAMES = { new: 'new word', heard: 'heard before', practising: 'practising', known: 'known' } as const

/**
 * Dotted underline (section 5): 2 pt dots at a 5 pt pitch under the glyphs only. Never re-renders.
 * When the word turns Practising while on screen, the dots draw in left to right (`drawIn`).
 */
const DottedUnderline = memo(function DottedUnderline({ width, drawIn }: { readonly width: number; readonly drawIn: boolean }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(() => (drawIn ? entranceOf('underline', 0, 0, isReducedMotion()) : undefined), [])
  return (
    <MotionViewHost
      entrance={entrance}
      layout={{ position: 'absolute', left: 0, bottom: 0, width, height: dottedUnderline.dot }}
      isUserInteractionEnabled={false}
    >
      {dotOffsets(width).map((x, i) => (
        <View
          key={i}
          layout={{ position: 'absolute', left: x, top: 0, width: dottedUnderline.dot, height: dottedUnderline.dot }}
          style={{ background: dottedUnderline.color, cornerRadius: dottedUnderline.dot / 2 }}
        />
      ))}
    </MotionViewHost>
  )
})

const SOLID_UNDERLINE = 2

function sameAid(a: readonly AidSyllable[] | undefined, b: readonly AidSyllable[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    if (x.respelling !== y.respelling || x.pinyin !== y.pinyin || x.tone !== y.tone) return false
  }
  return true
}

export function sameWord(a: LineWord, b: LineWord): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.text === b.text &&
      a.state === b.state &&
      a.isPartial === b.isPartial &&
      a.trailing === b.trailing &&
      sameAid(a.aid, b.aid))
  )
}

function propsEqual(a: WordProps, b: WordProps): boolean {
  return (
    sameWord(a.word, b.word) &&
    a.mode === b.mode &&
    a.variant === b.variant &&
    a.metrics === b.metrics &&
    a.events === b.events &&
    a.highlighted === b.highlighted
  )
}

export const Word = memo(function Word({ word, mode, variant, metrics, events, highlighted, arrive = false }: WordProps) {
  const latest = useRef(word)
  latest.current = word
  const body = useRef<MotionView | null>(null)
  const rendered = useRef(false)
  // Fixed at mount: a word arriving in a live turn resolves from a soft blur. Shared object, no allocation.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const arrival = useMemo(() => (arrive && variant === 'live' ? entranceOf('caption', 0, 0, isReducedMotion()) : undefined), [])

  const content = useMemo(() => aidContent(word.aid, mode), [word.aid, mode])
  const hasAid = content.syllables !== null || content.pinyin !== null
  const look = wordAppearance({ state: word.state, isPartial: word.isPartial, hasAid, mode, variant, highlighted })
  const lookRef = useRef(look)
  lookRef.current = look

  // Width lock: the box never shrinks for the same text in the same mode.
  const key = lockKey(word, mode, variant)
  const lock = useRef<WidthLock | undefined>(undefined)
  const box = useRef<ViewRef | null>(null)
  // The glyph-and-aid column carries the lock, so punctuation after the word holds its place too.
  const column = useRef<ViewRef | null>(null)
  const glyphBox = useRef<ViewRef | null>(null)
  const aidBox = useRef<ViewRef | null>(null)
  const eventsRef = useRef(events)
  eventsRef.current = events
  const minWidth = lockedMinWidth(lock.current, key)

  // Motion on change, never on the first render. Each acts on this word's own view only.
  const wasPartial = useRef(word.isPartial)
  useChange(word.text, () => {
    if (word.isPartial) stepIn(body.current, 'revise') // the recogniser rewrote the tail: refocus
  })
  useChange(`${look.ink}|${look.reservesAid ? 1 : 0}|${look.underline}`, () => {
    // Partial grey settling to its final ink, or a state change (new → heard → practising → known).
    crossfade(body.current, wasPartial.current ? 'final' : 'mark')
  })
  useLayoutEffect(() => {
    wasPartial.current = word.isPartial
    rendered.current = true
  })

  useLayoutEffect(() => {
    // Only a word sized for an aid can shrink later (when the aid hides), so only it needs a lock.
    if (!look.reservesAid || column.current === null) return
    lock.current = nextLock(lock.current, key, column.current.getFrame().width)
    if (__DEV__ && glyphBox.current !== null && aidBox.current !== null) {
      // Check on device that native layout follows the aid-wider-than-word rule (section 2).
      // Compare in window coordinates: the aid sits inside its band, the glyphs inside their own wrapper.
      const glyph = glyphBox.current.getFrameInWindow()
      const aid = aidBox.current.getFrameInWindow()
      const plan = planWordBox(glyph.width, aid.width)
      const aidX = aid.x - glyph.x
      if (Math.abs(aidX - (plan.aidX - plan.glyphX)) > 0.5) {
        console.warn(`[ui] word box off plan for "${word.text}": aid x ${aidX} vs ${plan.aidX - plan.glyphX}`)
      }
    }
  })

  // Recognizers: created once, the first time the word is tappable. Callbacks read the latest word.
  const recognizers = useRef<(TapGestureRecognizer | LongPressGestureRecognizer)[] | undefined>(undefined)
  if (look.tappable && recognizers.current === undefined) {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => {
      if (lookRef.current.tappable) eventsRef.current.press(latest.current)
    }
    const long = new LongPressGestureRecognizer()
    long.onLongPress = (recognizer) => {
      if (recognizer.state !== GestureRecognizerState.Began || !lookRef.current.longPressable) return
      haptic('selection')
      eventsRef.current.longPress(latest.current)
    }
    recognizers.current = [tap, long]
  }

  const glyph = metrics.glyph
  const underlineWidth = look.underline === 'dotted' ? glyphWidth(word.text, glyph.size) : 0
  const spokenState = word.state !== null && variant === 'live' ? `, ${STATE_NAMES[word.state]}` : ''
  const pinyinSpoken = word.aid !== undefined ? `, ${word.aid.map((s) => s.pinyin).join(' ')}` : ''

  return (
    <View
      ref={box}
      gestureRecognizers={recognizers.current}
      layout={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingHorizontal: metrics.hitPad,
        height: metrics.box,
      }}
      {...a11yProps(
        word.isPartial
          ? { hidden: true }
          : { label: `${word.text}${pinyinSpoken}${spokenState}`, role: look.tappable ? 'button' : 'text' },
      )}
    >
      <MotionViewHost ref={body} entrance={arrival} layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      <View ref={column} layout={{ flexDirection: 'column', alignItems: 'flex-start', minWidth }}>
        <View layout={{ height: metrics.band, justifyContent: 'flex-end', alignSelf: 'center' }}>
          {look.reservesAid ? (
            <View ref={aidBox}>
              <AidStack
                content={content}
                ink={look.aidInk}
                secondInk={look.aidSecondInk}
                visible={look.aidVisible}
                animate={variant === 'live'}
              />
            </View>
          ) : null}
        </View>
        <View ref={glyphBox} layout={{ alignSelf: 'flex-start' }}>
          <Text
            fontSize={glyph.size}
            lineHeight={glyph.lineHeight}
            fontWeight={glyph.weight}
            color={look.ink}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {word.text}
          </Text>
          {look.underline === 'dotted' ? <DottedUnderline width={underlineWidth} drawIn={rendered.current} /> : null}
          {look.underline === 'solid' ? (
            <View
              layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: SOLID_UNDERLINE }}
              style={{ background: color.ink }}
            />
          ) : null}
        </View>
      </View>
      {word.trailing !== undefined && word.trailing.length > 0 ? (
        <View layout={{ paddingTop: metrics.band }}>
          <Text
            fontSize={glyph.size}
            lineHeight={glyph.lineHeight}
            fontWeight={glyph.weight}
            color={word.isPartial ? look.ink : variant === 'live' ? color.ink : color.inkSecondary}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {word.trailing}
          </Text>
        </View>
      ) : null}
      </MotionViewHost>
    </View>
  )
}, propsEqual)
