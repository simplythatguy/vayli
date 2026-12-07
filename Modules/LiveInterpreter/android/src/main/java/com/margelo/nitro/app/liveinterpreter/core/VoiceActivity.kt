package com.margelo.nitro.app.liveinterpreter.core

/**
 * Energy voice-activity detector over 10 ms frames of 16 kHz audio with an adaptive noise floor:
 * speech starts after 30 ms of voiced frames and ends after 600 ms without any.
 */
class VoiceActivity {
  sealed interface Event {
    data class Onset(val sample: Long) : Event
    data class Offset(val sample: Long) : Event
  }

  var isSpeaking = false
    private set
  private var noiseFloor = 0.2
  private var voicedRun = 0
  private var silentRun = 0
  private var runStart = 0L
  /** End of the last voiced 10 ms frame (absolute sample). */
  var lastVoicedEnd = 0L
    private set
  /** End of the audio analysed so far (absolute sample). */
  var analysedEnd = 0L
    private set

  /** Someone is speaking right now: speaking, and voiced within the last 250 ms of analysed audio. */
  val isVoicePresent: Boolean
    get() = isSpeaking && analysedEnd - lastVoicedEnd <= PRESENCE_HANGOVER_SAMPLES

  fun process(samples: ShortArray, startSample: Long): List<Event> {
    val events = ArrayList<Event>()
    var offset = 0
    while (offset + FRAME <= samples.size) {
      val level = AudioLevel.level(samples, offset, offset + FRAME)
      val frameStart = startSample + offset
      noiseFloor = if (level < noiseFloor) level else minOf(0.6, noiseFloor + 0.0005)
      if (level >= maxOf(0.3, noiseFloor + 0.12)) {
        if (voicedRun == 0) runStart = frameStart
        voicedRun += 1
        silentRun = 0
        lastVoicedEnd = frameStart + FRAME
        if (!isSpeaking && voicedRun >= ONSET_FRAMES) {
          isSpeaking = true
          events.add(Event.Onset(runStart))
        }
      } else {
        voicedRun = 0
        silentRun += 1
        if (isSpeaking && silentRun >= HANGOVER_FRAMES) {
          isSpeaking = false
          events.add(Event.Offset(lastVoicedEnd))
        }
      }
      offset += FRAME
    }
    analysedEnd = startSample + offset
    return events
  }

  private companion object {
    const val FRAME = 160
    const val ONSET_FRAMES = 3
    const val HANGOVER_FRAMES = 60
    /** Voice presence (the meter's dots) ends 250 ms after the last voiced frame, not 600 ms. */
    const val PRESENCE_HANGOVER_SAMPLES = 4000L
  }
}
