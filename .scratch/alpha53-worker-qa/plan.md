# Alpha.53 Worker and Day convergence

## Goal and acceptance

- Open New Worker directly as a saved draft chat. The first Send chooses its repository and starts one private clone with one initial prompt. A cancelled or navigated draft returns intact.
- Use one provider/model control in Worker drafts and conversations. Provider tabs only browse. A model click on another provider makes one atomic program/model change; refusal leaves the previous conversation intact.
- Validate Worker routes against the selected program, including OpenCode Go, rather than a live Pi palette.
- Keep the installed alpha.52 app and its state unchanged while this work is reviewed. Run local checks and isolated preview QA. Once the separate Day session opens its PR, review it and execute its stated QA plan against the combined change.
- After Desktop is stable, build and smoke test iOS and Android in phone and tablet emulators. Mobile failures do not delay the Desktop readiness decision.

## Review and verification tasks

1. Review authored draft flow, repeated intake requests, isolated clone admission, and historical shared Worker reads.
2. Review target catalog scope, atomic switch/retry/revive, and menu keyboard/mobile behavior.
3. Converge the Worker commits; run focused tests, types, dependency/runtime/design checks, then the full local CI gate where the environment permits.
4. Use computer interaction on an isolated build to test draft restoration, OpenCode Go admission, provider/model choice and refusal, and existing Worker revival. Preserve alpha.52 until Brian reopens installation.
5. Review the Day PR when declared ready, run its QA plan, and repeat integrated Worker/Day smoke tests.
6. Run iOS and Android phone/tablet emulator builds and smoke tests, then record any mobile-only failures.

Worker-slice results and remaining QA are recorded in [2026-09-28-worker-preview.md](./2026-09-28-worker-preview.md).
Phone/tablet emulator evidence and limits are recorded in [2026-09-28-mobile-emulators.md](./2026-09-28-mobile-emulators.md).

## Decisions and unresolved questions

- Brian chose one-click provider/model selection and removal of shared checkout from new Worker starts. Stored shared Workers remain readable.
- Single-device Where is hidden. Multi-device ownership/placement remains an architecture decision; see the existing A04 review before implementing it.
- Pi can expose its authored resting model catalog. OpenCode, Claude Code and Codex currently expose model options only after a live child has described itself. Their tabs must state when no safe catalog exists. A bounded daemon cache of prior live descriptions may resolve this later, with exact provisional validation at click time; that cache design is not yet approved.
- Pending Brian's answer, the combined menu provisionally offers one explicit provider-default action when a target catalog is unavailable. Named target rows still use the atomic program/model SDK change.
- A resting source whose history lives only inside its current program refuses a combined switch before any state change, asking the user to revive it first. Supporting one-click there needs provisional source-history access without a durable source revival; Brian has been asked whether that is an alpha.53 release gate.
- Daily-driver alpha.52 build/install is frozen for Brian's workday. The Day session will open a PR when ready; its PR QA plan is the handoff contract.
