#!/usr/bin/env bash
# Run from an extracted copy of the package. No remote changes without a
# visibility flag or an interactive confirmation for a new repository.
set -euo pipefail

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
usage() { printf '%s\n' 'Usage: bash ./publish.sh [--public | --private] [repo-name]'; }
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
root=$(pwd -P)
repo='tefillin-alignment'; named=0; visibility=''
while (( $# )); do
  case "$1" in
    --public|--private)
      [[ -z "$visibility" ]] || fail 'Choose one visibility flag.'
      visibility=${1#--} ;;
    -h|--help) usage; exit 0 ;;
    -*) usage >&2; fail "Unknown option: $1" ;;
    *) (( named == 0 )) || fail 'Give at most one repository name.'
       repo=$1; named=1 ;;
  esac
  shift
done
[[ "$repo" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$ ]] || fail 'Invalid repository name.'
for dep in gh git; do command -v "$dep" >/dev/null || fail "Install $dep first."; done
export GH_HOST=github.com GH_PROMPT_DISABLED=1
# Never use the sample GitHub handle when targeting a real account.
owner=$(gh api user --jq .login) || fail 'Sign in first with gh auth login --hostname github.com.'
[[ "$owner" =~ ^[A-Za-z0-9][A-Za-z0-9-]{0,38}$ ]] || fail 'Could not identify the signed-in GitHub account.'
[[ "$repo" != "$owner.github.io" ]] || fail 'Use a project repository name, not your account site name.'
target="$owner/$repo"
remote_url="https://github.com/$target.git"

files=(.nojekyll index.html app.js camera.js detector.js style.css tests/detector.test.mjs tests/browser.py manifest.webmanifest sw.js icons/icon-192.png icons/icon-512.png
  icons/icon-maskable-512.png icons/apple-touch-icon.png publish.sh README.md vendor/NOTICE.md
  vendor/LICENSE-MediaPipe.txt vendor/vision_bundle.mjs vendor/face_landmarker.task
  vendor/wasm/vision_wasm_internal.js vendor/wasm/vision_wasm_internal.wasm
  vendor/wasm/vision_wasm_nosimd_internal.js vendor/wasm/vision_wasm_nosimd_internal.wasm)
for file in "${files[@]}"; do [[ -f "$file" && ! -L "$file" ]] || fail "Missing file or unexpected symlink: $file"; done

if ! top=$(git rev-parse --show-toplevel 2>&1); then top=''; fi
if [[ -n "$top" ]]; then
  [[ "$(cd -- "$top" && pwd -P)" == "$root" ]] || fail 'Move this package out of the parent Git repository.'
fi
if ! origin=$(git config --local --get remote.origin.url 2>&1); then origin=''; fi
if [[ -n "$origin" ]]; then
  [[ "$origin" == "$remote_url" ]] || fail "Existing origin does not match the publishing target ($remote_url)."
  actual=$(gh repo view "$target" --json visibility --jq '.visibility | ascii_downcase')
  [[ -z "$visibility" || "$actual" == "$visibility" ]] || fail 'Requested visibility differs from the existing repo. This script never changes visibility.'
else
  if [[ -z "$visibility" ]]; then
    [[ -t 0 ]] || fail 'Use --public or --private to explicitly pick visibility when running noninteractively.'
    printf 'GitHub Pages on GitHub Free needs a public repository. Create %s publicly? [y/N] ' "$target" >&2
    read -r confirm
    [[ "$confirm" == y || "$confirm" == Y || "$confirm" == yes ]] || fail 'No repository created.'
    visibility=public
  fi
  if [[ "$visibility" == private ]]; then
    printf '%s\n' 'Private repositories need a Pages-eligible plan. A private repository does not necessarily make its Pages site private.' >&2
  fi
  if gh repo view "$target" --json name --jq .name; then
    fail "$target already exists. Use a new name, or rerun from the original publishing folder with its matching origin."
  fi
