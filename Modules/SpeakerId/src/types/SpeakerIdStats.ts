/** Health and cost of the speaker worker. */
export interface SpeakerIdStats {
  isAvailable: boolean
  /** Why identity is unavailable (Android today; a missing model). */
  unavailableReason?: string
  isModelLoaded: boolean
  modelLoadMs: number
  /** Model file size on disk. */
  modelBytes: number
  embeddings: number
  embedMsP50: number
  embedMsP95: number
  segments: number
  /** Segments dropped because the queue was full (the worker fell behind). */
  segmentsDropped: number
  /** CPU time spent on the worker thread. */
  workerCpuMs: number
  /** Wall time since `prepare`. */
  uptimeMs: number
  /** Process memory footprint now (iOS `phys_footprint`). */
  footprintMb: number
  /** Footprint just before and after the model was loaded. */
  footprintBeforeLoadMb: number
  footprintAfterLoadMb: number
}
