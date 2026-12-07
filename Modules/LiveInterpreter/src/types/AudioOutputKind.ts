/** What kind of device carries the translated audio. Used by `AudioRouteInfo.output`. */
export type AudioOutputKind =
  | 'airpods'
  | 'bluetooth'
  | 'wiredHeadphones'
  | 'speaker'
  | 'receiver'
  | 'other'
  | 'none'
