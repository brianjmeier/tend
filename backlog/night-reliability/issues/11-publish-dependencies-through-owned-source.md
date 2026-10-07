# NIGHT-11 — Carry declared dependencies through the standard source publication path

ID: NIGHT-11
Status: needs-triage
Project: [NIGHT-SOURCE — Dependency publication](../projects/dependency-publication/spec.md)
Type: architecture
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Related: [AL-07](../../alpha-launch/issues/07-remote-daemon-update-proof.md), [WC-06](../../workers-collaboration/issues/06-draft-tests-run-somewhere.md)

## Problem

Day's calendar previously synced because normal station transfer carried reachable installed Zapier files. Captured source publication included the authored tree and refused the bare SDK import. A self-contained, licensed source bundle now preserves the live calendar repair, but manual package construction or SCP on each deploy is not an acceptable standard path. The ancestor-package transfer collector bug was repaired separately on main.

## Outcome and ownership

Choose a generic bounded dependency-capture/preparation contract for owned station source, with immutable identity and clean-host proof. Keep dependency and workflow meaning in authored code; no Zapier or Night daemon branch.

## Acceptance criteria

- [ ] Record the selected contract for declared dependency bytes, source manifest identity, provenance, limits and version compatibility before implementation.
- [ ] A clean owner and clean remote can prepare, publish, replace and then read/re-edit the source through ordinary supported operations.
- [ ] No implicit arbitrary package lookup, new dependency install, unbounded node_modules capture or manual remote copy is required during publication.
- [ ] Preserve licenses and exact captured identities; reject unresolved/conflicting packages with a specific visible reason.
- [ ] Exercise relative dependency directories, ancestor-installed packages, framework builtins, declared third-party closure and optional unsupported CLI imports.
- [ ] SDK test-runtime distribution and remote artifact activation retain their existing WC-06/AL-07 owners; this ticket does not duplicate them.

## Evidence and decision

[Calendar source/deployment gap](../evidence/2026-10-07/deployment-gaps.md). The committed self-contained calendar bundle is a working repair. Generic dependency authoring/publication policy remains a triage decision.

## Comments

2026-10-07 — Brian's explicit requirement: deploys carry dependencies and recover normally; repeated SSH/SCP repairs are a bug.
