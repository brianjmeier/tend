# Inherited Tendy continuity proof

The driver uses the actual Day station and its compiled authored view inside a
`verify-tend` world. Run the maintained wrapper first, then the shared Day proof
bootstrap, then pass the wrapper's `launch.json` and bootstrap's fixture receipt
to `verify-continuity.ts`. The bootstrap supplies the desktop browser URL and
private Day memory path. Existing dependencies and Chrome are required; this
proof installs nothing and never uses the installed app or its socket.

The deterministic `fakeAgent` doubles only the agent program/transport boundary.
The daemon owners, action dispatch, durable draft, boards, scoped grants, history
reads, authored Day memory and production desktop renderer remain real. The
proof seeds one actual standing assistant with a model choice, history, draft,
and conversation board, then opens that exact session through the station menu
and Today command search. Navigation must send no prompt or mail, supply no
compose text, and retain the same role refs, model, launch, memory, grants,
history, board and unsent draft. Captured daemon credentials are omitted from
evidence.

Authored tests additionally cover alive-first role identity, failed/resting
sessions, removal of the role, absent-session coalescing, delayed publication,
hidden views, newer navigation, refusal and the fixed ten-second publication
bound. Unrelated snapshots and duplicate intent cannot extend that bound; an
unavailable returned session yields a visible refusal and allows explicit retry.

Verification on October 6, 2026: `/opt/homebrew/bin/bun test` on
`tend.view.test.tsx`, `tendy-presentation.test.ts` and `presentation.test.ts`
passed 209 tests and 755 assertions before the final stale-request regression
was added. The full UI suite prints existing React `act(...)` warnings. The
narrower native-admission scope after that fix passed six tests with 32
assertions; these scopes overlap and are not added together. Examples and core
type checks pass after test-only structural typing corrections.

The [real daemon acceptance run](acceptance-2026-10-06.txt) passed two tests and
38 assertions using `TEND_ACCEPTANCE=1`. It proves absent concurrent opening
coalesces, the same inherited history/model/draft/board/role/launch/memory and
effective scoped tools survive restart, alive-first selection matches the
backend, a move preserves the moved owner's earlier pinned brief fingerprint,
model and draft and stops presenting it in
Today, and retirement starts no replacement during the existing sixty-second
publication grace. Explicit opening after that grace creates a new identity.
The fixture clock advances through its declared clock port. Revive renews the
daemon-scoped credential; preserved authority is checked with its current
credential and the exact effective tools, without retaining an invalid token.

The first compiled browser attempt found a real integration failure: Day's new
board `Desk` intercepted `session:<id>` and showed an unavailable-desk message
in the inherited conversation tab. [Red result](evidence/red-session-desk/result.json),
[screen](evidence/red-session-desk/failure.png),
[ARIA](evidence/red-session-desk/failure.aria.txt) and
[trace](evidence/red-session-desk/trace.zip) preserve that failure. The owning
Day board slice now routes session keys through the supplied `Conversation`
host. The corresponding regression retains the exact conversation textarea
node and draft across a source refresh, while the station board keeps its own
host; seven native-admission tests pass with 37 assertions after that repair.

The corrected [compiled desktop run](evidence/compiled-desktop/result.json)
passes. Its [station-menu opening](evidence/compiled-desktop/02-menu-same-history-draft.png)
and [Today-search opening](evidence/compiled-desktop/03-search-same-history-draft.png)
show the same inherited session, exact unsent words and retained transcript.
[Actual browser RPCs](evidence/compiled-desktop/browser-requests.json) include
only reads; no spawn, prompt, send, configure, rename or openAssistant request
occurs during navigation. Independent CLI/disk before-and-after reads retain
the role refs, model, pinned launch, memory, conversation board, draft, history
and exact effective scoped tools. This fixture uses authored capabilities and
has no nonempty explicitly minted grant ledger; its absent ledger remains
absent, rather than substituting a blanket test grant.

The history read's publication revision advances from 26 to 29 as ordinary
program-description probes publish. Every other transcript fact, including
the items, input revision and draft, remains equal. The initial assertion that
all publication revisions must remain equal was corrected; it was a harness
assumption, unlike the retained unavailable-desk regression. The corrected run
resumes its exact already-seeded synthetic fixture and does not repeat the
provider history prompt. [Trace](evidence/compiled-desktop/trace.zip),
[compiled load receipt](evidence/compiled-desktop/load-receipt.json),
[browser errors](evidence/compiled-desktop/browser-errors.json) and
[browser cleanup](evidence/compiled-desktop/browser-cleanup.json) are retained.
Root owns final shared server/world/dependency cleanup receipts.

No native Tauri, sealed mobile shell, physical gesture, live provider or
deployment claim is made by these proofs. There is no open product question
for inherited continuity; broader tending authority and appearance stay with
their separate tickets.
