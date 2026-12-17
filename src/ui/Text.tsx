// The app's Text: NitroUI's, with its font size and line height following the system text size (`src/ui/textSize.ts`).
// Every label in the app uses this one. NitroUI draws sizes as fixed points on both platforms (iOS by design; Android
// through patches/nitro-ui-renderer@0.4.0.patch), so this is the one place the setting reaches them. Inside a transcript
// turn (`TranscriptScope`) the sizes pass through unchanged: the transcript scales its own type.

import { useContext, type ComponentProps } from 'react'
import { Text as NitroText } from 'nitro-ui-renderer'
import { TranscriptScope, useUiTextScale } from './textSize'

export type TextProps = ComponentProps<typeof NitroText>

const DEFAULT_SIZE = 17

export function Text(props: TextProps) {
  const scale = useUiTextScale()
  const inTranscript = useContext(TranscriptScope)
  if (scale === 1 || inTranscript) return <NitroText {...props} />
  const fontSize = Math.round((props.fontSize ?? DEFAULT_SIZE) * scale * 2) / 2
  const lineHeight = props.lineHeight === undefined ? undefined : Math.round(props.lineHeight * scale)
  return <NitroText {...props} fontSize={fontSize} {...(lineHeight === undefined ? {} : { lineHeight })} />
}
