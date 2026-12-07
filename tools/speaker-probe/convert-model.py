"""Converts 3D-Speaker CAM++ "zh_en common advanced" (ModelScope
iic/speech_campplus_sv_zh_en_16k-common_advanced, Apache-2.0) from its PyTorch checkpoint to Core ML,
then checks the Core ML embedding against the PyTorch model and against sherpa-onnx's ONNX export.

Needs Python 3.13 (coremltools 9 has no native build for 3.14):
    pip install numpy onnxruntime torch==2.7.0 coremltools kaldi-native-fbank

Inputs, all under tools/speaker-probe/models (git-ignored), fetched by fetch-models.sh:
    campplus_cn_en_common.pt                     ModelScope checkpoint (sha256 92f29b94…0199)
    3dspeaker/DTDNN.py, 3dspeaker/layers.py      3D-Speaker model code (Apache-2.0)
    3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx   (for the cross-check only)

    python tools/speaker-probe/convert-model.py            # the app's model (zh_en)
    VARIANT=zh python tools/speaker-probe/convert-model.py # the Chinese-only CAM++, for comparison

Writes models/coreml/SpeakerEmbedding.mlpackage and SpeakerEmbedding.mlmodelc. The model takes
mean-normalised 80-band Kaldi fbank `feats` [1, T, 80] (T 50…3000 frames: 0.5…30 s) and returns the
raw 192-d `embedding` (the app L2-normalises it). fp32 weights and compute: FluidAudio found fp16
gave unrelated CAM++ embeddings at some lengths (FluidAudio issue #985).
"""
import glob
import json
import math
import os
import subprocess
import sys
import types
import wave

import coremltools as ct
import kaldi_native_fbank as knf
import numpy as np
import onnxruntime as ort
import torch
import torch.nn.functional as F

here = os.path.dirname(os.path.abspath(__file__))
models = os.path.join(here, 'models')
variant = os.environ.get('VARIANT', 'zh_en')
checkpoint, onnx_name = {
    'zh_en': ('campplus_cn_en_common.pt', '3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx'),
    'zh': ('campplus_cn_common.bin', '3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx'),
}[variant]
out_dir = os.path.join(models, 'coreml' if variant == 'zh_en' else f'coreml-{variant}')
os.makedirs(out_dir, exist_ok=True)

# Load 3D-Speaker's model code as the package path it imports itself from.
code = os.path.join(models, '3dspeaker')
for name in ('speakerlab', 'speakerlab.models', 'speakerlab.models.campplus'):
    sys.modules[name] = types.ModuleType(name)
    sys.modules[name].__path__ = [code]
import importlib.util


def load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(code, file))
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


layers = load('speakerlab.models.campplus.layers', 'layers.py')
dtdnn = load('speakerlab.models.campplus.DTDNN', 'DTDNN.py')


def seg_pooling(self, x, seg_len=100, stype='avg'):
    """3D-Speaker's segment average pooling (avg_pool1d, kernel = stride = 100, ceil_mode), written
    with a running sum so the conversion keeps the time axis dynamic and the last, partial segment is
    divided by its own frame count, as in PyTorch."""
    frames = torch.ones_like(x[0, 0, :]).sum()  # T as a float tensor
    t = torch.cumsum(torch.ones_like(x[0, 0, :]), 0) - 1  # 0 … T-1
    start = torch.floor(t / seg_len) * seg_len
    end = torch.minimum(start + seg_len, frames)
    running = torch.cat([torch.zeros_like(x[:, :, :1]), torch.cumsum(x, -1)], -1)
    total = running.index_select(-1, end.long()) - running.index_select(-1, start.long())
    return total / (end - start)


reference = dtdnn.CAMPPlus(feat_dim=80, embedding_size=192).eval()
reference.load_state_dict(torch.load(os.path.join(models, checkpoint), map_location='cpu'))
export = dtdnn.CAMPPlus(feat_dim=80, embedding_size=192).eval()
export.load_state_dict(reference.state_dict())
def fcm_forward(self, x):
    """3D-Speaker's FCM front end with its reshape written as flatten (same result), which keeps the
    time axis dynamic in the conversion."""
    x = x.unsqueeze(1)
    out = F.relu(self.bn1(self.conv1(x)))
    out = self.layer1(out)
    out = self.layer2(out)
    out = F.relu(self.bn2(self.conv2(out)))
    return out.flatten(1, 2)


