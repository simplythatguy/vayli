"""Reference fbank from kaldi-native-fbank (the library sherpa-onnx uses), for `run.sh check-fbank`."""
import glob, json, os, wave
import kaldi_native_fbank as knf
import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
paths = sorted(glob.glob(os.path.join(here, 'data', 'say', '*.wav')))[:6] + sorted(glob.glob(os.path.join(here, 'data', 'ascend', 'wav', '*.wav')))[:6]
out = []
for path in paths:
    with wave.open(path) as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768.0
    opts = knf.FbankOptions()
    opts.frame_opts.dither = 0
    opts.frame_opts.samp_freq = 16000
    opts.frame_opts.snip_edges = True
    opts.mel_opts.num_bins = 80
    fb = knf.OnlineFbank(opts)
    fb.accept_waveform(16000, samples.tolist())
    fb.input_finished()
    out.append({'path': path, 'fbank': [list(map(float, fb.get_frame(i))) for i in range(fb.num_frames_ready)]})
os.makedirs(os.path.join(here, 'results'), exist_ok=True)
json.dump(out, open(os.path.join(here, 'results', 'fbank-ref.json'), 'w'))
print(len(out), 'clips')
