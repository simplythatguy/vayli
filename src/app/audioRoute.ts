// Where each language plays and which microphone listens (the Audio sheet and Settings › Audio, design B: one row
// per language, each picking its place). Pure: the engine contract's types mirrored for JS, the supported
// combinations, which places a row offers on the current route, and the mapping to the engine config and to the
// stored settings. The engine fields are optional until the engine reports them (older routes fall back to
// `activeMode`).
import type { AudioRouteInfo, Ear, OutputMode } from '../live/types'
import { device } from './device'

/** Where one language's voice plays (the engine contract's `Place`). `auto` only as a pair: today's automatic behaviour. */
export type Place = 'auto' | 'leftEar' | 'rightEar' | 'bothEars' | 'phone' | 'none'
/** The one microphone listening for both languages (iOS records from one at a time). */
export type InputSource = 'phone' | 'airpods'
export type Language = 'english' | 'chinese'

/** What the owner chose. Both places `auto` with the phone's microphone is Automatic. */
export interface AudioChoice {
  readonly english: Place
  readonly chinese: Place
  readonly input: InputSource
}

export const AUTOMATIC: AudioChoice = { english: 'auto', chinese: 'auto', input: 'phone' }

/** The route event's newer fields (engine contract, 2026-12-16), optional until every engine sends them. */
export type RouteWithPlaces = AudioRouteInfo & {
  readonly earbudsConnected?: boolean
  readonly airpodsMicAvailable?: boolean
  readonly englishPlaying?: Place
  readonly chinesePlaying?: Place
}

/** The engine config's fields for places and input (`LiveConfig`), with `outputMode` derived for older engines. */
export interface EngineAudio {
  readonly englishPlace: Place
  readonly chinesePlace: Place
  readonly inputSource: InputSource
  readonly outputMode: OutputMode
}

export type BudCount = 'one' | 'two' | 'unknown'

/** What the route allows now, from the engine's route event and the owner's ear. */
export interface AudioContext {
  readonly earbuds: boolean
  /** How many buds are in, when earbuds are connected; `unknown` is the engine's guess (iOS cannot tell). */
  readonly buds: BudCount
  readonly airpodsMic: boolean
  readonly ownerEar: Ear
  /** Where each language is actually playing (never `auto`). */
  readonly playing: { readonly english: Place; readonly chinese: Place }
  /** Why the AirPods and the phone speaker cannot play together on this phone now (the engine's words), if they cannot. */
  readonly speakerBlocked?: string
}

/** One place a row draws: the owner's bud, the other bud, both buds, the phone, or no sound. */
export type Spot = 'ownBud' | 'otherBud' | 'buds' | 'phone' | 'none'

export interface SpotOption {
  readonly spot: Spot
  /** The second AirPod Automatic cannot see: drawn quiet; choosing it says both are in. */
  readonly unseen: boolean
}

export interface LanguageRow {
  readonly language: Language
  readonly spots: readonly SpotOption[]
  readonly selected: Spot
}

export interface AudioSheetModel {
  readonly automatic: boolean
  readonly rows: readonly [LanguageRow, LanguageRow]
  /** The microphone choices; absent when the AirPods' microphone is not available (nothing to choose). */
  readonly inputs?: { readonly options: readonly InputSource[]; readonly selected: InputSource; readonly airpodLabel: 'AirPod' | 'AirPods' }
  /** One quiet line under the rows, or none. */
  readonly note?: string
}

const SPOT_ORDER: readonly Spot[] = ['ownBud', 'otherBud', 'buds', 'phone', 'none']
const HEADPHONES = new Set<AudioRouteInfo['output']>(['airpods', 'bluetooth', 'wiredHeadphones'])

export const CALL_MODE_NOTE = 'Call mode: hears you best, others less; one sound in both ears'
export const TURNS_NOTE = 'In turn, after each speaker'

const other = (ear: Ear): Ear => (ear === 'left' ? 'right' : 'left')
const sidePlace = (ear: Ear): Place => (ear === 'left' ? 'leftEar' : 'rightEar')
const inEars = (p: Place) => p === 'leftEar' || p === 'rightEar' || p === 'bothEars'

/** The places an output mode plays (the engine's modes before places existed). */
export function placesOfMode(mode: OutputMode, ownerEar: Ear): { english: Place; chinese: Place } {
  switch (mode) {
    case 'auto':
      return { english: 'auto', chinese: 'auto' }
    case 'earsAndSpeaker':
      return { english: 'bothEars', chinese: 'phone' }
    case 'splitEars':
      return { english: sidePlace(ownerEar), chinese: sidePlace(other(ownerEar)) }
    case 'bothEars':
      return { english: 'bothEars', chinese: 'bothEars' }
    case 'speakerTurns':
      return { english: 'phone', chinese: 'phone' }
  }
}

