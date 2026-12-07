/** The installed voice `speak` uses for a language. */
export interface VoiceInfo {
  identifier: string
  name: string
  /** BCP 47 tag of the voice itself, e.g. `zh-CN`. */
  language: string
  /** 1 default (compact), 2 enhanced, 3 premium. */
  quality: number
}
