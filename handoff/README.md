# Tefillin Alignment · Start here

**Assignment for the next team**

Make the horizontal guide dependable enough that someone holding a phone can tell when to move the head box, when to leave it alone and when to ignore the app. First reproduce the failures. Preserve the local, offline experience. The current request covers handoff and planning. No V7 implementation or release has been approved in this packet.

[Open the app](https://orenda.github.io/tefillin-alignment/) · [Public source](https://github.com/orenda/tefillin-alignment) · [Frozen V6 commit](https://github.com/orenda/tefillin-alignment/tree/41dbbe10f1f07c66c24412cd4b91bb15365f11a5) · [V5 to V6 diff](https://github.com/orenda/tefillin-alignment/compare/74c481a...41dbbe1)

## Get the handoff

[Read the HTML edition](https://orenda.github.io/tefillin-alignment/handoff/handoff.html) · [Single Markdown brief](tefillin-agent-brief.md) · [Download the complete V6 ZIP](https://orenda.github.io/tefillin-alignment/handoff/tefillin-handoff-v6.zip) · [Checksums](SHA256SUMS)

In this repository, the live application source is [one directory up](../). The ZIP contains the frozen V6 `app/` directory, original checksums and a copy of these materials. Extract the ZIP outside your checkout for the exact baseline and the video replay commands. In a clone, run `python3 handoff/tools/score.py` from the repository root to verify the saved results without extracting anything.

## Decision brief

V6 finds the box more often. In the 10 Hz close-up replay, guidance followed the box for 7.7 seconds across 245.5 seconds of mixed footage, up from 2.7 seconds in V5. The longest continuous stretch improved only from 1.2 to 1.3 seconds. In the 12 Hz full view V6 briefly turned green on hair before placement. Treat this as the first regression to investigate. The same source and a different sampling rate can change the result.

**Recommendation**

Keep V6 as the comparison baseline. First address false reassurance and feedback that changes while the wearer is still. Loosening the green threshold alone cannot distinguish hair from the box. Compare a stricter acquisition rule, time-based stabilization and the combination. Test the cost in missed boxes and slower response before choosing. Automated hairline checks remain deferred at the product owner's request.

## How to start

1. Read [Product specification](01-product.md) for the wearer’s task and the boundary of the green result. Read [Evidence](03-evidence.md) before citing performance.
2. Pick one brief in [Agent assignments](05-agents.md). Give each agent the unzipped packet and its own output directory. Start independent QA and product reviews first. Use [Technical handoff](02-engineering.md) and [QA plan](04-qa.md) for execution.
3. Run the evidence check below from the extracted packet or this handoff directory. A code-capable QA agent can also run both app suites. Use the included snapshot for baseline tests. For implementation, work in a separate checkout at the pinned commit and return a focused diff.
4. Return findings using [the result template](templates/result.md). Put failed cases in [the issue template](templates/issue.md). The lead reconciles disagreements with the same clip, framing, cadence and commit. Track the next decision in [the work queue](queue.csv).

```sh
python3 tools/score.py
```

The output should match [the recorded counts](evidence/baseline.txt). This command uses only Python’s standard library. It checks saved evidence without rerunning computer vision.

## What travels with this handoff

| Path | Purpose |
|---|---|
| `app/` inside the ZIP | Unmodified tracked application files at V6, including model, two WASM variants, third-party notices, synthetic tests and the original publisher. No Git history. |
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
