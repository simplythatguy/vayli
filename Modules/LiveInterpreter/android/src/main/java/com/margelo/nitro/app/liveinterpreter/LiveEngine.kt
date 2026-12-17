package com.margelo.nitro.app.liveinterpreter

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioDeviceInfo
import android.os.Handler
import android.util.Log
import com.margelo.nitro.app.liveinterpreter.core.AudioLevel
import com.margelo.nitro.app.liveinterpreter.core.AudioPause
import com.margelo.nitro.app.liveinterpreter.core.ReactionBook
import com.margelo.nitro.app.liveinterpreter.core.ReactionSettings
import com.margelo.nitro.app.liveinterpreter.core.ReactionSignals
import com.margelo.nitro.app.liveinterpreter.core.VoiceGuard
import com.margelo.nitro.app.platform.PlaybackNotice
import com.margelo.nitro.app.liveinterpreter.core.CaptureGate
import com.margelo.nitro.app.liveinterpreter.core.CloseReason
import com.margelo.nitro.app.liveinterpreter.core.TalkOverDetector
import com.margelo.nitro.app.liveinterpreter.core.EchoGate
import com.margelo.nitro.app.liveinterpreter.core.EchoText
import com.margelo.nitro.app.liveinterpreter.core.LanguageFamily
import com.margelo.nitro.app.liveinterpreter.core.LevelMeter
import com.margelo.nitro.app.liveinterpreter.core.MeterPacer
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.MicRingBuffer
import com.margelo.nitro.app.liveinterpreter.core.AudioPlaces
import com.margelo.nitro.app.liveinterpreter.core.ModeResolver
import com.margelo.nitro.app.liveinterpreter.core.OutputPlan
import com.margelo.nitro.app.liveinterpreter.core.PcmChunker
import com.margelo.nitro.app.liveinterpreter.core.ScriptFamily
import com.margelo.nitro.app.liveinterpreter.core.ServerEvent
import com.margelo.nitro.app.liveinterpreter.core.TimingRecord
import com.margelo.nitro.app.liveinterpreter.core.TranscriptUpdate
import com.margelo.nitro.app.liveinterpreter.core.TurnTaking
import com.margelo.nitro.app.liveinterpreter.core.UtteranceTracker
import com.margelo.nitro.app.liveinterpreter.core.VoiceActivity
import com.margelo.nitro.app.liveinterpreter.core.VoiceStats
import com.margelo.nitro.app.liveinterpreter.core.WavCodec
import java.io.File
import java.util.UUID

/**
 * Orchestrates one listening run: two translation sessions, two AudioTrack voices, the
 * microphone, utterance tracking, timing and events. Same behaviour as LiveEngine.swift.
 * Everything except the snapshot getters runs on [handler]'s thread.
 */
internal class LiveEngine(private val handler: Handler, private val events: EngineEvents, private val context: () -> Context) {
  private val snapshotLock = Any()
  private var stateValue = LiveState.IDLE
  private var statsValue = StageSet()
  private var playbackValue = VoiceStats()
  private var schedulerLateMaxMs = 0.0
  @Volatile private var route: AudioRouteInfo? = null

  private var config: LiveConfig? = null
  private var sessions: List<TranslateSession> = emptyList()
  private var voices: Map<String, TranslationVoice> = emptyMap()
  private var microphone: MicrophoneInput? = null
  /**
   * Which capture may deliver: the microphone thread posts each read to the handler, so reads it
   * posted before a stop can still run after it, or after the next start. Each start begins a new
   * generation and every stop ends it; a read from an ended generation is dropped (handler thread).
   */
  private var captureGeneration = 0
  private var captureOpen = false
  private var fileInput: FileAudioInput? = null
  private var tracker = UtteranceTracker("u")
  /** Translations placed on no line, logged once each with the running count (council round 4, P3). */
  private var loggedUnplaced = 0

  private fun logUnplaced(session: String, connection: Int) {
    if (tracker.unplacedTranslations <= loggedUnplaced) return
    loggedUnplaced = tracker.unplacedTranslations
    Log.i(TAG, "translation placed on no line ($loggedUnplaced this run) $session connection $connection: ${tracker.lastUnplaced ?: ""}")
  }
  private var vad = VoiceActivity()
  private var chunker = PcmChunker(640)
  private var ring: MicRingBuffer? = null
  private var plan: OutputPlan? = null
  private var tier = SpeakerTier.OFF
  private var tierDetail = ""
  private val echoGates = HashMap<String, EchoGate>()
  private var resolution = ModeResolver.resolve(null, null, false)
  private var manualMode: ModeResolver.Mode? = null
  private var lastEarbudsConnected: Boolean? = null
  /** The owner's places (`LiveConfig`, `setPlaces`) and what they resolve to; Android listens on the phone's microphone. */
  private var choice = AudioPlaces.Choice.AUTOMATIC
  private var placed = AudioPlaces.Outcome.AUTOMATIC
  private var turns = TurnTaking()
  private var echoText = EchoText()
  // Talk-over (docs/live-engine.md §4, LiveEngine.swift): the detector, the microphone path's gate, and the
  // loudspeaker voices paused for a talker until they stop.
  private var talkOver: TalkOverDetector? = null
  private var captureGate = CaptureGate(null)
  private val talkOverHeld = HashSet<String>()
  private var talkOverCount = 0
  private var talkOverReactions = 0
  /** The route and volume the detector's echo path was learned under (LiveEngine.swift `echoPathKey`). */
  private var talkOverKey = ""
  /** A talk-over stretch just ended under the loudspeaker: the voice detector hears the cleaned microphone until it closes. */
  private var talkClosing = false
  private var talkOverPausedMs = 0.0
  private var deviceCallback: AudioDeviceCallback? = null
  private var capturedSamples = 0L
  private var lastCaptureEndMs = 0.0
  private var lastLevelMs = 0.0
  private var lastTickMs = 0.0
  private var inputLevel = 0.0
  // The listen control's bars (MeterEvent, docs/live-engine.md §4g).
  private var meter = LevelMeter()
  private var meterPacer = MeterPacer()
  private var meterMuted = false
  /** When the last meter event was still: whether the phone was speaking. Null after a moving one. */
  private var lastStillPhone: Boolean? = null
  private var startCompletion: (() -> Unit)? = null
  private var ticking = false
  private var foreground = false
  // Not talking over the speaker (VoiceGuard), with the microphone's view of who is talking.
  private var voiceGuard = VoiceGuard(prefix = "u")
  private var lastSpeechMs = Double.NEGATIVE_INFINITY
  private var speechKnownSinceMs = 0.0
  // Words Ting itself plays aloud (Platform's PlaybackNotice).
  private var platformGate = EchoGate()
  private var platformGatedMs = 0.0
  private val platformListener = PlaybackNotice.Listener { active, startMs, endMs, audible ->
    handler.post { platformPlayback(active, startMs, endMs, audible) }
  }
  // Another app's audio (E3): audio focus.
  private var pause = AudioPause()
  private var pausedSinceMs: Double? = null
  private var pausedMs = 0.0
  private var focusRequest: AudioFocusRequest? = null
  private var tickCount = 0

  val state: LiveState get() = synchronized(snapshotLock) { stateValue }

  private var countersValue = EngineCounters()

