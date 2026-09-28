# DK-15 — An old-format session tab shows the raw `worker:<slot> · goal` name

ID: DK-15
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: live check of DK-09 on main 615df5b3, 2026-09-23
Difficulty: XS
Model: Fable 5.1
Effort: low

## Problem

DK-09 says a desk tab saved in the older spelling "still opens the same Worker and still wears
its name". The live check disagrees. After a reload:

- `d:workers/<sessionId>` (DK-05's key) shows the tab label
  `worker:b6684d5a-be79-… · DK-09 one way in`, with no subtitle.
- `s:<sessionId>` shows the same raw label, with "DK-09 one way in" only as the subtitle.
- The current key `d:workers/session:<id>` shows "DK-09 one way in", the row's own title.

Cause, for the old desk key: the tab's label comes from the context row whose target is that desk
key (`packages/renderer/src/shell/Shell.tsx:1310-1313`). Workers' rows now say
`desk: session:<id>`, so the bare-id key matches no row. The label falls through to
`session.displayName` (`Shell.tsx:1330`), which is the `worker:<slot> · goal` join key. The
`s:` case labels from `session.displayName` directly (`Shell.tsx:1286-1298`, "the session's
literal display name") and never consults the context's rows.

The desk *header* shows the raw name on every entry point, including the new key. That is
[SDK-05](../../sdk-generality/issues/05-names-are-text.md)'s label and is out of scope here. This
ticket is only about the tab strip disagreeing with itself across spellings.

Evidence (desk):
[dk-09-b-11-saved-s-tab.png](../evidence/2026-09-23-live/dk-09-b-11-saved-s-tab.png),
[dk-09-b-12-old-desk-key.png](../evidence/2026-09-23-live/dk-09-b-12-old-desk-key.png),
[dk-09-b-01-worker-from-list-row.png](../evidence/2026-09-23-live/dk-09-b-01-worker-from-list-row.png)
(the new key's label, for comparison).

## Outcome

A tab restored in an old spelling wears the same label and subtitle as the tab the current
spelling would open for that session. The fix can match rows by `sessionKey(of)` as well as by the
stored key, or normalise the spelling on restore (see [DK-14](14-restored-old-tab-paints-its-neighbour.md)).

## Acceptance criteria

- [ ] A saved `d:workers/<sessionId>` tab is labelled with the row title that
  `d:workers/session:<sessionId>` gets. Proof: a case in `packages/renderer/src/shell/Shell.test.tsx`.
  It fails on main today.
- [ ] The same holds for a saved `s:<sessionId>` tab whose context presents a row for the session.
  Proof: a second case.
- [ ] Visual proof: the reloaded old-spelling tabs, captured under `../evidence/`, show the row's title.

## Comments

2026-09-23 — Filed from the DK-09 live check (new finding 2). DK-09's own evidence
(`../evidence/dk-09-old-desk-key.png`) was taken on the harness, not on the live app.
