import Accelerate
import Foundation

/// 80-band log mel filterbank exactly as Kaldi computes it with the options 3D-Speaker's CAM++ was
/// trained on (and sherpa-onnx feeds it): 16 kHz, 25 ms frames every 10 ms, snip edges, DC removed,
/// pre-emphasis 0.97, Povey window, 512-point power spectrum, 80 triangular mel bands from 20 Hz to
/// 8 kHz, natural log floored at float epsilon, no dither. `normalized` also removes each band's mean
/// over the segment, which is the model's input. Vectorised with Accelerate; checked against
/// kaldi-native-fbank by `tools/speaker-probe/run.sh check-fbank`. Not thread-safe.
final class Fbank {
  static let sampleRate = 16_000
  static let bands = 80
  static let frameLength = 400
  static let frameShift = 160
  private static let fftSize = 512
  private static let bins = fftSize / 2 + 1
  private static let preemphasis: Float = 0.97

  private let window: [Float]
  /// Dense mel weights, bins × bands (row-major), for one matrix multiply per segment.
  private let melMatrix: [Float]
  private let fft: FFTSetup
  private let log2n = vDSP_Length(9)

  init() {
    window = (0..<Self.frameLength).map { i in
      powf(0.5 - 0.5 * cosf(2 * .pi * Float(i) / Float(Self.frameLength - 1)), 0.85)
    }
    melMatrix = Self.melBanks()
    fft = vDSP_create_fftsetup(log2n, FFTRadix(kFFTRadix2))!
  }

  deinit { vDSP_destroy_fftsetup(fft) }

  /// Number of frames for `sampleCount` samples (Kaldi `snip_edges`).
  static func frameCount(_ sampleCount: Int) -> Int {
    sampleCount < frameLength ? 0 : 1 + (sampleCount - frameLength) / frameShift
  }

  /// Log mel energies, frame-major: `frames × 80`. Samples are in [-1, 1].
  func compute(_ samples: [Float]) -> [Float] {
    let frames = Self.frameCount(samples.count)
    guard frames > 0 else { return [] }
    let n = Self.frameLength
    var power = [Float](repeating: 0, count: frames * Self.bins)
    var frame = [Float](repeating: 0, count: Self.fftSize)
    var shifted = [Float](repeating: 0, count: n)
    var real = [Float](repeating: 0, count: Self.fftSize / 2)
    var imag = [Float](repeating: 0, count: Self.fftSize / 2)
    samples.withUnsafeBufferPointer { input in
      for f in 0..<frames {
        let start = input.baseAddress! + f * Self.frameShift
        // DC removal.
        var mean: Float = 0
        vDSP_meanv(start, 1, &mean, vDSP_Length(n))
        var negative = -mean
        vDSP_vsadd(start, 1, &negative, &frame, 1, vDSP_Length(n))
        // Pre-emphasis: x[i] -= 0.97 x[i-1]; x[0] -= 0.97 x[0].
        shifted[0] = frame[0]
        for i in 1..<n { shifted[i] = frame[i - 1] }
        var k = -Self.preemphasis
        vDSP_vsma(shifted, 1, &k, frame, 1, &frame, 1, vDSP_Length(n))
        vDSP_vmul(frame, 1, window, 1, &frame, 1, vDSP_Length(n))
        for i in n..<Self.fftSize { frame[i] = 0 }
        real.withUnsafeMutableBufferPointer { re in
          imag.withUnsafeMutableBufferPointer { im in
            var split = DSPSplitComplex(realp: re.baseAddress!, imagp: im.baseAddress!)
            frame.withUnsafeBufferPointer { buffer in
              buffer.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: Self.fftSize / 2) {
                vDSP_ctoz($0, 2, &split, 1, vDSP_Length(Self.fftSize / 2))
              }
            }
            vDSP_fft_zrip(fft, &split, 1, log2n, FFTDirection(FFT_FORWARD))
            // vDSP's real FFT returns twice the DFT; DC and Nyquist share element 0.
            let row = f * Self.bins
            let dc = re[0] / 2, nyquist = im[0] / 2
            re[0] = 0
            im[0] = 0
            power.withUnsafeMutableBufferPointer { p in
              vDSP_zvmags(&split, 1, p.baseAddress! + row, 1, vDSP_Length(Self.fftSize / 2))
              var quarter: Float = 0.25
              vDSP_vsmul(p.baseAddress! + row, 1, &quarter, p.baseAddress! + row, 1, vDSP_Length(Self.fftSize / 2))
              p[row] = dc * dc
              p[row + Self.fftSize / 2] = nyquist * nyquist
            }
          }
        }
      }
    }
    var out = [Float](repeating: 0, count: frames * Self.bands)
    vDSP_mmul(power, 1, melMatrix, 1, &out, 1, vDSP_Length(frames), vDSP_Length(Self.bands), vDSP_Length(Self.bins))
    var floor = Float.ulpOfOne
    vDSP_vthr(out, 1, &floor, &out, 1, vDSP_Length(out.count))
    var count = Int32(out.count)
    vvlogf(&out, out, &count)
    return out
  }

  /// `compute` with each band's mean over the frames removed (the model's input).
  func normalized(_ samples: [Float]) -> (features: [Float], frames: Int) {
    var features = compute(samples)
    let frames = features.count / Self.bands
    guard frames > 0 else { return (features, 0) }
    features.withUnsafeMutableBufferPointer { p in
      for band in 0..<Self.bands {
        var mean: Float = 0
        vDSP_meanv(p.baseAddress! + band, Self.bands, &mean, vDSP_Length(frames))
        var negative = -mean
        vDSP_vsadd(p.baseAddress! + band, Self.bands, &negative, p.baseAddress! + band, Self.bands, vDSP_Length(frames))
      }
    }
    return (features, frames)
  }

  private static func mel(_ hz: Float) -> Float { 1127 * logf(1 + hz / 700) }

  /// Kaldi's triangular mel bands over FFT bins 0…255 (the Nyquist bin gets no weight), as a dense
  /// bins × bands matrix.
  private static func melBanks() -> [Float] {
    let binWidth = Float(sampleRate) / Float(fftSize)
    let low = mel(20)
    let high = mel(Float(sampleRate) / 2)
    let delta = (high - low) / Float(bands + 1)
    var matrix = [Float](repeating: 0, count: bins * bands)
    for band in 0..<bands {
      let left = low + Float(band) * delta
      let center = left + delta
      let right = center + delta
      for bin in 0..<(fftSize / 2) {
        let m = mel(binWidth * Float(bin))
        guard m > left, m < right else { continue }
        matrix[bin * bands + band] = m <= center ? (m - left) / (center - left) : (right - m) / (right - center)
      }
    }
    return matrix
  }
}
