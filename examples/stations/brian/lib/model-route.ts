/**
 * A Pi model route, `provider/model`, where the model id may carry further
 * segments, e.g. `fireworks/accounts/fireworks/routers/kimi-k3-us`.
 *
 * The route becomes a command-line argument, so the shape is checked rather
 * than trusted: a value that could read as an option, or that carries
 * anything but plain non-empty segments, is refused. Which routes are
 * billable is Pi's own model-profile guard, not this.
 */
const MODEL_ROUTE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/;

export type ModelRoute = { provider: string; modelId: string };

/** The route split at its first slash, or nothing when it is not a route. */
export const parseModelRoute = (route: string): ModelRoute | undefined => {
	if (route.length > 200 || !MODEL_ROUTE.test(route)) return undefined;
	const slash = route.indexOf("/");
	return { provider: route.slice(0, slash), modelId: route.slice(slash + 1) };
};

/** The route, or a refusal in the words a caller can act on. */
export const validModelRoute = (route: string): string => {
	if (parseModelRoute(route) === undefined) {
		throw new Error(
			"The worker model route is invalid: expected provider/model, e.g. fireworks/accounts/fireworks/routers/kimi-k3-us.",
		);
	}
	return route;
};
