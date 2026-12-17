import AVFoundation

/// Describes the current outputs and whether the requested split can work on them.
enum AudioRouteReader {
  /// What is connected and where each language plays (the route event's newer fields).
  struct Places {
    let earbudsConnected: Bool
    let airpodsMicAvailable: Bool
    let english: Place
    let chinese: Place
    let input: InputSource
  }

  static func current(plan: OutputPlan?, isMonoAudioEnabled: Bool, tier: SpeakerTier, tierDetail: String, switchMs: Double,
                      resolution: ModeResolver.Resolution?, requested: OutputMode,
                      motion: HeadphoneMotionObserver.Reading = .init(), places: Places) -> AudioRouteInfo {
    let session = AVAudioSession.sharedInstance()
    let outputs = session.currentRoute.outputs
    let latencyMs = (session.outputLatency + session.ioBufferDuration) * 1000
    let echoCancelled: Bool
    if #available(iOS 18.2, *) { echoCancelled = session.isEchoCancelledInputEnabled } else { echoCancelled = false }
    let activeMode: OutputMode = resolution.map { LiveEngine.outputMode($0.mode) } ?? .splitears
    let buds: BudsInEar
    switch resolution?.buds ?? .unknown {
    case .none: buds = .none
    case .one: buds = .one
    case .two: buds = .two
    case .unknown: buds = .unknown
    }
    let confidence = resolution?.confidence ?? 0
    let isGuess = resolution?.isGuess ?? false
    let side: Ear? = motion.side.map { $0 == .left ? .left : .right }
    var reason = resolution?.reason ?? ""
    if motion.isActive, let side = motion.side, resolution?.mode != .speakerTurns {
      reason += " (head tracking: an AirPod is in your \(side == .left ? "left" : "right") ear)"
    }
    let names = outputs.map(\.portName).joined(separator: " + ")
    let ears = outputs.first { [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .headphones, .usbAudio].contains($0.portType) }
    guard let main = ears ?? outputs.first else {
      return AudioRouteInfo(output: .none, outputName: "", isStereo: false, isMonoAudioEnabled: isMonoAudioEnabled,
                            outputLatencyMs: latencyMs, warning: isMonoAudioEnabled ? .monoaudio : .notheadphones,
                            activeMode: activeMode, isEchoCancelledInput: echoCancelled,
                            speakerTier: tier, speakerTierDetail: tierDetail, routeSwitchMs: switchMs,
                            budsInEar: buds, budsConfidence: confidence, requestedMode: requested, isModeGuess: isGuess, modeReason: reason,
                            budSide: side, isHeadMotionActive: motion.isActive,
                            earbudsConnected: places.earbudsConnected, airpodsMicAvailable: places.airpodsMicAvailable,
                            englishPlaying: places.english, chinesePlaying: places.chinese, inputSource: places.input)
    }
    let kind = outputKind(main)
    let isStereo = (main.channels?.count ?? 2) >= 2 && main.portType != .bluetoothHFP
    let warning: RouteWarning
    if plan?.isDualUnavailable == true || tier == .unavailable {
      warning = .dualoutputunavailable
    } else if resolution?.mode == .earsAndSpeaker || resolution?.mode == .speakerTurns {
      // One AirPod is fine in earsAndSpeaker (every channel of the earbud); speakerTurns uses the speaker.
      warning = .none
    } else if isMonoAudioEnabled {
      warning = .monoaudio
    } else if main.portType == .bluetoothHFP {
      warning = .bluetoothhandsfree
    } else if kind == .speaker || kind == .receiver {
      warning = .notheadphones
    } else if !isStereo {
      warning = .monooutput
    } else {
      warning = .none
    }
    return AudioRouteInfo(output: kind, outputName: names, isStereo: isStereo, isMonoAudioEnabled: isMonoAudioEnabled,
                          outputLatencyMs: latencyMs, warning: warning, activeMode: activeMode, isEchoCancelledInput: echoCancelled,
                          speakerTier: tier, speakerTierDetail: tierDetail, routeSwitchMs: switchMs,
                          budsInEar: buds, budsConfidence: confidence, requestedMode: requested, isModeGuess: isGuess, modeReason: reason,
                            budSide: side, isHeadMotionActive: motion.isActive,
                            earbudsConnected: places.earbudsConnected, airpodsMicAvailable: places.airpodsMicAvailable,
                            englishPlaying: places.english, chinesePlaying: places.chinese, inputSource: places.input)
  }

  private static func outputKind(_ port: AVAudioSessionPortDescription) -> AudioOutputKind {
    switch port.portType {
    case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE:
      return port.portName.localizedCaseInsensitiveContains("airpods") ? .airpods : .bluetooth
    case .headphones, .usbAudio: return .wiredheadphones
    case .builtInSpeaker: return .speaker
    case .builtInReceiver: return .receiver
    default: return .other
    }
  }
}
