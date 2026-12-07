// Settings area routes (run/BRIEF-SCREENS.md: `Settings` and `Settings<Page>`). The shell registers each
// on its native stack with the header hidden: these screens draw their own header row.
// Live's ear status opens `Settings`, where the ear choice sits in place.
import type { ComponentType } from 'react'
import AboutScreen from './AboutScreen'
import DataScreen from './DataScreen'
import KeyScreen from './KeyScreen'
import LatencyScreen from './LatencyScreen'
import OutputScreen from './OutputScreen'
import ReadingAidScreen from './ReadingAidScreen'
import SettingsScreen from './SettingsScreen'
import SpeakersScreen from './SpeakersScreen'
import WordsScreen from './WordsScreen'

export type SettingsRouteName =
  | 'Settings'
  | 'SettingsKey'
  | 'SettingsOutput'
  | 'SettingsSpeakers'
  | 'SettingsWords'
  | 'SettingsReadingAid'
  | 'SettingsData'
  | 'SettingsLatency'
  | 'SettingsAbout'

export const settingsRoutes: readonly { readonly name: SettingsRouteName; readonly component: ComponentType<any> }[] = [
  { name: 'Settings', component: SettingsScreen },
  { name: 'SettingsKey', component: KeyScreen },
  { name: 'SettingsOutput', component: OutputScreen },
  { name: 'SettingsSpeakers', component: SpeakersScreen },
  { name: 'SettingsWords', component: WordsScreen },
  { name: 'SettingsReadingAid', component: ReadingAidScreen },
  { name: 'SettingsData', component: DataScreen },
  { name: 'SettingsLatency', component: LatencyScreen },
  { name: 'SettingsAbout', component: AboutScreen },
]
export default settingsRoutes