  fun latencySummary(): LatencySummary = synchronized(snapshotLock) { statsValue.summary(playbackValue, schedulerLateMaxMs, countersValue) }

  fun currentRoute(): AudioRouteInfo = route ?: AudioRoutes.info(context(), null)

  fun start(config: LiveConfig, filePath: String?, completion: () -> Unit) {
    stopEverything()
    this.config = config
    startCompletion = completion
    if (config.apiKey.isBlank()) return fail(LiveIssue.NOKEY, "No API key")
    if (filePath == null && !MicrophonePermission.isGranted(context())) {
      MicrophonePermission.request { granted ->
        handler.post {
          if (this.config == null) return@post
          if (granted) begin(config, null) else fail(LiveIssue.MICROPHONEPERMISSION, "Microphone access denied")
        }
      }
      return
    }
    begin(config, filePath)
  }

  fun stop() {
    stopEverything()
    setState(LiveState.IDLE, LiveIssue.NONE, "Stopped")
  }

  private val chunkMs: Double get() = (config?.chunkMs ?: 40.0).coerceIn(20.0, 100.0)

  private fun begin(config: LiveConfig, filePath: String?) {
    if (filePath != null) {
      fileInput = runCatching { FileAudioInput(filePath, handler, chunkMs) }
        .getOrElse { return fail(LiveIssue.AUDIODEVICE, "Replay file: ${it.message}") }
    } else {
      microphone = MicrophoneInput(context(), handler)
    }
    val runId = UUID.randomUUID().toString().take(8)
    tracker = UtteranceTracker(runId)
    loggedUnplaced = 0
    voiceGuard = makeGuard(config, runId)
    lastSpeechMs = Double.NEGATIVE_INFINITY
    speechKnownSinceMs = 0.0
    platformGate = EchoGate()
    platformGatedMs = 0.0

    pause = AudioPause()
    pausedSinceMs = null
    pausedMs = 0.0
    PlaybackNotice.add(platformListener)
    vad = VoiceActivity()
    meter = LevelMeter()
    meterPacer = MeterPacer()
    meterMuted = false
    lastStillPhone = null
    chunker = PcmChunker((chunkMs * LiveProtocol.INPUT_SAMPLE_RATE / 1000).toInt())
    ring = if (config.enableClipSaving) MicRingBuffer(CLIP_SECONDS, LiveProtocol.INPUT_SAMPLE_RATE) else null
    capturedSamples = 0
    echoGates.clear()
    echoText = EchoText()
    talkOver = TalkOverDetector()
    talkOverKey = echoPathKey()
    echoPaths().getString(talkOverKey, null)?.let(TalkOverDetector.Snapshot::decode)?.let { stored ->
      talkOver?.restore(stored)
      Log.i(TAG, "talk-over starts from the echo path learned before for $talkOverKey")
    }
    captureGate = CaptureGate(talkOver)
    talkOverHeld.clear()
    talkOverCount = 0
    talkOverReactions = 0
    talkClosing = false
    talkOverPausedMs = 0.0
    turns = TurnTaking()
    manualMode = null
    synchronized(snapshotLock) {
      statsValue = StageSet()
      playbackValue = VoiceStats()
      schedulerLateMaxMs = 0.0
    }
    val spill = File(context().cacheDir, "ting-held")
    voices = mapOf(
      config.ownerLanguage.stringValue to TranslationVoice(config.ownerLanguage.stringValue, spill),
      config.otherLanguage.stringValue to TranslationVoice(config.otherLanguage.stringValue, spill),
    )
    for ((target, voice) in voices) voice.onTrackAudio = { pcm, startMs, rate -> loudspeakerPlays(pcm, target, startMs, rate) }
    setState(LiveState.CONNECTING, LiveIssue.NONE, "Opening both sessions")
    val pendingLimit = (MAX_GAP_SECONDS * 1000 / chunkMs).toInt()
    sessions = listOf(config.ownerLanguage, config.otherLanguage).map { language ->
      TranslateSession(language.stringValue, config.apiKey, handler, pendingLimit).also { session ->
        session.silenceMessage = LiveProtocol.audioMessage(ShortArray(chunker.chunkSize))
        session.onStatus = { status -> sessionStatus(status, session) }
        session.onEvent = { event, receivedMs, connection -> serverEvent(event, session, connection, receivedMs) }
      }
    }
    sessions.forEach { it.connect() }
    handler.postDelayed({
      if (state == LiveState.CONNECTING) {
        setState(LiveState.RECONNECTING, LiveIssue.NETWORK, "Sessions not ready after 10 s; retrying")
        finishStart()
      }
    }, 10_000)
  }

  /** Both sessions are set up: open the outputs and start audio so the first chunk meets warm sockets. */
  private fun startAudio() {
    val config = config ?: return
    val owner = voices[config.ownerLanguage.stringValue] ?: return
    val other = voices[config.otherLanguage.stringValue] ?: return
    val connected = AudioRoutes.earbuds(context()) != null
    lastEarbudsConnected = connected
    manualMode = null
    choice = choice(config.englishPlace, config.chinesePlace, config.inputSource, config.ownerLanguage)
    placed = AudioPlaces.resolve(choice, connected, airpodsMicAvailable = false)
    resolution = resolveMode(null, connected)
    try {
      owner.start(null) { handler.post { verifyDualRoute() } }
      other.start(null) { handler.post { verifyDualRoute() } }
      applyMode()
      watchDevices()
      val file = fileInput
      if (file != null) {
        file.start({ samples, endMs -> captured(samples, endMs) }, { sessions.forEach { it.send(LiveProtocol.AUDIO_STREAM_END) } })
      } else {
        captureGeneration += 1
        captureOpen = true
        val generation = captureGeneration
        microphone?.start { samples, endMs -> if (captureOpen && generation == captureGeneration) captured(samples, endMs) }
        LiveListeningService.start(context())
        foreground = true
      }
    } catch (error: Throwable) {
      return fail(LiveIssue.AUDIODEVICE, "Audio start: ${error.message}")
    }
    startTicker()
    requestFocus()
    enterListening()
    finishStart()
  }