/** The route as the sheet needs it. Without a route: the owner's usual setup, English in the AirPod, 中文 on the phone. */
export function audioContext(route: RouteWithPlaces | undefined, ownerEar: Ear): AudioContext {
  if (route === undefined) {
    return { earbuds: false, buds: 'unknown', airpodsMic: false, ownerEar, playing: { english: 'bothEars', chinese: 'phone' } }
  }
  const earbuds = route.earbudsConnected ?? (HEADPHONES.has(route.output) && route.warning !== 'notHeadphones')
  const buds: BudCount = route.budsInEar === 'two' ? 'two' : route.budsInEar === 'one' ? 'one' : 'unknown'
  const fromMode = placesOfMode(route.activeMode === 'auto' ? 'earsAndSpeaker' : route.activeMode, ownerEar)
  const playing = {
    english: route.englishPlaying !== undefined && route.englishPlaying !== 'auto' ? route.englishPlaying : fromMode.english,
    chinese: route.chinesePlaying !== undefined && route.chinesePlaying !== 'auto' ? route.chinesePlaying : fromMode.chinese,
  }
  const airpodsMic = earbuds && (route.airpodsMicAvailable ?? route.output === 'airpods')
  const refused = route.warning === 'dualOutputUnavailable' || route.speakerTier === 'unavailable'
  const detail = route.speakerTierDetail?.trim() ?? ''
  const speakerBlocked = !refused ? undefined : detail !== '' ? sentence(detail) : `This ${device.name} can’t play the AirPods and its speaker together.`
  return { earbuds, buds, airpodsMic, ownerEar, playing, ...(speakerBlocked === undefined ? {} : { speakerBlocked }) }
}

/** The engine's sentence, capitalised and ending in a full stop ("iPhone" and "iOS" keep their small i). */
function sentence(text: string): string {
  const capital = /^i[A-Z]/.test(text) ? text : text[0]!.toUpperCase() + text.slice(1)
  return /[.!?]$/.test(capital) ? capital : `${capital}.`
}

/** The contract's supported combinations; the engine falls back to Automatic for anything else. */
export function isSupported(choice: AudioChoice): boolean {
  const { english: en, chinese: zh, input } = choice
  if (en === 'auto' || zh === 'auto') return en === zh && input === 'phone'
  if (input === 'airpods') return (en === 'bothEars' || en === 'none') && (zh === 'bothEars' || zh === 'none')
  if (en === 'none' || zh === 'none') return true
  if ((inEars(en) && zh === 'phone') || (inEars(zh) && en === 'phone')) return true
  if ((en === 'leftEar' && zh === 'rightEar') || (en === 'rightEar' && zh === 'leftEar')) return true
  if (en === 'bothEars' && zh === 'bothEars') return true
  return en === 'phone' && zh === 'phone'
}

export function isAutomatic(choice: AudioChoice): boolean {
  return choice.english === 'auto' && choice.chinese === 'auto' && choice.input === 'phone'
}

/** The microphone in use: the AirPods' only while they can be used. */
export function effectiveInput(choice: AudioChoice, ctx: AudioContext): InputSource {
  return choice.input === 'airpods' && ctx.airpodsMic ? 'airpods' : 'phone'
}

/** Where a language is shown playing: Automatic's or a place the route lost shows what actually plays. */
export function shownPlace(choice: AudioChoice, language: Language, ctx: AudioContext): Place {
  const chosen = choice[language]
  if (chosen === 'auto') return ctx.playing[language]
  if (inEars(chosen) && !ctx.earbuds) return ctx.playing[language]
  return chosen
}

/** The spot that draws a place in a language's row. */
export function spotOf(place: Place, ctx: AudioContext): Spot {
  switch (place) {
    case 'none':
      return 'none'
    case 'phone':
    case 'auto':
      return 'phone'
    case 'bothEars':
      return ctx.buds === 'two' ? 'buds' : 'ownBud'
    case 'leftEar':
    case 'rightEar':
      return place === sidePlace(ctx.ownerEar) ? 'ownBud' : 'otherBud'
  }
}

/** The engine place a spot stands for. One bud (or a guess): "your AirPod" plays both channels, whichever bud it is. */
export function placeOfSpot(spot: Spot, ctx: AudioContext): Place {
  switch (spot) {
    case 'ownBud':
      return ctx.buds === 'two' ? sidePlace(ctx.ownerEar) : 'bothEars'
    case 'otherBud':
      return sidePlace(other(ctx.ownerEar))
    case 'buds':
      return 'bothEars'
    case 'phone':
      return 'phone'
    case 'none':
      return 'none'
  }
}

/**
 * The places a row offers now. English never goes to the roommate's bud and 中文 never to the owner's; with one bud
 * (or a guess) 中文's bud is the unseen second one. With the AirPods' microphone the phone is not a place.
 */
