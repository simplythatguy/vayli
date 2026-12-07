"""Compares candidate speaker-embedding models (sherpa-onnx ONNX exports) on the probe's test sets,
pair by pair, before one is chosen for the app.

    python tools/speaker-probe/compare-models.py [ascend|say] [model.onnx …]

For every pair of utterances it scores the cosine of their embeddings, then reports the equal error
rate (EER: the threshold where wrongly-same equals wrongly-different) for:
  all        every pair
  <1s, 1-2s, >2s   pairs whose shorter clip is in that range
  cross-lang the hard case for a bilingual home: same person in different languages (should match)
             against different people in the same language (should not)
and the mean cosine of same-speaker same-language, same-speaker cross-language and different-speaker
pairs.
"""
import glob
import json
import os
import sys
import wave

import kaldi_native_fbank as knf
import numpy as np
import onnxruntime as ort

here = os.path.dirname(os.path.abspath(__file__))
which = sys.argv[1] if len(sys.argv) > 1 else 'ascend'
candidates = sys.argv[2:] or sorted(glob.glob(os.path.join(here, 'models', '*.onnx')))


def read_wav(path):
    with wave.open(path) as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768.0


def fbank(samples):
    opts = knf.FbankOptions()
    opts.frame_opts.dither = 0
    opts.frame_opts.samp_freq = 16000
    opts.frame_opts.snip_edges = True
    opts.mel_opts.num_bins = 80
    fb = knf.OnlineFbank(opts)
    fb.accept_waveform(16000, samples.tolist())
    fb.input_finished()
    return np.stack([fb.get_frame(i) for i in range(fb.num_frames_ready)]).astype(np.float32)


def load_set(name):
    rows = json.load(open(os.path.join(here, 'data', name, 'index.json')))
    items = []
    for row in rows:
        if name == 'say':
            path = os.path.join(here, 'data', 'say', row['file'])
        else:
            path = os.path.join(here, 'data', 'ascend', 'wav', f"{row['id']}.wav")
        if not os.path.exists(path):
            continue
        samples = read_wav(path)
        if len(samples) < 16000 * 0.4:
            continue
        items.append(dict(speaker=str(row['speaker']), language=row['language'], seconds=len(samples) / 16000,
                          samples=samples))
    return items


def eer(target, nontarget):
    if not target or not nontarget:
        return float('nan')
    scores = np.concatenate([target, nontarget])
    labels = np.concatenate([np.ones(len(target)), np.zeros(len(nontarget))])
    order = np.argsort(scores)
    labels = labels[order]
    miss = np.cumsum(labels) / labels.sum()  # targets at or below the threshold
    false_accept = 1 - np.cumsum(1 - labels) / (1 - labels).sum()
    i = np.argmin(np.abs(miss - false_accept))
    return float((miss[i] + false_accept[i]) / 2)


items = load_set(which)
print(f'{which}: {len(items)} utterances, {len({i["speaker"] for i in items})} speakers')
feats = [fbank(i['samples']) for i in items]
for path in candidates:
    session = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
    name = session.get_inputs()[0].name
    meta = session.get_modelmeta().custom_metadata_map
    embeddings = []
    for f in feats:
        x = f - f.mean(axis=0, keepdims=True) if meta.get('feature_normalize_type') == 'global-mean' else f
        e = session.run(None, {name: x[None]})[0].reshape(-1)
        embeddings.append(e / np.linalg.norm(e))
    E = np.stack(embeddings)
    S = E @ E.T
    buckets = {k: ([], []) for k in ('all', '<1s', '1-2s', '>2s', 'cross-lang')}
    means = {k: [] for k in ('same spk, same lang', 'same spk, cross lang', 'diff spk, same lang', 'diff spk')}
    n = len(items)
    for a in range(n):
        for b in range(a + 1, n):
            ia, ib = items[a], items[b]
            same = ia['speaker'] == ib['speaker']
            same_lang = ia['language'] == ib['language']
            s = S[a, b]
            buckets['all'][0 if same else 1].append(s)
            shorter = min(ia['seconds'], ib['seconds'])
            key = '<1s' if shorter < 1 else '1-2s' if shorter < 2 else '>2s'
            buckets[key][0 if same else 1].append(s)
            if same and not same_lang:
                buckets['cross-lang'][0].append(s)
            if not same and same_lang:
                buckets['cross-lang'][1].append(s)
            if same:
                means['same spk, same lang' if same_lang else 'same spk, cross lang'].append(s)
            else:
                means['diff spk'].append(s)
                if same_lang:
                    means['diff spk, same lang'].append(s)
    print(f'\n{os.path.basename(path)}')
    print('  EER ' + '  '.join(f'{k} {100 * eer(*v):.1f}%' for k, v in buckets.items()))
    print('  mean cosine ' + '  '.join(f'{k} {np.mean(v):.3f}' for k, v in means.items() if v))