for module in export.modules():
    if isinstance(module, layers.CAMLayer):
        module.seg_pooling = types.MethodType(seg_pooling, module)
    if isinstance(module, dtdnn.FCM):
        module.forward = types.MethodType(fcm_forward, module)

example = torch.from_numpy(np.random.default_rng(0).standard_normal((1, 333, 80)).astype(np.float32))
with torch.no_grad():
    traced = torch.jit.trace(export, example)

mlmodel = ct.convert(
    traced,
    inputs=[ct.TensorType(name='feats', shape=(1, ct.RangeDim(50, 3000, default=150), 80), dtype=np.float32)],
    outputs=[ct.TensorType(name='embedding', dtype=np.float32)],
    convert_to='mlprogram',
    compute_precision=ct.precision.FLOAT32,
    minimum_deployment_target=ct.target.iOS16,
)
mlmodel.short_description = ('3D-Speaker CAM++ zh_en common advanced: mean-normalised 80-band Kaldi fbank '
                             '[1,T,80] -> 192-d speaker embedding')
mlmodel.author = '3D-Speaker, Alibaba Tongyi Lab (ModelScope iic/speech_campplus_sv_zh_en_16k-common_advanced)'
mlmodel.license = 'Apache-2.0'
package = os.path.join(out_dir, 'SpeakerEmbedding.mlpackage')
mlmodel.save(package)
subprocess.run(['xcrun', 'coremlcompiler', 'compile', package, out_dir], check=True, stdout=subprocess.DEVNULL)


def fbank(samples: np.ndarray) -> np.ndarray:
    """Kaldi fbank as sherpa-onnx feeds 3D-Speaker models (dither 0, snip edges, 80 bins, Povey
    window), with the per-utterance mean of each band removed."""
    opts = knf.FbankOptions()
    opts.frame_opts.dither = 0
    opts.frame_opts.samp_freq = 16000
    opts.frame_opts.snip_edges = True
    opts.mel_opts.num_bins = 80
    fb = knf.OnlineFbank(opts)
    fb.accept_waveform(16000, samples.tolist())
    fb.input_finished()
    feats = np.stack([fb.get_frame(i) for i in range(fb.num_frames_ready)]).astype(np.float32)
    return feats - feats.mean(axis=0, keepdims=True)


def read_wav(path: str) -> np.ndarray:
    with wave.open(path) as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2
        return np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768.0


def cosine(a, b) -> float:
    a, b = np.asarray(a).reshape(-1), np.asarray(b).reshape(-1)
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)))


onnx_path = os.path.join(models, onnx_name)
session = ort.InferenceSession(onnx_path, providers=['CPUExecutionProvider']) if os.path.exists(onnx_path) else None
files = sorted(glob.glob(os.path.join(here, 'data', 'say', '*.wav')))[::3]
files += sorted(glob.glob(os.path.join(here, 'data', 'ascend', 'wav', '*.wav')))[::12]
vs_torch, vs_onnx, lengths = [], [], []
for path in files:
    samples = read_wav(path)
    if len(samples) < 16000 * 0.55:
        continue
    feats = fbank(samples)[None]
    with torch.no_grad():
        expected = reference(torch.from_numpy(feats)).numpy()
    got = mlmodel.predict({'feats': feats})['embedding']
    vs_torch.append(cosine(expected, got))
    lengths.append(feats.shape[1])
    if session is not None:
        vs_onnx.append(cosine(session.run(None, {'x': feats})[0], got))
print(f'clips: {len(vs_torch)}, frames {min(lengths)}…{max(lengths)}')
print(f'Core ML vs PyTorch: min cosine {min(vs_torch):.6f}, mean {np.mean(vs_torch):.6f}')
if vs_onnx:
    print(f'Core ML vs sherpa-onnx ONNX: min cosine {min(vs_onnx):.6f}, mean {np.mean(vs_onnx):.6f}')
print('wrote', package)
