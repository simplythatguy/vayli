import CoreML
import Foundation

/// CAM++ (3D-Speaker, zh_en common advanced) through Core ML: 16 kHz samples → 192-d unit vector.
/// Runs on the CPU in fp32: the model's time axis is dynamic, which the Neural Engine does not take,
/// and fp16 changes CAM++ embeddings at some lengths (FluidAudio issue #985). Not thread-safe; the
/// owner calls it from one serial queue.
final class Embedder {
  static let dimension = 192
  /// The model was converted for 0.5…30 s of fbank frames.
  static let minFrames = 50
  static let maxFrames = 3000

  private let model: MLModel
  private let fbank = Fbank()
  let loadMs: Double

  init(compiledModelURL: URL) throws {
    let started = DispatchTime.now().uptimeNanoseconds
    let configuration = MLModelConfiguration()
    configuration.computeUnits = .cpuOnly
    model = try MLModel(contentsOf: compiledModelURL, configuration: configuration)
    loadMs = Double(DispatchTime.now().uptimeNanoseconds - started) / 1e6
  }

  /// The embedding of `samples` (16 kHz, [-1, 1]), L2-normalised; nil when the audio is shorter than
  /// the model accepts. Audio past 30 s is ignored.
  func embed(_ samples: ArraySlice<Float>) throws -> [Float]? {
    let usable = samples.prefix(Fbank.frameLength + (Self.maxFrames - 1) * Fbank.frameShift)
    let (features, frames) = fbank.normalized(Array(usable))
    guard frames >= Self.minFrames else { return nil }
    let input = try MLMultiArray(shape: [1, NSNumber(value: frames), NSNumber(value: Fbank.bands)], dataType: .float32)
    let pointer = input.dataPointer.assumingMemoryBound(to: Float.self)
    features.withUnsafeBufferPointer { pointer.update(from: $0.baseAddress!, count: features.count) }
    let output = try model.prediction(from: MLDictionaryFeatureProvider(dictionary: ["feats": MLFeatureValue(multiArray: input)]))
    guard let array = output.featureValue(for: "embedding")?.multiArrayValue, array.count == Self.dimension else {
      return nil
    }
    var vector = [Float](repeating: 0, count: Self.dimension)
    let values = array.dataPointer.assumingMemoryBound(to: Float.self)
    for i in 0..<Self.dimension { vector[i] = values[i] }
    return Vector.normalized(vector)
  }
}
