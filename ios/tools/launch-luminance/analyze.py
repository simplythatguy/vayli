"""Scores launch recordings from record.sh.

usage: python3 analyze.py <dark|light> <file.lum>...

From the first frame of the launch screen (dark: whole frame < 3; light: whole frame > 240) to the end, reports the
brightest (dark) or darkest (light) background-band value and the whole-frame range, and the frames where the band
leaves the settled background (the band's value on the last frame) by more than 1.
"""
import os
import sys

mode = sys.argv[1]
failed = 0
for path in sys.argv[2:]:
    rows = [tuple(map(float, line.split())) for line in open(path) if line.strip()]
    name = os.path.basename(path)[:-4]
    start = next((i for i, r in enumerate(rows) if (r[1] < 3 if mode == 'dark' else r[1] > 240)), None)
    if start is None:
        print(f'{name}\tlaunch screen not found')
        failed += 1
        continue
    tail = rows[start:]
    settled = tail[-1][2]
    if mode == 'dark':
        worst = max(tail, key=lambda r: r[2])
        off = [int(r[0]) for r in tail if r[2] > settled + 1]
    else:
        worst = min(tail, key=lambda r: r[2])
        off = [int(r[0]) for r in tail if r[2] < settled - 1]
    full = [r[1] for r in tail]
    failed += bool(off) or (max(full) > full[-1] + 1 if mode == 'dark' else min(full) < full[-1] - 1)
    print(f'{name}\tlaunch screen at frame {start}\tband settled {settled:.1f}, '
          f'{"max" if mode == "dark" else "min"} {worst[2]:.1f}\twhole frame {min(full):.1f}-{max(full):.1f}, '
          f'last {full[-1]:.1f}\tframes off the background: {len(off)} {off[:8]}')
print(f'{len(sys.argv) - 2 - failed} of {len(sys.argv) - 2} clean')
