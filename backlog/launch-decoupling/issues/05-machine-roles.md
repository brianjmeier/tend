# LD-05 — Generalize the Mac/devbox roles the backlog assumes

ID: LD-05
Status: ready-for-agent
Type: research
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)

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
