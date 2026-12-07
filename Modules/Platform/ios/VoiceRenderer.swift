import AVFoundation

/// Renders text with an on-device voice into PCM buffers (`AVSpeechSynthesizer.write`) instead of
/// letting the synthesizer play it. The synthesizer then never activates or deactivates the app's
/// audio session (when it plays by itself it can end the session after speaking, which would cut
/// the live interpreter off), and the voice goes through the same graph, progress and notices as
/// files.
final class VoiceRenderer: NSObject, AVSpeechSynthesizerDelegate {
  private let synthesizer = AVSpeechSynthesizer()
  private let lock = NSLock()
  /// The end handler of each utterance in flight, so a late cancel of an old one ends only it.
  private var endings: [ObjectIdentifier: () -> Void] = [:]

  override init() {
    super.init()
    synthesizer.usesApplicationAudioSession = false
    synthesizer.delegate = self
  }

  /// `onBuffer` receives float32 non-interleaved copies; `onDone` runs once, after the last buffer
  /// or on cancel. Both may run on any thread.
  func render(text: String, voice: AVSpeechSynthesisVoice, rate: Double,
              onBuffer: @escaping (AVAudioPCMBuffer) -> Void, onDone: @escaping () -> Void) {
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    utterance.rate = Self.utteranceRate(for: rate)
    utterance.prefersAssistiveTechnologySettings = false
    let key = ObjectIdentifier(utterance)
    let finish = { [weak self] in
      guard let self else { return }
      self.lock.lock()
      let ending = self.endings.removeValue(forKey: key)
      self.lock.unlock()
      ending?()
    }
    lock.lock()
    endings[key] = onDone
    lock.unlock()
    var converter: BufferConverter?
    synthesizer.write(utterance) { buffer in
      guard let pcm = buffer as? AVAudioPCMBuffer else { return }
      if pcm.frameLength == 0 {
        finish()
        return
      }
      if converter == nil { converter = BufferConverter(from: pcm.format) }
      if let copy = converter?.floatCopy(of: pcm) { onBuffer(copy) }
    }
  }

  func cancel() {
    synthesizer.stopSpeaking(at: .immediate)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    end(utterance)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    end(utterance)
  }

  private func end(_ utterance: AVSpeechUtterance) {
    lock.lock()
    let ending = endings.removeValue(forKey: ObjectIdentifier(utterance))
    lock.unlock()
    ending?()
  }

  /// `AVSpeechUtterance.rate` for `rate` × the voice's normal speed. The utterance scale is not
  /// linear in speed; this maps a speed multiplier onto it (see docs/platform.md for the
  /// measurement behind the constants).
  static func utteranceRate(for rate: Double) -> Float {
    let normal = Double(AVSpeechUtteranceDefaultSpeechRate)
    let value = rate >= 1 ? normal + (rate - 1) * (Double(AVSpeechUtteranceMaximumSpeechRate) - normal) / 3
      : normal * pow(rate, slowExponent)
    return Float(min(max(value, Double(AVSpeechUtteranceMinimumSpeechRate)), Double(AVSpeechUtteranceMaximumSpeechRate)))
  }

  /// Exponent for slower-than-normal rates; 1 is linear in the utterance's scale.
  static var slowExponent = 1.0
}
