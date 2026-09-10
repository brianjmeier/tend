# CH-05 — Floating chat windows

ID: CH-05
Status: needs-triage
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)

## Problem

D7 deferred floating chat windows. The desk redesign (DK-01…06) reshapes how
regions are sized and tucked, which may make a detached window unnecessary or
may make it the natural way to keep a conversation beside another app.

## Outcome

Decide after DK-01 whether a conversation can detach into its own window, and
if so ship it on the detached-window mechanism `desktop/mod.rs` already has.

## Acceptance criteria

- [ ] Triage against the desk redesign; record the decision here.

## Comments

2026-09-09 — Opened from LD-06 (D7).
