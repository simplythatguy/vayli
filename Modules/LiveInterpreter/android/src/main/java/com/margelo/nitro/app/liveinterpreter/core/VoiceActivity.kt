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
  private var lastVoicedEnd = 0L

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
    return events
  }

  private companion object {
    const val FRAME = 160
    const val ONSET_FRAMES = 3
    const val HANGOVER_FRAMES = 60
  }
}
