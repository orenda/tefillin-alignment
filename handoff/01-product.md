# Product specification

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

Use a stricter initial box check, then stabilize the box center and size over time while fresh evidence persists. Never keep green alive from memory after loss. Compare to V6 and to a copy-only change that helps users reframe. Keep the V6 green thresholds fixed in the first experiment. See [proposed gates](04-qa.md).

**What stays out**

No automated vertical placement, identity recognition, cloud analysis, persistent camera history, analytics, unsolicited messages or new model dependency in the first experiment. No claims of phone-wide accuracy. A proposed change to scope or a new model needs an explicit trade-off review of privacy, offline size, latency and measurable benefit.
