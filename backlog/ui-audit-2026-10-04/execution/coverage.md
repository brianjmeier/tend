# Coverage and deferred work — October 5, 2026

This is the completed **bounded quick-win pass**, not an exhaustive native or external-service release audit. The original [151-capture report](../report/index.html), [flow inventory](../report/flow-coverage.json), and [remaining-flow plan](../report/reviews/remaining-flow-plan.json) remain the broader coverage record. Historical alpha.67 evidence is preserved with its original provenance.

All 32 original findings have a disposition: 24 implemented with scoped source and visual verification, three existing capabilities verified, and five architecture findings deferred. A separately discovered owner bug, SSC-01, is documented without attributing it to the UI fixes. [Current visual decisions](index.html) pair applicable before/after states and link the independent review and durable outcomes.

| Surface | Current isolated proof | Limits retained |
| --- | --- | --- |
| Day | Explicit Goal Add/Save/Cancel; draft survives blur/fold; refusal stays at its row; General versus immediate-setting scope; settled shelf; Add/Edit phone typography | Nondefault General prefill/Save unproven after source replacement; calendar/meeting/provider services, native Goal submission/refusal/concurrency and canonical settings navigation remain separate |
| Backlog | Long request/reply wrapping; facet navigation/Back; automation excluded from filters; safe readable Markdown | Actual external tracker/PR submission and complete live populations are not exercised |
| Retrospective | Native keyboard row activation and semantic finding navigation | No external posting or production retrospective lifecycle claim |
| Tunnels | Port range/error association; input retention on refusal; phone reason alignment | No real SSH/network exposure, credentials or remote tunnel lifecycle |
| Worker list and conversation | Read question and More both remain reachable; full question opens exact session without answer/input revision mutation; existing transcript and fake peer proof | Fake stdio peer, not a provider account. Attachment upload and external/native provider lifecycle remain unverified |
| File desk/explorer | Supported resource menu; Close desk callback; Find from Prose opens Source; partial-index Browse recovery; stale branch suffix removed; failed identity/Retry/Browse; explicit pending target and settled state | Three owned files remain unchanged. Same-hook live polling timing is unit-only; previous-readable-buffer retention is deferred. Native edit/save not claimed |
| Board | Long-name caps/scroll; touch tabs below Zoom; visible New/More; exact keyboard selection/menu; phone canvas minimum and contained toolbar at375/390 | Four owned board records unchanged.268px proves tabs/Zoom/New/More only;374px toolbar clips below374px. Three-region narrow-desktop layout and editing gestures/lifecycle remain later work |
| Settings and chrome | Station ownership stays visible; unavailable launch preview is honest; local fallback versus live selection; account/secret/device scope; generic list population descriptions; request/recovery menu identity | No credentials, pairing, grants, provider changes, gateway listening or native sealed connection |
| Source recovery | Incomplete source disclosure opens and remains readable; machinery frame stays distinct | Fixture source failures and recovery only; no native sealed stylesheet isolation claim |

## Phone and simulator boundary

Responsive IAB captures at recorded dimensions prove renderer layout and actual CUA interactions. They do not prove a native shell, touch physics, physical device or software keyboard.

The task created one owned iPhone16e/iOS26.5 Simulator, using Safari/WebKit to load the isolated renderer. Actual observations include station navigation, Goal Add/Edit/draft/blur/fold/Cancel and software keyboard, Worker controls/menu, failed/pending/settled file display, initial Source editor focus/keyboard and Board menu. No packaged Tend mobile shell or enrollment was exercised.

Phone Goal inputs/select now compute16px with44px targets. The editor phone marker computes16px text/gutter while retaining its EditorView, document and selection;62 meaningful unit cases cover its lifecycle. First fresh-tab editor focus stayed at normal scale with the keyboard. A later repeat-focus/native-scroll sequence exposed CodeMirror removing manually added classes and reverting to12.5px. The corrected editorAttributes/Compartment mechanism retains the markers through focus and transactions.62 tests/611 assertions pass; actual IAB focus/search/refocus remains16px. Repeating the earlier native sequence now preserves horizontal scale and right controls; vertical scroll naturally moves the header above view. [Before regression](evidence/ios-simulator-editor-repeat-focus-caveat.jpg), [final repeat proof](evidence/ios-simulator-editor-attributes-repeat-keyboard.jpg). No universal browser, packaged-shell or native edit/save claim.

## Deliberately deferred decisions

| Finding | Owner and reason | Reversible current choice |
| --- | --- | --- |
| IA-01, IA-03 | Authored Day navigation plus generic destination/history recovery: preserving return scroll/selection and fallback settings requires an explicit contract | Keep existing entry points with truthful persistence copy; retain the original settings destination proposal |
| IA-06 | Authored Worker desk and generic file controller: resource/draft conflict policy requires ownership and data-loss semantics | Keep existing draft/refusal handling; do not silently substitute roots or introduce speculative confirmation flows |
| VIA-01 | Authored Day scheduling: proposed time can change during acceptance | Retain existing scheduling semantics until a deterministic authored emphasis prototype exists |
| VIA-22 | Authored PR station: renewed review on changing live facts needs posting-time policy | Keep existing head validation; no prose parsing or blanket verdict prohibition |
| SSC-01 | Daemon settings owner: source replacement exposes empty public values despite stored settings | Separate needs-triage ticket. Normal owner restart restores values; that is recovery evidence, not a product fix |

Open questions are recorded in each finding's design advocate/adversarial discussion. Tendy is a separate reversible frontend IA/presence experiment; no production rename, permissions or execution semantics are adopted by this pass.

## Fixture and verification provenance

The branch was rebased onto `836612c88dd7561db03823601bfe87d507d0b60a` before implementation. The harness uses an explicitly owned `/private/tmp/tend-acceptance-VVqEbR` daemon/state/station root, never the daily driver. Business fixtures and before-source replays are disclosed; they are not relabelled as live account data.

The stylesheet port is a strict six-ID Tailwind fixture double. It removes only the exact generated framework prefix, preserves authored JavaScript bytes, and compiles all six source directories plus motion into the host. This corrects duplicate partial-style contamination in the QA surface; it does not prove native sealed style isolation. Earlier invalid after captures were retaken or removed; original audit provenance stays intact.

Use [final scoped gates](finalgates.json), [independent durable proof](final-durable-proof.json), [Astra review](remaining-visual-review.json), and the cleanup receipt for exact coverage. Broad plain-Bun/core/native/Cargo release gates, provider accounts, pairing and external service workflows are not implied.
