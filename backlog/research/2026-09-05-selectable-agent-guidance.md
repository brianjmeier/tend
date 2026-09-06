# CFG-03 implementation evidence

2026-09-05. Independent implementation review is clean; no merge or release claim.

`pi()` now selects shipped pairing guidance, an authored skill source, or
`guidance: false`. A separate capability reference remains available. The public
`tend/agents` module exports the same editable default sources the launcher uses.
The example in `examples/guidance/` demonstrates importing a user-owned source
module; launch and adapter materialization never overwrite that module.

The generic `AgentProgram.files` map declares bounded UTF-8 source data.
`command` receives optional prepared paths and may return environment defaults.
Old structural implementations and direct default `pi().command({sessionFile})`
calls remain compatible. Custom direct calls without preparation refuse. The
conversation owner knows source files, not Pi guidance. Per-spawn environment
overrides program defaults; daemon credentials and PATH keep their existing final
authority.

Prepared files live in private session-specific directories under the conversation
store. Optional private `run.files` records filename-to-SHA-256 identity and is
decoded strictly; old documents omit it, and an empty map declares no files.
Revive verifies original contents before launch. Rest and archive retain sources;
failed spawn and permanent deletion release them. Uncertain state replacement
retains files for the next writer's restored record. A committed kill remains
successful when file cleanup fails and emits a technical diagnostic; narrow
reconciliation retries only exact private source directories without live or
archived owners. Unsafe candidates are retained.

The Pi helper supplies explicit paths for both PATH and absolute executables.
The shim marker suppresses duplicate defaults and is removed by the shim;
terminal-launched Pi retains its shipped default. No provider prompt was sent.

## Verification

- Final focused program/adapter/conversation/source-custody/state/author-type
  tests: **85 passed, 290 assertions**; `/private/tmp/tend-cfg03-focused.log`.
  Includes committed-kill cleanup retry, uncertain replacement recovery,
  active/archive retention and parent-directory durability failure.
- Core types passed; `/private/tmp/tend-cfg03-types.log`.
- Dependency boundaries passed across 310 source modules;
  `/private/tmp/tend-cfg03-deps.log`.
- Owned-path whitespace check passed.
- Final real Pi 0.84.2 no-prompt probe exited 0:
  `bun run tooling/verification/live-pi-guidance.ts --pi /usr/local/bin/pi`.
  `/private/tmp/tend-cfg03-live.log` records actual skill names and sourceInfo for
  default, custom and disabled preferences; identical source identity after
  restart/revive; terminal defaults; empty plain-Pi skill sets before/after;
  unchanged authored source; and exact source bytes in the context transfer.
  It used Bun 1.3.5, disposable state/configuration and a local Unix socket.
  The sandbox refused that listener; the real-host rerun was authorized.

## Separate atomic prompt correction

The expanded suite exposed an intermittent compaction-test timeout, reproduced
in isolation. Installed Pi's `follow_up` only enqueues; it does not start an idle
agent. Tend sent that queue-only command for followUp, so a stale busy UI could
park a message. The public mode contract describes how to land while streaming,
and the chat surface plan already names Pi's atomic `prompt.streamingBehavior`.

With lead authorization, the host now sends `prompt` plus `streamingBehavior`.
Pi decides against its actual current turn. The fixture mirrors the distinction:
direct follow_up remains queue-only; prompt starts normally when idle and queues
when active, then the held turn processes its pending messages on settlement.
A held-confirmation→queued-follow-up→idle-follow-up regression passes. The prior
compaction failure passes three consecutive isolated runs, as well as the final
combined suite; `/private/tmp/tend-cfg03-compaction.log`. The existing PiCommand
already had the required field, so no protocol/type expansion was needed.

Installed Pi source evidence: `core/agent-session.js` followUp/_queueFollowUp and
prompt; `pi-agent-core/dist/agent.js` followUp; `modes/rpc/rpc-mode.js` prompt.
No model request was used to validate this behavior. Extra changed path:
`tests/acceptance/agents/fake-pi.ts`, explicitly authorized by the lead.

Final fixture review found that aborted/error turns incorrectly consumed queued
follow-ups. The fixture now retains them; deterministic RPC barriers prove both
non-execution after abort and execution after a later normal prompt, plus direct
idle `follow_up` remaining queue-only. The final RPC/host run passes **41 tests,
150 assertions**, including the real Pi probe, with independent review clean.
Log: `/private/tmp/tend-cfg03-queue-final.log`. Additional test path:
`apps/daemon/src/conversations/pi-rpc-client.test.ts`.

This proves skill registration, source custody and selection, not model reading
or behavior. SS-05, CA-04 and WF-05 share this distribution path and remain open
for their complete demonstrations. Authority remains the existing tool catalogue
and credential scope. No SDK verb, global worker reapply policy, installed Tend
configuration change, dependency installation, commit or external mutation was made.

Decision: `docs/adr/2026-09-05-program-guidance-sources.md`; relevant rebuild-plan
paragraph updated. The [integration baseline](2026-09-05-integration-baseline.md)
records the combined full suite, builds, final acceptance and remaining gates.
Backend Claude cleanup still awaits sharing authorization; no ticket completion
or merge is claimed.

## Reviewed foundation integration gates — 2026-09-06

The isolated twenty-path candidate on local mail commit `57986d2f` passed all three TypeScript projects, dependency boundaries (315 modules), desktop/mobile/sidecar builds, enabled acceptance (44 passed, 400 assertions), and the full Bun suite (3,432 passed, 68 skipped, zero failures, 17,186 assertions; 673.92 seconds). All twenty reviewed input hashes matched before and after the full run. Every gate used `TEND_TEST_NO_INSTALL=1`; the twentieth path is the independently reviewed opt-in Worker test flag that prevents bunx from downloading a missing tool. Evidence: `/private/tmp/tend-guidance-foundation-gates-20260906a`. The foundation received one internal cleanup pass and independent final review, including the separately verified raw-byte launch-file identity fix. This local checkpoint does not close CFG-03 or replace the remaining integrated configuration/native demonstrations and reviewed PR integration.
