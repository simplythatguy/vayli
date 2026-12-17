// The reading aid of a whole word or phrase outside the transcript: result rows (13.20), the session
// end and the sheet. Sound it out draws the respelling with a pitch line over each syllable (13.22);
// Pinyin shows pinyin; Both shows the respelling with pinyin under it. Off the transcript, None still
// shows the respelling: these are the places the owner looks up how something sounds.

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import { readingAid, type ReadingAid, type TypeStyle } from '../../../theme/tokens'
import { RespelledSyllables } from '../../../ui'
import type { Reading } from './reading'

export interface ReadingAidTextProps {
  readonly reading: Reading
  readonly mode: ReadingAid
  readonly ink: number
  /** Ink of the second line in Both mode. */
  readonly secondInk?: number
  readonly type?: TypeStyle
  readonly secondType?: TypeStyle
  readonly pitch?: 'ruby' | 'large'
  readonly align?: 'start' | 'center'
}

export const ReadingAidText = memo(function ReadingAidText(props: ReadingAidTextProps) {
  const { reading, mode, ink, type = readingAid.row, pitch = 'ruby', align = 'start' } = props
  const secondType = props.secondType ?? readingAid.rubySecond
  const secondInk = props.secondInk ?? ink
  const respelling =
    reading.syllables.length > 0 ? <RespelledSyllables syllables={reading.syllables} ink={ink} size={pitch} type={type} /> : null
  const pinyin = (style: TypeStyle, color: number) =>
    reading.pinyin === '' ? null : (
      <Text fontSize={style.size} lineHeight={style.lineHeight} fontWeight={style.weight} color={color} textAlign={align === 'center' ? 'center' : 'start'} iosRenderer="label">
        {reading.pinyin}
      </Text>
    )
  if (mode === 'pinyin') return pinyin(type, ink)
  if (mode === 'both') {
    return (
      <View layout={{ alignItems: align === 'center' ? 'center' : 'flex-start' }}>
        {respelling}
        {pinyin(secondType, secondInk)}
      </View>
    )
  }
  return respelling
})
