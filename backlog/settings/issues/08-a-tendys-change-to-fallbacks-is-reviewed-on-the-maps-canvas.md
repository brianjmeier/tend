ID: SET-08
Status: ready-for-agent
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-07
Spec: [Settings](../spec.md)

# A Tendy's change to Fallbacks or a role's models is reviewed on the maps canvas, editable before Save

**Why**: Brian, 5 Dec: the fallback maps canvas stays hand-editable; Tendies can also propose changes on it. After SET-07 a proposed Fallbacks change still reads as lines of words on the review.

**What**: When a Tendy's set changes Fallbacks, or a role's models or accounts (which are written into Fallbacks), its row on the review is the maps canvas showing the maps as they would be. The person may move, add or remove a step on it before Save, as on the page; those changes are held with the rest of the review and the Tendy hears them. On the page, the canvas still writes at once.

**How**:

- `FallbackMaps` (`apps/app/src/settings/fallbacks.tsx`) takes where its edits go: written at once on the page, held in the review. The maps it starts from are the proposed ones, composed by `options.runs.compose` in `apps/daemon/src/settings/change.ts` and carried with the waiting change in the stream (SET-07).
- The held edit is the whole Fallbacks value, saved with the set through the `saveChange` Act and `settings.save`; the `was` is the value read when the Tendy proposed.
- The letter words the change with the runs' lines (`options.runs.worded`), so "you proposed Opus then Sonnet, they set Sonnet only".

**How it is proved**:

- A Tendy's `roles.builder.models` change draws a review whose row is the canvas with the proposed map.
- Moving a step on that canvas asks no `settings.change`; Save sends `saveChange` with the moved map and the letter names the change.
- The page's canvas still writes at once (`apps/app/src/settings/fallbacks.test.tsx` passes unchanged).
- Each test under 2 s. The design look of the canvas inside a review, wide and narrow.

**Ref**: [FG-11](../../fallback-graph/issues/11-settings-draws-accounts-and-models.md), `apps/app/src/settings/map-canvas.tsx`, `apps/app/src/settings/fallback-map.ts`.

## Comments
