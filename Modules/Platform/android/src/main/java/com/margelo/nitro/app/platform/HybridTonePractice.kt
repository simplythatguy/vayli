package com.margelo.nitro.app.platform

import android.Manifest
import android.content.pm.PackageManager
import androidx.annotation.Keep
import androidx.core.content.ContextCompat
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

/**
 * Tone practice is not built on Android yet. The shared analysis core (Modules/Platform/cpp/tone)
 * compiles into this module's library, but no recorder or JNI bridge calls it. Every attempt
 * rejects, so the app falls back to listen-and-self-grade (docs/platform.md, "Tone practice").
 */
@Keep
@DoNotStrip
class HybridTonePractice : HybridTonePracticeSpec() {
  companion object : HybridTonePracticeSpec.Companion {
    override fun constructor() = HybridTonePractice()
    private const val NOT_BUILT = "Tone practice is not built on Android"
  }

  private val traces = ListenerSet<ToneTrace>()
  private val stops = ListenerSet<ToneStopReason>()

  override val microphoneAccess: MicrophoneAccess
    get() = if (ContextCompat.checkSelfPermission(AndroidHost.context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
      MicrophoneAccess.GRANTED
    } else {
      MicrophoneAccess.UNDETERMINED
    }

  override fun requestMicrophoneAccess(): Promise<Boolean> = Promise.resolved(microphoneAccess == MicrophoneAccess.GRANTED)

  override fun start(tones: DoubleArray, options: ToneRecordOptions): Promise<Unit> = Promise.rejected(UnsupportedOperationException(NOT_BUILT))

  override fun finish(): Promise<ToneAttempt> = Promise.rejected(UnsupportedOperationException(NOT_BUILT))

  override fun cancel() {}

  override fun analyzeFile(path: String, tones: DoubleArray): Promise<ToneAttempt> = Promise.rejected(UnsupportedOperationException(NOT_BUILT))

  override fun resetSpeaker() {}

  override fun addOnTraceListener(listener: Callback<(trace: ToneTrace) -> Unit>): PlatformSubscription = traces.add(listener)

  override fun addOnStopListener(listener: Callback<(reason: ToneStopReason) -> Unit>): PlatformSubscription = stops.add(listener)
}
