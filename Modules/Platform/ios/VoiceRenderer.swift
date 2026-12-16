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
  func render(text: String, voice: AVSpeechSynthesisVoice,
              onBuffer: @escaping (AVAudioPCMBuffer) -> Void, onDone: @escaping () -> Void) {
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    utterance.rate = AVSpeechUtteranceDefaultSpeechRate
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

  /// Loads `voice` by rendering `text` and dropping the audio: the first render of a voice waits for it to load
  /// (about 1 s for zh-CN on the simulator, later renders about 0.2 s). Nothing plays and the audio session is
  /// not touched. Call it on the queue that calls `render`; a play that comes meanwhile renders right after it.
  func warmUp(voice: AVSpeechSynthesisVoice, text: String) {
    render(text: text, voice: voice, onBuffer: { _ in }, onDone: {})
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
}
