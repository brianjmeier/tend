# AL-02 — Explain stations and make Customize and return understandable

ID: AL-02
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: ST-28–34 station vocabulary; ST-05/06/07 and SDK-07 for detach, switches, URL source admission and validation
Spec: [Alpha launch](../spec.md)

## Problem

The UI exposes a source path, Customize and New station without the one beta
setting chosen for the stock launch. Customize copies managed source; the
person cannot see clearly when Tend will update it, what they now own, or how
to return to the Tend-managed version. README and Getting Started contradict
each other about first run and still say context in the authoring flow.

## Outcome and acceptance

- [ ] One short explanation in Home/Settings and README/Getting Started says:
  a station is the user's configurable view and actions over sessions; Tend
  ships three managed stations, and people can make or customize any station.
  The app renders their workflow; it does not prescribe one.
- [ ] A single clearly labelled beta setting enables the existing
  customization surface, built-in switches, URL install and station builder,
  as the decided ST-03 launch shape requires. Stock use remains usable with
  the beta setting off.
- [ ] For URL install, settle ST-07's source pin, remote-host and trust
  questions before enabling the button. An unpinned or unverified remote
  source cannot become running station code through this flow.
- [ ] The station row states `Tend-managed` or `Your copy`, where its source
  lives, and whether app updates will change it. Customize shows the
  resulting path and preserves the current station/session identity safely.
- [ ] A `Use Tend version`/reattach path is reviewable before it changes
  source. Never discard a modified copy: keep it as an export/backup or
  require an explicit choice. Saved station state and sessions survive the
  switch. Prove remote and local source custody, reload and rollback.
- [ ] Update public code, folder names, wire/state migrations, error strings,
  README, Getting Started and authoring docs through ST-28–34. Amend
  `docs/rebuild-plan.md` explicitly where its old glossary now conflicts
  with the approved station contract; do not silently reinterpret it.
- [ ] A fresh user can tell what a station is, customize one, edit it, and
  return to the managed one in a recorded usability run without relying on a
  maintainer's explanation.

## Comments

- 2026-09-27: Current-copy explanation is now present in Settings and the
  README/Getting Started. `Customize` copies the shipped source under the same
  name into the stations directory; the managed source remains in the app, and
  the copy becomes the active user-owned source. No return-to-managed action
  exists in the current UI. A-03 remains **Proposed**: backup/export handling,
  reattachment semantics, and remote-copy ownership still need Brian's choice.
