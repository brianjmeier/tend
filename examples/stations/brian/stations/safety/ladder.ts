import type { ReviewerRoutes, ReviewerFallback } from "./reviewer";

/** One step of the reviewer ladder. On pi the model is its priced key (`litellm/fireworks/...`); on Claude Code its alias (`haiku`). */
export type ReviewerStep = { program: string; account: string; model: string };
export type ReviewerPreset = { id: string; label: string; steps: readonly ReviewerStep[] };
export type StepOption = { value: string; label: string };
export type StepOffer = { program: StepOption; accounts: readonly StepOption[]; models: readonly StepOption[] };

/** The ladder's rules: what a step may be, what the page offers, and the routes the reviewer runs on. */
export type ReviewerLadder = {
	presets: readonly ReviewerPreset[];
	offers: readonly StepOffer[];
	labelOf: (step: ReviewerStep) => string;
	refusals: (steps: readonly ReviewerStep[]) => readonly string[];
	routesOf: (steps: readonly ReviewerStep[]) => ReviewerRoutes & { route: ReviewerFallback };
};

const isText = (value: unknown): value is string => typeof value === "string";

/** The steps a value holds, or null when it is not a list of steps. */
export const stepsOf = (value: unknown): ReviewerStep[] | null => {
	if (!Array.isArray(value)) return null;
	const steps = value.map((each: unknown) => {
		if (typeof each !== "object" || each === null) return null;
		const { program, account, model } = each as Record<string, unknown>;
		return isText(program) && isText(account) && isText(model) ? { program, account, model } : null;
	});
	return steps.every((step) => step !== null) ? steps : null;
};

export const sameSteps = (one: readonly ReviewerStep[], other: readonly ReviewerStep[]): boolean =>
	one.length === other.length && one.every((step, at) => step.program === other[at]!.program && step.account === other[at]!.account && step.model === other[at]!.model);
