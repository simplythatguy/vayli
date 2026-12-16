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
      .setSmallIcon(listeningIcon())
      .setOngoing(true)
      .build()
    if (Build.VERSION.SDK_INT >= 30) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(ID, notification)
    }
    return START_NOT_STICKY
  }

  /**
   * The app's own status-bar mark (android/app/src/main/res/drawable/ic_listening.xml), never a stock Android icon.
   * Module code is compiled without the app's resources, so it is found by name (res/raw/keep.xml keeps it).
   */
  private fun listeningIcon(): Int {
    val mark = resources.getIdentifier("ic_listening", "drawable", packageName)
    check(mark != 0) { "The app must ship drawable/ic_listening." }
    return mark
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
