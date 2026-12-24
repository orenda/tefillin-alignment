# Tefillin Alignment · מרכוז תפילין של ראש

A mirrored front-camera tool for left/right alignment. It uses the midpoint between the eyes and looks for the dark box high on the forehead. It does not check height or religious placement. Keep your face straight, keep the box and eyes in frame, and use even front lighting. Dark hair, shadows, or other dark objects can confuse it. Video stays on the device.

## Share the app

Tap **שיתוף בוואטסאפ / Share on WhatsApp** to open a Hebrew invitation in WhatsApp. Choose a chat, review the draft and tap Send. The app stops the camera before opening WhatsApp. The draft contains only the invitation and the public app link. Opening the WhatsApp link requires a connection.

The `invitation` constant in `index.html` points to https://orenda.github.io/tefillin-alignment/ even when testing locally. Change it if you move the site.

## How the detector works

1. `start()` requests video only. `getModel()` loads the bundled MediaPipe face model on demand. `finish()` stops camera tracks and invalidates any pending start.
2. `run()` processes at most one frame every 80 ms. `track()` uses the eyes to define the center, scale and angle of the search area.
3. `boxRegion()` samples a 192 × 144 crop above the eyes. It groups neighboring dark pixels and checks size, shape, position and density. This is why dark hair or shadows can fool it.
4. `run()` smooths the horizontal offset and reports alignment when the offset is less than 5% of the eye separation. `draw()` overlays the guide on the mirrored preview. This threshold is a visual aid.
5. `sw.js` caches the app files and the model for offline use. Camera frames stay in memory and are never added to this cache.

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

- On the phone, open the HTTPS link once while online. Wait until the app says **Ready to use offline**. First setup saves roughly 25 MB (before transport compression). No first tap on Start camera is required for offline setup.
- In Android Chrome, tap **Install app** if shown, or open Chrome's menu and use **Add to Home screen** / **Install app**. Open the installed app, tap **Start camera**, and allow camera access. On iPhone, Safari's **Share > Add to Home Screen** is the usual install route; camera operation in that mode was not tested for this package.
- To verify, turn on airplane mode, reopen the app, and tap **Start camera**. Offline files are saved per browser/profile. After clearing site data or if the browser removes stored files, open the link online again.
- If the camera is blocked, use the top-level HTTPS URL rather than an embedded preview. Check the browser's camera permission. Offline processing still needs the device's camera and WebGL support.

## Local preview and updates

- Preview on the Mac with `python3 -m http.server 8080 --bind 127.0.0.1` from the package and open `http://127.0.0.1:8080/`. Do not open `index.html` as a `file://` URL. A regular HTTP LAN IP is not an equivalent phone camera test.
- For updates, edit the files in the same publishing folder. Bump `VERSION` in `sw.js` whenever a precached file changes. Use a unique new version, including for rollbacks. Keep the shipped filenames in the precache list, and update the list and the script's `files` array if adding or renaming files. Rerun the same publish command. Existing users complete the update when they close all app tabs/windows and reopen after the new release has been cached.
- `vendor/` contains pinned runtime files, including the model. No CDN, build step, npm install, account login in the app, or remote inference is needed. See `vendor/NOTICE.md` for licenses and sources. `icons/` contains the manifest and Apple touch icons.

References: [Pages plans and behavior](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) · [Pages HTTP API](https://docs.github.com/en/rest/pages/pages)
