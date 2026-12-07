package com.margelo.nitro.app.speakerid

import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

/**
 * Android: the same interface, reporting itself unavailable. Every segment is `unknown`, so the app
 * keeps attributing turns by language there (docs/speaker-id.md, "Android"). The runtime exists
 * (ONNX Runtime for Android on Maven Central runs the same CAM++ model exported to ONNX); what is
 * missing is a Kotlin port of the Swift core (fbank, SpeakerBook) and a device to measure it on.
 */
class HybridSpeakerId : HybridSpeakerIdSpec() {
  override val isAvailable: Boolean = false

  override fun prepare(): Promise<SpeakerIdStats> = Promise.resolved(STATS)

  override fun beginSession() {}

  override fun addSegment(pcm: ArrayBuffer, startMs: Double, endMs: Double, hints: SegmentHints): Promise<SpeakerDecision> =
    Promise.resolved(unknown(startMs, endMs, hints))

  override fun addSegmentFromFile(path: String, fromMs: Double, toMs: Double, hints: SegmentHints): Promise<SpeakerDecision> =
    Promise.resolved(unknown(fromMs, toMs, hints))

  override fun getSpeakers(): Array<SpeakerInfo> = emptyArray()

  override fun setOwner(speakerId: String?) {}

  override fun rename(speakerId: String, name: String?) {}

  override fun merge(fromId: String, intoId: String) {}

  override fun forget(speakerId: String) {}

  override fun forgetAll(): Promise<Unit> = Promise.resolved(Unit)

  override fun getStats(): SpeakerIdStats = STATS

  override fun addOnDecisionListener(listener: Callback<(decision: SpeakerDecision) -> Unit>): SpeakerSubscription = NONE

  override fun addOnChangeListener(listener: Callback<(change: SpeakerChange) -> Unit>): SpeakerSubscription = NONE

  private fun unknown(startMs: Double, endMs: Double, hints: SegmentHints) = SpeakerDecision(
    segmentId = 0.0, utteranceId = hints.utteranceId, startMs = startMs, endMs = endMs, speakerId = null,
    likelySpeakerId = null, status = SpeakerDecisionStatus.UNKNOWN, reason = SpeakerDecisionReason.AMBIGUOUS,
    confidence = 0.0, isOwner = false, ownerProbability = 0.0, speechSeconds = 0.0, isFinal = hints.isFinal,
    revisesEarlier = false, decidedAtMs = endMs,
  )

  companion object : HybridSpeakerIdSpec.Companion {
    override fun constructor() = HybridSpeakerId()

    private val NONE = SpeakerSubscription(Callback.native<() -> Unit> {})
    private val STATS = SpeakerIdStats(
      isAvailable = false, unavailableReason = "Speaker identity is not built for Android yet", isModelLoaded = false,
      modelLoadMs = 0.0, modelBytes = 0.0, embeddings = 0.0, embedMsP50 = 0.0, embedMsP95 = 0.0, segments = 0.0,
      segmentsDropped = 0.0, workerCpuMs = 0.0, uptimeMs = 0.0, footprintMb = 0.0, footprintBeforeLoadMb = 0.0,
      footprintAfterLoadMb = 0.0,
    )
  }
}
