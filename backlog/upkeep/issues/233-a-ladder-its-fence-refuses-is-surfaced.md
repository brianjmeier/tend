# UPK-233 — A ladder that a station's fence refuses is surfaced on the station and in its spawn refusal

ID: UPK-233
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-338. On dev-brian the PRs station refused every sub-Worker. Pi was refused too: "pi · litellm/fireworks/global/kimi-k3 · medium: pi on its own sign-in is outside its fence". The devbox has only the ladder "default", seeded by the 32→33 migration. It serves prs and 16 other stations, with rung pi · own. PRs declares the fence `{pi: [tag]}`. Case 6's ladders and accounts never landed on the devbox, because `agents.configure` and most `accounts.add` calls timed out (R-335). `ladderCrossing` ran only inside `agents.configure`, so a ladder made any other way, or a fence that appears when a station activates, was served without any check. Every spawn then looked like a station fault.

## What

- `servingCrossingOf` (`conversations/agent-policy.ts`) builds the person-facing sentence. It names the station, the serving ladder and its rungs (program · credential), the rung the fence refuses and why, and the fix, e.g. 'The station "PRs" is served by the ladder "default" (pi · own), which its fence refuses: its rung 1 crosses it: pi on its own sign-in is outside its fence. Apply a ladder for "PRs" whose rungs its fence admits in Settings › Agents.'
- `withLadderCrossings` (`conversations/ladder-crossings.ts`) sets or clears a new station frame, `ladder-crosses-fence` ("Ladder refused", a settings failure), on each station. It runs after every reconcile commit in station hosting, so on boot after migrations and on every activation and reload, and in the same write as `agents.configure`.
- A spawn refused on a credential its serving ladder supplied (a rung, or a rung's refusal route) answers with that sentence. A program outside the fence (claude-code) still gets the plain fence refusal.
- Not built: spec item 4, a migration seed that skips fenced stations. Station records do not keep their fence in the state document, so a migration cannot know it. The 32→33 rung has already run on dev-brian anyway. Its seed's crossing now shows as the station frame on activation, which is the "says so" this item asked for.
- Brian's part, outside this build: re-apply case 6 on dev-brian (accounts.add for tend-prs, tend-base and tend-backup, then agents.configure) once R-335 answers within its bound.

Tests: `conversations/ladder-crossings.test.ts` covers the sentence, the frame, the spawn refusal with claude-code still fenced, configure clearing the frame, and an unchanged document. `stations/station-hosting.test.ts` covers a fenced station activating under a crossing ladder and wearing the frame; this test fails without the hosting hook.

## Comments

- Fixed in the commit whose trailer reads `R-338 · UPK-233`.
