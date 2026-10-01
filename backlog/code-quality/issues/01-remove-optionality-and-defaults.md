# CQ-01 — Audit and remove unnecessary optionality and default values

ID: CQ-01
Status: ready-for-agent
Type: refactor
Priority: alpha
Created: 2026-10-01
Blocked by: none (land after tend#455 to cover its actions)

## Problem

Brian (2026-10-01): "Every input is optional — that is a really bad practice. We
should avoid optionality as much as possible because it causes these runtime
uncertainties … audit all unnecessary optionality or even remove it completely
together with default values, those are worse."

Found while auditing ⌘K on tend#455: Workers' `archive` had every input field
optional (`workerId`, `sessionId`, `slot`), so ⌘K ran it with `{}`; Workers'
`cleanupClones` with `{}` sweeps every removed Worker's clone. Optional fields and
default values let callers — the person through ⌘K, an agent through a tool —
invoke an action with nothing and get behaviour nobody chose.

## Outcome and acceptance

- An inventory of optional fields and default values across action inputs,
  station state shapes, SDK/handle inputs, protocol types and function
  parameters (packages/, apps/, examples/), each classed as: needed (a true
  absence with meaning, modelled explicitly), replaceable by a required field,
  or replaceable by a discriminated union (alternatives such as
  `workerId | sessionId | slot`).
- Remove the unnecessary ones; replace default parameter values and `??`
  fallbacks on inputs with explicit values or null objects. Behaviour changes
  that follow are listed for Brian.
- A gate (lint or test) that refuses a new action input whose fields are all
  optional, and flags new default parameter values in station code.
- Tests first; no behaviour change except where the inventory says so.

## Comments

2026-10-01 — Filed from Brian's ruling during the DAY-05 review.
