package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** What the phone's loudspeaker plays, 16 kHz audio on the capture clock (TalkOver.swift). */
class LoudspeakerReference {
  private class Segment(val startMs: Double, val samples: ShortArray) {
    val endMs get() = startMs + samples.size / SAMPLE_RATE
  }
  private val segments = ArrayList<Segment>()

  fun add(samples: ShortArray, startMs: Double) {
    if (samples.isNotEmpty()) segments.add(Segment(startMs, samples))
  }

  /** Nothing after [afterMs] is played (the voice was paused or stopped). */
  fun cut(afterMs: Double) {
    val kept = segments.mapNotNull { segment ->
      if (segment.startMs >= afterMs) return@mapNotNull null
      val keep = ((afterMs - segment.startMs) * SAMPLE_RATE).toInt()
      if (keep >= segment.samples.size) segment else Segment(segment.startMs, segment.samples.copyOf(keep))
    }
    segments.clear()
    segments.addAll(kept)
  }

  fun prune(beforeMs: Double) {
    segments.removeAll { it.endMs < beforeMs }
  }

  /** The [count] samples that end at [endMs], −1…1, overlapping audio summed. */
  fun window(endMs: Double, count: Int): FloatArray {
    val out = FloatArray(count)
    val startMs = endMs - count / SAMPLE_RATE
    for (segment in segments) {
      if (segment.endMs <= startMs || segment.startMs >= endMs) continue
      val offset = ((segment.startMs - startMs) * SAMPLE_RATE).roundToInt()
      val from = max(0, offset)
      val to = min(count, offset + segment.samples.size)
      for (index in from until to) out[index] += segment.samples[index - offset] / 32768f
    }
    return out
  }

  companion object {
    const val SAMPLE_RATE = 16.0
  }
}

/** The voices' 24 kHz audio as 16 kHz for the reference: averaged pairs, then linear steps (its band amplitudes are what matter). */
object Resample {
  fun to16k(pcm: ShortArray, rate: Double): ShortArray {
    if (pcm.isEmpty()) return ShortArray(0)
    val smoothed = FloatArray(pcm.size) { index -> (pcm[index] + pcm[maxOf(0, index - 1)]) / 2f }
    val step = LiveProtocol.OUTPUT_SAMPLE_RATE * rate / LiveProtocol.INPUT_SAMPLE_RATE
    val count = (pcm.size / step).toInt()
    return ShortArray(count) { index ->
      val position = index * step
      val lower = position.toInt().coerceAtMost(pcm.size - 1)
      val upper = (lower + 1).coerceAtMost(pcm.size - 1)
      val fraction = (position - lower).toFloat()
      (smoothed[lower] + (smoothed[upper] - smoothed[lower]) * fraction).toInt().coerceIn(-32768, 32767).toShort()
    }
  }
}

/** Six band amplitudes of 16 ms of 16 kHz audio, every 10 ms (TalkOver.swift). */
object BandAnalysis {
  const val SIZE = 256
  const val HOP = 160
  val BANDS = listOf(3 until 7, 7 until 13, 13 until 24, 24 until 40, 40 until 64, 64 until 112)
  private val window = FloatArray(SIZE) { (0.5 - 0.5 * cos(2 * Math.PI * it / SIZE)).toFloat() }
  private val cosines = FloatArray(SIZE / 2) { cos(-2 * Math.PI * it / SIZE).toFloat() }
  private val sines = FloatArray(SIZE / 2) { sin(-2 * Math.PI * it / SIZE).toFloat() }
  private val reversed = IntArray(SIZE) { index ->
    var value = 0
    var bits = index
    repeat(8) { value = (value shl 1) or (bits and 1); bits = bits shr 1 }
    value
  }

  fun amplitudes(samples: FloatArray): FloatArray {
    val real = FloatArray(SIZE)
    val imag = FloatArray(SIZE)
    for (index in 0 until SIZE) real[reversed[index]] = samples[index] * window[index]
    var length = 2
    while (length <= SIZE) {
      val half = length / 2
      val stride = SIZE / length
      var start = 0
      while (start < SIZE) {
        for (k in 0 until half) {
          val c = cosines[k * stride]
          val s = sines[k * stride]
          val i = start + k
          val j = i + half
          val tr = real[j] * c - imag[j] * s
          val ti = real[j] * s + imag[j] * c
          real[j] = real[i] - tr
          imag[j] = imag[i] - ti
          real[i] += tr
          imag[i] += ti
        }
        start += length
      }
      length = length shl 1
    }
    return FloatArray(BANDS.size) { band ->
      var sum = 0f
      for (bin in BANDS[band]) sum += real[bin] * real[bin] + imag[bin] * imag[bin]
      sqrt(sum / BANDS[band].count()) / SIZE
    }
  }
}

