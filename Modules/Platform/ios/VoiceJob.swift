import AVFoundation

/// Book-keeping for one spoken text while it renders and plays: buffers still queued in the
/// player, frames rendered, and whether rendering has finished. Used only on the player's queue.
final class VoiceJob {
  let id: Int
  var started = false
  var renderingDone = false
  var queuedBuffers = 0
  var frames: AVAudioFramePosition = 0
  var sampleRate: Double = 0
  var rate: Double = 1

  init(id: Int) {
    self.id = id
  }

  var isPlayedOut: Bool {
    renderingDone && queuedBuffers == 0
  }

  /// Wall-clock length of what has been rendered, at the play's rate.
  var renderedMs: Double {
    sampleRate > 0 ? Double(frames) / sampleRate * 1000 / rate : 0
  }
}
