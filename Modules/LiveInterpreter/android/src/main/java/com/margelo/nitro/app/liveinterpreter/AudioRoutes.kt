package com.margelo.nitro.app.liveinterpreter

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import com.margelo.nitro.app.liveinterpreter.core.ModeResolver
import com.margelo.nitro.app.liveinterpreter.core.OutputPlan

/** Finds the earbuds and loudspeaker outputs and describes the route for `AudioRouteInfo`. */
internal object AudioRoutes {
  private val earbudTypes = buildSet {
    add(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
    add(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
    add(AudioDeviceInfo.TYPE_WIRED_HEADSET)
    add(AudioDeviceInfo.TYPE_USB_HEADSET)
    if (Build.VERSION.SDK_INT >= 31) add(AudioDeviceInfo.TYPE_BLE_HEADSET)
  }

  private fun outputs(context: Context): Array<AudioDeviceInfo> =
    (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).getDevices(AudioManager.GET_DEVICES_OUTPUTS)

  fun earbuds(context: Context): AudioDeviceInfo? = outputs(context).firstOrNull { it.type in earbudTypes }

  fun speaker(context: Context): AudioDeviceInfo? = outputs(context).firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }

  fun isEarbuds(type: Int?) = type != null && type in earbudTypes

  /** The system "Mono audio" accessibility setting (stored as master_mono). */
  fun isMonoAudioEnabled(context: Context): Boolean =
    runCatching { Settings.System.getInt(context.contentResolver, "master_mono", 0) == 1 }.getOrDefault(false)

  fun info(
    context: Context, plan: OutputPlan?, tier: SpeakerTier = SpeakerTier.OFF, tierDetail: String = "",
    resolution: ModeResolver.Resolution? = null, requested: OutputMode = OutputMode.AUTO,
    english: Place = Place.NONE, chinese: Place = Place.NONE,
  ): AudioRouteInfo {
    val mono = isMonoAudioEnabled(context)
    val ears = earbuds(context)
    val sco = outputs(context).firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
    val main = ears ?: speaker(context)
    val kind = when (main?.type) {
      null -> AudioOutputKind.NONE
      AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> AudioOutputKind.SPEAKER
      AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> AudioOutputKind.RECEIVER
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET -> AudioOutputKind.WIREDHEADPHONES
      else -> if (main.productName.toString().contains("AirPods", ignoreCase = true)) AudioOutputKind.AIRPODS else AudioOutputKind.BLUETOOTH
    }
    val stereo = main?.channelCounts?.let { it.isEmpty() || it.any { count -> count >= 2 } } ?: false
    val names = listOfNotNull(ears, if (plan?.activeMode == OutputPlan.Mode.EARS_AND_SPEAKER) speaker(context) else null)
      .joinToString(" + ") { it.productName.toString() }
    val warning = when {
      plan?.isDualUnavailable == true || tier == SpeakerTier.UNAVAILABLE -> RouteWarning.DUALOUTPUTUNAVAILABLE
      resolution?.mode == ModeResolver.Mode.EARS_AND_SPEAKER || resolution?.mode == ModeResolver.Mode.SPEAKER_TURNS -> RouteWarning.NONE
      mono -> RouteWarning.MONOAUDIO
      ears == null && sco != null -> RouteWarning.BLUETOOTHHANDSFREE
      kind == AudioOutputKind.SPEAKER || kind == AudioOutputKind.RECEIVER || kind == AudioOutputKind.NONE -> RouteWarning.NOTHEADPHONES
      !stereo -> RouteWarning.MONOOUTPUT
      else -> RouteWarning.NONE
    }
    val mode = when (resolution?.mode) {
      ModeResolver.Mode.BOTH_EARS -> OutputMode.BOTHEARS
      ModeResolver.Mode.EARS_AND_SPEAKER -> OutputMode.EARSANDSPEAKER
      ModeResolver.Mode.SPEAKER_TURNS -> OutputMode.SPEAKERTURNS
      else -> OutputMode.SPLITEARS
    }
    val buds = when (resolution?.buds) {
      ModeResolver.Buds.NONE -> BudsInEar.NONE
      ModeResolver.Buds.ONE -> BudsInEar.ONE
      ModeResolver.Buds.TWO -> BudsInEar.TWO
      else -> BudsInEar.UNKNOWN
    }
    // Android exposes no output latency; Bluetooth A2DP typically adds about 200 ms.
    val latencyMs = if (kind == AudioOutputKind.AIRPODS || kind == AudioOutputKind.BLUETOOTH) 200.0 else 30.0
    return AudioRouteInfo(
      kind, names.ifEmpty { main?.productName?.toString() ?: "" }, stereo, mono, latencyMs, warning, mode, false,
      tier, tierDetail, 0.0, buds, resolution?.confidence ?: 0.0, requested, resolution?.isGuess ?: false, resolution?.reason ?: "",
      null, false,
      // Android has no AirPods-microphone path: `inputSource` `airpods` listens on the phone.
      ears != null, false, english, chinese, InputSource.PHONE,
    )
  }
}
