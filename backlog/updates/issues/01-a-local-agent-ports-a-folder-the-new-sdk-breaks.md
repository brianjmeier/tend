ID: UPD-1
Status: in-review
Type: feature
Created: 2026-12-18
Project: updates

# A local agent ports a person's folder when the new SDK breaks it, and the update goes on only when the check comes back clean

**Why**: On 18 December the update to 0.0.13 refused a person's toolkit and
role folder over five type errors. Every one was a mechanical SDK move:
`field` left `Trouble` and `Raising`, and `repository` left `StartAsked`.
The refusal ended in "Ask Home to review these files against the new SDK,
then try the update again", so the person did the porting as a chore, by
hand, outside Tend. Toolkit upgrades must reach a person's folder through
Tend, visibly. Tend already knows which files broke, under which SDK, and
where both SDKs sit on disk; it can hand that to a local agent and check the
agent's work with the same comparison that refused the update.

**What**:

- When the staged build's check finds new type errors in the person's
  folder, the running Tend starts a local agent on this machine to port the
  broken files to the candidate SDK. Nobody has to ask Home.
- The agent gets the diagnostics, the path of the candidate SDK, and what
  changed in the SDK between the running build and the candidate.
- Code decides the flow. The agent only edits files. After it ends, the same
  comparison (`apps/daemon/src/prepare/code.ts`) runs again against the
  candidate SDK. Only a clean result counts.
- Clean: the change is committed in the person's folder as their own commit,
  with a subject that says it ports to build N, so it shows in their history
  and reverts like any commit. The update can be tried again.
- Not clean: the person gets a needs-you call that names what is left, the
  files the agent changed, and that those edits stay in the folder
  uncommitted for review. No second silent round.
- A folder that is not a git repository is never edited by the agent: the
  person gets the same call, with the diagnostics, instead.

**How**:

- The shell (`native/shell/src/update_port.rs`) sees a prepare refusal
  that ends in the SDK-review sentence and calls the running daemon's
  app-only procedure `updates.port` with the candidate build, then waits.
  On `ported` or `fits` it prepares the staged build again, so the staged
  daemon's own check decides whether the update goes on. Anything else
  keeps the refusal, with the daemon's reason in front of it.
- `apps/daemon/src/porting/index.ts` owns the flow as one function over
  injected parts: check, folder state, start the agent and wait, commit,
  raise the call. Tests drive it with controlled parts.
- `apps/daemon/src/porting/service.ts` binds the parts: the candidate SDK
  carried by the staged bundle the shell leaves in `installs/staged/<build>/`
  after a refused prepare, `checkedCode` against this build's SDK, an
  `agent` Tendy under Home working in the folder, its result through the
  leave-result hook in compose (20-minute deadline on the injected clock),
  and a reminder on Home whose answer asks Home to finish the port.
- `apps/daemon/src/porting/git.ts` reads the folder's changes, commits only
  the agent's files with the person's own git identity, and reads the SDK
  change as `git diff --no-index` of the two SDKs' `packages/tend/src`.
- The SDK-review sentence in `packages/protocol/src/toolkit-help.ts` is
  now a contract between a candidate's prepare and the running shell and
  app; it must not change wording.

**Done when**: tests cover a break the agent fixes (the update may go on),
a break it cannot fix (the person is asked, with what is left), and the
folder's change being visible as the person's own commit; CI is green.

**Ref**: `docs/updates.md` (Personal code stays personal, step 5);
`apps/daemon/src/prepare/index.ts`; `packages/protocol/src/toolkit-help.ts`
(`SDK_REVIEW`).
