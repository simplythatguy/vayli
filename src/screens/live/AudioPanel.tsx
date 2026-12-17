// Audio (design B, docs/design/mockups/output-visual/b-language-rows): where each language plays and which
// microphone listens. One row per language, each picking its place; under them the one microphone row, only when the
// AirPods' microphone can be used. The same panel is the Audio sheet on Live (from the ear row and the ⋯ menu's route
// row) and the page Settings › Audio. Everything it shows comes from `src/app/audioRoute.ts`.
import { memo, useCallback, useRef, useSyncExternalStore } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { Icon, TextButton, haptic, type IconName } from '../../ui'
import { a11yProps } from '../../ui/a11y'
import { usePress } from '../../ui/press'
import { audioSheet as tokens, chunkLine, en, press } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import {
  AUTOMATIC,
  CALL_MODE_NOTE,
  LANGUAGE_TITLE,
  audioContext,
  audioSheet,
  chooseInput,
  chooseSpot,
  inputLabel,
  spotLabel,
  type AudioSheetModel,
  type InputSource,
  type Language,
  type LanguageRow,
  type RouteWithPlaces,
  type Spot,
} from '../../app/audioRoute'
import { audioChoiceOf, audioPatch, type SettingsStore } from '../../app/settings'
import type { Ear } from '../../live/types'

/** Which language's voice is playing right now (the engine's per-output activity). */
export interface Playing {
  readonly english: boolean
  readonly chinese: boolean
}

function glyphOf(spot: Spot, ownerEar: Ear): IconName {
  switch (spot) {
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

const glyphSize = (spot: Spot) => (spot === 'none' ? tokens.place.noneGlyph : spot === 'buds' ? tokens.place.budsGlyph : tokens.place.glyph)

/** A still level mark: five bars while the language's voice plays, five dots while it is quiet. It does not animate. */
const Level = memo(function Level({ playing }: { readonly playing: boolean }) {
  const c = useColors()
  const { bar, gap, still, height } = tokens.level
  return (
    <View isUserInteractionEnabled={false} layout={{ height, flexDirection: 'row', alignItems: 'center', gap }} {...a11yProps({ hidden: true })}>
      {tokens.level.playing.map((h, i) => (
        <View key={i} layout={{ width: bar, height: playing ? h : still }} style={{ background: c.ink, cornerRadius: bar / 2 }} />
      ))}
    </View>
  )
})

const Place = memo(function Place({
  language,
  spot,
  selected,
  ownerEar,
  playing,
  onChoose,
}: {
  readonly language: Language
  readonly spot: Spot
  readonly selected: boolean
  readonly ownerEar: Ear
  /** The language's voice is playing here now (said after the label). */
  readonly playing: boolean
  readonly onChoose: (language: Language, spot: Spot) => void
}) {
  const c = useColors()
  const latest = useRef(onChoose)
  latest.current = onChoose
  const layer = useRef(null)
  const recognizers = usePress({
    onPress: () => {
      haptic('selection')
      latest.current(language, spot)
    },
    layer,
  })
  const ink = selected ? c.ink : c.inkQuiet
  const p = tokens.place
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ width: p.width, height: p.height, alignItems: 'center', justifyContent: 'center', gap: p.barGap }}
      {...a11yProps({ label: `${spotLabel(language, spot)}${selected && playing ? ', playing' : ''}`, role: 'button', state: { selected } })}
    >
      <View layout={{ height: p.glyphBox, alignItems: 'center', justifyContent: 'center' }}>
        <View
          ref={layer}
          layout={{ position: 'absolute', width: press.circle, height: press.circle, top: (p.glyphBox - press.circle) / 2, left: -press.circle / 2 + glyphSize(spot) / 2 }}
          style={{ cornerRadius: press.circle / 2 }}
        />
        <Icon name={glyphOf(spot, ownerEar)} size={glyphSize(spot)} color={ink} />
      </View>
      <View layout={{ width: 16, height: 2 }} style={{ background: c.ink, cornerRadius: 1, opacity: selected ? 1 : 0 }} />
    </View>
  )
})

function Row({ row, playing, ownerEar, onChoose }: { readonly row: LanguageRow; readonly playing: boolean; readonly ownerEar: Ear; readonly onChoose: (language: Language, spot: Spot) => void }) {
  const c = useColors()
  const silent = row.selected === 'none'
  const type = chunkLine.lead.en
  return (
    <View layout={{ minHeight: tokens.row, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
      {/* The places say it all to the screen reader ("English, plays in your AirPod, selected"): the name is not a stop. */}
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: tokens.nameGap, paddingVertical: 4 }} {...a11yProps({ hidden: true })}>
        <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={silent ? c.inkSecondary : c.ink} iosRenderer="label">
          {LANGUAGE_TITLE[row.language]}
        </Text>
        {silent ? null : <Level playing={playing} />}
      </View>
      <View layout={{ flexDirection: 'row', marginRight: -tokens.placesOverhang, marginLeft: 'auto' }}>
        {row.spots.map((s) => (
          <Place key={s.spot} language={row.language} spot={s.spot} selected={s.spot === row.selected} ownerEar={ownerEar} playing={playing && !silent} onChoose={onChoose} />
        ))}
      </View>
    </View>
  )
}