/** Talk-over: someone speaks while the loudspeaker plays. Mirrors TalkOverDetector in TalkOver.swift; see there. */
class TalkOverDetector(val settings: Settings = Settings()) {
  data class Settings(
    val taps: Int = 32, val leadFrames: Int = 4, val pathTaps: Int = 16, val pathLead: Int = 3, val lookAheadFrames: Int = 3,
    val riseDbPerSecond: Float = 20f, val delayWindow: Int = 300, val delayEvery: Int = 20, val delayFrames: Int = 60,
    val delayCorrelation: Float = 0.3f, val delayHysteresis: Float = 0.1f, val noiseFloorMin: Float = 1e-4f,
    val stepSize: Float = 0.25f, val marginDb: Float = 6f, val headroomDb: Float = 3f, val quantile: Float = 0.98f,
    val quantileStepDb: Float = 0.25f, val excessBands: Int = 2, val windowFrames: Int = 10, val fireFrames: Int = 7,
    val readyFrames: Int = 60, val readyFitDb: Float = 3f,
  )

  data class Onset(val sample: Long, val atMs: Double, val decidedAtMs: Double)

  data class Stats(
    var echoFrames: Int = 0, var learnedFrames: Int = 0, var clippedFrames: Int = 0,
    var fitDb: FloatArray = FloatArray(0), var readyBands: Int = 0, var isReady: Boolean = false, var onsets: Int = 0,
    var delayMs: Double? = null, var delayCorrelation: Float = 0f,
    var echoGainDb: FloatArray = FloatArray(0), var thresholdDb: FloatArray = FloatArray(0),
    var closestFalseDb: Float = Float.NEGATIVE_INFINITY, var lastOnsetExcessDb: Float = 0f, var lastDelayMs: Double = 0.0,
  )

  val reference = LoudspeakerReference()
  val stats = Stats()
  private val bandCount = BandAnalysis.BANDS.size
  private var filter = Array(bandCount) { FloatArray(settings.taps) }
  private val history = Array(bandCount) { FloatArray(settings.taps) }
  private val noise = FloatArray(bandCount) { settings.noiseFloorMin }
  private val threshold = FloatArray(bandCount) { settings.marginDb }
  private val spread = FloatArray(bandCount) { settings.marginDb - settings.headroomDb }
  private var micBuffer = FloatArray(0)
  private var bufferStartSample = 0L
  private var bufferStartMs = 0.0
  private class Recent(val excess: Boolean, val sample: Long, val atMs: Double)
  private val recent = ArrayDeque<Recent>()
  private var lastReferenceFrame = -1_000_000
  private val micEnvelope = ArrayList<Float>()
  private val playedEnvelope = ArrayList<Float>()
  private val playedActive = ArrayList<Boolean>()
  private var lastMicLevel = -100f
  private var lastPlayedLevel = -100f
  private var delayLag: Int? = null
  private var lagScores: FloatArray? = null
  private var bandFrames = IntArray(bandCount)
  private var frameIndex = 0
  private var fired = false
  private val riseLimit = (10.0.pow(settings.riseDbPerSecond / 20.0 / 100.0).toFloat() - 1f) / settings.stepSize

  init {
    stats.fitDb = FloatArray(bandCount) { 99f }
    stats.echoGainDb = FloatArray(bandCount) { Float.NEGATIVE_INFINITY }
    stats.thresholdDb = threshold.copyOf()
  }

  fun process(samples: ShortArray, startSample: Long, startMs: Double): Onset? {
    bufferStartSample = startSample - micBuffer.size
    bufferStartMs = startMs - micBuffer.size / LoudspeakerReference.SAMPLE_RATE
    micBuffer += FloatArray(samples.size) { samples[it] / 32768f }
    var onset: Onset? = null
    while (micBuffer.size >= BandAnalysis.SIZE) {
      val frame = micBuffer.copyOfRange(0, BandAnalysis.SIZE)
      val found = analyse(frame, bufferStartSample, bufferStartMs, bufferStartMs + BandAnalysis.SIZE / LoudspeakerReference.SAMPLE_RATE)
      if (onset == null) onset = found
      micBuffer = micBuffer.copyOfRange(BandAnalysis.HOP, micBuffer.size)
      bufferStartSample += BandAnalysis.HOP
      bufferStartMs += BandAnalysis.HOP / LoudspeakerReference.SAMPLE_RATE
    }
    reference.prune(startMs - (settings.taps + settings.leadFrames + 10) * 10.0)
    return onset
  }

