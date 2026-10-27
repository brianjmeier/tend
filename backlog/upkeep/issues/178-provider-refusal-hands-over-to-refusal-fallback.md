# UPK-178 — A provider's content_filter refusal hands the conversation to a configured refusal fallback (Kimi K3 by default), set in the agent policy like the other fallbacks

ID: UPK-178
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-268 (report 155). lively-osprey (a PRs worker on dev-brian, Pi on litellm anthropic/us/claude-opus-5-5) twice ended a turn with stopReason "error" and "Provider finish_reason: content_filter", and the work stopped. The fallback ladder walked only on usage warnings and exhaustion; nothing classified a provider refusal. Brian: "when we get Provider finish_reason: content_filter we should fallback to kimi k3 and this model should be configured just like the other fallbacks".

## What

- **Policy.** `AgentFallback.onRefusal?: AgentChoice`, decoded and validated with the rungs (`decodeAgentFallback`, the agents wire); `FallbackRules.returnAfterRefusal?: "on-next-prompt" | "stay"`, unwritten meaning `on-next-prompt`. Settings › Agents shows a "Refused" row with the same chooser beside the ladder, a clear and a set press, and a "Back" rule row. Every ladder edit keeps `onRefusal`.
- **Seed.** State-document rung 29 → 30 writes `onRefusal: pi / litellm modal/us/kimi-k3` once into a stored ladder without one. Nothing else names the model.
- **Detection.** A new conversation event `refusal { reason: "content_filter" }` (`ProviderRefusal`). Pi: a turn whose last assistant message ended `stopReason: "error"` with `finish_reason: content_filter`, spoken before `settled`. Claude Code: a result with `stop_reason: "refusal"`. Codex has no structured equivalent (`codexErrorInfo` names none), so it maps nothing.
- **Handoff.** On a settled turn's refusal, with `onRefusal` set, offered, and not the current choice (program, account and model), the host hands over through `handOffOnLimit` with `HandoffInput.refusal`: `compactOnTarget` skips the warning path, sends the carried conversation with "<agent> refused (content filter); continuing on <target>", compacts past the floor, then retries the refused prompt once. On the refusal fallback itself it notes once "…, the refusal fallback, refused too (content filter); the work stops here." Without `onRefusal` nothing changes.
- **Return.** The move records `fallbackFrom { choice, window: "content_filter", resetsAt, refusal }` (the glance reads "on X after Y refused (content filter)"). The reset paths (`returnWhenDue`, released returns, `homeDueOf`) skip refusal moves. With `on-next-prompt`, the person's next prompt to a settled conversation hands it back (`isReturning`, `refusal`) and runs that prompt there; if the move fails the prompt runs where it is.

## Comments

- Tests: `pi-transport.test.ts`, `claude-code-transport.test.ts` (detection), `handoff.test.ts` (strategy), `agents-wire.test.ts`, `procedures.test.ts` (decode), `state-document-version.test.ts` (seed), `conversation-host-refusal.test.ts` (handoff, no loop, unchanged without, return and stay), `AgentSettings.test.tsx` (settings).
- No station code changed; nothing for sync-setup to carry.
