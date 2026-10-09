# PR source pagination and held-continuation follow-ups

## Microplan

1. Reproduce both P1s through the PR station's report admission and real source reader: a >100-item nested GitHub window must not prevent a second PR's CI assignment, and held A cannot publish by filing a moved-head continuation while fresh B can.
2. Page every nested GitHub connection whose completeness `factsOf` requires, retaining native IDs and existing relevance filters. Stitch pages at `readAllPages` before `factsOf`; refuse missing or stagnant cursors, changed PR heads, or incomplete results. Make the injected GitHub fake serve real cursor windows and exercise the lab provider through its existing interface.
3. Check the held assignment identity when deciding whether `reviewed` may land; a new initial assignment at a moved head remains independent of A. Keep the person's Post path unchanged.
4. Run the focused red/green regressions, PR suite, examples tests/types, dependency/runtime gates, source transfer and view build. Request fresh isolated lab proof from its owner; do not use an old screenshot or mutate the installed app.

## Decisions

- Source completeness remains fail-closed in `factsOf`; the station source reader, not the evaluator or UI, resolves cursor pages.
- A held review's publication permission belongs to its assignment, not the current GitHub head. Initial work from a distinct new assignment can still make its own landing decision.
- Fake pages retain native event/comment/review/thread IDs and use cursor/operation inputs; query-text branching or dropping old nodes would conceal the regression.

## Recovery control decision

- Resolve whether a PR has exactly one verifiable public-review claim at the PR view-model boundary. A report claim still processing after an interrupted effect, or an uncertain manual Post, supplies a plain desk notice and an icon-bearing **Verify outcome** control beside it; unrelated errors and healthy PRs do not. Both ordinary and held desk layouts use the same notice. The control invokes only the existing user/delegable `reconcile` action, retaining Post as the only publication route.
- Red: the interrupted public review had no Verify control on the rendered desk. Green: a controlled real station draw shows refusal, busy and successful recovery; a held uncertain Post shows Verify beside its alert on a phone without a second Post; a healthy phone PR has no button. UI-callability confirms the same named action remains grant-delegable.
- Fresh source-matched browser proof used the isolated visual fixture `prs-verify` at `http://127.0.0.1:5209/visual.html?state=prs-verify&layout=g4desk5188` (server stopped afterward). Desktop 1440×900: `.cache/evidence/pr-verify/desktop-1440.png`; phone 390×844: `.cache/evidence/pr-verify/phone-pristine-390.png`. The phone desk measured `clientWidth=390`, `scrollWidth=390`, `scrollLeft=0` after scrolling Verify into view. The separate Post choice stayed present. Browser-clicked refusal remained visible without a Post: `desktop-refusal-1440.png` and `phone-refusal-390.png` in the same directory. The browser reported no page errors. This fixture proves the rendered control and refusal; controlled station/UI tests prove verified success and no duplicate GitHub post.

## Red/green evidence

- Red: PR 40's >100 comments made `factsOf` refuse its incomplete identity window before PR 41's newly failing CI could start. Green: all 280 native ask IDs, 125 review IDs, 121 thread IDs and 25 requested reviewers survive stitching; PR 41 starts on the next read, including when both PRs lie after the first open-PR page. Missing, stagnant or cyclic cursors and a changed head still fail closed. All 27 labels are read before deciding whether the PR is an ADR.
- Red: held assignment A's `reviewed` continuation at new head B was admitted and could post without the person's Post. Green: A is refused before the effect; Post captures fresh B, whose initial report may land.
- Red: the fake's posted review body omitted findings, so recovery could not prove a real GitHub review with findings. Green: the PR-owned body builder submits the same full bytes the real adapter sends and recovery compares; effect identity still distinguishes older identical reviews.
- The lab provider now serves native nested cursor windows and retains the full posted review body. Actual source-matched run `large-source-green-20` fetched oversized identity windows across two open-PR pages and posted the real assigned review with its summary and both findings; both its red and green roots stopped cleanly. Final recovery UI proof is recorded separately in the current lab notes, not inferred from the visual fixture above.