  /** The echo path changed at once (volume, route): learn again before deciding; the delay is kept. */
  fun relearn() {
    bandFrames = IntArray(bandCount)
    stats.fitDb = FloatArray(bandCount) { 99f }
    stats.readyBands = 0
    stats.isReady = false
  }

  private fun isBandReady(band: Int) = bandFrames[band] >= settings.readyFrames && stats.fitDb[band] <= settings.readyFitDb

  private val pathLags: IntRange
    get() {
      val lag = delayLag ?: return IntRange.EMPTY
      return max(0, lag - settings.pathLead) until min(settings.taps, lag - settings.pathLead + settings.pathTaps)
    }

  private fun db(value: Float) = 20 * log10(value + 1e-7f)

  private fun analyse(frame: FloatArray, startSample: Long, startMs: Double, endMs: Double): Onset? {
    frameIndex += 1
    val mic = BandAnalysis.amplitudes(frame)
    val clipped = frame.any { abs(it) >= 0.98f }
    if (clipped) stats.clippedFrames += 1
    val played = BandAnalysis.amplitudes(reference.window(endMs + settings.leadFrames * 10.0, BandAnalysis.SIZE))
    var referenceActive = false
    for (band in 0 until bandCount) {
      System.arraycopy(history[band], 0, history[band], 1, settings.taps - 1)
      history[band][0] = played[band]
      if (played[band] > 1e-4f) referenceActive = true
    }
    if (referenceActive) lastReferenceFrame = frameIndex
    val audible = frameIndex - lastReferenceFrame < settings.taps
    for (band in 0 until bandCount) {
      noise[band] = max(settings.noiseFloorMin, if (mic[band] < noise[band]) mic[band] else noise[band] * 1.000576f)
    }
    trackDelay(mic, played, referenceActive)
    if (!audible) {
      recent.clear()
      fired = false
      return null
    }
    stats.echoFrames += 1
    val expected = FloatArray(bandCount)
    val energy = FloatArray(bandCount)
    val excessDb = FloatArray(bandCount) { Float.NEGATIVE_INFINITY }
    var excessBands = 0
    val lags = pathLags
    val ahead = if (lags.isEmpty()) 0 else min(settings.lookAheadFrames, lags.first)
    for (band in 0 until bandCount) {
      var power = 0f
      for (tap in lags) power += history[band][tap] * history[band][tap]
      var bound = 0f
      for (shift in 0..ahead) {
        var estimate = 0f
        for (tap in lags) estimate += filter[band][tap] * history[band][tap - shift]
        if (shift == 0) expected[band] = estimate
        bound = max(bound, estimate)
      }
      energy[band] = power
      excessDb[band] = db(mic[band]) - db(bound + noise[band] * 2) - threshold[band]
      if (excessDb[band] > 0 && isBandReady(band)) excessBands += 1
    }
    val isExcess = stats.isReady && !clipped && excessBands >= settings.excessBands
    var learned = false
    // A frame where any deciding band already looks like someone else teaches nothing (TalkOver.swift).
    if (delayLag != null && excessBands == 0 && !fired && !clipped) {
      val reach = settings.noiseFloorMin * settings.noiseFloorMin * lags.count()
      for (band in 0 until bandCount) {
        if (energy[band] <= reach) continue
        val heard = mic[band] > 4 * noise[band]
        val loudPlayed = lags.any { history[band][it] > 300 * noise[band] }
        if (!heard && !loudPlayed) continue
        var error = max(0f, mic[band] - noise[band]) - expected[band]
        if (isBandReady(band)) error = min(error, expected[band] * riseLimit)
        val step = settings.stepSize * error / (energy[band] + reach)
        for (tap in lags) filter[band][tap] = max(0f, filter[band][tap] + step * history[band][tap])
        val miss = abs(db(mic[band]) - db(expected[band] + noise[band]))
        stats.fitDb[band] = if (stats.fitDb[band] == 99f) miss else stats.fitDb[band] + 0.02f * (miss - stats.fitDb[band])
        bandFrames[band] += 1
        learned = true
      }
      if (stats.learnedFrames >= settings.readyFrames / 2) {
        for (band in 0 until bandCount) {
          val ratio = excessDb[band] + threshold[band]
          spread[band] += if (ratio > spread[band]) settings.quantileStepDb * settings.quantile else -settings.quantileStepDb * (1 - settings.quantile)
          threshold[band] = max(settings.marginDb, spread[band] + settings.headroomDb)
        }
      }
    }
    if (learned) {
      stats.learnedFrames += 1
      stats.readyBands = (0 until bandCount).count(::isBandReady)
      stats.isReady = stats.readyBands >= settings.excessBands
    }
    val deciding = (0 until bandCount).filter(::isBandReady).map { excessDb[it] }.sortedDescending()
    val margin = if (deciding.size >= settings.excessBands) deciding[settings.excessBands - 1] else Float.NEGATIVE_INFINITY
    if (stats.isReady && !isExcess && !fired && !clipped) stats.closestFalseDb = max(stats.closestFalseDb, margin)
    stats.thresholdDb = threshold.copyOf()
    stats.echoGainDb = FloatArray(bandCount) { band -> filter[band].sum().let { if (it > 0) 20 * log10(it) else Float.NEGATIVE_INFINITY } }
    recent.addLast(Recent(isExcess, startSample, startMs))
    while (recent.size > settings.windowFrames) recent.removeFirst()
    val count = recent.count { it.excess }
    if (fired) {
      if (count == 0) fired = false
      return null
    }
    if (!isExcess || count < settings.fireFrames) return null
    val first = recent.first { it.excess }
    fired = true
    stats.onsets += 1
    stats.lastOnsetExcessDb = margin
    stats.lastDelayMs = endMs - first.atMs
    return Onset(first.sample, first.atMs, endMs)
  }

