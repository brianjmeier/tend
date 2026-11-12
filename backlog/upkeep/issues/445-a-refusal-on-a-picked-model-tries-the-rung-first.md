# UPK-445 — A refusal on a model the person picked tries the rung's own model first, and switchProgram changes a Worker's model

ID: UPK-445
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-619 (report 295). The Lead ran Claude Code with Fable 5.2 high, Brian's pick over its rung's Opus. Twice, Fable's safeguards refused an ordinary turn, and Tend moved the session straight to the ladder's `onRefusal` (Pi, tend-base, modal/us/kimi-k3), skipping Opus on the same Claude Code account. The cause was `governRefusal` in `apps/daemon/src/conversations/conversation-host.ts`: it only knew `refusalRouteOf(fallback.onRefusal, current)`. Separately, `actions.workers.switchProgram({program: "claude-code", model: "fable"})` skipped every Worker already on claude-code (`examples/stations/brian/lib/switch-program.ts` compared the program only), so changing running Workers' model needed the app. The report also saw limit moves between the work and personal Claude Code accounts land on "opus, medium".

## What

- Refusal: when a content-filter refusal comes from a session whose model differs from its current rung's model, the session moves first to that rung's own choice (same program, same account, the session's thinking level) and the refused prompt is retried there, through the refusal handoff. A refusal from the rung's own model goes to `onRefusal` as before. The return-after-refusal rule is unchanged: the next prompt goes back to the person's pick.
- Limit moves: today's main already keeps the session's model and thinking level when the next rung (or the return to the first) runs the same program (`wornOn` in `agent-routing.ts`); a rung of another program wears its own model. New tests pin both for a work → personal → work walk. The "opus, medium" notes in the report were moves from Pi back to Claude Code after the refusal fallback, a move across programs, which the refusal fix no longer makes.
- switchProgram: a Worker on the same program is skipped only when no model is given or it already wears that model ("already on claude-code with fable"); otherwise its model changes through `sessions.configure` (`setting: "model"`) and it is reported switched. The station reads the current model through the daemon's own answer to a same-program `targetModel` configure, which today's installed daemon already gives, so no new procedure is called.

Tests: `apps/daemon/src/conversations/conversation-host-refusal.test.ts` (a refusal on a picked model moves to the rung's model with the same thinking level and retries; a refusal on the rung's own model goes to `onRefusal`), `apps/daemon/src/conversations/conversation-host-usage-limit.test.ts` (a five-hour limit carries the picked model and thinking level to the personal account and back; a move to another program wears its rung's model), `examples/stations/brian/lib/switch-program.test.ts` (opus → fable is switched; already on fable is skipped).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
