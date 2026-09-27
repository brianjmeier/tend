# AL-01 — Ship a clean, portable stock station set

ID: AL-01
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: ST-03's decided stock set
Spec: [Alpha launch](../spec.md)

## Problem

The stock ruling names Workers, Pull requests and Tunnels, but the current
bundle lists only Workers (`tooling/build/context-source-bundle.ts`). That
Workers source comes from `examples/contexts/brian/`, a large personal
implementation with GitHub, Google Cloud and Brian's tunnel assumptions.
This is not a clean first install or an honest example to customize.

## Outcome and acceptance

- [ ] Package all three decided stock stations as versioned Tend-managed
  source, all on at first launch, with safe empty defaults. No personal
  hostname, repository, account, credential, cloud project or setup path is
  required to render the first frame.
- [ ] With an installed agent program selected, a stranger can start a first
  Worker in a scratch workspace on the selected machine or a chosen folder,
  without GitHub login or a configured repository. The same authored action
  accepts that workspace choice from an agent. A repository clone remains an optional route once
  configured. Prove the first successful prompt and a restart of that Worker
  in the fresh profile.
- [ ] Separate portable stock code from Brian's private setup and trim dead
  paths, duplicated adapters and station-specific behaviour in Tend core.
  Keep authored behaviour in the station source. Record a reviewed ownership
  and dependency map for the bundle.
- [ ] A clean temporary profile opens all three stations on supported Mac
  and Linux builds; each can be customized from its shipped source, compile,
  reload, and survive an app update. Prove the first-run UI with screenshots
  and run local type, dependency, station and packaged-app gates.
- [ ] A stock station without an authored view has a deterministic generic
  face that remains useful with empty settings. Model-backed default-view
  improvement (ST-13's later step) is outside this alpha gate.
- [ ] Existing installed stations migrate with a backup/rollback proof.
  Do not import the unfinished Day station or Brian's ai-sharing sources into
  the stock bundle.

## Comments

2026-09-27 — The installed alpha.50 profile displayed `Shipped 0` and six
owned stations. Tunnels rendered locally but reported missing `WORK_USER` and
a sample DNS failure. This existing-profile observation does not replace the
fresh-profile proof required above. The New worker intake exposed OpenCode as
an installed program but offered only a one-option `default` model control;
no turn was sent from that control. See
[alpha.50 local smoke](../../alpha-launch/evidence/2026-09-27-alpha50-local-smoke.md).

2026-09-27 — The source and first-install paths were reviewed from main
`7b5597515`. The current bundle carries only Workers, copied from Brian's
workflow tree; PRs and Tunnels have unresolved account/host setup coupling.
See the [stock source ownership and dependency map](../stock-source-audit.md).
Do not extend the existing `native/` list by copying those trees: a passing
fresh-profile contract requires separately owned empty-default station source
and behavior first.

2026-09-27 — An isolated A-02 prototype at `codex/al01-scratch-worker`
implements a private, slot-stable scratch directory on the Workers station's
machine, an existing-folder choice with canonical path validation, and the
same `delegate` action for UI and agents. Configured repository routes remain
available. Focused tests, types and dependency checks pass, and independent
review found no staged-code blocker. The behavior is not merged or installed:
A-02's product default, scratch retention/cleanup policy, A-04 device choice,
and a clean-profile first-prompt/restart proof remain open.

2026-09-27 — The installed alpha.51 local OpenCode Go smoke exposed another
first-Worker failure path: an unsupported older OpenCode ACP binary produced a
durable `launchFailure` with the exact method refusal, while the row showed
only `launch failed`. After Brian authorized updating that existing binary,
the same Go route reached `Done · settled`; the fast departed session did not
leave a visible chat sentence for proof. This is a partial harness smoke,
not the clean-profile first prompt and restart acceptance above. See the
[alpha.51 local checkpoint](../../alpha-launch/evidence/2026-09-27-alpha51-local-checkpoint.md).
