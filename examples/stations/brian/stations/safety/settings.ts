import { join } from "node:path";

import type { AgentFallback, AgentModel } from "tend";

import { leaseBookPath, pushLogPath } from "./lib/lease-paths";
import { SAFETY_MODELS, SAFETY_PRICES, type SafetySettings } from "./station";
import { stateRoot } from "./lib/private-state";
import { itemsPath } from "./lib/published-items";
import { BRIAN_WORKING_HOURS } from "./lib/working-hours";

const FLASH: AgentModel = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };

const FORBIDDEN_ACCOUNTS: readonly string[] = ["tend-base"];
const PI_ACCOUNTS: readonly string[] = ["tend-prs", "tend-backup"];
const SUBSCRIPTION_ACCOUNTS: Readonly<Record<string, readonly string[]>> = { "claude-code": ["work", "personal"] };
const CLAUDE_CODE_MODELS: readonly string[] = ["haiku", "sonnet", "opus"];
const MODEL_NAMES: Readonly<Record<string, string>> = {
	"litellm/fireworks/global/deepseek-v4-1-flash": "DeepSeek Flash",
	"litellm/openai/us/gpt-5.6-luna": "GPT-5.6 Luna",
	haiku: "Haiku",
	sonnet: "Sonnet",
	opus: "Opus",
};
type Prices = Readonly<Record<string, { input: number }>>;

/** One rung of the ladder Safety's reviewers ride, named the way the Safety page names it. */
export type ReviewerRung = { program: string; account: string | null; model: AgentModel; label: string };

const modelKeyOf = (model: AgentModel): string => ("provider" in model ? `${model.provider}/${model.modelId}` : model.modelId);
const modelName = (model: AgentModel): string => {
	const key = modelKeyOf(model);
	return MODEL_NAMES[key] ?? key.slice(key.indexOf("/") + 1);
};

export const rungLabel = ({ program, account, model }: { program: string; account: string | null; model: AgentModel | null }): string => {
	const name = model === null ? program : modelName(model);
	if (program === "claude-code") return `${name} on Claude Code (${account ?? "no account"})`;
	return `${name} on ${account ?? program}`;
};

/** Why Safety cannot run its reviewers on this rung at these prices, or null when it can. */
export const rungRefusalAt = (prices: Prices) => (rung: ReviewerRung): string | null => {
	if (rung.account !== null && FORBIDDEN_ACCOUNTS.includes(rung.account)) return `${rung.label} runs on ${rung.account}, which Brian keeps for other work: never run Safety on it.`;
	const subscription = SUBSCRIPTION_ACCOUNTS[rung.program];
	if (subscription !== undefined) {
		if (rung.account === null || !subscription.includes(rung.account)) return `${rung.label} runs on Claude Code off Brian's subscription accounts (${subscription.join(", ")}): Safety runs it only on those.`;
		return CLAUDE_CODE_MODELS.includes(rung.model.modelId) ? null : `${rung.label} is not a Claude Code model Safety offers: ${CLAUDE_CODE_MODELS.join(", ").replace(/, (?=[^,]*$)/, " or ")}.`;
	}
	if (rung.program !== "pi") return `${rung.label} runs on ${rung.program}: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.`;
	if (rung.account === null || !PI_ACCOUNTS.includes(rung.account)) return `${rung.label} runs on ${String(rung.account)}: Safety runs pi only on ${PI_ACCOUNTS.join(" or ")}.`;
	const price = prices[modelKeyOf(rung.model)];
	if (price === undefined) return `${rung.label} has no price, and Safety runs only on priced models.`;
	if (price.input > SAFETY_MODELS.maxInputPerMillion) return `${rung.label} costs $${String(price.input)} per million input tokens, above Safety's ceiling of $${String(SAFETY_MODELS.maxInputPerMillion)}.`;
	return null;
};

/** Why Safety cannot run its reviewers on this rung, or null when it can. */
export const rungRefusal = (rung: ReviewerRung): string | null => rungRefusalAt(SAFETY_PRICES)(rung);

/** Why Safety cannot ride this ladder, every refused rung named, or null when it can or no ladder serves it. */
export const ladderRefusalOf = (fallback: AgentFallback | null): string | null => {
	if (fallback === null) return null;
	const refusals = fallback.rungs.map((choice) => {
		const account = choice.account ?? null;
		if (choice.model === undefined) return `${rungLabel({ program: choice.program, account, model: null })} names no model, and Safety runs only on priced models.`;
		return rungRefusal({ program: choice.program, account, model: choice.model, label: rungLabel({ program: choice.program, account, model: choice.model }) });
	}).filter((refusal) => refusal !== null);
	return refusals.length === 0 ? null : refusals.join(" ");
};

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>): SafetySettings => {
	const home = environment.HOME;
	if (home === undefined || home === "") throw new Error("Safety needs HOME to find the shared rules file.");
	return {
		reviewerRoute: { program: "pi", model: FLASH, account: "tend-prs" },
		legacyLadderPath: stateRoot(environment, "safety", "reviewers.json"),
		home,
		rulesPath: environment.SAFETY_RULES_PATH ?? join(home, ".pi", "agent", "permissions.json"),
		policyPath: environment.SAFETY_POLICY_PATH ?? join(home, ".pi", "agent", "agents", "permission-reviewer.md"),
		leaseBookPath: leaseBookPath(environment),
		pushLogPath: pushLogPath(environment),
		decisionsPath: stateRoot(environment, "safety", "decisions.json"),
		backlogItemsPath: itemsPath(environment, "backlog"),
		outageAlertMs: 15 * 60_000,
		workingHours: BRIAN_WORKING_HOURS,
	};
};
