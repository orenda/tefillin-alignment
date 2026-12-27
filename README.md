# Tefillin Alignment · מרכוז תפילין של ראש

A mirrored front-camera tool for left/right alignment. It uses the midpoint between the eyes and looks for the dark box high on the forehead. It does not check height or religious placement. Keep your face straight, keep the box and eyes in frame, and use even front lighting. Dark hair, shadows, or other dark objects can confuse it. Video stays on the device.

## Product and engineering handoff

[Start here](handoff/README.md) · [Product specification](handoff/01-product.md) · [QA plan](handoff/04-qa.md) · [Agent assignments](handoff/05-agents.md) · [Interactive handoff](https://orenda.github.io/tefillin-alignment/handoff/handoff.html)

For a new agent, use the [single Markdown brief](handoff/tefillin-agent-brief.md) or [download the complete V6 handoff](https://orenda.github.io/tefillin-alignment/handoff/tefillin-handoff-v6.zip) with frozen source, model, test tools and results. The [evidence](handoff/03-evidence.md) documents known tracking failures. Run `python3 handoff/tools/score.py` from a clone to recalculate the recorded counts. The handoff is public and excluded from the offline app cache.

## Placement guide

Open **איך מניחים תפילין של ראש? / Head tefillin placement guide**. The original inline diagrams and Hebrew and English instructions work offline. Only the reference links require a connection. Green is a horizontal estimate. Check that the outline follows the actual box, and verify the height and rear knot separately.

The illustrations summarize [Peninei Halakha, 3:9](https://ph.yhb.org.il/21-03-09/), [Chabad’s placement instructions](https://www.chabad.org/library/article_cdo/aid/102426/jewish/Laws-for-Donning-Tefillin.htm) and [guidance on the original hairline and base](https://anash.org/is-it-straight-tefillin-on-the-head/). They are schematic and do not establish personal measurements.

## Share the app

Tap **שיתוף בוואטסאפ / Share on WhatsApp** to open a Hebrew invitation in WhatsApp. Choose a chat, review the draft and tap Send. The app stops the camera before opening WhatsApp. The draft contains only the invitation and the public app link. Opening the WhatsApp link requires a connection.

The `invitation` constant in `app.js` points to https://orenda.github.io/tefillin-alignment/ even when testing locally. Change it if you move the site.

## How it works

- `index.html` and `style.css` define the bilingual screen. `app.js` draws the mirrored guide and handles installation, sharing and offline status. The content policy allows local scripts and WebAssembly without inline scripts or styles.
- `camera.js` requests video only and loads the bundled MediaPipe face model on demand. Hiding the page, stopping or sharing releases the stream. If permission arrives after cancellation, the obsolete session releases that stream immediately. Returning to the app requires a fresh tap.
- `detector.js` uses the eye corners, with iris centers as a fallback, to rotate and scale a 192 × 144 crop above the eyes. The distance between the eyes spans 64 crop pixels. Two brightness thresholds find dark patches. Geometry, density, fill, oval-vs-box silhouette and side contrast help reject shadows, round patches and clipped boxes. A V6-valid patch that fails the shape check withholds guidance instead of promoting a second object. A strong sideways turn, estimated from the nose relative to the eye midpoint, pauses guidance.
- When a strap or dark hair merges with the box, a second pass searches for opposing vertical edges. A summed-area table makes the strip brightness tests inexpensive. The detector checks the top and bottom, proportions and size, then checks contrast across both sides and through their middle. Competing rectangles with similar scores suppress guidance. The second pass runs locally and adds no model or runtime dependency.
- After the face is found, the wearer taps the visible tefillin box once. Until that tap is confirmed by fresh local evidence, the app stays silent: no arrow and no green. A tap on empty forehead, hair, or another non-box stays silent. After confirmation, tracking stays on that box. Loss, a jump, stop, or background clears the color and asks for a new tap.
- The outline follows the detected edges and head tilt. White means the app is still checking. Yellow shows which way to move with an arrow beside the box. Green means the box is approximately centered.
- Three consecutive samples within 7.5% of the eye separation turn the outline green. Once green, the outline stays green until the offset reaches 9% or tracking is lost. This small margin reduces flicker. These thresholds are visual aids. Losing the face or box clears the history. A half-second gap in camera frames, a center jump or a large size change starts a fresh sequence. Competing candidates or unstable positions withhold guidance. This may miss a real box in very dim light or against dark hair.
- `sw.js` caches static files, the face model and one engine pair. The SIMD feature probe matches the pinned MediaPipe resolver. Keep both variants on the server. Test both paths whenever updating MediaPipe. Camera frames never enter the offline cache.

## Tests

Run from this directory. Tests are development tools and are excluded from the offline download.

- `node --test tests/detector.test.mjs` with Node 22.18+ checks synthetic crops, competing objects, motion, eye geometry, missing observations, tap confirmation and assisted-lock loss.
- `python3 tests/browser.py` with Python Playwright and Google Chrome checks offline model startup, rotated synthetic frames, camera denial and cancellation, background shutdown and sharing. It runs a local server in a temporary directory, uses a simulated camera, intercepts WhatsApp navigation and forces the fallback engine in the second run.
- For a field check, try centered and offset boxes in even light, then check ambiguous cases with hair and shadows. Synthetic cases do not measure real-world accuracy.

## Real photo comparison

Compared with version 5 (`74c481a`), using the same 40 [Wikimedia Commons photos](https://commons.wikimedia.org/wiki/Category:People_wearing_Tefillin) and identical crops, 30 additional photographs with tefillin, and 64 controls without a visible head box. Each photo ran as a full scene (640 px longest side) and a manually framed close-up (480 px square). Each view started with a fresh MediaPipe model in VIDEO mode and five repeats 100 ms apart. Guidance means a green result or an arrow on frame five. Counts below run from version 5 to version 6.

| Photo set | Close-up guidance | Full scene guidance | Close-up box match |
| --- | --- | --- | --- |
| Original 40 | 3 → 15 | 1 → 9 | 2 → 14 of 28 |
| Additional 30 | 1 → 6 | 1 → 2 | 0 → 2 of 18 |
| Controls 64 | 0 → 0 | 0 → 0 | No box expected |

A box match requires at least 50% intersection over union between the raw rectangle and an approximate hand-marked box in the normalized crop. This includes tentative white rectangles and excludes display padding. Only 46 close-ups had usable geometry and enough visible box to mark. Of 21 close-ups with guidance, 15 cleared this overlap threshold. Some outlines cover only the dark front panel, especially with glare on the lid. Direction and religious placement have no independent ground truth.

The 40 originals were development cases. Earlier prototypes gave false arrows on patterned head coverings, hair and a helmet, and false green on hair. Those failures informed the size and edge checks. On the final replay, one control showed a brief arrow before returning to uncertain. No control showed green. The last 20 controls were reserved for a separate check after tuning and had no guidance on any frame. These selected stills include related scenes and cannot establish accuracy on new users or stability during phone movement. Photos and local diagnostics are excluded from the release.

### Optional hairline aid — design only

1. Start with the manual check in the illustrated guide. Ask users whether a second camera step would help before building it. Keep it optional and outside the normal centering flow.
2. Prototype a local still view with a user-placed reference line for the original hairline. Ask the wearer to identify the front edge of the base separately. Never infer a receded hairline from skin color or the model’s upper forehead landmark. Never use the padded green outline as the base. The projected box can hide the contact edge.
3. If either boundary is hidden, the original line is unknown, or pitch and perspective make comparison ambiguous, show manual instructions. An oblique view may help a person see the contact edge. Do not project a line between different camera angles without validating that geometry. Discard stills and marks when leaving the screen.
4. Before automated feedback, compare with independent in-person checks by a knowledgeable reviewer. Use consenting participants with varied hairlines, lighting, head angles and box sizes. Split by person, measure missed low placements and false reassurance separately, and keep automatic height approval disabled until independently validated. The rear knot remains a manual check.

## Local coding agent: publish to GitHub Pages

1. Unzip into a fresh directory outside any existing Git repository. Enter `tefillin-pwa/`. Keep the invisible `.nojekyll` file.
2. Have Git (2.28+) and GitHub CLI (`gh`) installed. On a Mac with Homebrew: `brew install git gh`. Sign in with `gh auth login --hostname github.com`. Git needs an author name and email configured for the commit.
3. Check `gh api --hostname github.com user --jq .login` and confirm this is the account David wants. Do not hard-code a handle. Confirm the repository can be public before using `--public`.
4. Run:

   ```sh
   bash ./publish.sh --public tefillin-alignment
   ```

   The script creates a GitHub repository in the signed-in account, commits the package, pushes `main`, enables Pages using `main` at `/`, and prints the HTTPS URL returned by GitHub. GitHub Free requires a public repository for Pages. Omitting the visibility flag prompts before creating a public repository. `--private` creates a private repository and needs a Pages-eligible plan. A private repository does not necessarily make the Pages site private. Only choose a private plan if the owner has already arranged it. The script never buys a plan, flips visibility, overwrites a repo of the same name, or changes an existing Pages site's source.
5. Allow up to 10 minutes for deployment. Open the printed URL in Chrome outside any in-app preview. From Settings > Pages you can check deployment and enforce HTTPS. Before sharing, test the exact link on the phone, install it, and test offline as below. If Pages is blocked by the plan or repository settings, the script reports the error; if files were already pushed, fix Pages access and rerun from the same folder. Do not point it at an unrelated repository.

## Install and use offline

- On the phone, open the HTTPS link once while online. Wait until the app says **Ready to use offline**. First setup saves roughly 15–16 MB before transport compression. No first tap on Start camera is required for offline setup.
- In Android Chrome, tap **Install app** if shown, or open Chrome's menu and use **Add to Home screen** / **Install app**. Open the installed app, tap **Start camera**, and allow camera access. On iPhone, Safari's **Share > Add to Home Screen** is the usual install route; camera operation in that mode was not tested for this package.
- To verify, turn on airplane mode, reopen the app, and tap **Start camera**. Offline files are saved per browser/profile. After clearing site data or if the browser removes stored files, open the link online again.
- If the camera is blocked, use the top-level HTTPS URL rather than an embedded preview. Check the browser's camera permission. Offline processing still needs the device's camera and WebGL support.

## Local preview and updates

- Preview on the Mac with `python3 -m http.server 8080 --bind 127.0.0.1` from the package and open `http://127.0.0.1:8080/`. Do not open `index.html` as a `file://` URL. A regular HTTP LAN IP is not an equivalent phone camera test.
- Commit reviewed changes to `handoff/` separately. The publisher accepts only listed handoff paths and never stages them. Keep test media and new run outputs outside the repository.
- For updates, edit the files in the same publishing folder. Bump `VERSION` in `sw.js` whenever a precached file changes. Use a unique new version, including for rollbacks. Keep the shipped filenames in the precache list, and update the list and the script's `files` array if adding or renaming files. Rerun the same publish command. Existing users complete the update when they close all app tabs/windows and reopen after the new release has been cached.
- `vendor/` contains pinned runtime files, including the model. No CDN, build step, npm install, account login in the app, or remote inference is needed. See `vendor/NOTICE.md` for licenses and sources. `icons/` contains the manifest and Apple touch icons.

References: [Pages plans and behavior](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) · [Pages HTTP API](https://docs.github.com/en/rest/pages/pages)