function baseSpots(language: Language, ctx: AudioContext, input: InputSource): SpotOption[] {
  const spot = (s: Spot, unseen = false): SpotOption => ({ spot: s, unseen })
  if (!ctx.earbuds) return [spot('phone'), spot('none')]
  const two = ctx.buds === 'two'
  if (input === 'airpods') {
    if (language === 'english') return [spot(two ? 'buds' : 'ownBud'), spot('none')]
    return two ? [spot('buds'), spot('none')] : [spot('none')]
  }
  if (language === 'english') return two ? [spot('ownBud'), spot('buds'), spot('phone'), spot('none')] : [spot('ownBud'), spot('phone'), spot('none')]
  return two ? [spot('otherBud'), spot('buds'), spot('phone'), spot('none')] : [spot('otherBud', true), spot('phone'), spot('none')]
}

function row(language: Language, choice: AudioChoice, ctx: AudioContext): LanguageRow {
  const input = effectiveInput(choice, ctx)
  const place = shownPlace(choice, language, ctx)
  // With the AirPods' microphone every bud place is the same one sound in both ears.
  const selected = input === 'airpods' && inEars(place) ? (ctx.buds === 'two' ? 'buds' : language === 'english' ? 'ownBud' : 'buds') : spotOf(place, ctx)
  const spots = baseSpots(language, ctx, input)
  // What plays is always drawn, even where the row would not offer it now (a stored place from another setup).
  if (!spots.some((s) => s.spot === selected)) spots.push({ spot: selected, unseen: false })
  spots.sort((a, b) => SPOT_ORDER.indexOf(a.spot) - SPOT_ORDER.indexOf(b.spot))
  return { language, spots, selected }
}

/** Everything the Audio sheet draws, from the stored choice and the route. */
export function audioSheet(choice: AudioChoice, ctx: AudioContext): AudioSheetModel {
  const input = effectiveInput(choice, ctx)
  const rows = [row('english', choice, ctx), row('chinese', choice, ctx)] as const
  const turns = input === 'phone' && rows[0].selected === 'phone' && rows[1].selected === 'phone'
  // A language chosen for the AirPods with the other on the phone, on a phone that cannot play both: why (blocked).
  const chosen = [choice.english, choice.chinese]
  const wantsBoth = chosen.includes('phone') && chosen.some(inEars)
  const blocked = ctx.speakerBlocked !== undefined && (wantsBoth || isAutomatic(choice)) ? ctx.speakerBlocked : undefined
  const note = blocked ?? (input === 'airpods' ? CALL_MODE_NOTE : turns ? TURNS_NOTE : undefined)
  return {
    automatic: isAutomatic(choice),
    rows,
    ...(ctx.airpodsMic
      ? { inputs: { options: ['phone', 'airpods'] as const, selected: input, airpodLabel: ctx.buds === 'two' ? ('AirPods' as const) : ('AirPod' as const) } }
      : {}),
    ...(note === undefined ? {} : { note }),
  }
}

export interface ChoiceResult {
  readonly choice: AudioChoice
  /** The owner said both AirPods are in (chose 中文's unseen bud): remember the count. */
  readonly twoBuds: boolean
}

/** The other language moved so the pair stays a supported combination: it keeps its place when it can. */
function repair(mine: Place, theirs: Place, input: InputSource): Place {
  const supported = (p: Place) => isSupported({ english: mine, chinese: p, input }) || isSupported({ english: p, chinese: mine, input })
  if (supported(theirs)) return theirs
  if ((mine === 'leftEar' || mine === 'rightEar') && inEars(theirs)) return mine === 'leftEar' ? 'rightEar' : 'leftEar'
  if (input === 'phone' && supported('phone')) return 'phone'
  return 'none'
}

/** The choice after tapping a spot in a language's row. Always a supported combination. */
export function chooseSpot(choice: AudioChoice, language: Language, spot: Spot, ctx: AudioContext): ChoiceResult {
  const twoBuds = spot === 'otherBud' && ctx.buds !== 'two'
  const now: AudioContext = twoBuds ? { ...ctx, buds: 'two' } : ctx
  const input = effectiveInput(choice, ctx)
  const otherLanguage: Language = language === 'english' ? 'chinese' : 'english'
  let mine = placeOfSpot(spot, now)
  // The AirPods' microphone plays one sound in both ears: a bud is both ears.
  if (input === 'airpods' && inEars(mine)) mine = 'bothEars'
  let theirs = shownPlace(choice, otherLanguage, ctx)
  // Choosing the unseen bud: the other language's bud place becomes the owner's own ear.
  if (twoBuds && theirs === 'bothEars' && otherLanguage === 'english') theirs = sidePlace(ctx.ownerEar)
  theirs = repair(mine, theirs, input)
  const next: AudioChoice =
    language === 'english' ? { english: mine, chinese: theirs, input } : { english: theirs, chinese: mine, input }
  return { choice: next, twoBuds }
}