fi

if [[ -z "$top" ]]; then git init -b main; fi
[[ "$(git branch --show-current)" == main ]] || fail 'The package must be on local branch main.'
# Don't commit staged work from anything other than this package, or expose
# unrelated files from a preexisting history. New local untracked files aren't staged.
# These reviewed documentation paths may already exist in a checkout or its
# history. They are optional in an app-only package and never auto-staged.
handoff=(
  handoff/01-product.md
  handoff/02-engineering.md
  handoff/03-evidence.md
  handoff/04-qa.md
  handoff/05-agents.md
  handoff/README.md
  handoff/SHA256SUMS
  handoff/evidence/baseline.txt
  handoff/evidence/clips.csv
  handoff/evidence/frames.csv
  handoff/evidence/photos.json
  handoff/handoff.html
  handoff/queue.csv
  handoff/tefillin-agent-brief.md
  handoff/tefillin-handoff-v6.zip
  handoff/templates/device-runs.csv
  handoff/templates/frame-review.csv
  handoff/templates/issue.md
  handoff/templates/release.md
  handoff/templates/result.md
  handoff/tools/clips.py
  handoff/tools/replay.js
  handoff/tools/replay.py
  handoff/tools/score.py
  handoff/tools/v5.js
)
if ! git diff --cached --quiet -- handoff/; then
  fail "Commit or unstage handoff changes separately before publishing the app."
fi
known() { local f; for f in "${files[@]}" "${handoff[@]}"; do [[ "$f" != "$1" ]] || return 0; done; return 1; }
while IFS= read -r -d '' f; do known "$f" || fail "Unexpected tracked file: $f"; done < <(git ls-files --cached -z)
if git rev-parse --verify -q HEAD; then
  while IFS= read -r -d '' f; do known "$f" || fail "Unexpected file in Git history: $f"; done < <(git log --format= --name-only --no-renames -z HEAD --)
fi

git add -- "${files[@]}"
if ! git diff --cached --quiet; then git commit -m 'Publish Tefillin Alignment PWA'; fi
if [[ -z "$origin" ]]; then
  # Set the known HTTPS URL ourselves; pushes use the active gh identity, even
  # if the user's general gh configuration prefers SSH for other repositories.
  gh repo create "$target" "--$visibility" --description 'Offline PWA for centering head tefillin'
  git remote add origin "$remote_url"
fi
# Push the exact ref to the verified target. No force push. Check URL rewrites
# and pushurl so local Git config cannot silently change the destination.
[[ "$(git remote get-url --push --all origin)" == "$remote_url" ]] || fail 'Git configured a different push URL for origin.'
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' \
  push -u origin refs/heads/main:refs/heads/main

pages="repos/$target/pages"
config='{"build_type":"legacy","source":{"branch":"main","path":"/"}}'
api() { gh api -H 'Accept: application/vnd.github+json' "$@"; }
get_url() { api "$pages" --jq .html_url; }
settings=$(api "$pages" --jq '[.build_type,.source.branch,.source.path] | join("|")') || settings=''
if [[ -z "$settings" ]]; then
  if ! printf '%s' "$config" | api -X POST "$pages" --input - --jq .html_url; then
    printf '%s\n' "Files are on $remote_url, but Pages was not enabled. Check plan eligibility, repository rules and Pages permissions; then rerun this command." >&2
    exit 1
  fi
elif [[ "$settings" != 'legacy|main|/' ]]; then
  fail 'Pages is already configured differently. Review Settings > Pages before changing its source.'
fi
site=$(get_url)
[[ "$site" == https://* ]] || fail 'GitHub did not return an HTTPS Pages URL. Check Settings > Pages.'
printf '\nGitHub Pages URL: %s\n' "$site"
printf '%s\n' 'GitHub may still be deploying. Allow up to 10 minutes and check Settings > Pages if the URL does not open.'
