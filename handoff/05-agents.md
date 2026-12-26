# Agent assignments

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
