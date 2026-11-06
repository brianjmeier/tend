# UPK-364 — A fallback names every rung it skipped and why, not only that the first account is spent

ID: UPK-364
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-493 (report 210). Four Workers asked for claude-code · opus ran on pi with `fellBack.because` "asked for claude-code · opus; that account is spent until 2026-11-08T11:00". The ladder had walked claude-code work (spent, seven_day), then claude-code own (signed out), then pi. The reason named only the first skip, so the signed-out `own` rung, the real gap, stayed hidden. `fallbackAnswerOf` in `apps/daemon/src/conversations/conversation-host.ts` kept only the first left rung, `fallbackLineOf` said "that account is spent until …", and `examples/stations/brian/lib/worker-launch.ts` built `because` from `resetsAt` alone. The ladder config itself is a separate question for Brian.

## What

- `choiceLandingOf` now collects every rung it passed over, in order: the asked choice, then each ladder rung above the one it landed on, as `{program, account, model, window, until}` (`signed_out` is a window like any other; an account not on this machine reads as signed out). `leftFrom` still names the first skip.
- `SpawnFallbackFrom` (`sessions.landing`, `sessions.spawn` answers) gains `skipped: SkippedRung[]`; the catalogue words say so.
- The first-prompt line reads "…you run on X instead: skipped claude-code work (spent until 2026-11-08 11:00 UTC, seven_day) and claude-code own (signed out)."
- The Workers station's `fellBack.because` uses the same words, and falls back to today's words on a daemon whose landing carries no `skipped`.
- Settings › Agents shows no fallback reason, so nothing changed there.

## Comments

- Landed in the commit carrying the trailer `R-493 · UPK-364`.
