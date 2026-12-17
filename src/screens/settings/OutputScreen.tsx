// Settings › Audio (design B, docs/design/mockups/output-visual/b-language-rows/06-settings-page): the same panel as
// Live's Audio sheet on a page. Where each language plays and which microphone listens; Automatic in the header.
// The route is the engine's own (the live session's remembered bud count applies on Live).

import { useEffect, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import type { EngineLike } from '../history/deps'
import { useDeps } from '../history/deps'
import { withDevState, type ScreenProps } from '../history/devState'
import { space } from '../../theme/tokens'
import { AudioPanel, AutomaticControl, useAudio } from '../live/AudioPanel'
import { Page, useAudioRoute } from './common'

/** Which language's voice is playing, from the engine's level events. */
function usePlaying(engine: EngineLike) {
  const [playing, setPlaying] = useState({ english: false, chinese: false })
  useEffect(
    () =>
      engine.subscribe((event) => {
        if (event.type !== 'level') return
        const { isOwnerEarPlaying: english, isOtherEarPlaying: chinese } = event.event
        setPlaying((p) => (p.english === english && p.chinese === chinese ? p : { english, chinese }))
      }),
    [engine],
  )
  return playing
}

function OutputScreen(_: ScreenProps) {
  const { settings, engine } = useDeps()
  const route = useAudioRoute(engine)
  const audio = useAudio({ settings, route })
  const playing = usePlaying(engine)
  return (
    <Page title="Audio" headerEnd={<AutomaticControl automatic={audio.model.automatic} onPress={audio.onAutomatic} />}>
      <View layout={{ marginTop: space.s24, paddingHorizontal: space.margin }}>
        <AudioPanel model={audio.model} ownerEar={audio.ownerEar} playing={playing} onSpot={audio.onSpot} onInput={audio.onInput} />
      </View>
    </Page>
  )
}

export default withDevState(OutputScreen)
