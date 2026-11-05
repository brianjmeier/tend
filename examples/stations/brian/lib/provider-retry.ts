import { engineFor } from "./rules-engine";

/** How long a Worker keeps retrying one route after its first temporary provider failure in a row. */
export const RETRY_WINDOW_MS = 10 * 60_000;
/** The waits before each retry in a row; the last repeats. */
export const RETRY_WAITS_MS: readonly number[] = Object.freeze([30_000, 60_000, 120_000, 240_000]);

/** A Worker's temporary provider failures in a row: since the first, the
 *  retries sent, the routes tried in order (the last is the one it runs on),
 *  when the next retry is due (null once one is sent), and the session's
 *  revision at that failure or retry. */
export type ProviderRetry = { since: string; attempts: number; routes: string[]; retryAt: string | null; revision: number };

/** The routes to try after a model route, in order, from Workers' `fallbacks` setting. */
export type Fallbacks = ReadonlyMap<string, readonly string[]>;

export const NO_FALLBACKS: Fallbacks = new Map();

/** What the supervisor is told once retrying and switching are spent. */
export type RetriesSpent = { routes: readonly string[]; hasFallbacks: boolean };

export type ProviderStep =
	| { kind: "wait"; retry: ProviderRetry }
	| { kind: "resume"; retry: ProviderRetry }
	| { kind: "switch"; from: string; to: string; retry: ProviderRetry }
	| { kind: "give-up"; spent: RetriesSpent };

type RetryFacts = { at: number; revision: number; standing: ProviderRetry; nextRoute: string | undefined };

const iso = (at: number): string => new Date(at).toISOString();
const waitAfter = (attempts: number): number => RETRY_WAITS_MS[Math.min(attempts, RETRY_WAITS_MS.length - 1)]!;

const currentRouteOf = (routes: readonly string[]): string => routes.at(-1) ?? "";

const retrying = engineFor<RetryFacts>();
const isWaking = retrying.check("isWaking", "No retry was sent at this revision.", (facts) => facts.standing.retryAt === null && facts.standing.revision === facts.revision);
const isWindowSpent = retrying.check("isWindowSpent", "The ten minutes on this route are not over.", (facts) => facts.at - Date.parse(facts.standing.since) >= RETRY_WINDOW_MS);
const hasNextRoute = retrying.guard("hasNextRoute", "No untried fallback route follows this one.", (facts): facts is RetryFacts & { nextRoute: string } => facts.nextRoute !== undefined);
const isRetryDue = retrying.check("isRetryDue", "The wait before the next retry is not over.", (facts) => facts.standing.retryAt !== null && facts.at >= Date.parse(facts.standing.retryAt));

const STEPS = retrying.table<ProviderStep>([
	retrying.branch("waking", [isWaking], (facts) => ({ kind: "wait", retry: facts.standing })),
	retrying.branch("switch", [isWindowSpent, hasNextRoute], (facts) => ({
		kind: "switch",
		from: currentRouteOf(facts.standing.routes),
		to: facts.nextRoute,
		retry: { since: iso(facts.at), attempts: 0, routes: [...facts.standing.routes, facts.nextRoute], retryAt: null, revision: facts.revision },
	})),
	retrying.branch("give-up", [isWindowSpent], (facts) => ({ kind: "give-up", spent: { routes: facts.standing.routes, hasFallbacks: facts.standing.routes.length > 1 } })),
	retrying.branch("resume", [isRetryDue], (facts) => ({ kind: "resume", retry: { ...facts.standing, attempts: facts.standing.attempts + 1, retryAt: null, revision: facts.revision } })),
], retrying.otherwise("wait", (facts) => ({ kind: "wait", retry: facts.standing })));

const nextRouteOf = (fallbacks: Fallbacks, routes: readonly string[]): string | undefined => {
	const current = routes.at(-1);
	return current === undefined ? undefined : (fallbacks.get(current) ?? []).find((route) => !routes.includes(route));
};

const observed = (standing: ProviderRetry | undefined, at: number, revision: number, route: string | undefined): ProviderRetry => {
	if (standing === undefined) return { since: iso(at), attempts: 0, routes: route === undefined ? [] : [route], retryAt: iso(at + waitAfter(0)), revision };
	if (standing.retryAt !== null || standing.revision === revision) return standing;
	return { ...standing, retryAt: iso(at + waitAfter(standing.attempts)), revision };
};

/** What the station does with a Worker resting on a temporary provider failure:
 *  wait, retry the same session, switch it to its next fallback route, or give
 *  up and tell its supervisor. */
export const providerStepOf = (
	standing: ProviderRetry | undefined,
	facts: { at: number; revision: number; route: string | undefined },
	fallbacks: Fallbacks,
): ProviderStep => {
	const retry = observed(standing, facts.at, facts.revision, facts.route);
	return retrying.show(STEPS, { at: facts.at, revision: facts.revision, standing: retry, nextRoute: nextRouteOf(fallbacks, retry.routes) }).value;
};

export const RETRY_NOTE = "Tend is retrying your last turn: it ended on a temporary provider error. Carry on with the work where you left off.";

export const switchedRouteLine = (title: string, from: string, to: string): string =>
	`Worker lane "${title}" kept failing on ${from} for ten minutes with a temporary provider error; Tend switched it to ${to} and resumed it in the same session and clone.`;
