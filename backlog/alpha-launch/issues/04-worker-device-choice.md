# AL-04 — A Worker can choose its device in the UI and authored action

ID: AL-04
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: a reviewed machine-ownership decision for the public SDK
Spec: [Alpha launch](../spec.md)

## Problem

Workers has one station-level `machine` setting. New Worker shows a `Where`
choice with exactly one option; its `delegate` action accepts no machine.
The current SDK records a session's machine from its station at spawn. Brian
wants the person and an agent to choose the device for each Worker, and the
same choice must reach the one SDK/action surface.

## Outcome and acceptance

- [ ] Compare at least two designs against the current ownership contracts: multiple managed Workers
  stations, one per machine, versus an explicit per-session machine choice
  owned by the existing station. Decide custody, context actions, remote
  source/credentials, workspace placement and move/revive semantics. Amend
  the relevant ADR and architecture before introducing any generic spawn-machine override.
- [ ] The New Worker `Where` field lists available authorized devices,
  identifies local versus remote, remembers an appropriate default, and
  refuses an unavailable device with a useful reason. It never presents a
  one-option control as if it were a choice.
- [ ] The UI and agent use the same authorized destination and refusal
  policy. If the design uses one station per machine, selection may be a
  station/action target; if it uses one station with per-session routing, the
  authored `delegate` schema carries the chosen machine. The UI calls that
  same authorized action path; it does not use a privileged parallel spawn.
- [ ] Prove a user-started and agent-started Worker on each of two machines,
  then restart the hosting daemon and verify the recorded machine, workspace,
  terminal and ownership remain correct. No Worker may attach to another
  machine by changing a display label or guessed ID.

## Comments

2026-09-27 — A code-path and threat review compares two machine-bound Workers
station instances with one station routing each session. It recommends the
instance approach as the smaller contract change but does not approve it for
Brian. The UI target-action route, unique instance IDs and cross-machine
background supervision require a decision before implementation. See the
[device ownership review](../al04-device-ownership-review.md). No two-machine
proof has run.
