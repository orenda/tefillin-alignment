# Engineering handoff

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
