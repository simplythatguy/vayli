// Attribution the dictionary licence requires (src/assets/dict/NOTICE.md, CC BY-SA 4.0), and the other
// notices for About. A test checks the required sentence still matches NOTICE.md.

export const REQUIRED_ATTRIBUTION =
  'Dictionary: CC-CEDICT (MDBG), CC BY-SA 4.0. Word frequencies: FrequencyWords / OpenSubtitles 2018, CC BY-SA 4.0.'

export interface Notice {
  readonly title: string
  readonly lines: readonly string[]
  readonly url?: string
}

export const NOTICES: readonly Notice[] = [
  {
    title: 'CC-CEDICT',
    lines: [
      'Chinese–English dictionary published by MDBG. Based on CEDICT, Copyright (C) 1997, 1998 Paul Andrew Denisowski.',
      'Creative Commons Attribution-ShareAlike 4.0. Ting uses a shortened, cleaned version, shared under the same licence.',
    ],
    url: 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict',
  },
  {
    title: 'FrequencyWords',
    lines: ['Word counts from the OpenSubtitles 2018 corpus, by Hermit Dave.', 'Creative Commons Attribution-ShareAlike 4.0.'],
    url: 'https://github.com/hermitdave/FrequencyWords',
  },
  {
    title: 'jieba',
    lines: ['Word counts and particle tags by Sun Junyi.', 'MIT licence, Copyright (c) 2013 Sun Junyi.'],
    url: 'https://github.com/fxsjy/jieba',
  },
  {
    title: 'complete-hsk-vocabulary',
    lines: ['HSK 2.0 word lists by Yanis Zafirópulos.', 'MIT licence, Copyright (c) 2026 Yanis Zafirópulos.'],
    url: 'https://github.com/drkameleon/complete-hsk-vocabulary',
  },
  {
    title: 'Translation',
    lines: ['Live translation by Google Gemini, with your own API key.'],
  },
]

export const LICENCE_URL = 'https://creativecommons.org/licenses/by-sa/4.0/'