  private fun trackDelay(mic: FloatArray, played: FloatArray, active: Boolean) {
    fun broadband(values: FloatArray): Float = 20 * log10(values.take(bandCount - 1).sum() + 1e-5f)
    val micLevel = broadband(mic)
    val playedLevel = broadband(played)
    micEnvelope.add(max(0f, micLevel - lastMicLevel))
    playedEnvelope.add(max(0f, playedLevel - lastPlayedLevel))
    lastMicLevel = micLevel
    lastPlayedLevel = playedLevel
    playedActive.add(active)
    val keep = settings.delayWindow + settings.taps
    while (playedEnvelope.size > keep) {
      micEnvelope.removeAt(0)
      playedEnvelope.removeAt(0)
      playedActive.removeAt(0)
    }
    if (frameIndex % settings.delayEvery != 0 || micEnvelope.size <= settings.taps) return
    val activeFrames = (settings.taps until micEnvelope.size).filter { playedActive[it - settings.taps / 2] }
    if (activeFrames.size < settings.delayFrames) return
    val correlations = FloatArray(settings.taps) { lag ->
      var sumMic = 0f
      var sumPlayed = 0f
      for (frame in activeFrames) { sumMic += micEnvelope[frame]; sumPlayed += playedEnvelope[frame - lag] }
      val meanMic = sumMic / activeFrames.size
      val meanPlayed = sumPlayed / activeFrames.size
      var product = 0f
      var micPower = 0f
      var playedPower = 0f
      for (frame in activeFrames) {
        val a = micEnvelope[frame] - meanMic
        val b = playedEnvelope[frame - lag] - meanPlayed
        product += a * b
        micPower += a * a
        playedPower += b * b
      }
      product / max(1e-12f, sqrt(micPower * playedPower))
    }
    val scores = lagScores?.let { old -> FloatArray(settings.taps) { old[it] + 0.2f * (correlations[it] - old[it]) } } ?: correlations
    lagScores = scores
    val bestLag = scores.indices.maxByOrNull { scores[it] }!!
    stats.delayCorrelation = scores[bestLag]
    if (scores[bestLag] < settings.delayCorrelation) return
    val old = delayLag
    if (old != null && old != bestLag && scores[bestLag] - scores[old] < settings.delayHysteresis) return
    if (old != null && old != bestLag) {
      val shift = bestLag - old
      filter = Array(bandCount) { band -> FloatArray(settings.taps) { index -> (index - shift).let { if (it in 0 until settings.taps) filter[band][it] else 0f } } }
    }
    delayLag = bestLag
    stats.delayMs = (bestLag - settings.leadFrames) * 10.0
  }
}
