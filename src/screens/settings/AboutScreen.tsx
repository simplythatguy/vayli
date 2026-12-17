// About: the attribution the dictionary licence requires (CC-CEDICT, CC BY-SA 4.0; the text is in
// src/assets/dict/NOTICE.md) and the other notices. Each notice opens its source.

import { Linking } from 'nitro-ui-core'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { ListRow, usePress } from '../../ui'
import { en, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Page } from './common'
import { LICENCE_URL, NOTICES, REQUIRED_ATTRIBUTION, type Notice } from './notices'

function NoticeBlock({ notice }: { readonly notice: Notice }) {
  const c = useColors()
  const url = notice.url
  const recognizers = usePress({ mode: 'tap', scale: false, disabled: url === undefined, onPress: () => url !== undefined && void Linking.openURL(url) })
  return (
    <View
      gestureRecognizers={url !== undefined ? recognizers : undefined}
      layout={{ paddingHorizontal: space.margin, paddingVertical: space.s12 }}
    >
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.ink} iosRenderer="label">
        {notice.title}
      </Text>
      {notice.lines.map((line, i) => (
        <Text key={i} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary}>
          {line}
        </Text>
      ))}
    </View>
  )
}

function AboutScreen(_: ScreenProps) {
  const c = useColors()
  return (
    <Page title="About">
      <Text
        fontSize={en.body.size}
        lineHeight={en.body.lineHeight}
        color={c.inkSecondary}
        layout={{ paddingHorizontal: space.margin, paddingTop: space.s24 }}
      >
        {REQUIRED_ATTRIBUTION}
      </Text>
      <Group>
        {NOTICES.map((notice) => (
          <NoticeBlock key={notice.title} notice={notice} />
        ))}
      </Group>
      <Group>
        <ListRow title="CC BY-SA 4.0" chevron onPress={() => void Linking.openURL(LICENCE_URL)} />
      </Group>
    </Page>
  )
}

export default withDevState(AboutScreen)
