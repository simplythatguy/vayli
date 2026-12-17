// The delete confirmation (settings-08), used by History and Settings: a kit Sheet holding one centred
// block (title `en.title`, message `en.secondary` `inkTertiary`, both centre-aligned), then Cancel and
// a coral Delete pill as equal halves 8 apart. The coral fill is the design system's one exception
// (14.8): the action is destructive and must win the eye.

import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { Pill, Sheet, TextButton } from '../../ui'
import { en, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'

export interface ConfirmSheetProps {
  readonly visible: boolean
  readonly title: string
  readonly message?: string
  /** Label of the destructive action. Default "Delete". */
  readonly action?: string
  readonly onConfirm: () => void
  readonly onClose: () => void
}

export function ConfirmSheet({ visible, title, message, action = 'Delete', onConfirm, onClose }: ConfirmSheetProps) {
  const c = useColors()
  return (
    <Sheet visible={visible} onClose={onClose} label={title}>
      <View layout={{ paddingTop: space.s24, alignItems: 'center', gap: space.s8 }}>
        <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={c.ink} textAlign="center">
          {title}
        </Text>
        {message !== undefined ? (
          <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} textAlign="center">
            {message}
          </Text>
        ) : null}
      </View>
      <View layout={{ marginTop: space.s24, flexDirection: 'row', gap: space.s8, alignItems: 'center' }}>
        <View layout={{ flex: 1, alignItems: 'center' }}>
          <TextButton label="Cancel" tone="escape" onPress={onClose} />
        </View>
        <Pill
          label={action}
          destructive
          onPress={() => {
            onConfirm()
            onClose()
          }}
        />
      </View>
    </Sheet>
  )
}
