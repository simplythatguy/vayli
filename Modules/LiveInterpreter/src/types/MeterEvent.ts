/**
 * What the microphone hears, shaped for the listen control's five bars. About 30 per second while
 * listening (`addOnMeterListener`), computed natively from the microphone (or the replay file).
 *
 * Silence (nobody speaking): `bands` all 0 and `isVoice` false; draw still dots. In a quiet room
 * `level` rests at 0 too. While the phone itself speaks from its loudspeaker, `isPhoneSpeaking` is
 * true and `bands`, `level` and `isVoice` are 0 / false: the meter never moves to the phone's voice.
 * @see docs/live-engine.md §4g
 */
export interface MeterEvent {
  /**
   * Five values 0…1, one per bar, left to right: 1.4–3 kHz, 250–600 Hz, 90–250 Hz (centre),
   * 600–1400 Hz, 3–7 kHz. Each is its band's energy in decibels above the room's own noise floor,
   * with a fast attack and a 120 ms release. Gated by voice: they open on the first syllable and fall
   * to 0 within about 0.3 s after the last.
   */
  bands: number[]
  /** Overall level 0…1 on the same scale. Not gated by voice: any sound above the room's floor. */
  level: number
  /** Someone in the room is speaking: the engine's voice detection, with a 250 ms hangover. */
  isVoice: boolean
  /**
   * The microphone is gated because the phone itself is speaking from its loudspeaker (a translation,
   * or a word Ting plays aloud). Never true when the voices play only in earbuds.
   */
  isPhoneSpeaking: boolean
  timestampMs: number
}
