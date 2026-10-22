# UPK-30 — tend main is the one source of Brian's stations, and a sync copies it into the live setup whole

ID: UPK-30
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

The live setup (`ai-sharing/brian-setup/tend/contexts`) and
`examples/stations/brian/` had drifted apart (R-75, report 14). Builders
mirrored fixes into the setup by hand, patching per-station `lib/` copies, and
other sessions changed either side directly. One early mirror broke every
Workers delegate that named a program (R-73). Nothing checked that the two
matched, or that mirrored code ran on the daemon Brian has installed. The
setup's own test run failed in 9 of 31 files. Brian ruled on 2026-10-22: tend
main is the source of truth, synced one way.

## What

Reconciled once. Every difference was classified:

- Setup-only, ported to tend main with its tests:
  - the caveman voice (ai-sharing 31d60f4f)
  - landing judgment not holding a requested review for notifying its author
    (711fab27)
  - the carried setup linking `video-demo`, and only skill folders that hold a
    `SKILL.md` (e177d65a, 1693f4ce)
  - New worker importing `AgentLaunchPreview` from `tend` instead of a path
    into the repository, which does not resolve in the setup
- Main ahead: everything else. The setup's lenient parse of Workers' database
  records (3846f3de) contradicts tend's deliberate "a malformed configuration
  token refuses the record" tests, so tend's strict parse stands. No live
  record exists on the Mac.
- Setup values: tend main carries sanitized examples (`dev-example`,
  `example-org/*`). The live stations read Brian's real values from each
  station's `settings.json` and `example-settings.ts`, so the sync keeps those
  two files as the setup's own. The tunnels' remote host moved out of
  `controller.ts` into a new `stations/tunnels/example-settings.ts` for the
  same reason.

`scripts/sync-setup.ts <setup>/contexts`:

- copies each station folder and `lib/` (into every `contexts/<station>/lib/`
  and the setup's `lib/`) whole, and deletes what tend main no longer has
- never touches `types/` or `node_modules/`
- `--check` lists every drifted file and exits non-zero
- before writing, it type-checks the staged contexts against `<setup>/types`
  through a tsconfig that extends the setup's, then runs this tree's tests. It
  writes nothing when either fails, and a type failure names the station and
  says it needs the next install or must feature-detect.

The Upkeep build brief and the uplifter skill now say: never copy station
code into the live setup while building; once the fix is on tend main and
green, run sync-setup, then commit and push ai-sharing. An install-size brief
adds that newly called daemon procedures and kit fields are feature-detected,
with a fallback to today's behaviour.

## Comments

Commits on tend main:

- c1c643ea caveman
- f57dcccd landing judgment
- 32891c3f carried links
- 896356b8 tunnels host
- b252e9be New worker type import
- 20023df7 sync-setup
- this commit, the brief and skill (reload)

Red first: `scripts/sync-setup.test.ts` (no module), `stations/upkeep/brief.test.ts`
(all three), `lib/landing-judgment.test.ts`, and the `carry-declaration`
video-demo case each failed before their change.

The setup's `types/` were regenerated from the v0.0.1-alpha.128 tag, the
installed build, before the sync; they had been alpha.117.
