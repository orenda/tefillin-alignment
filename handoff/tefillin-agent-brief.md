# Tefillin Alignment · Single-file agent brief

This text edition contains the product spec, engineering handoff, QA plan, recorded results, assignments and output templates. The separate tefillin-handoff-v6.zip contains executable code and machine-readable evidence. When only this document is available, identify any checks that need files or devices as unverified. Work on the specific role assigned by the owner.

---

# 0 · Tefillin Alignment · Start here

**Assignment for the next team**

Make the horizontal guide dependable enough that someone holding a phone can tell when to move the head box, when to leave it alone and when to ignore the app. First reproduce the failures. Preserve the local, offline experience. The current request covers handoff and planning. No V7 implementation or release has been approved in this packet.

[Open the app](https://orenda.github.io/tefillin-alignment/) · [Public source](https://github.com/orenda/tefillin-alignment) · [Frozen V6 commit](https://github.com/orenda/tefillin-alignment/tree/41dbbe10f1f07c66c24412cd4b91bb15365f11a5) · [V5 to V6 diff](https://github.com/orenda/tefillin-alignment/compare/74c481a...41dbbe1)

## Decision brief

V6 finds the box more often. In the 10 Hz close-up replay, guidance followed the box for 7.7 seconds across 245.5 seconds of mixed footage, up from 2.7 seconds in V5. The longest continuous stretch improved only from 1.2 to 1.3 seconds. In the 12 Hz full view V6 briefly turned green on hair before placement. Treat this as the first regression to investigate. The same source and a different sampling rate can change the result.

**Recommendation**

Keep V6 as the comparison baseline. First address false reassurance and feedback that changes while the wearer is still. Loosening the green threshold alone cannot distinguish hair from the box. Compare a stricter acquisition rule, time-based stabilization and the combination. Test the cost in missed boxes and slower response before choosing. Automated hairline checks remain deferred at the product owner's request.

## How to start

1. Read Product specification (section 1) for the wearer’s task and the boundary of the green result. Read Evidence (section 3) before citing performance.
2. Pick one brief in Agent assignments (section 5). Give each agent the unzipped packet and its own output directory. Start independent QA and product reviews first. Use Technical handoff (section 2) and QA plan (section 4) for execution.
3. Run the evidence check below. A code-capable QA agent can also run both app suites. Use the included snapshot for baseline tests. For implementation, work in a separate checkout at the pinned commit and return a focused diff.
4. Return findings using the result template (`templates/result.md` in the ZIP). Put failed cases in the issue template (`templates/issue.md` in the ZIP). The lead reconciles disagreements with the same clip, framing, cadence and commit. Track the next decision in the work queue (`queue.csv` in the ZIP).

```sh
python3 tools/score.py
```

The output should match the recorded counts (`evidence/baseline.txt` in the ZIP). This command uses only Python’s standard library. It checks saved evidence without rerunning computer vision.

## What travels with this handoff

| Path | Purpose |
|---|---|
| `app/` | Unmodified tracked application files at V6, including model, two WASM variants, third-party notices, synthetic tests and the original publisher. No Git history. |
| `evidence/` | Per-frame decisions, source links, time ranges, photo references, counts and both detector versions’ results. |
| `tools/` | Evidence scoring and an optional paired video replay for local media. Includes the V5 detector. |
| `templates/` | Agent output, defect report, device run, independent frame review and release decision. Copy into a separate work folder. |
| `handoff.html` | Searchable reading copy of the main documents with copyable assignment prompts. Markdown files are authoritative. |

No wearable-camera captures, test photos, video files, accounts, credentials or unrelated workspace documents are included. The recorded decisions can be reviewed anywhere. Pixel-level replays require corresponding authorized local footage. Keep extracted app copies, private media and new test outputs outside the public Pages directory. The original publisher can push changes to a public repository. Do not run it as a test.

## Owner decisions still open

- What delay before first green is acceptable if it prevents false greens? Compare measured alternatives with users before setting a permanent threshold.
- Is Android Chrome the first release gate with iOS exploratory, or must both pass before the next release? Android first is the planning assumption.
- Should the close-up framing hint appear before starting, only when the face is too small, or both? Test comprehension in Hebrew and English.
- Who will independently review field labels and the wording of placement guidance? General placement validity is outside the detector's scope.


---

# 1 · Product specification

**Status**

V6 is the public baseline. “Required” describes the product intent. “Observed” records known V6 behavior. “Proposed” marks decisions for review. A requirement can be unmet in the current release.

## User, job and limits

The primary user is a person putting on tefillin shel rosh who wants a quick mirror check with a free hand occupied by the straps. They may have no connection and may read Hebrew, English or both. A friend can receive the same link without receiving the wearer’s image. A learner can read the illustrated guide without granting camera access. These use cases guide design. Their frequency has not been measured.

The wearer wants the **whole box outlined**, an attainable green result and a stable indication while making small adjustments. The app estimates the horizontal center of the visible box against the midpoint between the eyes in a front-facing image. A highlighted rectangle over the wrong object is a failure even if the arrow happens to point the right way.

**Green means “Centered left to right only” · ממורכז לרוחב בלבד.** Height, original hairline, rear knot, strap placement, box validity and overall religious correctness remain outside automatic assessment. The two existing diagrams and their explanatory text stay available. Defer automated hairline work. Refer unresolved religious questions to a qualified reviewer.

## Primary journey

1. Open the canonical URL via link, QR or a WhatsApp invitation. See an idle camera and a separate offline setup status. The illustrated guide works without camera permission.
2. For later use offline, wait for “Ready to use offline” and use Install app when offered. Returning users can start directly after launch. Installation is optional.
3. Tap Start camera and grant video permission. Look straight ahead under even front lighting. Keep the entire box and both eyes visible with space above the lid.
4. Check that the outline surrounds the box. A tentative white outline means wait. Follow the yellow arrow in the mirror by moving the box. Green is the horizontal estimate. If tracking is lost, pause and reframe. Check height and knot separately.
5. Stop explicitly, leave the app or open Share on WhatsApp. All three end camera capture. Returning requires another tap. Sharing opens a draft for a recipient the user selects.

## Requirements and acceptance

| ID | Required behavior | Acceptance example | QA |
|---|---|---|---|
| P01 | Camera starts only after an explicit action. Cancellation remains effective through delayed permission and model startup. | Start, cancel, then grant permission. All obsolete tracks end and no guide reappears. | Q01–03 |
| P02 | A mirrored view, center reference and padded outline follow the wearer’s visible box without covering its front. | An isolated tilted rectangle and one touching a strap remain enclosed on all four sides. Clip the lid or hide the target and confirm guidance is withheld when ambiguous. | Q04–06 |
| P03 | Arrows describe movement of the box as seen on the mirrored screen. Text and symbols agree across languages. | A box on screen-left calls for rightward movement. A box on screen-right calls for leftward movement. Moving toward the midline reduces the measured error. | Q04 |
| P04 | Green requires current evidence of the actual box near the midpoint. Loss, competition and a stalled feed must clear advice. | Hair alone, a hand, a hat and the rear view never justify green. A fresh lock is required after loss. V6 has a known exception in C0. | Q05–08 |
| P05 | Clear recovery is possible without guessing. | Deny permission, lose camera frames or remove the face. The user sees the matching status, can stop, and can retry once the issue is resolved. | Q02–03, Q08 |
| P06 | After successful setup, core guidance and both diagrams work offline, including first camera start. | Load online without starting. Close all tabs, go offline, reopen and start. No runtime model download is required. | Q09–11 |
| P07 | Share only the canonical invitation. | Share from a URL with a private query and fragment. The draft contains only approved text and the public URL. Camera ends even if the user cancels sharing. | Q12 |
| P08 | No audio, recording, user identity, saved frames or remote inference. | Inspect permissions, storage and requests through start, stop, restart and offline use. Only static application resources belong in the app cache. | Q01, Q12–13 |
| P09 | Hebrew-first RTL interface with legible English status, actions and guide. Color has redundant text or symbols. | At narrow widths and larger text sizes, a user can identify state, stop the camera and understand the scope of green. | Q14–15 |
| P10 | Keep installation, updates and return visits predictable. | An active session stays on its release while an update waits. After closing all clients and reopening, assets and model belong to one release. | Q10–11 |
| P11 | The guide is readable before starting, explains the outline and manual checks, and clearly distinguishes diagrams from live feedback. | Open offline, verify both diagrams, correct/incorrect examples and the horizontal-only message. Online reference links are optional. | Q09, Q14 |

## State and copy contract

| V6 state | User meaning and action |
|---|---|
| `off` | Camera off. Start deliberately. |
| `permission`, `modelwait` | Permission pending or model loading. Stop remains available. |
| `face` | Look straight at the camera. Also covers missing, small, rolled or strongly turned faces. |
| `nobox`, `uncertain` | No usable box or evidence still inconclusive. Check both eyes, whole box and lighting. White outline is possible only with a candidate. |
| `left`, `right` | Yellow arrow and mirrored movement instruction. Act only when the outline is on the box. |
| `aligned` | Green outline, checkmark and horizontal-only message. |
| `stalled` | Waiting for frames. Previous advice clears. |
| `denied`, `host`, `error` | Check camera permission, secure top-level page or camera availability respectively. |
| `webgl`, `model` | Processing or model startup failed. Recover browser support or reconnect and retry. |
| Offline status | Independent of camera state. Pending, ready, update waiting, failed or unsupported. Ready indicates service-worker status. Test a cold offline launch to verify persistence. |

Current literal strings live in `app/app.js` and `app/index.html`. The header’s lighting tip is Hebrew only. The warning to verify the outline lives in a collapsible guide. Evaluate whether the user sees it at the point of action. A proposed short reminder is “Check that the outline surrounds the box” / “ודא שהמסגרת מקיפה את בית התפילין”. Test readability and avoid repeating it on every frame.

## V7 proposal for review

**Primary outcome**

More users can complete a front-facing check without contradictory feedback or false reassurance. Measure time to first correct indication, consecutive time on the actual box and the proportion of eligible time with usable guidance. Count wrong-target green independently. More green frames alone can conceal worse targeting.

**What to test first**

Use a stricter initial box check, then stabilize the box center and size over time while fresh evidence persists. Never keep green alive from memory after loss. Compare to V6 and to a copy-only change that helps users reframe. Keep the V6 green thresholds fixed in the first experiment. See proposed gates (section 4).

**What stays out**

No automated vertical placement, identity recognition, cloud analysis, persistent camera history, analytics, unsolicited messages or new model dependency in the first experiment. No claims of phone-wide accuracy. A proposed change to scope or a new model needs an explicit trade-off review of privacy, offline size, latency and measurable benefit.


---

# 2 · Engineering handoff

## Baseline and setup

The repository is [orenda/tefillin-alignment](https://github.com/orenda/tefillin-alignment), served as static files from the root of `main` under `/tefillin-alignment/`. The packaged app is a Git archive of `41dbbe10f1f07c66c24412cd4b91bb15365f11a5`. V5 is `74c481a`. V6 changed the detector, tests, README and cache version. Both versions use the same face model, camera loop and renderer. Version numbers here follow the service worker cache, not semantic release tags.

No build step, backend, login or runtime CDN. In an extracted packet, run these commands from the packet root. Stop the preview server with Ctrl+C.

```sh
cd app
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [local preview](http://127.0.0.1:8080/) on the same machine. A phone needs a secure top-level URL with camera permission. The public link exercises the deployed code. Use an approved HTTPS preview for a candidate. Keep app-relative paths intact.

## Data flow

1. `index.html` initializes a Hebrew RTL page, inline SVG guide, status areas, manifest, no-referrer policy and restrictive CSP. `style.css` mirrors video and canvas together using `scaleX(-1)` and contains them in the same stage. HTML status text stays readable.
2. `app.js` binds Start/Stop, installation and share events. It wires `createCamera(video, createDetector(), render)`. The status and the canvas are separate. Every render clears the canvas. Repeated text states avoid unnecessary status updates.
3. `camera.js` requests user-facing video with ideal 640 × 480 and audio disabled. Browser dimensions can differ. A session identity guards late permissions and model completions. Stop cancels the scheduled frame, releases tracks, detaches video and renders off or an error. Page hide, hidden visibility and sharing stop it. The model promise may persist across sessions. Decision history belongs to the session.
4. MediaPipe Tasks Vision 0.10.32 loads the local float16 Face Landmarker v1 with CPU delegate, VIDEO mode and one face. It supplies landmarks. Custom JavaScript locates the tefillin. A new video timestamp and at least 80 ms between samples are required. The practical ceiling is 12.5 Hz. After more than 500 ms without a fresh frame, the loop clears history and renders stalled when it can run.
5. `detector.js` obtains face geometry, samples above the eyes, proposes a box and updates the decision. `app.js` draws its result in source pixels. Camera data is transient. No network path accepts frames. Separate actions may request static assets or open an external link.

## Detector contracts

| Function | Input → output | Invariants to protect |
|---|---|---|
| `eyeFrame` | Normalized face landmarks and source dimensions → midpoint m, basis vectors u/v, eye separation d, guide top and search limit, or null | Average corners 33/133 and 362/263, iris fallbacks 468/473. Sort by x. Reject d below max(22 px, 5.5% of width) or horizontal separation under 70% of d. Nose index 1 projected along u more than 0.35d from midpoint suppresses advice if available. |
| `createDetector` | Returns a per-frame function accepting video, face, history, now in ms → state and optional tracking | Normalize rotation into a 192 × 144 RGBA crop. Eye midpoint maps to (96, 161.28) and d maps to 64 px. Convert the box back to source pixels for rendering. |
| `findBox` | RGBA crop and forehead-relative search limit → box or no-box/uncertain state | Box position and size are in fractions of eye separation, relative to the eye midpoint. Synchronous reusable scratch buffers. No output confidence probability. |
| `decision` | Mutable history, result and timestamp → state | At most three samples. A missing box empties history. A gap over 500 ms or center jump over 0.12d starts a new sequence. |
| `draw` | Tracking object and state → cleared, redrawn canvas | Source coordinates first. CSS mirrors once. Padding equals the larger of the marker radius and 17% of the shorter box side. Padding is display geometry, never a measurement of the base. |

**Proposal order**

Compute luminance and median over visible pixels. With median at least 32, try two dark masks with thresholds min(54, round(0.45 × median)) and min(76, round(0.53 × median)). Flood-fill connected components and check location, 10–64 px width, 10–72 px height, fill, shape and side contrast. Competing component centers over 0.08d apart yield uncertainty. A successful component wins immediately. A bad component can therefore bypass the rectangle checks.

If no component succeeds or median is below 32, build a summed-area table. Pair opposite peaks from four-pixel strips at six-pixel vertical steps. For widths 22–62 px, test top/bottom contrast, proportions and darkness. Score all four edges, extend through nearby dark lid/base areas, reject transparent borders, area below 1,024 normalized pixels, weak side contrast through the middle and competing high scores. Inspect the actual winning branch before attributing a failure to one algorithm.

**Thresholds and direction**

Acquire green only when all three samples have absolute horizontal offset strictly below 0.075d. Once green, stay green for a current absolute offset below 0.09d while history is intact. Otherwise require three consistent readings at or beyond the 0.075d boundary on one side for an arrow. Raw positive x maps to the text “Move right” because the preview is mirrored. The canvas arrow points toward raw x = 0 before mirroring. Do not add another sign flip.

## Offline and distribution

- `sw.js` version 6 stores 14 assets in a cache scoped by registration URL. A SIMD probe selects one JS/WASM pair. Both pairs ship on the server. The current precache sums to 15,631,289 bytes with SIMD or 14,825,478 without it, excluding transport compression and browser overhead. Measure the selected assets separately from repository size.
- Installation uses batch caching. A waiting worker does not force activation. Activation deletes older caches with the matching scoped prefix and claims clients. Home navigations normalize query and fragment. Known static assets use exact keys. A cache miss can refill online. Eviction remains possible.
- The camera loads the model on demand. The worker can cache its files before any camera tap. Preserve the local file names, MediaPipe notices and license. Tests and private evidence do not belong in the precache.
- Install visibility depends on the browser event. Sharing opens a WhatsApp draft with one encoded Hebrew invitation and the canonical URL. Stop capture before navigation. Preserve the absence of query parameters, fragments, referrer and user data.

## V7 engineering experiment, pending approval

1. First add test-only trace fields for proposal origin, competing candidate, center, width, height, edge evidence, yaw rejection, history reset reason and timestamp delta. Keep them in memory in the harness. Capture no image or identity in production.
2. Compare V6, acquisition checks alone, smoothing alone and both on identical inputs. Test side continuity, relative size and stability across proposals. A stable patch of hair can also survive smoothing. Never assume stability alone proves box identity.
3. Keep tracking per session. Estimate the center in eye-relative units using elapsed time. Do not bias measurements toward zero. Keep observed geometry separate from any smoothed drawing geometry. Suppress actionable guidance on a missing, competing, clipped or unreliable measurement. Reset on a face change, jump, stop or stall. Require fresh evidence on reacquisition.
4. Measure time to first guidance and response to deliberate movement as well as flicker. A solution that stays silent or preserves a stale green fails. Avoid changes to model, UI and thresholds in the same detector experiment.

## Integration and rollback

Use one integration owner. Inspect the candidate diff, dependencies, version, cached byte count and test evidence. The existing publisher validates owner, remote, branch, visibility, Pages source and a tracked-file allowlist. It can stage, commit and push. Keep reports, source footage, credentials and the handoff outside the repo. Never run the publisher from a packet copy.

For an authorized release only, update the cache version once for the integrated build. Keep the publisher’s file list and worker precache consistent with intentional asset changes. Run both test commands and the upgrade rehearsal in the QA plan, then follow the repository README in a verified checkout. Verify deployment status, served bytes, cache identity, a cold offline restart and camera shutdown. A rollback restores known-good code in a new commit with a fresh, higher cache version. Recheck both a clean install and an existing client. Avoid rewriting history.


---

# 3 · Evidence and reproducibility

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

Photo records (`evidence/photos.json` in the ZIP) contain 134 source links, crop center as fractions of image width and height, square side as a fraction of width, and reference rectangle or null. Clamp the square to the image. Reference and returned boxes use left, top, right, bottom in the normalized detector crop. The keys `before` and `after` identify V5 and V6. Recompute overlap from coordinates before applying the cutoff. Stored scores are rounded and a zero also represents an unscored case.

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

1. **Data only.** From the packet root, run `python3 tools/score.py`. Compare with baseline.txt (`evidence/baseline.txt` in the ZIP). The frame table (`evidence/frames.csv` in the ZIP) contains 21,604 rows. Each key is clip, source time, rate, view and version. Blank review means no arrow or green. Coordinates use units of eye separation. It contains no source pixels.
2. **Executable model.** Run the QA commands (section 4). Synthetic cases do not replace natural footage.
3. **Moving media.** Use clips.csv (`evidence/clips.csv` in the ZIP) for source links, time ranges, crop pixels, reference file hashes and offset. The offset is zero except for `elka.mp4`, a 960-pixel-wide excerpt starting at source second 472. End times are exclusive. Use authorized local files matching the manifest. Record any hash mismatch as a different input. No automatic download is included.

```sh
python3 tools/replay.py /path/to/local/media runs/reference12 C0 --hz 12
python3 tools/replay.py /path/to/local/media runs/experiment10 B1 B3 E1 --hz 10 --candidate /path/to/candidate/detector.js
```

Requires FFmpeg on PATH and the QA browser dependencies. Omit clip IDs for all 21. Use a new output folder each run. The first command compares V5 with V6. The second compares the unchanged V6 with a trusted local replacement module that exports the same createDetector interface. It supports a self-contained detector change only. Check `run.json` for module order, hashes and browser version. Per-clip files contain an ordered array of frames with `full` and `crop` pairs. Each record has a state and optional geometry. Source time equals clip start plus zero-based sample index divided by rate. For C0 inspect index 40 at 12 Hz. The harness passes both versions the same landmarks but maintains independent histories.

The test temporarily exposes loadModel in a local browser route, samples decoded frames at the chosen cadence and uses a fresh model per view and excerpt. Full scenes are 640 pixels wide. Close-ups use one fixed 480-pixel square output per excerpt. Never sum views or cadences as independent subjects. The replay omits live camera scheduling, thermal behavior, permissions and UI rendering. A new model, browser, decoder, edit or crop can change results. Review new detections against the pixels. The historical review column cannot label a candidate automatically.


---

# 4 · QA plan and proposed release criteria

## Baseline first

Test the packet snapshot unchanged. Save environment, command, output, failures and seed or sample rate. Use a clean browser profile for installation tests. Keep a separate profile with the previous release for upgrade testing. Do not clear a user's existing site data.

```sh
python3 tools/score.py
cd app
node --test tests/detector.test.mjs
python3 tests/browser.py
```

The repository recommends Node 22.18+ and Python with Playwright plus Google Chrome. If needed, install Playwright in an isolated Python environment. The browser suite specifically launches the Chrome channel. In the packaging run, Node 26.15.1 passed 9 tests. Python 3.13 with Playwright 1.48.0 passed the normal and forced fallback engine runs in desktop Chrome. These runs use synthetic frames and a simulated camera. The share test intercepts navigation and sends no message.

**Coverage still needed**

Actual rear/front camera selection, phone performance, installed-app behavior, standby/resume, iOS standalone operation, user comprehension and independent direction labels remain unverified by those desktop passes. Mark unavailable checks as blocked or untested.

## Test matrix

Run Q01–Q15 on a current Android Chrome phone in a tab and installed. Include a narrower or slower Android if available. Use iPhone Safari in browser and home-screen mode as an exploratory lane until support scope is agreed. Desktop Chrome covers deterministic regression. Record device, OS, browser, mode, permissions, actual video dimensions, connection, cache version and commit. Use device runs (`templates/device-runs.csv` in the ZIP).

| ID | Action | Expected result |
|---|---|---|
| Q01 | Fresh visit. Inspect media permissions, network and device indicator before and after Start. | No camera before an explicit tap. Front-facing video requested, no audio. Preview fits the stage. Record the actual camera selected. |
| Q02 | Decline, grant later, cancel while waiting, start again quickly, stop during model loading. | Correct status, recoverable retry, no obsolete stream or old result. A late permission grant releases its tracks. |
| Q03 | Stop, switch apps, hide the tab, lock the phone, restore it, use browser back. | Tracks end, indicator clears, overlay clears. Return requires a new tap. Check interruptions during pending requests too. |
| Q04 | Use known centered and displaced targets. Tilt both ways and change viewing distance. Physically follow each arrow. | Correct mirrored text, arrow and icon. Moving as directed reduces error. The full outline follows the visible box, including a wider base. |
| Q05 | Test hair without a box, patterned kippah, hat, shadow, glasses, hand, strap fragment, two dark rectangles and an empty room. | No green or arrows on non-targets. Report even a single flash. Log tentative outlines separately. |
| Q06 | Place and adjust the box. Cover and uncover the front, turn away, clip the lid, then reenter centered. | Withhold advice on ambiguity. Clear old history. Reacquire from fresh measurements. Distinguish partial outline from wrong object. |
| Q07 | Hold the box still for five seconds. Move deliberately across the midline, pause, reverse and remove it. | Count meaningful corrections, flicker, dropouts and stale guidance. No residual green after removal. |
| Q08 | Pause video frames for more than 500 ms with the page running. Simulate blocked context, busy camera, model load failure and unavailable graphics separately. | Stalled state clears advice. A fresh sequence is needed. Errors stop capture and show the matching recovery state. |
| Q09 | On a clean profile wait for offline readiness without starting. Close clients. In airplane mode reopen root and a query/fragment URL. Start, stop, restart and open both diagrams. | App, chosen engine and model work without network. Diagrams render. External links and WhatsApp require connectivity. |
| Q10 | Block a required asset on first install, reconnect, retry. Separately exercise installation when offered and browser-menu fallback. | No false successful first setup. Confirm recovery by cold launch. Installed icon opens the intended scope. |
| Q11 | In a local test origin install V6, leave two tabs open, then serve the candidate at the same scope. Request a worker update. Close clients and reopen. Repeat with a failed install. | Update waits, old sessions still work. New version activates only after old clients close. Offline launch works, old scoped caches disappear, unrelated caches survive. A failed candidate leaves the active version usable. |
| Q12 | Share from idle, during permission and from live preview with private query and hash. Intercept the destination or cancel before sending. | Tracks stop. Only the fixed Hebrew invitation and canonical link are passed as text. No referrer, frames, test URLs or private values. |
| Q13 | Enumerate network requests, cache entries, storage and console output through camera use, share and restart. Exercise normal and fallback WASM. | Only expected static requests during processing. No audio or recorded user data, image upload or unexpected third party. Exactly one matched engine pair cached. |
| Q14 | Check 320, 360, 390 and 430 px widths, large text, keyboard focus, TalkBack or VoiceOver, RTL, glare, guide and zoom. | Stop is reachable, both directions are unambiguous, no horizontal scroll or obscured instructions. Status is understandable without color. Record missing translations and repeated announcements. |
| Q15 | Ask an unfamiliar user what green guarantees and what to do when the outline lands on hair. Ask them to move the box and verify offline readiness. | They explain horizontal-only scope, disregard wrong-target advice, move correctly and distinguish camera permission from offline setup. Record exact confusion without collecting identifying details. |

## Field protocol

Use consenting adults for new sessions. Start with willing volunteers across varied lighting, contrast, hair, head coverings, glasses and box sizes. Get explicit permission for any recording and its intended retention. Prefer on-device timestamps and observations. Keep raw captures out of public artifacts. Do not combine multiple views of one wearer into independent validation subjects.

1. Pre-register which subjects and clips are for development and which are held back. Reserve unseen wearers for acceptance. Freeze the detector and label rubric before opening the held-back set.
2. For each scenario collect a no-box interval, lift, placement, hands clear, five-second hold, one controlled offset each way, recenter, brief cover, turn and removal. Change one condition at a time. Repeat after an offline cold start.
3. Mark visibility and actionability before seeing detector output. Two reviewers label a subset independently. Use known physical direction or a reviewed mirrored reference. Mark unclear side views unscorable for direction. Report disagreements and adjudication.
4. Replay baseline and candidate with identical preprocessing, model, device, crop and timestamps. Log all attempts including misses. Compare by wearer, device, lighting and phase. Show paired changes, denominators and exceptions. Never optimize on reserved evidence without declaring it development data.

## Scoring rules for new tests

- **Eligible time** covers independently marked forward-facing intervals with both eyes and the whole target visible. Report all-frame coverage separately. Do not discard a frame merely because the app failed to find a face.
- **First usable guidance** measures elapsed time from eligibility to the first on-box, correctly directed indication. Count sessions with no response as misses. Report median and slow cases with sample size.
- **Target and direction** are separate labels. Review wrong objects, partial front panels, raw rectangle overlap, visible padded outline, wrong arrows and green on a visibly displaced box separately. Mark uncertain labels unknown.
- **Continuity** counts consecutive eligible samples with on-target guidance. Report longest run per attempt, time in guidance, gaps and lock loss. For still holds count changes among left, right and green even across brief uncertainty, plus withdrawals. For deliberate movement measure how long old advice persists.
- **False reassurance** includes any green on a non-box, invalid view or independently confirmed misalignment. Count frames, episodes and affected attempts. A second consecutive bad frame extends the episode. A clean sample ends it. Track the worst duration, including overnight or foreground transitions where applicable.

## Candidate gates for discussion

These are proposed decision rules. The recorded V6 failures remain open. Meeting finite replay targets cannot establish general safety or accuracy.

| Gate | Proposed decision |
|---|---|
| G1 · Privacy and lifecycle | Block on any audio request, picture transmission, unexpected retention, capture after stop or stale guidance after confirmed loss. |
| G2 · Wrong target | Require zero off-box green frames on all fixed replays at both rates and framings, all 64 still controls and new negative trials. Require zero wrong arrows in controlled mirrored tests. Reduce B1 errors and preserve A1 and F0 suppression. Investigate any new wrong target. |
| G3 · Useful coverage | Keep at least 77 and 99 on-box close-up samples at 10 and 12 Hz respectively under the exact original replay. Keep at least 16 and 24 in full view. Re-review B3, F1 and F2. Report losses separately. A higher count cannot excuse G1 or G2. |
| G4 · Stability and delay | Seek a ≥2 second continuous correct hold in at least 8 of 10 predefined five-second still trials with eligible views. Seek first correct guidance within 1 second in at least 8 of 10 eligible starts. No wrong-direction flips during a stable hold. Pilot targets require owner review before adoption. |
| G5 · Regression | Pass both automated suites, forced fallback, clean offline start, upgrade and priority phone checks. Report cached bytes and any runtime or dependency growth. No unreviewed new model or third-party service. |

**Disposition**

Block for privacy, false green or inverted movement. Investigate coverage, readability, setup and performance failures before recommending shipment. A missing device pass remains unverified. The integration lead returns a release decision (`templates/release.md` in the ZIP), evidence and outstanding risks for owner review. This packet grants no deployment authority.


---

# 5 · Agent assignments

## Launch plan

Give each agent the extracted handoff or access to its directory. Each prompt below stands alone with the packet. If an agent only accepts text, send the relevant Markdown, the recorded baseline and the task. It can review evidence but must mark any execution it could not perform. Do not supply private workspace history.

**First wave**

Start QA and product independently. Vision, privacy/PWA, UX and field QA can review in parallel. Start with QA and product if only two agents are available. Give each a separate output directory. Preserve their original findings so independent disagreement stays visible.

**Second wave**

The lead joins reports by requirement ID, clip, time, framing, rate, environment and commit. Reproduce conflicts on the same input, identify missing evidence and request an owner decision on trade-offs. Only after an implementation assignment, use a separate branch per change. Keep detector, UI and model changes independently testable. One integrator owns the final cache version, deployment plan and regression run.

## Agent 1 · Independent QA

```text
You own T01. Read README.md, 03-evidence.md and 04-qa.md. Verify the V6 snapshot against 41dbbe1. Run the evidence scorer and both app suites. Independently recompute the 10 Hz and 12 Hz video results from frames.csv. Check the first false green at C0 full 4.333 s, B1 early arrows, E1 switching, F0 and control 407. If matching local footage exists, reproduce those events and inspect the visible target. Distinguish data verification, pixel review and hardware execution. Evaluate the risk of testing related samples as independent evidence. Return qa/result.md and qa/issues/ using the supplied templates, with exact commands, expected and actual outcomes, severity, missing coverage and one minimal regression test design per critical issue. Work locally. Do not modify the app, contact users or deploy.
```

## Agent 2 · Product lead

```text
You own T02. Read README.md, 01-product.md, 03-evidence.md and the candidate gates in 04-qa.md. A wearer found green too difficult to acquire and asked for an outline around the entire box. Green covers horizontal centering only. Decide what first-time and returning users need to understand, including when to ignore the guide. Compare a clearer framing and feedback flow with improving acquisition and temporal stability. Evaluate delay, false reassurance, missed checks, offline use and effort using the same criteria. Recommend a minimal next release, one measurable success criterion per change, explicit exclusions and the three decisions the owner must make. Challenge unsupported numerical gates. Return product/result.md with facts, hypotheses and decisions separated. No automated hairline work, code changes, messages or deployment.
```

## Agent 3 · Vision and tracking

```text
You own T03. Read 02-engineering.md and 03-evidence.md, inspect app/detector.js and tools/v5.js, then trace C0, B1, E1, A1, B3 and F1/F2. Determine whether each failure arises from landmarks, a connected component, an edge rectangle, history or display. The frame table alone cannot identify the winning branch. State unknowns. Use a private test harness for instrumentation if authorized local media is available. Propose the smallest experiment comparing V6, an acquisition guard, stabilization and both, with identical inputs. Explain center bias, loss handling and the cost in responsiveness. Return vision/result.md with interface changes, test fixtures, estimated complexity and a rollback path. Preserve both green thresholds, zero remote inference and existing model assets. Do not edit the baseline, implement V7 or deploy.
```

## Agent 4 · Privacy and offline behavior

```text
You own T04. Read 02-engineering.md and 04-qa.md. Inspect the camera lifecycle, local model startup, static cache allowlist, external links, WhatsApp draft and update flow. Run Q01–03 and Q08–13 in an isolated local test profile where feasible. Check late permission grants, two clients on an older worker, an interrupted installation, partial eviction, forced fallback, no camera while idle and no private URL content in sharing. Intercept all external navigation in tests and never send a message. Report exact browser and hardware limits. Return pwa/result.md with a data-flow inventory, reproducible defects, asset byte counts and proposed minimal repairs. No account, remote, deployment or production changes.
```

## Agent 5 · UX, accessibility and Hebrew

```text
You own T05. Read 01-product.md and inspect app/index.html, app/app.js and app/style.css. Use a local preview and synthetic preview frames. Walk through Q04, Q14 and Q15. Assess RTL/LTR mixing, mirrored direction, color-independent cues, reachability of Stop, large text and the risk that users read green as full placement approval. Draft concise Hebrew and English wording for first use, uncertain, lost, aligned and recovery states. Keep the existing educational scope. Flag any new religious claim for a qualified reviewer. Return ux/result.md with annotated observations, proposed copy, two highest-priority changes and a comprehension test. Do not contact participants, edit production or deploy.
```

## Agent 6 · Field validation

```text
You own T06. Read 03-evidence.md and 04-qa.md. Design a practical pilot for real phones with consenting adult wearers. Separate calibration and reserved wearers, include no-box and misleading-object intervals, define independent visibility and direction labels, and specify how to report disagreements. Plan for permission refusal, low light, hand cover, partial boxes, different phones and a deliberate small correction. Identify what can be learned without retaining video. Produce field/result.md, a blank run sheet and the minimum equipment and permissions needed. Do not recruit, record, transmit or contact anyone. Mark hardware results pending unless you actually have approved test access.
```

## Agent 7 · Integration and release review

```text
You own T07 and coordinate later review. Read all returned reports and queue.csv. Start from immutable V6. Resolve conflicting claims with matching commit, view, rate, timestamp and reproduction method. Keep known regressions visible. Rank fixes by user impact, evidence and cost. Produce lead/result.md, a proposed one-change implementation brief and a go/hold assessment using templates/release.md. List owner decisions, dependencies, pending real-device checks and rollback. Treat missing evidence as unknown. Never infer approval to merge or publish from a recommendation. No deployment, outreach or public upload.
```

## Return contract

Use requirement, QA and task IDs consistently. Every report must distinguish observed, reproduced, inferred and proposed items. Identify which evidence is missing. Submit a concise recommendation, a reproducible example and a counterexample. Keep output separate from the app and immutable baseline. Return anonymized counts and synthetic screenshots by default. No private footage, credentials or unrelated material in agent outputs.


---

# Work queue

~~~csv
id,priority,owner,status,depends_on,task,done_when
T01,P0,QA,ready,,Reproduce V6 and verify baseline counts,Report both engines plus C0 and B1 with evidence
T02,P0,Product,ready,,Define acceptable warning delay and green scope,Two alternatives and a measurable recommendation
T03,P0,Vision,ready,,Trace early false green and premature arrows,Identify winning branches and provide falsifiable repros
T04,P0,Privacy and PWA,ready,,Audit camera release and cold offline update,Attach Q01–03 and Q08–13 outcomes
T05,P1,UX and language,ready,,Evaluate mirrored instructions and confidence states,Provide Hebrew and English text plus usability protocol
T06,P1,Field QA,ready,,Design unseen device and wearer checks,Declare sample split and consent process before collection
T07,P1,Integration,waiting,T01 T02 T03 T04,Select one experiment and resolve open gates,Owner approves scope and trade-offs
T08,P1,Vision,proposed,T07,Compare acquisition and stabilization independently,Paired V6 evidence and focused diff
T09,P1,QA,proposed,T05 T06 T08,Review frozen candidate on reserved tests,Failure register and signed-off evidence gaps
T10,P1,Integration,proposed,T09,Summarize go or hold,Owner decision with rollback plan
T11,Deferred,Product,deferred,,Automatic hairline checking,Revisit only on explicit product request
~~~

---

# Baseline counts

~~~text
group version photos labeled close_guided full_guided matches guided_matches
development before 40 28 3 1 2 2
development after 40 28 15 9 14 13
additional before 30 18 1 1 0 0
additional after 30 18 6 2 2 2
controls before 44 0 0 0 0 0
controls after 44 0 0 0 0 0
reserved before 20 0 0 0 0 0
reserved after 20 0 0 0 0 0
hz view version samples on_box off_box false_green longest_s runs_ge_1s
10 crop 5 2455 27 15 0 1.2 1
10 crop 6 2455 77 8 0 1.3 3
10 full 5 2455 0 8 0 0.0 0
10 full 6 2455 16 10 0 0.7 0
12 crop 5 2946 38 20 0 1.25 1
12 crop 6 2946 99 13 0 2.0 2
12 full 5 2946 0 4 0 0.0 0
12 full 6 2946 24 11 1 0.75 0
~~~

---

## Template · device-runs.csv

~~~
run_id,anonymous_subject_code,split,commit,device,os,browser,mode,permission,video_dimensions,network,worker_version,lighting,scenario,test_id,eligible_seconds,first_correct_ms,longest_lock_ms,wrong_target_episodes,wrong_arrow_episodes,false_green_episodes,withdrawals,trial_result,evidence_ref,notes
~~~

---

## Template · frame-review.csv

~~~
clip,source_seconds,view,sample_hz,reviewer_code,phase,eligible,visibility,box_left_px,box_top_px,box_right_px,box_bottom_px,expected_mirrored_direction,uncertainty_reason,version,observed_state,observed_target,outline_quality,direction_correct,adjudication
~~~

---

## Template · issue.md

~~~
# Issue ID · Short observable symptom

- Priority and reason
- Requirement, test, task, version and regression status
- Device, OS, browser, installed or tab, permission, camera resolution, network and cache
- Source ID, view, rate, source timestamp, sample index and repeat count

## Steps

1. State the starting conditions.
2. List the smallest sequence that reproduces the symptom.
3. Record expected and actual state, outline target and direction separately.

## Evidence

Attach anonymized logs or approved media references. List frequency, duration, impact, counterexample and any uncertainty.

## Closure

Proposed test, pass condition, owner and verification on the fixed commit.
~~~

---

## Template · release.md

~~~
# Release decision · Candidate commit

**Decision** — Hold / ready for owner review / approved by owner. Record decision maker and date. A recommendation alone does not authorize publication.

| Gate | Pass / fail / unknown | Evidence and owner | Residual risk |
|---|---|---|---|
| G1 Privacy and lifecycle | | | |
| G2 Wrong target | | | |
| G3 Coverage | | | |
| G4 Stability and delay | | | |
| G5 Regression | | | |

## Before release

Record changed files, known regressions, reserved data policy, device coverage, support claims, cached byte delta, new cache version, upgrade test and owner sign-off.

## Deployment and recovery

Record target repository, branch, workflow, public URL, served source verification, offline cold-start result and prior known-good commit. Name the rollback owner, fresh cache version and trigger. List unresolved follow-up work.
~~~

---

## Template · result.md

~~~
# Agent result

- Role, task ID, date and version
- Commit or archive checksum, device, OS, browser, dependency versions
- Scope tested, exclusions and source permissions

## Recommendation

One decision, expected user benefit, strongest counterexample and remaining uncertainty.

## Findings

| ID | Requirement / QA ID | Observed, reproduced, inferred or proposed | Evidence and exact location | User impact | Next action and owner |
|---|---|---|---|---|---|
| | | | | | |

## Reproduction

Commands, input files, conditions, timestamps, rate, crop, version order, expected result, actual result and repeat count. Mark each unavailable test as blocked or untested.

## Comparison and risks

Report denominators and matched conditions, including losses, delays, wrong targets and costs. List unresolved decisions, affected files, data handling and rollback if relevant.
~~~
