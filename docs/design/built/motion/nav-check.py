# navcheck.py <framesdir> <out-prefix> [t0]: finds screen changes in a recording's native frames, checks each for
# sideways movement (any frame that matches the one before it better when shifted), a flash (a frame brighter or darker
# than both ends), and writes one strip per change with the frame times.
import json, sys, os
import numpy as np
from PIL import Image, ImageDraw
d, prefix = sys.argv[1], sys.argv[2]
t0 = float(sys.argv[3]) if len(sys.argv) > 3 else 0
idx = json.load(open(os.path.join(d, 'index.json')))
idx = [(f, t) for f, t in idx if t >= t0]
def load(f): return np.asarray(Image.open(os.path.join(d, f)).convert('L'), dtype=np.float32)
frames = [load(f) for f, _ in idx]
H = frames[0].shape[0]
body = slice(int(H*0.06), int(H*0.86))  # skip the status bar and the dev badge
diff = [0.0] + [float(np.mean(np.abs(frames[i][body] - frames[i-1][body]))) for i in range(1, len(frames))]
# a screen change: a run of changing frames that ends in a different screen
changes = []
i = 1
while i < len(frames):
    if diff[i] > 1.5:
        j = i
        while j + 1 < len(frames) and (diff[j+1] > 0.3 or idx[j+1][1] - idx[j][1] < 0.05):
            j += 1
            if idx[j][1] - idx[i][1] > 1.5: break
        changes.append((i - 1, j))
        i = j + 1
    else:
        i += 1
report = []
for n, (a, b) in enumerate(changes):
    slides = []
    for k in range(a + 1, b + 1):
        prev, cur = frames[k-1][body], frames[k][body]
        base = np.mean(np.abs(cur - prev))
        if base < 1: continue
        best = min(((np.mean(np.abs(cur[:, s:] - prev[:, :-s])) if s > 0 else np.mean(np.abs(cur[:, :s] - prev[:, -s:])), s) for s in range(-40, 41) if s != 0))
        if best[0] < base * 0.5 and abs(best[1]) >= 2: slides.append((round(idx[k][1], 3), best[1]))
    means = [float(np.mean(frames[k][body])) for k in range(a, b + 1)]
    lo, hi = min(means[0], means[-1]), max(means[0], means[-1])
    flash = max(means) - hi
    report.append({'change': n, 'from': round(idx[a][1], 2), 'to': round(idx[b][1], 2), 'frames': b - a + 1, 'slides': slides, 'brighterThanEnds': round(flash, 1)})
    ks = list(range(max(0, a - 1), min(len(frames), b + 2)))[:40]
    w, h = Image.open(os.path.join(d, idx[0][0])).size
    cols = min(10, len(ks)); rows = (len(ks) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * w, rows * (h + 14)), (60, 60, 60))
    dr = ImageDraw.Draw(sheet)
    for m, k in enumerate(ks):
        x, y = (m % cols) * w, (m // cols) * (h + 14)
        sheet.paste(Image.open(os.path.join(d, idx[k][0])).convert('RGB'), (x, y + 14))
        dr.text((x + 3, y + 1), f'{idx[k][1]:.3f}', fill=(255, 255, 0))
    sheet.save(f'{prefix}-{n:02d}.png')
print(json.dumps(report, indent=1))
