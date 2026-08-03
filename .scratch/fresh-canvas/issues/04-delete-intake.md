# 04 — Delete the intake panel

Status: superseded by 07

## Charter

The intake surface (`setIntake`, the intake panel, arrival-intake plumbing)
is deleted end to end. The *arrival hook itself* — a context being told a
session arrived — is framework territory and survives; only the intake
UI/authoring surface dies.

## Scope

- `setIntake` on the toolkit and its runtime state + publication.
- The intake panel in the renderer (`App.tsx` + styles + fixtures +
  visual-harness intake states, light and dark).
- Intake arms in wire schemas / daemon routes / uds fixtures.
- Example contexts' intake usage (reviewers' intake door records
  assignments — the *recording* logic keeps working through whatever
  arrival hook remains; the intake-panel authoring goes). Update pins.
- All intake tests.

## Keep

Arrival/transfer semantics on sessions (`sessions.transfer`, arrival
handlers reaching context code) — that is "move sessions to another
context", verb three. The arrival *veto* decision (arrival veto YES) is a
context-code concern and survives only if it lives in the arrival hook, not
in intake UI; read the seam and say in the Answer which it was.

## Gates

`bun test` 0 fail · `bun run check-types`; Rust gates only if a
`src-tauri` seam appears.

## Answer

(unwritten)
