# ST-23 — Removing a repository from Workers' settings leaves the roster readable

ID: ST-23
Status: ready-for-agent
Type: bug
Created: 2026-09-23
Blocked by: none
Spec: [Stations](../spec.md)
Project: Stations
Was: headless run of main 615df5b3, 2026-09-23 (runbook §8.4)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

In a customized Workers that already had a Worker, changing `repositories` so
that the Worker's repository left the list made every loop tick fail with
`The Workers roster file is not valid Workers state.` The whole roster became
unreadable. That included the existing Worker and the two failed launches
already on the page, and only "Clear failed" and Retry were left to press. A
settings edit that a person is invited to make (Configure) should not be able
to damage the station's own state.

- The roster reader checks every stored launch against the **current**
  catalog: `examples/contexts/brian/lib/roster-shape.ts:101-102`
  (`managedRepository` → `shape()` when `isManagedRepository(value, catalog)`
  fails). It is reached from `exactLaunchWorkspace` (`:114`), `exactLaunch`
  (`:148`), and `exactEntry`'s `launch` and `recipe` (`:277`, `:279`).
- The catalog comes from the settings:
  `examples/contexts/brian/lib/worker-roster.ts:63-64`
  (`exactRoster(catalog)`).
- `shape()` refuses the whole file on the first mismatch
  (`roster-shape.ts:25-27`). The doc comment says so by design
  (`:15-21`: "the whole file is refused, never a line of it guessed at"). That
  rule is right for a corrupt file. It is wrong for a file that was valid when
  written and that a settings change has since made "invalid".

Evidence: [Workers failing after the repositories change](../evidence/2026-09-23-headless-run/roster-invalid-after-repo-change.png).
The same shot shows the intake offering the old repository (`Spoon-Knife`)
while the controller refuses it (`workspace.repository must be one of
"sandbox"`). That half is ST-22: the view and the controller read different
settings.

## Outcome

The roster's shape check validates the shape of what was stored, not whether it
still agrees with today's settings. A Worker whose repository is no longer
configured still shows, can be opened, and can be taken over or archived. Only
a **new** launch, or a relaunch of that recipe, is refused against the current
catalog, with the sentence the intake already uses.

## Acceptance criteria

- [ ] A roster written with repository `a/x` reads back after the catalog becomes
  `["a/y"]`. Proof: a `roster-shape`/`worker-roster` test in
  `examples/contexts/brian/lib/` that fails on main today.
- [ ] Relaunching that Worker's recipe is refused with the intake's sentence
  (`workspace.repository must be one of …`), not with the roster shape error.
  Proof: a Workers controller test.
- [ ] A genuinely malformed roster (an unknown key, a wrong type) is still
  refused whole with `ROSTER_SHAPE_ERROR`. Proof: the existing shape tests stay
  green.
- [ ] Live proof: after ST-22 lands, change `repositories` on a Workers that has
  one Worker, reload, and the page shows that Worker with no failing frame.
  Screenshot under `../evidence/`.
