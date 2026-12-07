package com.margelo.nitro.app.liveinterpreter

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Keeps the app allowed to use the microphone while the screen is off or another app is open.
 * The engine itself lives in the HybridObject; this service only holds the foreground state.
 */
class LiveListeningService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "Listening", NotificationManager.IMPORTANCE_LOW))
    val notification = Notification.Builder(this, CHANNEL)
      .setContentTitle("Ting is listening")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setOngoing(true)
      .build()
    if (Build.VERSION.SDK_INT >= 30) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(ID, notification)
    }
    return START_NOT_STICKY
  }

  companion object {
    private const val CHANNEL = "ting-listening"
    private const val ID = 7301

    fun start(context: Context) {
      context.startForegroundService(Intent(context, LiveListeningService::class.java))
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, LiveListeningService::class.java))
    }
  }
}
