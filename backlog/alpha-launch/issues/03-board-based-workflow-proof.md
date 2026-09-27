# AL-03 — Prove a visual workflow built from the Board

ID: AL-03
Status: ready-for-agent
Type: feature
Priority: alpha
Created: 2026-09-26
Blocked by: Board alpha interaction and native authoring gates
Spec: [Alpha launch](../spec.md)

## Problem

Visual workflows are how Tend should show agents communicating beyond chat.
The current authored Workers plan diagram and Board overlay show nodes and
links, but Brian finds the workflow experience weak. A generic workflow
engine in Tend core would violate the rebuild contract; an authored station
can instead use the Board as its visible grammar.

## Outcome and acceptance

- [ ] Audit the current Workers workflow diagram/Board overlay and capture a
  before walkthrough. Prototype at least two Board-based representations of
  one real workflow, including agent-authored edits and a human steering
  action. Keep workflow state and transitions in authored station code.
- [ ] Run the same four factual questions and one steering task against the
  current view and each prototype with unfamiliar viewers. Record their
  answers, errors and needed explanation. Choose a representation that
  improves the current view on at least one measured task and regresses none;
  show the evidence and the remaining tradeoffs.
- [ ] Ship the chosen representation for one authored Worker workflow. Run a
  saved spawn → handoff → move → resume path through it on desktop, native
  phone and iPad simulator; reconnect/restart must not turn a Worker at a node
  into a false departure (WC-09). A user and an agent can inspect and steer
  it via the same authored actions, without private JSON or a second workflow
  model. Prove the actual action and refusal/recovery path.
- [ ] A Board edit is a proposal until an explicit authored action validates
  and admits it into workflow state. A drawn arrow alone never executes a
  transition; invalid or stale proposals refuse with a visible reason.
- [ ] Revise WF-01–03's acceptance to the chosen proof and split subsequent
  implementation into bounded tasks. WF-04/05's generalized control and
  authoring education may follow alpha; the one steering action above cannot.

## Comments