/** The choice after picking a microphone. With the AirPods' the phone is not a place: a language there goes quiet. */
export function chooseInput(choice: AudioChoice, input: InputSource, ctx: AudioContext): AudioChoice {
  const english = shownPlace(choice, 'english', ctx)
  const chinese = shownPlace(choice, 'chinese', ctx)
  if (input === 'phone') {
    if (choice.input === 'phone') return choice
    return { english, chinese, input: 'phone' }
  }
  return {
    english: english === 'none' ? 'none' : 'bothEars',
    chinese: inEars(chinese) && ctx.buds === 'two' ? 'bothEars' : 'none',
    input: 'airpods',
  }
}

/**
 * The engine config's audio fields. `outputMode` is the older engines' name for the same pair when one exists
 * (`exact`), so a change can apply in place with `setOutputMode`; otherwise `auto`, and the engine restarts.
 */
export function engineAudio(choice: AudioChoice, ownerEar: Ear): EngineAudio & { readonly exact: boolean } {
  const base = { englishPlace: choice.english, chinesePlace: choice.chinese, inputSource: choice.input }
  const mode = modeOfPlaces(choice, ownerEar)
  return { ...base, outputMode: mode ?? 'auto', exact: mode !== undefined }
}

/** The output mode that plays exactly this choice, if one does. */
export function modeOfPlaces(choice: AudioChoice, ownerEar: Ear): OutputMode | undefined {
  const { english: en, chinese: zh, input } = choice
  if (input !== 'phone') return undefined
  if (en === 'auto' && zh === 'auto') return 'auto'
  if (en === 'bothEars' && zh === 'phone') return 'earsAndSpeaker'
  if (en === sidePlace(ownerEar) && zh === sidePlace(other(ownerEar))) return 'splitEars'
  if (en === 'bothEars' && zh === 'bothEars') return 'bothEars'
  if (en === 'phone' && zh === 'phone') return 'speakerTurns'
  return undefined
}

/** A stored choice from settings saved before places existed (`outputMode` and `ownerEar`). */
export function choiceOfMode(mode: OutputMode, ownerEar: Ear): AudioChoice {
  return { ...placesOfMode(mode, ownerEar), input: 'phone' }
}

const PLACES: readonly Place[] = ['auto', 'leftEar', 'rightEar', 'bothEars', 'phone', 'none']

/** A stored place, or undefined when missing or damaged. */
export function parsePlace(value: unknown): Place | undefined {
  return PLACES.includes(value as Place) ? (value as Place) : undefined
}

export function parseInput(value: unknown): InputSource | undefined {
  return value === 'phone' || value === 'airpods' ? value : undefined
}

/** A stored choice that is not a supported combination reads as Automatic (the engine would fall back to it anyway). */
export function parseChoice(english: unknown, chinese: unknown, input: unknown): AudioChoice | undefined {
  const en = parsePlace(english)
  const zh = parsePlace(chinese)
  if (en === undefined || zh === undefined) return undefined
  const choice: AudioChoice = { english: en, chinese: zh, input: parseInput(input) ?? 'phone' }
  return isSupported(choice) ? choice : AUTOMATIC
}

// ---------------------------------------------------------------------------------------------
// Words (VoiceOver labels, the settings value)

export const LANGUAGE_NAME: Readonly<Record<Language, string>> = { english: 'English', chinese: 'Chinese' }
export const LANGUAGE_TITLE: Readonly<Record<Language, string>> = { english: 'English', chinese: '中文' }

/** "plays in your AirPod", "no sound". */
export function spotPhrase(spot: Spot): string {
  switch (spot) {
    case 'ownBud':
      return 'plays in your AirPod'
    case 'otherBud':
      return 'plays in the other AirPod'
    case 'buds':
      return 'plays in both AirPods'
    case 'phone':
      return `plays from the ${device.name}`
    case 'none':
      return 'no sound'
  }
}

/** The spoken label of a spot, and of the language while it plays there: "English, plays in your AirPod", "Chinese, no sound". */
export function spotLabel(language: Language, spot: Spot): string {
  return `${LANGUAGE_NAME[language]}, ${spotPhrase(spot)}`
}

export function inputLabel(input: InputSource, airpodLabel: 'AirPod' | 'AirPods'): string {
  return input === 'phone' ? device.title : airpodLabel
}

/** The value on the main Settings page's Audio row. */
export function audioValue(choice: AudioChoice): string {
  if (isAutomatic(choice)) return 'Automatic'
  const short = (p: Place) => (p === 'none' ? 'off' : p === 'phone' ? device.title : p === 'bothEars' ? 'AirPods' : 'AirPod')
  return `${short(choice.english)}, ${short(choice.chinese)}`
}
