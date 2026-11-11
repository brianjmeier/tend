import { join } from "node:path";

import { leaseBookPath, pushLogPath, reviewerPeoplePath } from "./lib/lease-paths";
import type { ReviewerFallback } from "./reviewer";
import { SAFETY_MODELS, SAFETY_PRICES, type SafetySettings } from "./station";
import { stateRoot } from "./lib/private-state";
import { BRIAN_WORKING_HOURS } from "./lib/working-hours";

const SAFETY_REVIEWER_MODEL = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" } as const;

/** Where Safety's reviewers run: pi on the tend-prs key. */
export const SAFETY_REVIEWER_ROUTE: ReviewerFallback = { program: "pi", account: "tend-prs", model: SAFETY_REVIEWER_MODEL, label: "DeepSeek Flash on tend-prs" };

/** Where they run, in order, while the routes before them are over budget or cannot start. */
export const SAFETY_STAND_INS: readonly ReviewerFallback[] = [{ program: "pi", account: "tend-backup", model: SAFETY_REVIEWER_MODEL, label: "DeepSeek Flash on tend-backup" }];

const FORBIDDEN_ACCOUNTS: readonly string[] = ["tend-base"];
const PRICES: Readonly<Record<string, { input: number }>> = SAFETY_PRICES;

/** Why Safety cannot run its reviewers on this route, or null when it can. */
export const standInRefusal = (route: ReviewerFallback): string | null => {
	if (route.program !== "pi") return `${route.label} runs on ${route.program}: Safety's verdict tool reaches its reviewers through pi only, so a reviewer anywhere else ends its turn without a verdict.`;
	if (route.account !== null && FORBIDDEN_ACCOUNTS.includes(route.account)) return `${route.label} runs on ${route.account}, which Brian keeps for other work: never run Safety on it.`;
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
	return {
		...checkedRoutes(SAFETY_REVIEWER_ROUTE, SAFETY_STAND_INS),
		home,
		rulesPath: environment.SAFETY_RULES_PATH ?? join(home, ".pi", "agent", "permissions.json"),
		policyPath: environment.SAFETY_POLICY_PATH ?? join(home, ".pi", "agent", "agents", "permission-reviewer.md"),
		leaseBookPath: leaseBookPath(environment),
		pushLogPath: pushLogPath(environment),
		reviewerPeoplePath: reviewerPeoplePath(environment),
		decisionsPath: stateRoot(environment, "safety", "decisions.json"),
		outageAlertMs: 15 * 60_000,
		workingHours: BRIAN_WORKING_HOURS,
	};
};
