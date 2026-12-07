package com.margelo.nitro.app.liveinterpreter

import android.os.Handler
import com.margelo.nitro.app.liveinterpreter.core.Backoff
import com.margelo.nitro.app.liveinterpreter.core.CloseReason
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.ServerEvent
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString

/**
 * One Live Translate WebSocket session for one target language. Same behaviour as
 * TranslateSession.swift: reconnects with backoff and the latest resumption handle, holds audio
 * captured meanwhile and sends it once set up, and on goAway opens the replacement first.
 * Every callback runs on [handler]'s thread.
 */
internal class TranslateSession(
  val target: String,
  private val apiKey: String,
  private val handler: Handler,
  private val maxPendingMessages: Int,
) {
  sealed interface Status {
    data object Connecting : Status
    data object Ready : Status
    data object Reconnecting : Status
    data class Failed(val reason: CloseReason) : Status
  }

  var onStatus: ((Status) -> Unit)? = null
  var onEvent: ((ServerEvent, Double) -> Unit)? = null

  private val client = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
  private var active: WebSocket? = null
  private var standby: WebSocket? = null
  private val ready = HashSet<WebSocket>()
  private val pending = ArrayDeque<String>()
  /** Written on the handler thread, read by OkHttp's thread when a socket opens. */
  @Volatile private var resumptionHandle: String? = null
  private var attempt = 0
  private var stopped = false

  val isReady: Boolean get() = active?.let { it in ready } ?: false

  fun connect() {
    stopped = false
    onStatus?.invoke(Status.Connecting)
    active = open()
  }

  fun send(message: String) {
    val socket = active
    if (socket == null || socket !in ready) {
      pending.addLast(message)
      while (pending.size > maxPendingMessages) pending.removeFirst()
      return
    }
    socket.send(message)
  }

  fun close() {
    stopped = true
    active?.close(1000, null)
    standby?.close(1000, null)
    active = null
    standby = null
    pending.clear()
    client.dispatcher.executorService.shutdown()
  }

  private fun open(): WebSocket {
    val request = Request.Builder().url(LiveProtocol.url(apiKey)).build()
    return client.newWebSocket(request, Listener())
  }

  private inner class Listener : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      webSocket.send(LiveProtocol.setupMessage(target, resumptionHandle))
    }

    override fun onMessage(webSocket: WebSocket, text: String) = deliver(webSocket, text)

    override fun onMessage(webSocket: WebSocket, bytes: ByteString) = deliver(webSocket, bytes.utf8())

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      webSocket.close(code, null)
      handler.post { ended(webSocket, CloseReason.classify(code, reason)) }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      handler.post { ended(webSocket, CloseReason.Network) }
    }

    private fun deliver(webSocket: WebSocket, text: String) {
      val receivedMs = MonotonicClock.nowMs()
      val events = LiveProtocol.parse(text)
      handler.post {
        if (!stopped) events.forEach { handle(it, webSocket, receivedMs) }
      }
    }
  }

  private fun handle(event: ServerEvent, socket: WebSocket, receivedMs: Double) {
    when (event) {
      is ServerEvent.SetupComplete -> {
        ready.add(socket)
        attempt = 0
        if (socket === standby) {
          active?.close(1001, null)
          active = socket
          standby = null
        }
        if (socket === active) {
          while (pending.isNotEmpty()) socket.send(pending.removeFirst())
        }
        onStatus?.invoke(Status.Ready)
      }
      is ServerEvent.Resumption -> if (event.resumable && event.handle != null) resumptionHandle = event.handle
      is ServerEvent.GoAway -> if (standby == null) standby = open()
      else -> onEvent?.invoke(event, receivedMs)
    }
  }

  private fun ended(socket: WebSocket, reason: CloseReason) {
    ready.remove(socket)
    if (stopped) return
    if (socket === standby) {
      standby = null
      return
    }
    if (socket !== active) return
    active = null
    when {
      reason is CloseReason.KeyRejected || (reason is CloseReason.Server && !reason.retryable) -> {
        stopped = true
        onStatus?.invoke(Status.Failed(reason))
      }
      standby != null -> {
        active = standby
        standby = null
      }
      else -> {
        onStatus?.invoke(Status.Reconnecting)
        val delayMs = (Backoff.delay(attempt, Math.random()) * 1000).toLong()
        attempt += 1
        handler.postDelayed({ if (!stopped && active == null) active = open() }, delayMs)
      }
    }
  }
}
