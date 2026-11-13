import { join } from "node:path";

import { leaseBookPath, pushLogPath } from "./lib/lease-paths";
import type { ReviewerChoice, ReviewerFallback } from "./reviewer";
import { SAFETY_MODELS, SAFETY_PRICES, type SafetySettings } from "./station";
import { stateRoot } from "./lib/private-state";
import { itemsPath } from "./lib/published-items";
import { BRIAN_WORKING_HOURS } from "./lib/working-hours";

const SAFETY_REVIEWER_MODEL = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" } as const;
const SAFETY_OTHER_UPSTREAM_MODEL = { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } as const;

/** Where Safety's reviewers run: pi on the tend-prs key. */
export const SAFETY_REVIEWER_ROUTE: ReviewerFallback = { program: "pi", account: "tend-prs", model: SAFETY_REVIEWER_MODEL, label: "DeepSeek Flash on tend-prs" };

/** Where they run, in order, while the routes before them are over budget, their provider is out, or they cannot start. */
export const SAFETY_STAND_INS: readonly ReviewerFallback[] = [
	{ program: "pi", account: "tend-backup", model: SAFETY_REVIEWER_MODEL, label: "DeepSeek Flash on tend-backup" },
	{ program: "pi", account: "tend-prs", model: SAFETY_OTHER_UPSTREAM_MODEL, label: "GPT-5.6 Luna on tend-prs" },
	{ program: "pi", account: "tend-backup", model: SAFETY_OTHER_UPSTREAM_MODEL, label: "GPT-5.6 Luna on tend-backup" },
];

const claudeCodeChoice = (modelId: string, name: string): ReviewerChoice => ({
	id: `claude-code-${modelId}`,
	label: `${name} on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi`,
	route: { program: "claude-code", account: "work", model: { modelId }, label: `${name} on Claude Code (work)` },
	standIns: [{ program: "claude-code", account: "personal", model: { modelId }, label: `${name} on Claude Code (personal)` }, SAFETY_REVIEWER_ROUTE, ...SAFETY_STAND_INS],
});

/** What Brian picks from on the Safety page: pi first, as the default; Claude Code only when he picks it. */
export const SAFETY_REVIEWER_CHOICES: readonly ReviewerChoice[] = [
	{ id: "pi", label: "DeepSeek Flash, then GPT-5.6 Luna, on pi (tend-prs, then tend-backup)", route: SAFETY_REVIEWER_ROUTE, standIns: SAFETY_STAND_INS },
	claudeCodeChoice("haiku", "Haiku"),
	claudeCodeChoice("sonnet", "Sonnet"),
];

const FORBIDDEN_ACCOUNTS: readonly string[] = ["tend-base"];
const SUBSCRIPTION_ACCOUNTS: Readonly<Record<string, readonly string[]>> = { "claude-code": ["work", "personal"] };
const PRICES: Readonly<Record<string, { input: number }>> = SAFETY_PRICES;

/** Why Safety cannot run its reviewers on this route, or null when it can. */
export const standInRefusal = (route: ReviewerFallback): string | null => {
	if (route.account !== null && FORBIDDEN_ACCOUNTS.includes(route.account)) return `${route.label} runs on ${route.account}, which Brian keeps for other work: never run Safety on it.`;
	const subscription = SUBSCRIPTION_ACCOUNTS[route.program];
	if (subscription !== undefined) return route.account !== null && subscription.includes(route.account) ? null : `${route.label} runs on Claude Code off Brian's subscription accounts (${subscription.join(", ")}): Safety runs it only on those.`;
	if (route.program !== "pi") return `${route.label} runs on ${route.program}: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.`;
	const provider = "provider" in route.model ? route.model.provider : "";
	const price = PRICES[`${provider}/${route.model.modelId}`];
	if (price === undefined) return `${route.label} has no price, and Safety runs only on priced models.`;
	if (price.input > SAFETY_MODELS.maxInputPerMillion) return `${route.label} costs $${String(price.input)} per million input tokens, above Safety's ceiling of $${String(SAFETY_MODELS.maxInputPerMillion)}.`;
	return null;
};

export const checkedRoutes = (route: ReviewerFallback, standIns: readonly ReviewerFallback[]): { reviewerRoute: ReviewerFallback; standIns: readonly ReviewerFallback[] } => {
	const refusals = [route, ...standIns].map(standInRefusal).filter((refusal) => refusal !== null);
	if (refusals.length > 0) throw new Error(`Safety's settings refuse its reviewer routes: ${refusals.join(" ")}`);
	return { reviewerRoute: route, standIns };
};

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>): SafetySettings => {
	const home = environment.HOME;
	if (home === undefined || home === "") throw new Error("Safety needs HOME to find the shared rules file.");
	for (const choice of SAFETY_REVIEWER_CHOICES) checkedRoutes(choice.route, choice.standIns);
	return {
		...checkedRoutes(SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS),
		choices: SAFETY_REVIEWER_CHOICES,
		choicePath: stateRoot(environment, "safety", "reviewers.json"),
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
