# speaker-probe

The app's speaker identity (the Swift core of `Modules/SpeakerId/ios/Core` and the same Core ML
model) run on audio files on the Mac, so every number in `docs/speaker-id.md` can be re-run. Data,
models and results are git-ignored.

| command | what it does |
|---|---|
| `bun tools/speaker-probe/fetch-ascend.ts` | about 2,200 utterances of 23 real bilingual speakers from ASCEND (CC BY-SA 4.0, Hugging Face datasets-server) into `data/ascend` |
| `sh tools/speaker-probe/make-say.sh` | synthetic voices (macOS `say`): 8 voice families in English and Mandarin, plus Tingting and Samantha, into `data/say`. A weak proxy |
| `sh tools/speaker-probe/fetch-models.sh` | the candidate ONNX models, the CAM++ checkpoints and 3D-Speaker's model code, checksum-checked, into `models/` |
| `python tools/speaker-probe/compare-models.py ascend` | pairwise equal error rate of each candidate model, by length and across languages (Python 3.13: `numpy onnxruntime kaldi-native-fbank`) |
| `python tools/speaker-probe/convert-model.py` | the app's Core ML model from the PyTorch checkpoint, checked against PyTorch and ONNX (also `torch==2.7.0 coremltools`) |
| `python tools/speaker-probe/fbank-ref.py` then `sh tools/speaker-probe/run.sh check-fbank` | the Swift filterbank against kaldi-native-fbank |
| `sh tools/speaker-probe/run.sh observe ascend` | runs the app's analysis (speech span, embeddings, windows, an early 1.5 s embedding) on every clip and caches it in `results/` |
| `sh tools/speaker-probe/run.sh simulate ascend [households=60 size=3] [-v] [key=value…]` | households replayed through `SpeakerBook`: accuracy by length, early decisions, cross-language, same-gender confusion, seconds to confirm, false new speakers, owner inference, overlapped speech |
| `sh tools/speaker-probe/run.sh means ascend` | writes `Modules/SpeakerId/resources/LanguageMeans.json` |
| `sh tools/speaker-probe/run.sh bench` | model load and embedding time on this Mac |
| `sh tools/speaker-probe/run.sh selftest` | the owner's corrections (rename, this is me, not me, merge, forget, forget all), the store round-trip, short and overlapped segments |
| `sh tools/speaker-probe/run.sh replay ascend`, `bun tools/speaker-probe/harness-server.ts`, then `bun run nitro-ui test --platform ios --device <udid> SpeakerId` | the same household on the simulator: decisions must equal the Mac's; load time, embedding time, memory, CPU share while streaming |

`simulate` settings: `matchBase`, `matchShortExtra`, `margin`, `newVoice`, `merge`, `confirm`,
`minDecide`, `learnConfidence`, `langCentroid`, `window`, `snr`, `compensate=0|1`. Language means in
a simulation are computed from speakers outside the household, so no household is scored with
statistics of its own voices.
