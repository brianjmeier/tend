# Alpha.53 Worker and Day convergence

## Goal and acceptance

- Open New Worker directly as a saved draft chat. The first Send chooses its repository and starts one private clone with one initial prompt. A cancelled or navigated draft returns intact.
- Use one provider/model control in Worker drafts and conversations. Provider tabs only browse. A model click on another provider makes one atomic program/model change; refusal leaves the previous conversation intact.
- Validate Worker routes against the selected program, including OpenCode Go, rather than a live Pi palette.
- Keep the installed alpha.52 app and its state unchanged until the combined build is reviewed, backed up and ready for final QA. Brian authorized an exact private backup followed by testing on the main installed app. Review Day PR #439 and execute its QA plan against the combined change before installation.
- After Desktop is stable, build and smoke test iOS and Android in phone and tablet emulators. Mobile failures do not delay the Desktop readiness decision.

## Review and verification tasks

1. Review authored draft flow, repeated intake requests, isolated clone admission, and historical shared Worker reads.
2. Review target catalog scope, atomic switch/retry/revive, and menu keyboard/mobile behavior.
3. Converge the Worker commits; run focused tests, types, dependency/runtime/design checks, then the full local CI gate where the environment permits.
4. Use computer interaction on an isolated build to test draft restoration, OpenCode Go admission, provider/model choice and refusal, and existing Worker revival.
5. Review Day PR #439, compare the rebased version with independently reviewed local fixes, run its QA plan, and repeat integrated Worker/Day smoke tests. Keep its calendar C6 and authorization limits explicit.
6. Run iOS and Android phone/tablet emulator builds and smoke tests, then record any mobile-only failures.
7. Remove the duplicate bottom-right chat menu, preserving the composer provider/model and thinking controls. Verify desktop and phone rendering before the next build.
8. Let an agent-called Worker delegate a child on another offered program, with target-program model admission and normal parent lineage. Prove refusal leaves no clone or workflow handoff residue for the selected program/model.
9. Once source and isolated QA pass, back up the daily-driver state, install the reviewed Desktop bundle, and use computer interaction for final Worker/Day QA. A failed mobile lane does not undo Desktop readiness.

Worker-slice results and remaining QA are recorded in [2026-09-28-worker-preview.md](./2026-09-28-worker-preview.md).
Phone/tablet emulator evidence and limits are recorded in [2026-09-28-mobile-emulators.md](./2026-09-28-mobile-emulators.md).

## Decisions and unresolved questions

- Brian chose one-click provider/model selection and removal of shared checkout from new Worker starts. Stored shared Workers remain readable.
- Single-device Where is hidden. Multi-device ownership/placement remains an architecture decision; see the existing A04 review before implementing it.
- Pi can expose its authored resting model catalog. OpenCode, Claude Code and Codex currently expose model options only after a live child has described itself. Their tabs must state when no safe catalog exists. A bounded daemon cache of prior live descriptions may resolve this later, with exact provisional validation at click time; that cache design is not yet approved.
- Pending Brian's answer, the combined menu provisionally offers one explicit provider-default action when a target catalog is unavailable. Named target rows still use the atomic program/model SDK change.
- A resting source whose history lives only inside its current program refuses a combined switch before any state change, asking the user to revive it first. Supporting one-click there needs provisional source-history access without a durable source revival; Brian has been asked whether that is an alpha.53 release gate.
- Brian authorized backing up the daily-driver state and using the main installation for final QA once the reviewed combined build is ready. GitHub Actions cannot run due account billing, so local CI and the PR's QA plan are the gates.
- Day PR #439 has an earlier desktop smoke result, but that result predates its current head. A blind comparison favored a hybrid of the rebased PR and local grant/history/archived-double fixes; calendar C6 external-edit protection and the remote browser authorization flow remain open.
- Worker-linked Shells are not implemented. DK-26/DK-28 track the workspace identity and clone-custody contract; opening a generic Shell and manually changing directory does not provide the Worker's environment.
- Brian's later PRs babysit popup feedback is filed as WC-21. It is not part of this build's Worker/Day QA gate.
