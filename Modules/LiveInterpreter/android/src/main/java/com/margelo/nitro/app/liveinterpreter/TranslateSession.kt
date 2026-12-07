package com.margelo.nitro.app.liveinterpreter

import android.os.Handler
import com.margelo.nitro.app.liveinterpreter.core.AudioLevel
import com.margelo.nitro.app.liveinterpreter.core.Backoff
import com.margelo.nitro.app.liveinterpreter.core.CloseReason
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.RotationPlan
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
 * captured meanwhile and sends it once set up. On goAway, [RotationPlan] decides when to open the
 * replacement (from a handle taken while nothing was in flight, or at the deadline) and when to
 * switch (a 150 ms pause); then new audio goes to it and the old connection drains on silence
 * ([silenceMessage]), still received until no voiced audio or text for [DRAIN_QUIET_MS], or
 * [DRAIN_MAX_MS]; the replacement's events wait until the drain ends, never interleaved.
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
  /** The replaced connection, still delivering the translation of audio sent before the switch. */
  private var draining: WebSocket? = null
  private var drainStartedMs = 0.0
  private var drainLastEventMs = 0.0
  private val heldBack = ArrayList<Pair<ServerEvent, Double>>()
  /** A replacement that is set up, waiting for the speaker's next pause. */
  private var waitingReplacement: WebSocket? = null
  private var waitingSinceMs = 0.0
  private val plan = RotationPlan()
  /** One chunk of silence, sent to a draining connection for every chunk of audio (set by the engine). */
  var silenceMessage: String? = null
  var rotations = 0
    private set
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
    draining?.let { old -> silenceMessage?.let { old.send(it) } }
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
    draining?.close(1000, null)
    waitingReplacement?.close(1000, null)
    active = null
    standby = null
    draining = null
    waitingReplacement = null
    heldBack.clear()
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
          standby = null
          waitingReplacement = socket
          waitingSinceMs = receivedMs
        }
        if (socket === active) {
          while (pending.isNotEmpty()) socket.send(pending.removeFirst())
        }
        onStatus?.invoke(Status.Ready)
      }
      // Only the connection receiving audio has the latest state to resume from.
      is ServerEvent.Resumption -> if (event.resumable && event.handle != null && socket === active) {
        resumptionHandle = event.handle
        plan.handleMs = receivedMs
      }
      is ServerEvent.GoAway -> if (socket === active) plan.request(receivedMs, LiveProtocol.durationMs(event.timeLeft))
      else -> when {
        socket === draining -> {
          if (isMeaningful(event)) drainLastEventMs = receivedMs
          onEvent?.invoke(event, receivedMs)
        }
        draining != null -> {
          if (socket === active && isMeaningful(event)) plan.lastOutputMs = receivedMs
          heldBack.add(event to receivedMs)
        }
        else -> {
          if (socket === active && isMeaningful(event)) plan.lastOutputMs = receivedMs
          onEvent?.invoke(event, receivedMs)
        }
      }
    }
  }

  /** Voiced translated audio or any text; the connection keeps sending silent chunks. */
  private fun isMeaningful(event: ServerEvent) = when (event) {
    is ServerEvent.Audio -> AudioLevel.voicedSpan(event.pcm, LiveProtocol.OUTPUT_SAMPLE_RATE) != null
    is ServerEvent.Transcript -> true
    else -> false
  }

  /** Asks for a rotation now, exactly as a goAway without timeLeft does. */
  fun rotateNow() {
    plan.request(MonotonicClock.nowMs(), null)
  }

  /** The microphone's state, every chunk: opens a due replacement at an idle moment, switches a ready one at a pause. */
  fun speech(unvoicedMs: Double) {
    val nowMs = MonotonicClock.nowMs()
    val waiting = waitingReplacement
    val current = active
    if (waiting != null) {
      if (RotationPlan.shouldSwitch(nowMs, waitingSinceMs, unvoicedMs)) switchOver(waiting)
    } else if (standby == null && current != null && current in ready && plan.shouldOpen(nowMs, unvoicedMs)) {
      plan.opened()
      standby = open()
    }
  }

  /** New audio goes to the replacement; the old connection drains. */
  private fun switchOver(replacement: WebSocket) {
    rotations += 1
    waitingReplacement = null
    draining?.let { finishDrain(it) }
    plan.lastOutputMs = Double.NEGATIVE_INFINITY
    plan.handleMs = Double.NEGATIVE_INFINITY
    val old = active
    if (old != null && old in ready) {
      draining = old
      drainStartedMs = MonotonicClock.nowMs()
      drainLastEventMs = drainStartedMs
      scheduleDrainCheck(old)
    } else {
      old?.close(1001, null)
    }
    active = replacement
  }

  private fun scheduleDrainCheck(socket: WebSocket) {
    handler.postDelayed({
      if (!stopped && draining === socket) {
        val nowMs = MonotonicClock.nowMs()
        if (nowMs - drainLastEventMs >= DRAIN_QUIET_MS || nowMs - drainStartedMs >= DRAIN_MAX_MS) finishDrain(socket)
        else scheduleDrainCheck(socket)
      }
    }, 100)
  }

  /** Closes the drained connection and delivers what the replacement sent meanwhile, in order. */
  private fun finishDrain(socket: WebSocket) {
    if (draining !== socket) return
    draining = null
    socket.close(1000, null)
    val events = ArrayList(heldBack)
    heldBack.clear()
    val nowMs = MonotonicClock.nowMs()
    events.forEach { (event, receivedMs) -> onEvent?.invoke(event, maxOf(receivedMs, nowMs)) }
  }

  private fun ended(socket: WebSocket, reason: CloseReason) {
    ready.remove(socket)
    if (stopped) return
    // The server closed the old connection itself: its translation is complete.
    if (socket === draining) return finishDrain(socket)
    if (socket === standby) {
      standby = null
      return
    }
    if (socket === waitingReplacement) {
      waitingReplacement = null
      return
    }
    if (socket !== active) return
    waitingReplacement?.let { replacement ->
      // The old connection closed before a pause came: the replacement takes over at once.
      waitingReplacement = null
      rotations += 1
      active = replacement
      while (pending.isNotEmpty()) replacement.send(pending.removeFirst())
      return
    }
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

  private companion object {
    /** No voiced audio or text for this long ends a drain early (the model pauses up to ~1 s inside a translation). */
    const val DRAIN_QUIET_MS = 1200.0
    /** A drain never lasts longer (the translation finishes 2.6 s p50, 4.8 s at most, after speech stops). */
    const val DRAIN_MAX_MS = 6000.0
  }
}
