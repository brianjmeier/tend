import type { AgentChoice } from "tend";

/** Where a conversation moves when its agent's usage limit is spent: Claude
 *  Code on Opus 5.5 at medium effort, on the person's own subscription, then
 *  Pi on Kimi K3 at xhigh. It goes back once the limit it left resets. */
export const FALLBACK_LADDER: readonly AgentChoice[] = [
	{ program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" },
	{ program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, effort: "xhigh" },
];
