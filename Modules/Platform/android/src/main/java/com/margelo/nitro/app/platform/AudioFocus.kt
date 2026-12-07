package com.margelo.nitro.app.platform

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager

/** Transient focus that ducks other apps while a sound plays in `own` mode. */
internal class AudioFocus(context: Context) {
  private val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var request: AudioFocusRequest? = null

  fun request() {
    if (request != null) return
    val next = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(ATTRIBUTES)
      .build()
    manager.requestAudioFocus(next)
    request = next
  }

  fun abandon() {
    request?.let { manager.abandonAudioFocusRequest(it) }
    request = null
  }

  /** Whether media plays from the phone's own loudspeaker (the microphone hears it). */
  fun isAudibleToMicrophone(): Boolean {
    val outputs = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    val external = outputs.any {
      it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
        it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
    }
    return !external
  }

  companion object {
    val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
  }
}
