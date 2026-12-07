// About: the attribution the dictionary licence requires (CC-CEDICT, CC BY-SA 4.0; the text is in
// src/assets/dict/NOTICE.md) and the other notices. Each notice opens its source.

import { Linking } from 'nitro-ui-core'
import { Text, View } from 'nitro-ui-renderer'
import { ListRow, usePress } from '../../ui'
import { color, en, space } from '../../theme/tokens'
import { withDevState, type ScreenProps } from '../history/devState'
import { Group, Page } from './common'
import { LICENCE_URL, NOTICES, REQUIRED_ATTRIBUTION, type Notice } from './notices'

function NoticeBlock({ notice }: { readonly notice: Notice }) {
  const url = notice.url
  const recognizers = usePress({ mode: 'tap', scale: false, disabled: url === undefined, onPress: () => url !== undefined && void Linking.openURL(url) })
  return (
    <View
      gestureRecognizers={url !== undefined ? recognizers : undefined}
      layout={{ paddingHorizontal: space.margin, paddingVertical: space.s12 }}
    >
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={color.ink} numberOfLines={1} iosRenderer="core-text">
        {notice.title}
      </Text>
      {notice.lines.map((line, i) => (
        <Text key={i} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary}>
          {line}
        </Text>
      ))}
    </View>
  )
}

function AboutScreen(_: ScreenProps) {
  return (
    <Page title="About">
      <Text
        fontSize={en.body.size}
        lineHeight={en.body.lineHeight}
        color={color.inkSecondary}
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
