"""Recalculate historical counts from data only. No images or network needed."""
import csv
import json
from collections import defaultdict
from itertools import groupby
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'evidence'
GUIDE = {'left', 'right', 'aligned'}


def iou(a, b):
    if not a or not b:
        return 0
    l, t, r, d = a
    x, y, u, v = b
    intersection = max(0, min(r, u)-max(x, l)) * max(0, min(d, v)-max(y, t))
    return intersection / ((r-l)*(d-t)+(u-x)*(v-y)-intersection)


def photos():
    cases = json.loads((ROOT / 'photos.json').read_text())
    print('group version photos labeled close_guided full_guided matches guided_matches')
    for group in ['development', 'additional', 'controls', 'reserved']:
        part = [r for r in cases if r['group'] == group]
        for version in ['before', 'after']:
            guided = [r['closeup'][version]['states'][-1] in GUIDE for r in part]
            matches = [iou(r['reference'], r['closeup'][version]['boxes'][-1]) >= 0.5 for r in part]
            print(group, version, len(part), sum(bool(r['reference']) for r in part),
                  sum(guided), sum(r['full'][version]['states'][-1] in GUIDE for r in part),
                  sum(matches), sum(g and m for g,m in zip(guided, matches)))


def video():
    samples = defaultdict(lambda: defaultdict(list))
    with (ROOT / 'frames.csv').open(encoding='utf-8') as file:
        for r in csv.DictReader(file):
            key = (int(r['sample_hz']), r['view'], r['version'])
            if (r['state'] in GUIDE) != (r['review'] in ['on box', 'off box']):
                raise ValueError(r)
            samples[key][r['clip']].append(r)
    print('hz view version samples on_box off_box false_green longest_s runs_ge_1s')
    for (hz, view, ver), clips in sorted(samples.items()):
        lengths = []
        for rows in clips.values():
            rows.sort(key=lambda r: float(r['source_seconds']))
            lengths.extend(sum(1 for _ in run) for ok,run in groupby(
                r['review'] == 'on box' for r in rows) if ok)
        rows = [r for seq in clips.values() for r in seq]
        off = [r for r in rows if r['review'] == 'off box']
        print(hz, view, ver, len(rows), sum(lengths), len(off),
              sum(r['state']=='aligned' for r in off), round(max(lengths,default=0)/hz,3),
              sum(n>=hz for n in lengths))


if __name__ == '__main__':
    photos()
    video()
