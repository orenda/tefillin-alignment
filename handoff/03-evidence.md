# Evidence and reproducibility

## What the data supports

V6 increases time with guidance on the visible box, especially in a close-up. It also gives more wrong-target readings than V5 in full scenes. Many frames have no usable face, or no actionable result despite a usable face. The test does not establish a population success rate, live phone latency, a correct arrow direction or religious validity.

### Stills

134 public photos, each replayed in two framings with a fresh face model for each view and five identical samples 100 ms apart. The full view fits its longer dimension to 640 px. Close-ups use a fixed square at 480 px. The table counts the fifth sample only. Read each change as V5 → V6.

| Group | Close-up guidance | Full guidance | Raw matches among marked close-ups |
|---|---|---|---|
| 40 development photos | 3 → 15 | 1 → 9 | 2 → 14 of 28 |
| 30 added photos | 1 → 6 | 1 → 2 | 0 → 2 of 18 |
| 44 earlier controls | 0 → 0 | 0 → 0 | No box expected |
| 20 reserved controls | 0 → 0 | 0 → 0 | No box expected |

Guidance is any arrow or green. A raw match means overlap area divided by union area of at least 0.50 against an approximate manual rectangle. It includes tentative white boxes and excludes display padding. Only 46 close-ups had a markable box. V6 matched 16, of which 15 also gave guidance. Control 407 briefly got an arrow before clearing. There was no green on any control frame. Initial false positives informed the filters. Only the final 20 controls were held until after tuning, and all sets are now known. Reserve fresh people and scenes before evaluating a new candidate.

[Photo records](evidence/photos.json) contain 134 source links, crop center as fractions of image width and height, square side as a fraction of width, and reference rectangle or null. Clamp the square to the image. Reference and returned boxes use left, top, right, bottom in the normalized detector crop. The keys `before` and `after` identify V5 and V6. Recompute overlap from coordinates before applying the cutoff. Stored scores are rounded and a zero also represents an unscored case.

### Video

21 excerpts from six sources, totaling 245.5 seconds. Five videos show placement. One adds an already worn box. The sample contains 82 seconds before placement, 17 seconds of rear views, 89 seconds of placement and 57.5 seconds with the box already worn. Each camera framing and rate reuses the same time intervals.

| Sampling and framing | Samples per version | On-box frames V5 → V6 | Off-box frames V5 → V6 | False green frames V5 → V6 | Longest on-box run V5 → V6 |
|---|---|---|---|---|---|
| 10 Hz close | 2,455 | 27 → 77 | 15 → 8 | 0 → 0 | 1.2 → 1.3 s |
| 10 Hz full | 2,455 | 0 → 16 | 8 → 10 | 0 → 0 | 0 → 0.7 s |
| 12 Hz close | 2,946 | 38 → 99 | 20 → 13 | 0 → 0 | 1.25 → 2.0 s |
| 12 Hz full | 2,946 | 0 → 24 | 4 → 11 | 0 → 1 | 0 → 0.75 s |

“On box” means a reviewed arrow or green landed on the visible object. Some outlines covered only the front panel. “Off box” includes hair, a strap fragment or another object. A false green is an off-box green. A continuous run counts consecutive on-box guidance samples within one excerpt divided by Hz. A change from green to an arrow need not break a run, so score flicker separately. At 10 Hz close, runs lasting at least one second went from 1 to 3. Of 575 already-worn close-up samples, 4 → 49 received on-box guidance. This low coverage includes occlusions and unusable views.

## Cases to investigate in order

| ID and source | Time in seconds and view | Observation | Required follow-up |
|---|---|---|---|
| C0 · [Italian tutorial](https://archive.org/details/youtube-klvNb00pQxg) | 4.333, full, 12 Hz | V6 green on hair for one sample before placement. Silent at 10 Hz. | Trace the winning proposal and history. Require zero green here at both rates. |
| B1 · [TorahCafe](https://www.torahcafe.com/rabbi-lord-jonathan-sacks/how-to-put-on-tefillin-video_9fce3c71f.html) | 167.6–169.5, full, 10 Hz | Both versions give premature arrows. V6 repeats the error on hair. | Also check the close-up and the lower rate’s first erroneous sample. |
| E1 · [St. Charles](https://archive.org/details/cscmo-St._Charles_Jewish_Festival_Tefillin) | 62.2–64.4, close, 10 Hz | Green and right alternate with little visible movement. A hand covers an eye. | Measure transitions, width changes and displacement before stabilizing. |
| A1 · [Aish](https://aish.com/18-tefillin-2/) | 157.0, full, 10 Hz | V5 arrow on a strap detail near fingers. V6 suppresses it. | Preserve suppression. Check the cost of the turned-face guard. |
| F0–F2 · [ICCJ](https://archive.org/details/tefilin) | 487.4, 501.3 and 515.7–516.9, close, 10 Hz | V6 avoids an early arrow, acquires earlier during fitting and later holds green. | Guard against losing these gains. |
| B3 · TorahCafe | 194.9–196.2, close, 10 Hz | V6 holds green on the box for 1.3 seconds. | Preserve lock while testing a stricter acquisition rule. |
| C2 and D2 · [Hidabroot for D2](https://www.hidabroot.org/article/220622) | 108.4 and 159.4, close, 10 Hz | Neither version advises with a clipped lid or side view. | Separate justified abstention from preventable misses. |

## Reproduction levels

1. **Data only.** From the packet root, run `python3 tools/score.py`. Compare with [baseline.txt](evidence/baseline.txt). The [frame table](evidence/frames.csv) contains 21,604 rows. Each key is clip, source time, rate, view and version. Blank review means no arrow or green. Coordinates use units of eye separation. It contains no source pixels.
2. **Executable model.** Run the [QA commands](04-qa.md). Synthetic cases do not replace natural footage.
3. **Moving media.** Use [clips.csv](evidence/clips.csv) for source links, time ranges, crop pixels, reference file hashes and offset. The offset is zero except for `elka.mp4`, a 960-pixel-wide excerpt starting at source second 472. End times are exclusive. Use authorized local files matching the manifest. Record any hash mismatch as a different input. No automatic download is included.

```sh
python3 tools/replay.py /path/to/local/media runs/reference12 C0 --hz 12
python3 tools/replay.py /path/to/local/media runs/experiment10 B1 B3 E1 --hz 10 --candidate /path/to/candidate/detector.js
```

Requires FFmpeg on PATH and the QA browser dependencies. Omit clip IDs for all 21. Use a new output folder each run. The first command compares V5 with V6. The second compares the unchanged V6 with a trusted local replacement module that exports the same createDetector interface. It supports a self-contained detector change only. Check `run.json` for module order, hashes and browser version. Per-clip files contain an ordered array of frames with `full` and `crop` pairs. Each record has a state and optional geometry. Source time equals clip start plus zero-based sample index divided by rate. For C0 inspect index 40 at 12 Hz. The harness passes both versions the same landmarks but maintains independent histories.

The test temporarily exposes loadModel in a local browser route, samples decoded frames at the chosen cadence and uses a fresh model per view and excerpt. Full scenes are 640 pixels wide. Close-ups use one fixed 480-pixel square output per excerpt. Never sum views or cadences as independent subjects. The replay omits live camera scheduling, thermal behavior, permissions and UI rendering. A new model, browser, decoder, edit or crop can change results. Review new detections against the pixels. The historical review column cannot label a candidate automatically.
