# LD-05 — Generalize the Mac/devbox roles the backlog assumes

ID: LD-05
Status: ready-for-agent
Type: research
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Several approved designs bake in Brian's two-machine shape: the desk spec
(`backlog/desk/spec.md:52`) and DK-03 (`desk/issues/03-file-surface.md:44`)
cite `brian-setup/` as the implementation; the configuration spec
(`configuration/spec.md:69`) points at his profiles; the context-load primitive
proposal and decision D-03 assume a Mac that publishes canonical source and a
devbox that executes it. A stranger may have one laptop, or a laptop and a
cloud VM, or two Macs.

## Outcome

A short statement of which machine shapes Tend supports at launch and what each
ticket above must change so its acceptance criteria hold on a machine that is
not Brian's.

## Acceptance criteria

- [ ] Enumerate the shapes: single machine; desktop plus one Linux remote;
  desktop plus several remotes; phone-only against a remote. Say which launch
  supports and which is deferred.
- [ ] For DK-03, CFG-01, CB-02 and D-03: name the `brian-setup/` reference,
  state the public example or shipped default that replaces it, and append a
  comment to each ticket.
- [ ] Confirm CS-04's two-desktops-one-machine case is in the supported set or
  explicitly refused with a message.
- [ ] Record the result in `docs/rebuild-plan.md`'s glossary of machine and
  terminal, and open the follow-up tasks.

## Open questions / prerequisites

This is a bounded investigation and a doc change, not a rewrite of the desk or
context-builder tickets.

## Comments

2026-09-09 — Opened from the core stability audit and the backlog check.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#9 (P0)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — Bounded investigation across a handful of docs and tickets with low technical ambiguity, but requires reading and cross-referencing several specs — too broad for haiku, not deep runtime/concurrency work needing opus.

Out of date:

- Not started: backlog/desk/spec.md:100 and backlog/configuration/spec.md:69 both still cite brian-setup/ paths as the implementation reference; backlog/desk/issues/03-file-surface.md and backlog/context-builder/issues/02-worker-created-contexts.md no longer contain a brian-setup citation at all (so either already edited independently, or the ticket's line-number citations (desk spec:52, DK-03:44) are stale pointers into a file that has since moved — worth re-checking exact lines when this ticket is picked up).

Definition gaps:

- The outcome ("enumerate machine shapes... append a comment to each ticket") has no measurable definition of which shapes count as 'supported' vs 'deferred' — an agent doing this work would need to propose the enumeration itself since no prior art exists in docs/rebuild-plan.md's glossary (checked: no machine-shape entries there yet).

Proposed acceptance criteria:

- [ ] docs/rebuild-plan.md §2 (Glossary) gains a short 'machine shapes' entry naming which of single-machine / desktop+remote / desktop+several remotes / phone-only-against-remote launch supports.
- [ ] Each of DK-03, CFG-01, CB-02 and D-03 (decisions.md) gets an appended comment naming the public example or shipped default that replaces its brian-setup/ reference, or confirmation that reference is already gone.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.
