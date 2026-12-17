// Android draws Material Symbols where iOS draws SF Symbols (docs/ui-kit.md, "Icons"; the pairs and licence are in
// src/assets/icons/material/README.md). One bundled vector per Icon name, tinted like the iOS symbol.

import type { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { IconName } from './Icon'
import alert from '../assets/icons/material/alert.svg'
import back from '../assets/icons/material/back.svg'
import budsBoth from '../assets/icons/material/budsBoth.svg'
import check from '../assets/icons/material/check.svg'
import clearField from '../assets/icons/material/clearField.svg'
import close from '../assets/icons/material/close.svg'
import conceal from '../assets/icons/material/conceal.svg'
import earLeft from '../assets/icons/material/earLeft.svg'
import earRight from '../assets/icons/material/earRight.svg'
import forward from '../assets/icons/material/forward.svg'
import history from '../assets/icons/material/history.svg'
import key from '../assets/icons/material/key.svg'
import latest from '../assets/icons/material/latest.svg'
import learn from '../assets/icons/material/learn.svg'
import mic from '../assets/icons/material/mic.svg'
import micOff from '../assets/icons/material/micOff.svg'
import more from '../assets/icons/material/more.svg'
import noSound from '../assets/icons/material/noSound.svg'
import offline from '../assets/icons/material/offline.svg'
import paste from '../assets/icons/material/paste.svg'
import phoneSpeaker from '../assets/icons/material/phoneSpeaker.svg'
import phrases from '../assets/icons/material/phrases.svg'
import play from '../assets/icons/material/play.svg'
import quickMarks from '../assets/icons/material/quickMarks.svg'
import quickSaid from '../assets/icons/material/quickSaid.svg'
import quickSound from '../assets/icons/material/quickSound.svg'
import recentSearch from '../assets/icons/material/recentSearch.svg'
import replay from '../assets/icons/material/replay.svg'
import retry from '../assets/icons/material/retry.svg'
import reveal from '../assets/icons/material/reveal.svg'
import route from '../assets/icons/material/route.svg'
import search from '../assets/icons/material/search.svg'
import settings from '../assets/icons/material/settings.svg'
import slower from '../assets/icons/material/slower.svg'
import stop from '../assets/icons/material/stop.svg'
import suggestion from '../assets/icons/material/suggestion.svg'
import trash from '../assets/icons/material/trash.svg'

export const androidIcons = {
  alert,
  back,
  budsBoth,
  check,
  clearField,
  close,
  conceal,
  earLeft,
  earRight,
  forward,
  history,
  key,
  latest,
  learn,
  mic,
  micOff,
  more,
  noSound,
  offline,
  paste,
  phoneSpeaker,
  phrases,
  play,
  quickMarks,
  quickSaid,
  quickSound,
  recentSearch,
  replay,
  retry,
  reveal,
  route,
  search,
  settings,
  slower,
  stop,
  suggestion,
  trash,
} as const satisfies Record<IconName, ImageLoader>
