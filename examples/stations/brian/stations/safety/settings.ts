import { join } from "node:path";

import type { AgentModel } from "tend";

import { leaseBookPath, pushLogPath } from "./lib/lease-paths";
import type { ReviewerLadder, ReviewerPreset, ReviewerStep } from "./ladder";
import type { ReviewerFallback } from "./reviewer";
import { SAFETY_MODELS, SAFETY_PRICES, type SafetySettings } from "./station";
import { stateRoot } from "./lib/private-state";
import { itemsPath } from "./lib/published-items";
import { BRIAN_WORKING_HOURS } from "./lib/working-hours";

const FLASH = "litellm/fireworks/global/deepseek-v4-1-flash";
const LUNA = "litellm/openai/us/gpt-5.6-luna";

const FORBIDDEN_ACCOUNTS: readonly string[] = ["tend-base"];
const PI_ACCOUNTS: readonly string[] = ["tend-prs", "tend-backup"];
const SUBSCRIPTION_ACCOUNTS: Readonly<Record<string, readonly string[]>> = { "claude-code": ["work", "personal"] };
const CLAUDE_CODE_MODELS: readonly string[] = ["haiku", "sonnet", "opus"];
const MODEL_NAMES: Readonly<Record<string, string>> = { [FLASH]: "DeepSeek Flash", [LUNA]: "GPT-5.6 Luna", haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
type Prices = Readonly<Record<string, { input: number }>>;

const modelName = (model: string): string => MODEL_NAMES[model] ?? model.slice(model.indexOf("/") + 1);
const stepLabel = (step: ReviewerStep): string => (step.program === "claude-code" ? `${modelName(step.model)} on Claude Code (${step.account})` : `${modelName(step.model)} on ${step.account}`);
const modelOf = (step: ReviewerStep): AgentModel => {
	const slash = step.model.indexOf("/");
	return step.program === "pi" && slash > 0 ? { provider: step.model.slice(0, slash), modelId: step.model.slice(slash + 1) } : { modelId: step.model };
};
const routeOfStep = (step: ReviewerStep): ReviewerFallback => ({ program: step.program, account: step.account, model: modelOf(step), label: stepLabel(step) });

/** Why Safety cannot run its reviewers on this route at these prices, or null when it can. */
export const standInRefusalAt = (prices: Prices) => (route: ReviewerFallback): string | null => {
	if (route.account !== null && FORBIDDEN_ACCOUNTS.includes(route.account)) return `${route.label} runs on ${route.account}, which Brian keeps for other work: never run Safety on it.`;
	const subscription = SUBSCRIPTION_ACCOUNTS[route.program];
	if (subscription !== undefined) {
		if (route.account === null || !subscription.includes(route.account)) return `${route.label} runs on Claude Code off Brian's subscription accounts (${subscription.join(", ")}): Safety runs it only on those.`;
		return CLAUDE_CODE_MODELS.includes(route.model.modelId) ? null : `${route.label} is not a Claude Code model Safety offers: ${CLAUDE_CODE_MODELS.join(", ").replace(/, (?=[^,]*$)/, " or ")}.`;
	}
	if (route.program !== "pi") return `${route.label} runs on ${route.program}: Safety runs its reviewers on pi, or on Claude Code with Brian's subscription.`;
	if (route.account === null || !PI_ACCOUNTS.includes(route.account)) return `${route.label} runs on ${String(route.account)}: Safety runs pi only on ${PI_ACCOUNTS.join(" or ")}.`;
	const provider = "provider" in route.model ? route.model.provider : "";
	const price = prices[`${provider}/${route.model.modelId}`];
	if (price === undefined) return `${route.label} has no price, and Safety runs only on priced models.`;
	if (price.input > SAFETY_MODELS.maxInputPerMillion) return `${route.label} costs $${String(price.input)} per million input tokens, above Safety's ceiling of $${String(SAFETY_MODELS.maxInputPerMillion)}.`;
	return null;
};

/** Why Safety cannot run its reviewers on this route, or null when it can. */
export const standInRefusal = standInRefusalAt(SAFETY_PRICES);

const optionsOf = (values: readonly string[], name: (value: string) => string) => values.map((value) => ({ value, label: name(value) }));
const PI_MODELS = Object.entries(SAFETY_PRICES as Prices).filter(([, price]) => price.input <= SAFETY_MODELS.maxInputPerMillion).map(([key]) => key);
const NO_STEPS = "Safety needs at least one reviewer step, or no one reviews its checks.";

const PI_STEPS: readonly ReviewerStep[] = [
	{ program: "pi", account: "tend-prs", model: FLASH },
	{ program: "pi", account: "tend-backup", model: FLASH },
	{ program: "pi", account: "tend-prs", model: LUNA },
	{ program: "pi", account: "tend-backup", model: LUNA },
];

const claudeCodePreset = (model: string): ReviewerPreset => ({
	id: `claude-code-${model}`,
	label: `${modelName(model)} on Claude Code · subscription, then DeepSeek Flash and GPT-5.6 Luna on pi`,
	steps: [{ program: "claude-code", account: "work", model }, { program: "claude-code", account: "personal", model }, ...PI_STEPS],
});

/** Shortcuts that fill the ladder: pi first, as the default; Claude Code only when Brian picks it. */
export const SAFETY_REVIEWER_PRESETS: readonly ReviewerPreset[] = [
	{ id: "pi", label: "DeepSeek Flash, then GPT-5.6 Luna, on pi (tend-prs, then tend-backup)", steps: PI_STEPS },
	claudeCodePreset("haiku"),
	claudeCodePreset("sonnet"),
];

export const SAFETY_LADDER: ReviewerLadder = {
	presets: SAFETY_REVIEWER_PRESETS,
	offers: [
		{ program: { value: "pi", label: "pi" }, accounts: optionsOf(PI_ACCOUNTS, String), models: optionsOf(PI_MODELS, modelName) },
		{ program: { value: "claude-code", label: "Claude Code" }, accounts: optionsOf(SUBSCRIPTION_ACCOUNTS["claude-code"]!, String), models: optionsOf(CLAUDE_CODE_MODELS, modelName) },
	],
	labelOf: stepLabel,
	refusals: (steps) => (steps.length === 0 ? [NO_STEPS] : steps.map(routeOfStep).map(standInRefusal).filter((refusal) => refusal !== null)),
	routesOf: (steps) => {
		const [first, ...rest] = steps.map(routeOfStep);
		if (first === undefined) throw new Error(NO_STEPS);
		return { route: first, standIns: rest };
	},
};

/** Where Safety's reviewers run: pi on the tend-prs key. */
export const SAFETY_REVIEWER_ROUTE: ReviewerFallback = routeOfStep(PI_STEPS[0]!);

/** Where they run, in order, while the routes before them are over budget, their provider is out, or they cannot start. */
export const SAFETY_STAND_INS: readonly ReviewerFallback[] = PI_STEPS.slice(1).map(routeOfStep);

export const checkedRoutes = (route: ReviewerFallback, standIns: readonly ReviewerFallback[]): { reviewerRoute: ReviewerFallback; standIns: readonly ReviewerFallback[] } => {
	const refusals = [route, ...standIns].map(standInRefusal).filter((refusal) => refusal !== null);
	if (refusals.length > 0) throw new Error(`Safety's settings refuse its reviewer routes: ${refusals.join(" ")}`);
	return { reviewerRoute: route, standIns };
};

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>): SafetySettings => {
	const home = environment.HOME;
	if (home === undefined || home === "") throw new Error("Safety needs HOME to find the shared rules file.");
	for (const preset of SAFETY_REVIEWER_PRESETS) {
		const routes = SAFETY_LADDER.routesOf(preset.steps);
		checkedRoutes(routes.route, routes.standIns);
	}
	return {
		...checkedRoutes(SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS),
		ladder: SAFETY_LADDER,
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
