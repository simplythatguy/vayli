package com.margelo.nitro.app.liveinterpreter

import android.os.Handler
import com.margelo.nitro.app.liveinterpreter.core.AudioLevel
import com.margelo.nitro.app.liveinterpreter.core.Backoff
import com.margelo.nitro.app.liveinterpreter.core.CloseReason
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.RotationPlan
import com.margelo.nitro.app.liveinterpreter.core.RotationRepeat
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
 * ([silenceMessage]), still received until nothing owed ([RotationPlan.owesOutput]) came for
 * [DRAIN_QUIET_MS], or [DRAIN_MAX_MS]; the replacement's events wait until the drain ends, never
 * interleaved, and its re-translation of what the old one said is dropped ([RotationRepeat]).
 * Every event carries its connection's number (1, 2, … per session).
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
  /** An event, when it arrived (ms), and the number of the connection it came from. */
  var onEvent: ((ServerEvent, Double, Int) -> Unit)? = null

  private val client = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
  private var active: WebSocket? = null
  private var standby: WebSocket? = null
  /** The replaced connection, still delivering the translation of audio sent before the switch. */
  private var draining: WebSocket? = null
  private var drainStartedMs = 0.0
  private var drainLastEventMs = 0.0
  private val heldBack = ArrayList<Triple<ServerEvent, Double, Int>>()
  private val connectionNumbers = HashMap<WebSocket, Int>()
  private var connectionCount = 0
  /** The active connection's recent output and input text, and the replacement's repeat filter. */
  private val recentOutput = ArrayDeque<Pair<Double, String>>()
  private val recentInput = ArrayDeque<Pair<Double, String>>()
  private var replacementHandleMs = Double.NEGATIVE_INFINITY
  private var repeatFilter: RotationRepeat<Triple<ServerEvent, Double, Int>>? = null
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
    repeatFilter = null
    recentOutput.clear()
    recentInput.clear()
    client.dispatcher.executorService.shutdown()
  }

  private fun open(): WebSocket {
    val request = Request.Builder().url(LiveProtocol.url(apiKey)).build()
    connectionCount += 1
    val number = connectionCount
    return client.newWebSocket(request, Listener()).also { connectionNumbers[it] = number }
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
      else -> {
        val connection = connectionNumbers[socket] ?: 0
        if (socket === active && isMeaningful(event)) plan.lastOutputMs = receivedMs
        if (socket === active && event is ServerEvent.Transcript) {
          val recent = if (event.kind == ServerEvent.TranscriptKind.OUTPUT) recentOutput else recentInput
          recent.addLast(receivedMs to event.text)
          while (recent.isNotEmpty() && receivedMs - recent.first().first > 30_000) recent.removeFirst()
        }
        when {
          socket === draining -> {
            if (RotationPlan.owesOutput(event, target)) drainLastEventMs = receivedMs
            if (event is ServerEvent.Transcript) {
              if (event.kind == ServerEvent.TranscriptKind.OUTPUT) repeatFilter?.oldSaid(event.text) else repeatFilter?.oldHeard(event.text)
            }
            onEvent?.invoke(event, receivedMs, connection)
          }
          draining != null -> heldBack.add(Triple(event, receivedMs, connection))
          else -> deliverFromActive(event, receivedMs, receivedMs, connection)
        }
      }
    }
  }

  /**
   * Delivers an event of the active connection, without the replacement's repeat of the old one's words. The filter may
   * hold a possible repeat back and hand it back later, in order.
   */
  private fun deliverFromActive(event: ServerEvent, receivedMs: Double, deliverAtMs: Double, connection: Int) {
    val filter = repeatFilter
    if (filter == null) {
      onEvent?.invoke(event, deliverAtMs, connection)
      return
    }
    val released = filter.deliver(event, Triple(event, receivedMs, connection), receivedMs, deliverAtMs)
    keepFilter(filter)
    deliver(released, deliverAtMs)
  }

  private fun deliver(released: List<Triple<ServerEvent, Double, Int>>, atMs: Double) {
    released.forEach { (event, receivedMs, connection) -> onEvent?.invoke(event, maxOf(receivedMs, atMs), connection) }
  }

  /** Ends the filter when it is done, and wakes it when what it holds must be decided. */
  private fun keepFilter(filter: RotationRepeat<Triple<ServerEvent, Double, Int>>) {
    if (filter.state == RotationRepeat.State.DONE) {
      repeatFilter = null
      return
    }
    if (!filter.isHolding) return
    val waitMs = maxOf(0.0, filter.deadlineMs - MonotonicClock.nowMs())
    handler.postDelayed({
      val current = repeatFilter
      if (!stopped && current === filter) {
        val nowMs = MonotonicClock.nowMs()
        deliver(current.flush(nowMs), nowMs)
      }
    }, kotlin.math.ceil(waitMs).toLong() + 1)
  }

  /** What the old connection heard since [RotationRepeat.HEARD_LEAD_MS] before the handle tells new words said again
   * from a replay. Anything a previous filter still holds is delivered first. */
  private fun startRepeatFilter(atMs: Double) {
    repeatFilter?.let { deliver(it.flush(Double.POSITIVE_INFINITY), atMs) }
    repeatFilter = RotationRepeat(atMs, recentOutput.filter { it.first >= replacementHandleMs - RotationRepeat.BATCH_MS }.map { it.second },
      recentInput.filter { it.first >= replacementHandleMs - RotationRepeat.HEARD_LEAD_MS }.map { it.second })
    recentOutput.clear()
    recentInput.clear()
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
      replacementHandleMs = plan.handleMs
      standby = open()
    }
  }

  /** New audio goes to the replacement; the old connection drains. */
  private fun switchOver(replacement: WebSocket) {
    rotations += 1
    waitingReplacement = null
    draining?.let { finishDrain(it) }
    startRepeatFilter(MonotonicClock.nowMs())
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
    events.forEach { (event, receivedMs, connection) -> deliverFromActive(event, receivedMs, maxOf(receivedMs, nowMs), connection) }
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
      startRepeatFilter(MonotonicClock.nowMs())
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
    /** Nothing owed for this long ends a drain (the model pauses up to ~1 s inside a translation). */
    const val DRAIN_QUIET_MS = 1200.0
    /** A drain never lasts longer (the translation finishes 2.6 s p50, 4.8 s at most, after speech stops). */
    const val DRAIN_MAX_MS = 6000.0
  }
}
