# ST-06 — Native contexts are switches in Settings

ID: ST-06
Status: ready-for-agent
Type: task
Created: 2026-09-18
Blocked by: [ST-05](05-two-doors.md)
Spec: [Stations](../spec.md)
Was: CFG-05
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Nakul's Eclipse and Cursor point: Workers is the core and stays; Pull requests
and Linear tracking are things a person turns on when they want them, "native
versus custom". Brian's objection is the ticket: "the way you toggle things on
and off here right now is not the UI. You literally change your code." Nakul:
"what if we concretize it as a feature".

## Outcome

Settings lists the native contexts with a switch each, Workers fixed on; a
switched-off context is absent from the sidebar and the palette; the user's
own contexts sit below with a Detach press per native row.

## Acceptance criteria

- [ ] A Contexts tab in Settings (Add-ons artboard): each native with a
  one-line description, an origin chip (`native`, `native · core`, `native ·
  needs Linear`), a switch; Workers reads "always on" with no switch.
- [ ] Off means gone: the sidebar section and the palette entries of a
  switched-off context are absent, not greyed. Its sessions are not
  deleted; switching it back on shows them again.
- [ ] The user's own contexts list below under the contexts root path with a
  `custom` chip and `Open source`; `Detach` on a native row is ST-05's verb and
  moves the row down here.
- [x] The switch state lives in Tend's settings, not in any context's source;
  a native's source is never edited by a switch.
- [ ] Second launch (ST-03); in the stock launch the same tab shows the
  natives as facts with no switches.

## Comments

2026-09-18 — Filed from the canvas (CFG-05, Add-ons artboard, PluginMain "Four
origins") into the Stations project.

2026-09-20 — Built in PR B: Settings › Contexts lists every native under
Shipped with a dot, title, `native` chip, switch and Detach; the switch is the
daemon's `stations.json`, never the context's source, and a switched-off native
leaves discovery. What did not: Workers fixed-on waits for a stock Workers
(CA-02); the first-run door is not drawn.

### 2026-09-22 — spec review

Spec: **stale**. Proposed status: **ready-for-agent — reopen; the claimed build regressed or never fully landed**.
Ranked **#87 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Bounded Settings feature (toggle plus persisted state plus sidebar/palette filtering), but needs re-verification against the now-changed Shipped/Customize UI before any claim of completeness.

Out of date:

- The 2026-09-20 ticket comment claims this was 'Built in PR B' with a switch backed by `stations.json`; that code is absent from the current tree — later hosting/rename work (commit e7baf19 and the #270 slices for ST-19) replaced the Detach/switch UI with Configure/Customize only, with no toggle.

Definition gaps:

- No switch exists anywhere in the current Settings UI for native stations (packages/renderer/src/shell/SettingsPage.tsx:598-694 has only Customize/Configure/Open).
- No `stations.json` or equivalent on/off persistence found anywhere in the daemon (grepped across packages/apps).
- The origin chip shown is literally 'shipped' (SettingsPage.tsx:611), not the ticket's `native`/`native · core`/`native · needs Linear` taxonomy.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — ST-03 decided by Brian: this ships in launch 1 behind the beta setting flag. The flag's label, the docs and the README say it is beta; nothing else in the UI is marked. It is not parked for a second launch. See the launch-decoupling spec, "Launch shape".

2026-09-23 — There is no Inbox on main, and Brian removed the concept from the backlog, so "Off means gone" no longer names Inbox rows. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).