const InputOption = memo(function InputOption({
  input,
  label,
  glyph,
  selected,
  onChoose,
}: {
  readonly input: InputSource
  readonly label: string
  readonly glyph: IconName
  readonly selected: boolean
  readonly onChoose: (input: InputSource) => void
}) {
  const c = useColors()
  const latest = useRef(onChoose)
  latest.current = onChoose
  const recognizers = usePress({
    onPress: () => {
      haptic('selection')
      latest.current(input)
    },
  })
  const ink = selected ? c.ink : c.inkQuiet
  const t = tokens.input
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ minHeight: t.row, flexDirection: 'row', alignItems: 'center', gap: t.labelGap }}
      {...a11yProps({ label: `Listen with the ${label}`, role: 'button', state: { selected } })}
    >
      <Icon name={glyph} size={t.glyph} color={ink} />
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} fontWeight={selected ? 'medium' : 'regular'} color={ink} iosRenderer="label">
        {label}
      </Text>
      {selected ? <Icon name="check" size={t.check} color={c.ink} /> : null}
    </View>
  )
})

/** "Automatic" while Automatic chooses; "↺ Automatic" to hand the choice back otherwise. */
export function AutomaticControl({ automatic, onPress }: { readonly automatic: boolean; readonly onPress: () => void }) {
  const c = useColors()
  if (automatic) {
    return (
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.inkTertiary} iosRenderer="label" {...a11yProps({ label: 'Automatic, on' })}>
        Automatic
      </Text>
    )
  }
  return <TextButton label="Automatic" icon="retry" iconSize={18} onPress={onPress} a11y={{ label: 'Back to Automatic', role: 'button' }} />
}

export interface AudioPanelProps {
  readonly model: AudioSheetModel
  readonly ownerEar: Ear
  readonly playing: Playing
  readonly onSpot: (language: Language, spot: Spot) => void
  readonly onInput: (input: InputSource) => void
}

/** The rows, the note and the microphone row (the title and Automatic sit in the sheet's title row or the page's header). */
export function AudioPanel({ model, ownerEar, playing, onSpot, onInput }: AudioPanelProps) {
  const c = useColors()
  const t = tokens.input
  return (
    <View>
      {model.rows.map((row) => (
        <Row key={row.language} row={row} playing={row.language === 'english' ? playing.english : playing.chinese} ownerEar={ownerEar} onChoose={onSpot} />
      ))}
      {model.note !== undefined && model.note !== CALL_MODE_NOTE ? <Note text={model.note} /> : null}
      {model.inputs !== undefined ? (
        <View layout={{ marginTop: t.top }}>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.gap }}>
            <View layout={{ minHeight: t.row, justifyContent: 'center' }}>
              <Icon name="mic" size={t.mic} color={c.inkTertiary} />
            </View>
            {model.inputs.options.map((input) => (
              <InputOption
                key={input}
                input={input}
                label={inputLabel(input, model.inputs!.airpodLabel)}
                glyph={input === 'phone' ? 'phoneSpeaker' : model.inputs!.airpodLabel === 'AirPods' ? 'route' : ownerEar === 'left' ? 'earLeft' : 'earRight'}
                selected={model.inputs!.selected === input}
                onChoose={onInput}
              />
            ))}
          </View>
          {model.note === CALL_MODE_NOTE ? <Note text={model.note} /> : null}
        </View>
      ) : null}
    </View>
  )
}

function Note({ text }: { readonly text: string }) {
  const c = useColors()
  return (
    <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} layout={{ marginTop: 2 }} iosRenderer="label">
      {text}
    </Text>
  )
}

/** The route, the settings and the choices, for the panel. `correctBuds`: the owner says both AirPods are in. */
export function useAudio({
  settings,
  route,
  correctBuds,
}: {
  readonly settings: SettingsStore
  readonly route: RouteWithPlaces | undefined
  readonly correctBuds?: () => void
}) {
  const english = useSyncExternalStore(settings.subscribe, () => settings.get().englishPlace)
  const chinese = useSyncExternalStore(settings.subscribe, () => settings.get().chinesePlace)
  const input = useSyncExternalStore(settings.subscribe, () => settings.get().inputSource)
  const ownerEar = useSyncExternalStore(settings.subscribe, () => settings.get().ownerEar)
  const choice = { english, chinese, input }
  const ctx = audioContext(route, ownerEar)
  const model = audioSheet(choice, ctx)
  const latest = useRef({ ctx, correctBuds })
  latest.current = { ctx, correctBuds }

  const onSpot = useCallback(
    (language: Language, spot: Spot) => {
      const current = audioChoiceOf(settings.get())
      const { ctx: now, correctBuds: correct } = latest.current
      const result = chooseSpot(current, language, spot, now)
      // Automatic and the unseen second bud: a correction of the bud count, not a choice; Automatic plays one AirPod each.
      if (result.twoBuds && correct !== undefined && current.english === 'auto' && current.chinese === 'auto') {
        correct()
        return
      }
      settings.set(audioPatch(result.choice, settings.get().ownerEar))
    },
    [settings],
  )
  const onInput = useCallback(
    (next: InputSource) => settings.set(audioPatch(chooseInput(audioChoiceOf(settings.get()), next, latest.current.ctx), settings.get().ownerEar)),
    [settings],
  )
  const onAutomatic = useCallback(() => settings.set(audioPatch(AUTOMATIC, settings.get().ownerEar)), [settings])
  return { model, ownerEar, onSpot, onInput, onAutomatic }
}