  /** In ears-and-speaker mode, checks the tracks really went to the earbuds and the speaker. */
  private fun verifyDualRoute() {
    val config = config ?: return
    if (tier != SpeakerTier.SIMULTANEOUS) return
    val ownerType = voices[config.ownerLanguage.stringValue]?.routedDeviceType ?: return
    val otherType = voices[config.otherLanguage.stringValue]?.routedDeviceType ?: return
    if (AudioRoutes.isEarbuds(ownerType) && otherType == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return
    Log.i(TAG, "dual route refused: owner on $ownerType, other on $otherType")
    applyPlan(dualAvailable = false, refusedDetail = "This phone would not play to the earbud and the speaker at the same time")
    if (state == LiveState.LISTENING) enterListening()
  }

  /** Points the two tracks at their devices for the resolved mode and publishes the route. */
  private fun applyMode() {
    val config = config ?: return
    val owner = voices[config.ownerLanguage.stringValue] ?: return
    val other = voices[config.otherLanguage.stringValue] ?: return
    val earbuds = AudioRoutes.earbuds(context())
    val speaker = AudioRoutes.speaker(context())
    when (resolution.mode) {
      ModeResolver.Mode.EARS_AND_SPEAKER -> {
        owner.setPreferredDevice(if (ownerOnPhone) speaker else earbuds)
        other.setPreferredDevice(if (ownerOnPhone) earbuds else speaker)
        applyPlan(dualAvailable = earbuds != null && speaker != null)
        owner.release()
        other.release()
      }
      ModeResolver.Mode.SPEAKER_TURNS -> {
        owner.setPreferredDevice(speaker)
        other.setPreferredDevice(speaker)
        applyPlan(dualAvailable = false)
        owner.hold()
        other.hold()
      }
      else -> {
        owner.setPreferredDevice(null)
        other.setPreferredDevice(null)
        applyPlan(dualAvailable = false)
        owner.release()
        other.release()
      }
    }
  }

  /** Follows earbuds connecting and disconnecting (Android has no in-ear signal). */
  private fun watchDevices() {
    val manager = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val callback = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) = devicesChanged()
      override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) = devicesChanged()
    }
    manager.registerAudioDeviceCallback(callback, handler)
    deviceCallback = callback
  }

  private fun devicesChanged() {
    val config = config ?: return
    val connected = AudioRoutes.earbuds(context()) != null
    if (connected == lastEarbudsConnected) return
    lastEarbudsConnected = connected
    manualMode = null
    placed = AudioPlaces.resolve(choice, connected, airpodsMicAvailable = false)
    val next = resolveMode(null, connected)
    if (next.mode != resolution.mode) Log.i(TAG, "output mode ${resolution.mode} -> ${next.mode}: ${next.reason}")
    resolution = next
    applyMode()
    if (state == LiveState.LISTENING) enterListening()
  }

  fun setOutputMode(mode: OutputMode) {
    if (config == null) return
    manualMode = requested(mode)
    resolution = resolveMode(manualMode, AudioRoutes.earbuds(context()) != null)
    applyMode()
    if (state == LiveState.LISTENING) enterListening()
  }

  /** Where each language plays (LiveEngine.swift `setPlaces`); `AIRPODS` listens on the phone's microphone here. */
  fun setPlaces(english: Place, chinese: Place, input: InputSource) {
    val config = config ?: return
    choice = choice(english, chinese, input, config.ownerLanguage)
    manualMode = null
    val connected = AudioRoutes.earbuds(context()) != null
    placed = AudioPlaces.resolve(choice, connected, airpodsMicAvailable = false)
    resolution = resolveMode(null, connected)
    Log.i(TAG, "places asked: English $english, Chinese $chinese, input $input -> ${resolution.mode}: ${resolution.reason}")
    silenceMuted()
    applyMode()
    if (state == LiveState.LISTENING) enterListening()
  }

  /** The owner's places when they decide what plays (not automatic, no one-tap mode over them). */
  private val activePlaces: AudioPlaces.Outcome? get() = if (manualMode == null && placed.mode != null) placed else null
  private val ownerOnPhone: Boolean get() = activePlaces?.ownerOnPhone ?: false
  private val speakerTarget: String? get() = if (ownerOnPhone) config?.ownerLanguage?.stringValue else config?.otherLanguage?.stringValue
  private fun languageName(target: String?) = if (target?.startsWith("zh") == true) "Chinese" else "English"
  private val speakerName: String get() = languageName(speakerTarget)
  private val earName: String get() = languageName(if (ownerOnPhone) config?.otherLanguage?.stringValue else config?.ownerLanguage?.stringValue)

  private fun isMuted(target: String): Boolean {
    val places = activePlaces ?: return false
    val config = config ?: return false
    return if (target == config.ownerLanguage.stringValue) places.owner == AudioPlaces.Place.NONE else places.other == AudioPlaces.Place.NONE
  }

  /** A voice just given no sound drops what it had queued (its text stays) and leaves the echo rules. */
  private fun silenceMuted() {
    for ((target, voice) in voices) {
      if (!isMuted(target)) continue
      voice.discard()
      echoGates.remove(target)
      talkOverHeld.remove(target)
    }
  }

  private fun resolveMode(manual: ModeResolver.Mode?, earbudsConnected: Boolean): ModeResolver.Resolution {
    val config = config ?: return resolution
    if (manual != null || choice.isAutomatic) return ModeResolver.resolve(requested(config.outputMode), manual, earbudsConnected)
    val auto = ModeResolver.resolve(placed.mode, null, earbudsConnected)
    val mode = placed.mode ?: return auto.copy(reason = if (placed.note.isEmpty()) auto.reason else "${placed.note}. ${auto.reason}")
    val ears = listOf(placed.owner, placed.other).filter { it.isEar }
    val buds = when {
      !earbudsConnected -> ModeResolver.Buds.NONE
      AudioPlaces.Place.LEFT_EAR in ears && AudioPlaces.Place.RIGHT_EAR in ears -> ModeResolver.Buds.TWO
      AudioPlaces.Place.LEFT_EAR in ears || AudioPlaces.Place.RIGHT_EAR in ears -> ModeResolver.Buds.ONE
      else -> ModeResolver.Buds.UNKNOWN
    }
    return ModeResolver.Resolution(mode, buds, if (buds == ModeResolver.Buds.UNKNOWN) 0.5 else 1.0, false, placed.note.ifEmpty { "Chosen by you" })
  }

  private fun choice(english: Place?, chinese: Place?, input: InputSource?, ownerLanguage: LiveLanguage): AudioPlaces.Choice {
    val ownerIsEnglish = ownerLanguage != LiveLanguage.ZH_HANS
    val en = place(english)
    val zh = place(chinese)
    return AudioPlaces.Choice(if (ownerIsEnglish) en else zh, if (ownerIsEnglish) zh else en,
      if (input == InputSource.AIRPODS) AudioPlaces.Input.AIRPODS else AudioPlaces.Input.PHONE)
  }

  private fun place(place: Place?): AudioPlaces.Place = when (place) {
    Place.LEFTEAR -> AudioPlaces.Place.LEFT_EAR
    Place.RIGHTEAR -> AudioPlaces.Place.RIGHT_EAR
    Place.BOTHEARS -> AudioPlaces.Place.BOTH_EARS
    Place.PHONE -> AudioPlaces.Place.PHONE
    Place.NONE -> AudioPlaces.Place.NONE
    Place.AUTO, null -> AudioPlaces.Place.AUTO
  }

  private fun place(place: AudioPlaces.Place): Place = when (place) {
    AudioPlaces.Place.LEFT_EAR -> Place.LEFTEAR
    AudioPlaces.Place.RIGHT_EAR -> Place.RIGHTEAR
    AudioPlaces.Place.BOTH_EARS -> Place.BOTHEARS
    AudioPlaces.Place.PHONE -> Place.PHONE
    AudioPlaces.Place.NONE -> Place.NONE
    AudioPlaces.Place.AUTO -> Place.AUTO
  }

  /** Where each voice really plays (the route event's `englishPlaying` / `chinesePlaying`). */
  private fun playingPlaces(next: OutputPlan, stereo: Boolean): Pair<AudioPlaces.Place, AudioPlaces.Place> {
    val config = config ?: return AudioPlaces.Place.NONE to AudioPlaces.Place.NONE
    fun ears(gains: FloatArray) = when {
      gains.none { it > 0f } -> AudioPlaces.Place.NONE
      !stereo -> AudioPlaces.Place.BOTH_EARS
      gains[0] > 0f && gains[1] > 0f -> AudioPlaces.Place.BOTH_EARS
      gains[0] > 0f -> AudioPlaces.Place.LEFT_EAR
      else -> AudioPlaces.Place.RIGHT_EAR
    }
    fun phone(gains: FloatArray) = if (gains.any { it > 0f }) AudioPlaces.Place.PHONE else AudioPlaces.Place.NONE
    var owner: AudioPlaces.Place
    var other: AudioPlaces.Place
    when (resolution.mode) {
      ModeResolver.Mode.SPEAKER_TURNS -> { owner = phone(next.ownerGains); other = phone(next.otherGains) }
      ModeResolver.Mode.EARS_AND_SPEAKER -> {
        owner = if (ownerOnPhone) phone(next.ownerGains) else ears(next.ownerGains)
        other = if (ownerOnPhone) ears(next.otherGains) else phone(next.otherGains)
      }
      else -> {
        val earbuds = AudioRoutes.earbuds(context()) != null
        owner = if (earbuds) ears(next.ownerGains) else phone(next.ownerGains)
        other = if (earbuds) ears(next.otherGains) else phone(next.otherGains)
      }
    }
    if (isMuted(config.ownerLanguage.stringValue)) owner = AudioPlaces.Place.NONE
    if (isMuted(config.otherLanguage.stringValue)) other = AudioPlaces.Place.NONE
    return owner to other
  }

  private fun requested(mode: OutputMode): ModeResolver.Mode? = when (mode) {
    OutputMode.AUTO -> null
    OutputMode.SPLITEARS -> ModeResolver.Mode.SPLIT_EARS
    OutputMode.BOTHEARS -> ModeResolver.Mode.BOTH_EARS
    OutputMode.EARSANDSPEAKER -> ModeResolver.Mode.EARS_AND_SPEAKER
    OutputMode.SPEAKERTURNS -> ModeResolver.Mode.SPEAKER_TURNS
  }

  /** speakerTurns: hold translations while someone talks, then play the oldest waiting one. */
  private fun updateTurns() {
    val config = config ?: return
    if (resolution.mode != ModeResolver.Mode.SPEAKER_TURNS) return
    val nowMs = MonotonicClock.nowMs()
    val named = listOfNotNull(
      voices[config.ownerLanguage.stringValue]?.let { config.ownerLanguage.stringValue to it },
      voices[config.otherLanguage.stringValue]?.let { config.otherLanguage.stringValue to it },
    )
    val turnActive = turns.isTurnActive(nowMs)
    if (turnActive) named.filter { !it.second.isPlayingSpeech(nowMs) }.forEach { it.second.hold() }
    val anyPlaying = named.any { it.second.isPlayingSpeech(nowMs) }
    val held = named.filter { it.second.isHeld }.map { it.first to it.second.heldSpeechSinceMs }
    val name = TurnTaking.next(turnActive, anyPlaying, held) ?: return
    val voice = named.first { it.first == name }.second
    val waited = voice.release()
    val latency = route?.outputLatencyMs ?: 0.0
    echoGates.getOrPut(name) { EchoGate() }.addPlayback(nowMs + latency, nowMs + latency + waited)
    named.firstOrNull { it.first != name }?.second?.hold()
    Log.i(TAG, "turn over; playing $name (${waited.toInt()} ms waited)")
  }

  private fun applyPlan(dualAvailable: Boolean, refusedDetail: String? = null) {
    val config = config ?: return
    val ownerGain = config.ownerGain.toFloat()
    val otherGain = config.otherGain.toFloat()
    val owner = voices[config.ownerLanguage.stringValue]
    val other = voices[config.otherLanguage.stringValue]
    val places = activePlaces
    // The ear voice and the phone voice of earsAndSpeaker (the owner's language on the phone when placed there).
    val earVoice = if (ownerOnPhone) other else owner
    val phoneVoice = if (ownerOnPhone) owner else other
    val earGain = if (ownerOnPhone) otherGain else ownerGain
    val phoneGain = if (ownerOnPhone) ownerGain else otherGain
    val stereo = AudioRoutes.earbuds(context())?.channelCounts?.let { it.isEmpty() || it.any { count -> count >= 2 } } ?: false
    val earPlace = places?.let { if (ownerOnPhone) it.other else it.owner } ?: AudioPlaces.Place.BOTH_EARS
    val made = if (resolution.mode == ModeResolver.Mode.SPEAKER_TURNS) {
      tier = SpeakerTier.OFF
      tierDetail = ""
      OutputPlan(floatArrayOf(ownerGain, ownerGain), floatArrayOf(otherGain, otherGain), OutputPlan.Mode.BOTH_EARS, false)
    } else if (resolution.mode == ModeResolver.Mode.EARS_AND_SPEAKER) {
      val earbuds = AudioRoutes.earbuds(context())
      // Made for the ear voice (as owner) and the phone voice (as other), then given to the right voices below.
      val ear = AudioPlaces.earGains(earPlace, earGain, stereo)
      when {
        dualAvailable -> {
          tier = SpeakerTier.SIMULTANEOUS
          tierDetail = "Earbud and phone speaker play together"
          OutputPlan(ear, floatArrayOf(phoneGain, phoneGain), OutputPlan.Mode.EARS_AND_SPEAKER, false)
        }
        earbuds != null -> {
          // One output: the earbud carries its language (on both channels, fine with a single AirPod).
          tier = SpeakerTier.UNAVAILABLE
          tierDetail = (refusedDetail ?: "The phone speaker is not available") + ": $earName plays in the earbud; $speakerName is captions only"
          earVoice?.setPreferredDevice(earbuds)
          phoneVoice?.setPreferredDevice(null)
          OutputPlan(ear, floatArrayOf(0f, 0f), OutputPlan.Mode.EARS_AND_SPEAKER, true)
        }
        else -> {
          tier = SpeakerTier.UNAVAILABLE
          tierDetail = "No earbud connected: $speakerName plays from the phone speaker; $earName is captions only"
          phoneVoice?.setPreferredDevice(AudioRoutes.speaker(context()))
          OutputPlan(floatArrayOf(0f, 0f), floatArrayOf(phoneGain, phoneGain), OutputPlan.Mode.EARS_AND_SPEAKER, true)
        }
      }.let { if (ownerOnPhone) it.copy(ownerGains = it.otherGains, otherGains = it.ownerGains) else it }
    } else {
      tier = SpeakerTier.OFF
      tierDetail = ""
      val requested = if (resolution.mode == ModeResolver.Mode.BOTH_EARS) OutputPlan.Mode.BOTH_EARS else OutputPlan.Mode.SPLIT_EARS
      OutputPlan.make(requested, places?.ownerLeft ?: (config.ownerEar == Ear.LEFT), ownerGain, otherGain, false, stereo)
    }
    // No sound for a `none` voice.
    val next = made.copy(
      ownerGains = if (places?.owner == AudioPlaces.Place.NONE) floatArrayOf(0f, 0f) else made.ownerGains,
      otherGains = if (places?.other == AudioPlaces.Place.NONE) floatArrayOf(0f, 0f) else made.otherGains,
    )
    plan = next
    owner?.setGains(next.ownerGains)
    other?.setGains(next.otherGains)
    // The one-tap mode, else the places' mode (automatic when they cannot play now), else `outputMode`.
    val requestedMode = manualMode?.let(::outputMode)
      ?: if (!choice.isAutomatic) placed.mode?.let(::outputMode) ?: OutputMode.AUTO else config.outputMode
    val (ownerPlaying, otherPlaying) = playingPlaces(next, stereo)
    val ownerIsEnglish = config.ownerLanguage != LiveLanguage.ZH_HANS
    val info = AudioRoutes.info(context(), next, tier, tierDetail, resolution, requestedMode,
      english = place(if (ownerIsEnglish) ownerPlaying else otherPlaying), chinese = place(if (ownerIsEnglish) otherPlaying else ownerPlaying))
    route = info
    events.route.emit(info)
  }

  private fun outputMode(mode: ModeResolver.Mode): OutputMode = when (mode) {
    ModeResolver.Mode.SPLIT_EARS -> OutputMode.SPLITEARS
    ModeResolver.Mode.BOTH_EARS -> OutputMode.BOTHEARS
    ModeResolver.Mode.EARS_AND_SPEAKER -> OutputMode.EARSANDSPEAKER
    ModeResolver.Mode.SPEAKER_TURNS -> OutputMode.SPEAKERTURNS
  }

  private fun enterListening() {
    val warning = route?.warning ?: RouteWarning.NONE
    val degraded = warning != RouteWarning.NONE && resolution.mode != ModeResolver.Mode.BOTH_EARS && resolution.mode != ModeResolver.Mode.SPEAKER_TURNS
    setState(LiveState.LISTENING, if (degraded) LiveIssue.AUDIOROUTE else LiveIssue.NONE, if (degraded) "Route: $warning" else "Listening")
  }

  private fun finishStart() {
    val completion = startCompletion
    startCompletion = null
    completion?.invoke()
  }

  private fun fail(issue: LiveIssue, detail: String) {
    stopEverything()
    setState(LiveState.ERROR, issue, detail)
    finishStart()
  }

  private fun stopEverything() {
    ticking = false
    storeEchoPath()
    captureGate.flush()
    talkOverHeld.clear()
    PlaybackNotice.remove(platformListener)
    abandonFocus()
    fileInput?.stop()
    fileInput = null
    captureGeneration += 1
    captureOpen = false
    microphone?.stop()
    microphone = null
    deviceCallback?.let { callback ->
      runCatching { (context().getSystemService(Context.AUDIO_SERVICE) as AudioManager).unregisterAudioDeviceCallback(callback) }
    }
    deviceCallback = null
    voices.values.forEach { it.stop() }
    voices = emptyMap()
    sessions.forEach { it.close() }
    sessions = emptyList()
    if (foreground) {
      runCatching { LiveListeningService.stop(context()) }
      foreground = false
    }
    config = null
    plan = null
    tier = SpeakerTier.OFF
  }

  private fun setState(newState: LiveState, issue: LiveIssue, detail: String) {
    synchronized(snapshotLock) { stateValue = newState }
    events.state.emit(StateEvent(newState, issue, detail, MonotonicClock.nowMs()))
  }

  private fun sessionStatus(status: TranslateSession.Status, session: TranslateSession) {
    when (status) {
      is TranslateSession.Status.Connecting -> Unit
      is TranslateSession.Status.Ready -> {
        val allReady = sessions.all { it.isReady }
        if (allReady && state == LiveState.CONNECTING) startAudio()
        if (allReady && state == LiveState.RECONNECTING) {
          if (ticking) enterListening() else startAudio()
        }
      }
      is TranslateSession.Status.Reconnecting ->
        if (state == LiveState.LISTENING || state == LiveState.CONNECTING) {
          setState(LiveState.RECONNECTING, LiveIssue.NETWORK, "Session ${session.target} reconnecting")
        }
      is TranslateSession.Status.Failed -> when (val reason = status.reason) {
        is CloseReason.KeyRejected -> fail(LiveIssue.KEYREJECTED, "The service rejected the API key")
        is CloseReason.Network -> fail(LiveIssue.NETWORK, "Network unavailable")
        is CloseReason.Server -> fail(LiveIssue.SERVER, reason.detail)
      }
    }
  }

  /** Heard from the loudspeaker: both voices in speakerTurns; the phone's voice in earsAndSpeaker; never a `none` voice. */
  private fun isSpeakerVoice(target: String): Boolean = !isMuted(target) && when (resolution.mode) {
    ModeResolver.Mode.SPEAKER_TURNS -> true
    ModeResolver.Mode.EARS_AND_SPEAKER -> target == speakerTarget &&
      (tier == SpeakerTier.SIMULTANEOUS || (tier == SpeakerTier.UNAVAILABLE &&
        (if (ownerOnPhone) plan?.ownerGains else plan?.otherGains)?.any { it > 0f } == true))
    else -> false
  }

  private fun speakerPlayback(fromMs: Double, toMs: Double): List<String> =
    echoGates.filter { (target, gate) -> isSpeakerVoice(target) && gate.overlapsPlayback(fromMs, toMs) }.keys.toList()

  /** A source caption whose text is what the loudspeaker voice said, heard back ([EchoText]); not a time window. */
  private fun isCaptionEcho(text: String, atMs: Double): Boolean = echoText.isEcho(text, atMs)

  /** [connection]: which of the session's connections sent it; logged with the utterance each transcript was given to. */
  private fun serverEvent(event: ServerEvent, session: TranslateSession, connection: Int, receivedMs: Double) {
    when (event) {
      is ServerEvent.Audio -> {
        val voiced = AudioLevel.voicedSpan(event.pcm, LiveProtocol.OUTPUT_SAMPLE_RATE) != null
        when (voiceGuard.audio(session.target, event.pcm, voiced, receivedMs)) {
          VoiceGuard.Action.PLAY -> play(event.pcm, session.target, receivedMs)
          VoiceGuard.Action.HOLD -> Unit
          VoiceGuard.Action.DROP -> if (voiced) Log.d(TAG, "dropped ${session.target} audio: ${voiceGuard.lastReason}")
        }
      }
      is ServerEvent.Transcript -> transcript(event, session, connection, receivedMs)
      else -> Unit
    }
  }

  private fun transcript(event: ServerEvent.Transcript, session: TranslateSession, connection: Int, receivedMs: Double) {
    when (event.kind) {
      ServerEvent.TranscriptKind.OUTPUT -> {
        if (isSpeakerVoice(session.target)) echoText.played(event.text, receivedMs)
        voiceGuard.output(session.target, event.text, receivedMs)
        val updates = tracker.translation(event.text, event.language, session.target, receivedMs, connection)
        Log.i(TAG, "output ${session.target} connection $connection -> ${updates.joinToString(",") { it.utteranceId }}")
        logUnplaced(session.target, connection)
        updates.forEach(::publish)
        voiceGuard.translation(session.target, tracker.lastTranslationUsable, receivedMs)
      }
      ServerEvent.TranscriptKind.INPUT -> {
        if (!isCaptionEcho(event.text, receivedMs)) {
          val updates = tracker.source(event.text, event.language, session.target, receivedMs, connection)
          val placed = feedSourcePlacements()
          Log.i(TAG, "input ${session.target} connection $connection -> ${if (placed.isEmpty()) "held" else placed.joinToString(",")}")
          updates.forEach(::publish)
          runGuard(receivedMs)
        }
      }
      ServerEvent.TranscriptKind.INTERIM_INPUT -> Unit
    }
  }

  /**
   * Source text the tracker placed (a piece, its two parts when it ended one line's sentence and began the next, a held
   * piece once decided) reaches the reaction guard with its line, in arrival order. Returns the lines, for the log.
   */
  private fun feedSourcePlacements(): List<String> = tracker.takeSourcePlacements().map { placement ->
    if (placement.text.isNotBlank()) voiceGuard.input(placement.session, placement.text, placement.atMs, placement.utteranceId)
    placement.utteranceId
  }

  /** Schedules one translated chunk on its voice (now, or when the guard releases it). */
  private fun play(pcm: ShortArray, target: String, receivedMs: Double) {
    // A language placed `none`: its text goes on, its voice is not played (nor heard by the echo rules).
    if (isMuted(target)) return
    val voice = voices[target] ?: return
    val voiced = AudioLevel.voicedSpan(pcm, LiveProtocol.OUTPUT_SAMPLE_RATE)
    val scheduled = voice.enqueue(pcm, voiced, route?.outputLatencyMs ?: 0.0) ?: return
    if (voiced == null) return
    // A held voice is not heard: its window is added when it is released, so it must not silence the microphone meanwhile.
    if (isSpeakerVoice(target) && !voice.isHeld) echoGates.getOrPut(target) { EchoGate() }.addPlayback(scheduled.voicedStartMs, scheduled.voicedEndMs)
    updateTurns()
    val voicedReceivedMs = receivedMs + voiced.first * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
    tracker.translationAudio(target, voicedReceivedMs, scheduled.voicedStartMs)?.let(::recordTiming)
    tracker.voicedText(target)?.let { (utteranceId, textLength) ->
      events.voice.emit(VoiceMark(utteranceId, target, textLength.toDouble(), scheduled.voicedStartMs, scheduled.voicedEndMs, voice.isHeld))
    }
  }

  private fun runGuard(nowMs: Double) {
    for (release in voiceGuard.update(nowMs, lastSpeechMs, speechKnownSinceMs)) {
      Log.i(TAG, "reaction ${release.reactionId} was a turn: playing ${release.chunks.size} held chunks of ${release.target}")
      release.chunks.forEach { play(it.pcm, release.target, it.receivedMs) }
    }
    for (entry in voiceGuard.book.takeChanged()) {
      val s = entry.signals
      events.reaction.emit(ReactionEvent(
        entry.id, s.utteranceId, s.family, s.text, s.holderFamily, s.startMs, s.endMs, s.speechMs, s.units.toDouble(),
        s.isShort, s.overlapsHolder, s.holderResumed, s.afterQuestion, decision(entry.decision), voice(entry.voice), entry.heldMs, nowMs,
        s.asksQuestion, null, null, null, null,
      ))
    }
  }

  private fun decision(decision: ReactionSignals.Decision): ReactionDecision = when (decision) {
    ReactionSignals.Decision.PENDING -> ReactionDecision.PENDING
    // A candidate goes to the core as a reaction by behaviour; the core decides it and answers with resolveReaction.
    ReactionSignals.Decision.REACTION, ReactionSignals.Decision.CANDIDATE -> ReactionDecision.REACTION
    ReactionSignals.Decision.TURN -> ReactionDecision.TURN
    ReactionSignals.Decision.EMBEDDED -> ReactionDecision.EMBEDDED
  }

  private fun voice(voice: ReactionBook.Voice): ReactionVoice = when (voice) {
    ReactionBook.Voice.NONE -> ReactionVoice.NONE
    ReactionBook.Voice.HELD -> ReactionVoice.HELD
    ReactionBook.Voice.DROPPED -> ReactionVoice.DROPPED
    ReactionBook.Voice.RELEASED -> ReactionVoice.RELEASED
  }

  /** A word Ting plays aloud from the loudspeaker: every session hears silence meanwhile (LiveEngine.swift). */
  private fun platformPlayback(active: Boolean, startMs: Double, endMs: Double, audible: Boolean) {
    if (config == null) return
    if (active) {
      if (audible) platformGate.addPlayback(startMs - PLATFORM_LEAD_MS, endMs)
    } else {
      platformGate.close(endMs)
    }
  }

  // Another app's audio (E3): Android reports it as loss of audio focus.
  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    handler.post {
      when (change) {
        AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> handlePause(AudioPause.Event.InterruptionBegan)
        AudioManager.AUDIOFOCUS_GAIN -> handlePause(AudioPause.Event.InterruptionEnded(true))
        else -> Unit
      }
    }
  }

  private fun requestFocus() {
    if (fileInput != null) return
    val manager = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .setWillPauseWhenDucked(false)
      .setOnAudioFocusChangeListener(focusListener, handler)
      .build()
    focusRequest = request
    manager.requestAudioFocus(request)
  }

  private fun abandonFocus() {
    val request = focusRequest ?: return
    runCatching { (context().getSystemService(Context.AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(request) }
    focusRequest = null
  }

  private fun handlePause(event: AudioPause.Event) {
    if (config == null) return
    if (state != LiveState.LISTENING && state != LiveState.RECONNECTING && state != LiveState.PAUSED) return
    when (pause.handle(event)) {
      AudioPause.Action.NONE -> Unit
      AudioPause.Action.PAUSE -> {
        pausedSinceMs = MonotonicClock.nowMs()
        emitMeter(MonotonicClock.nowMs(), true)
        voices.values.forEach { it.hold() }
        talkOverHeld.clear()
        setState(LiveState.PAUSED, LiveIssue.OTHERAUDIO, "Another app took the audio")
      }
      AudioPause.Action.RESUME -> {
        val focus = focusRequest?.let { (context().getSystemService(Context.AUDIO_SERVICE) as AudioManager).requestAudioFocus(it) }
        if (focus != null && focus != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
          pause.resumeFailed()
          return
        }
        pausedSinceMs?.let { pausedMs += MonotonicClock.nowMs() - it }
        pausedSinceMs = null
        voices.values.forEach { it.discard() }
        applyMode()
        enterListening()
      }
    }
  }

  private fun captured(samples: ShortArray, endMs: Double) {
    if (sessions.isEmpty() || pausedSinceMs != null) return
    capturedSamples += samples.size
    lastCaptureEndMs = endMs
    for ((start, chunk) in chunker.append(samples)) {
      val fromMs = captureTime(start)
      val toMs = captureTime(start + chunk.size)
      val audible = speakerPlayback(fromMs, toMs)
      val ownPlayback = platformGate.overlapsPlayback(fromMs, toMs)
      if (ownPlayback) platformGatedMs += chunk.size * 1000.0 / LiveProtocol.INPUT_SAMPLE_RATE
      ring?.append(chunk)
      inputLevel = AudioLevel.level(chunk)
      val gated = CaptureGate.Chunk(chunk, start, fromMs, toMs, audible, ownPlayback)
      // A session whose own language is playing (or every session, when nothing plays) hears the chunk at once;
      // a session that would translate the phone's voice back waits for the gate's decision (LiveEngine.swift).
      val message = LiveProtocol.audioMessage(chunk)
      sessions.filter { gated.isImmediate(it.target) }.forEach { it.send(message) }
      val (decided, events) = captureGate.push(gated)
      events.forEach(::talkOver)
      decided.forEach(::deliver)
    }
    measure(samples)
    emitLevel()
  }

  /** A chunk the capture gate decided: the waiting sessions get it (or silence); the detector sees it unless it is echo. */
  private fun deliver(chunk: CaptureGate.Chunk) {
    val silence = LiveProtocol.audioMessage(ShortArray(chunk.samples.size))
    // A talker over the loudspeaker is heard with the phone's echo subtracted (CaptureGate.Chunk.heard).
    val real = LiveProtocol.audioMessage(chunk.heard)
    sessions.filter { !chunk.isImmediate(it.target) }.forEach { it.send(if (chunk.isSilenced(it.target)) silence else real) }
    val sentMs = MonotonicClock.nowMs()
    val isEcho = chunk.decision == CaptureGate.Decision.ECHO
    if (isEcho) speechKnownSinceMs = chunk.toMs
    // The detector is frozen while the loudspeaker plays (see LiveEngine.swift); speech over it is heard.
    // After a talker over the speaker it runs on the cleaned microphone until their utterance closes (LiveEngine.swift).
    if (chunk.decision == CaptureGate.Decision.TALK) talkClosing = true
    else if (chunk.decision == CaptureGate.Decision.CLEAR || !vad.isSpeaking) talkClosing = false
    val heard = if (isEcho) (if (talkClosing) chunk.cleaned else null) else chunk.heard
    val events = heard?.let { vad.process(it, chunk.start) } ?: emptyList()
    // Connection rotation opens and switches at quiet moments (RotationPlan).
    val unvoicedMs = (vad.analysedEnd - vad.lastVoicedEnd) * 1000.0 / LiveProtocol.INPUT_SAMPLE_RATE
    sessions.forEach { it.speech(unvoicedMs) }
    if (!isEcho && vad.isSpeaking) {
      turns.heardSpeech(chunk.toMs)
      lastSpeechMs = chunk.toMs
    }
    for (event in events) {
      when (event) {
        is VoiceActivity.Event.Onset -> tracker.speechStarted(captureTime(event.sample), sentMs, event.sample)
        is VoiceActivity.Event.Offset -> tracker.speechEnded(captureTime(event.sample), event.sample)
      }
    }
  }

  /** What a voice writes to its track; heard from the loudspeaker, it is the talk-over detector's reference. */
  private fun loudspeakerPlays(pcm: ShortArray, target: String, startMs: Double, rate: Double) {
    val detector = talkOver ?: return
    if (!isSpeakerVoice(target)) return
    detector.reference.add(com.margelo.nitro.app.liveinterpreter.core.Resample.to16k(pcm, rate), startMs + (route?.outputLatencyMs ?: 0.0))
  }

  /**
   * Someone talking over the loudspeaker (CaptureGate, LiveEngine.swift): the phone keeps speaking through a reaction;
   * a reply stops its voice, which keeps the rest from the start of the syllable it was saying.
   */
  private fun talkOver(event: CaptureGate.Event) {
    val nowMs = MonotonicClock.nowMs()
    when (event) {
      is CaptureGate.Event.Started ->
        Log.i(TAG, "talk-over: speech over the loudspeaker since ${(nowMs - event.onset.atMs).toInt()} ms ago, decided after ${(event.onset.decidedAtMs - event.onset.atMs).toInt()} ms; the phone keeps speaking")
      is CaptureGate.Event.Reaction -> {
        talkOverReactions += 1
        Log.i(TAG, "talk-over: a reaction (${event.lengthMs.toInt()} ms over the loudspeaker, $talkOverReactions so far); the phone spoke through it")
      }
      is CaptureGate.Event.Reply -> {
        val stopMs = nowMs + (route?.outputLatencyMs ?: 0.0)
        val paused = ArrayList<String>()
        for ((target, voice) in voices) {
          if (!isSpeakerVoice(target) || target in talkOverHeld || voice.isHeld) continue
          val kept = voice.pauseForTalker()
          echoGates[target]?.close(stopMs)
          talkOverHeld.add(target)
          talkOverPausedMs += kept
          paused.add("$target (${kept.toInt()} ms kept, ${voice.lastResumeRepeatMs.toInt()} ms of it heard already)")
        }
        talkOver?.reference?.cut(stopMs)
        talkOverCount += 1
        val stats = talkOver?.stats
        Log.i(TAG, "talk-over $talkOverCount: a reply, ${(nowMs - event.onset.atMs).toInt()} ms over the loudspeaker; paused ${paused.joinToString()}; echo delay ${stats?.delayMs} ms, bands ready ${stats?.readyBands}/6, closest echo-only frame ${stats?.closestFalseDb} dB")
      }
    }
  }

  private fun echoPaths() = context().getSharedPreferences("ting-talk-over", Context.MODE_PRIVATE)

  /** Earbuds connected or not, and the media volume step (LiveEngine.swift). */
  private fun echoPathKey(): String {
    val audio = context().getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
    val earbuds = AudioRoutes.earbuds(context()) != null
    return "${if (earbuds) "earbuds" else "speaker"} volume ${audio.getStreamVolume(android.media.AudioManager.STREAM_MUSIC)}"
  }

  /** Keeps what the detector has learned under the key it was learned for (only once it decides). */
  private fun storeEchoPath() {
    val snapshot = talkOver?.snapshot ?: return
    if (talkOverKey.isEmpty()) return
    echoPaths().edit().putString(talkOverKey, snapshot.encode()).apply()
  }

  /** The talker stopped (no speech for TurnTaking.WINDOW_MS): the paused voice plays the rest; in speaker turns the turn taking does. */
  private fun resumeAfterTalkOver(nowMs: Double) {
    if (talkOverHeld.isEmpty() || vad.isSpeaking || nowMs - lastSpeechMs < TurnTaking.WINDOW_MS) return
    val latency = route?.outputLatencyMs ?: 0.0
    if (resolution.mode != ModeResolver.Mode.SPEAKER_TURNS) {
      for (target in talkOverHeld) {
        val content = voices[target]?.release() ?: continue
        if (content > 0) echoGates.getOrPut(target) { EchoGate() }.addPlayback(nowMs + latency, nowMs + latency + content)
        Log.i(TAG, "talk-over over: $target plays the ${content.toInt()} ms it kept")
      }
    }
    talkOverHeld.clear()
  }

  /** The listen control's meter, muted while the phone itself speaks from the loudspeaker. */
  private fun measure(samples: ShortArray) {
    val hopMs = LevelMeter.HOP_SIZE * 1000.0 / LiveProtocol.INPUT_SAMPLE_RATE
    var muted = meterMuted
    meter.process(samples, vad.isVoicePresent) { hop ->
      val fromMs = captureTime(hop.toLong() * LevelMeter.HOP_SIZE)
      val toMs = fromMs + hopMs
      muted = speakerPlayback(fromMs, toMs).isNotEmpty() || platformGate.overlapsPlayback(fromMs, toMs)
      muted
    }
    meterMuted = muted
    val nowMs = MonotonicClock.nowMs()
    if (meterPacer.isDue(nowMs)) emitMeter(nowMs, false)
  }

  /** Sends the meter's reading; a silent reading is sent once, not 30 times a second. */
  private fun emitMeter(nowMs: Double, silent: Boolean) {
    val reading = if (silent) LevelMeter.Reading(DoubleArray(5), 0.0) else meter.reading
    val isVoice = !silent && !meterMuted && vad.isVoicePresent
    val phone = !silent && meterMuted
    val still = !isVoice && reading.level == 0.0 && reading.bands.all { it == 0.0 }
    if (still && lastStillPhone == phone) return
    lastStillPhone = if (still) phone else null
    events.meter.emit(MeterEvent(reading.bands, reading.level, isVoice, phone, nowMs))
  }

  /** One chunk's messages, one per session in [sessions] order. */
  private fun captureTime(sample: Long) = lastCaptureEndMs - (capturedSamples - sample) * 1000.0 / LiveProtocol.INPUT_SAMPLE_RATE

  private fun startTicker() {
    ticking = true
    lastTickMs = MonotonicClock.nowMs()
    handler.postDelayed(object : Runnable {
      override fun run() {
        if (!ticking) return
        val nowMs = MonotonicClock.nowMs()
        val late = maxOf(0.0, nowMs - lastTickMs - 100)
        lastTickMs = nowMs
        val total = voices.values.fold(VoiceStats()) { sum, voice -> sum + voice.stats }
        val counters = EngineCounters(
          voiceGuard.reactionDroppedMs.values.sum(), voiceGuard.repeatDroppedMs.values.sum(), platformGatedMs,
          pausedMs + (pausedSinceMs?.let { nowMs - it } ?: 0.0),
          sessions.sumOf { it.rotations }, voices.values.sumOf { it.pendingDroppedMs },
          talkOverCount, talkOverPausedMs,
          talkOver?.stats?.let { it.copy(fitDb = it.fitDb.copyOf(), echoGainDb = it.echoGainDb.copyOf(), thresholdDb = it.thresholdDb.copyOf()) },
        )
        synchronized(snapshotLock) {
          playbackValue = total
          schedulerLateMaxMs = maxOf(schedulerLateMaxMs, late)
          countersValue = counters
        }
        voices.values.forEach { it.pump() }
        resumeAfterTalkOver(nowMs)
        updateTurns()
        tracker.tick(nowMs).forEach(::publish)
        feedSourcePlacements()
        logUnplaced("", 0)
        runGuard(nowMs)
        tickCount += 1
        // A permanent focus loss never gives focus back: resume once nothing else is playing.
        if (tickCount % 5 == 0 && pausedSinceMs != null && focusRequest != null) {
          val manager = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager
          handlePause(AudioPause.Event.OtherAudio(manager.isMusicActive, nowMs))
        }
        emitLevel()
        handler.postDelayed(this, 100)
      }
    }, 100)
  }

  private fun emitLevel() {
    val nowMs = MonotonicClock.nowMs()
    val config = config ?: return
    if (nowMs - lastLevelMs < LEVEL_INTERVAL_MS) return
    lastLevelMs = nowMs
    val owner = voices[config.ownerLanguage.stringValue]?.isPlayingSpeech(nowMs) ?: false
    val other = voices[config.otherLanguage.stringValue]?.isPlayingSpeech(nowMs) ?: false
    events.level.emit(LevelEvent(inputLevel, vad.isSpeaking, owner, other, nowMs))
  }

  private fun publish(update: TranscriptUpdate) {
    val session = LiveLanguage.fromString(update.sessionTarget) ?: LiveLanguage.EN
    val role = if (update.isSource) TranscriptRole.SOURCE else TranscriptRole.TRANSLATION
    val segments = if (update.isSource) update.segments.map { TranscriptSegment(it.text, it.family, it.units.toDouble(), it.startMs, it.endMs) }.toTypedArray() else null
    events.transcript.emit(TranscriptEvent(update.utteranceId, role, session, update.language, update.text, update.isFinal, update.atMs, update.speechStartMs, segments, null, null, null, null))
  }

  private fun recordTiming(record: TimingRecord) {
    synchronized(snapshotLock) { statsValue.add(record) }
    val lag = record.firstTranslationPlayedMs - record.speechStartMs
    Log.i(TAG, "utterance ${record.utteranceId} lag ${lag.toInt()} ms")
    events.timing.emit(UtteranceTiming(record.utteranceId, record.sourceLanguage, record.speechStartMs, record.firstAudioSentMs, record.firstTranslationReceivedMs, record.firstTranslationPlayedMs, lag))
  }

  /** The app's decision about a run (resolveReaction), applied at once: a turn's held voice plays now. */
  fun resolveReaction(reactionId: String, resolution: VoiceGuard.Resolution) {
    voiceGuard.resolve(reactionId, resolution)
    if (config == null) return
    runGuard(MonotonicClock.nowMs())
  }

  /** Deletes the clip saveClip wrote for an utterance (its logged line was removed); nothing to do when there is none. */
  fun deleteClip(utteranceId: String) {
    require(utteranceId.isNotEmpty() && !utteranceId.contains('/')) { "Not an utterance id: $utteranceId" }
    val file = File(clipDirectory(context()), "$utteranceId.wav")
    if (file.exists() && !file.delete()) throw IllegalStateException("Could not delete the clip of $utteranceId")
  }

  /** Writes the utterance's microphone audio (200 ms before, 300 ms after) as a WAV; returns its path. */
  fun saveClip(utteranceId: String): String {
    val ring = ring ?: throw IllegalStateException("Clip saving is off for this run")
    val utterance = tracker.utterance(utteranceId)?.takeIf { it.startSample >= 0 }
      ?: throw IllegalArgumentException("Unknown utterance $utteranceId")
    val rate = LiveProtocol.INPUT_SAMPLE_RATE.toLong()
    val end = if (utterance.endSample >= 0) utterance.endSample else capturedSamples
    val samples = ring.extract(utterance.startSample - rate / 5, end + rate * 3 / 10)
      ?: throw IllegalStateException("Audio for $utteranceId is no longer buffered")
    val directory = clipDirectory(context())
    val file = File(directory, "$utteranceId.wav")
    file.writeBytes(WavCodec.encode(samples, LiveProtocol.INPUT_SAMPLE_RATE))
    return file.absolutePath
  }

  /**
   * Saved utterance clips: app storage that the system never clears and that is not backed up
   * (`noBackupFilesDir`, like the Platform module's audio cache). The cache directory could be
   * emptied by the system while saved phrases still point at their clips.
   */
  private fun clipDirectory(context: Context): File = File(context.noBackupFilesDir, "recorded-clips").apply { mkdirs() }

  private fun makeGuard(config: LiveConfig, prefix: String): VoiceGuard {
    val reaction = config.reaction ?: return VoiceGuard(prefix = prefix)
    val settings = ReactionSettings(
      maxSpeechMs = reaction.maxSpeechMs, maxZh = reaction.maxZh.toInt(), maxEn = reaction.maxEn.toInt(),
      gapMs = reaction.gapMs, resumeMs = reaction.resumeMs, silenceMs = reaction.silenceMs,
    )
    return VoiceGuard(settings, reaction.holdVoice, reaction.dropRepeats, prefix)
  }

  private companion object {
    const val TAG = "TingEngine"
    const val PLATFORM_LEAD_MS = 100.0
    const val MAX_GAP_SECONDS = 8.0
    const val CLIP_SECONDS = 120
    const val LEVEL_INTERVAL_MS = 66.0
  }
}
