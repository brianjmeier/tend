ID: FG-26
Status: done
Landed: 31be2a0c46
Type: bug
Created: 2026-12-09
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A provider error the person names as a spent key moves a Tendy to its next fallback

**Why**: A Tendy on pi through a litellm key failed turn after turn with `422: {"message":"Budget has been exceeded! …","type":"budget_exceeded",…}` and never moved on its Fallbacks map. Pi knew only litellm's 429 budget words, built into Tend. Which errors mean "this key is spent" depends on the person's proxy, so it is theirs to say, not Tend's.

**What**: The setting `models.spent`, "Errors that mean a key is spent", lists `{ status, says }` pairs, both required. Pi and Claude Code read it, live, for every provider error; an error that holds the status as its own number and the words (any case) is refused as `spent` on the `budget` window, which the map already moves on from. The pairs are read in the Tendy's standing garden.

**Decisions**:
- The litellm budget words pi had built in (429 with "Budget has been exceeded" or "ExceededBudget") moved into the setting. It starts empty, so Tend core names no proxy's errors; with no pair, a 429 is rate limited as before.
- The pairs are checked before Tend's own readings (401, 429, 5xx), so a pair can turn any of them into a spent key.
- OpenCode does not report a provider's error to Tend at all yet, so it reads no pairs.
- A list setting that shows a text field prints it under the item's title after the field's label ("Status 422").

**How it is proved**: `packages/programs/src/pi/translate.test.ts` and `claude-code/translate.test.ts` feed the exact 422 text; `apps/daemon/src/settings/tend.test.ts` the setting's shape; `apps/app/src/settings/list-items.test.tsx` the shown status.
