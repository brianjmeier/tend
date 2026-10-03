const MODEL_ROUTE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/;

export type ModelRoute = { provider: string; modelId: string };

export const parseModelRoute = (route: string): ModelRoute | undefined => {
	if (route.length > 200 || !MODEL_ROUTE.test(route)) return undefined;
	const slash = route.indexOf("/");
	return { provider: route.slice(0, slash), modelId: route.slice(slash + 1) };
};

export const validModelRoute = (route: string): string => {
	if (parseModelRoute(route) === undefined) {
		throw new Error(
			"The worker model route is invalid: expected provider/model, e.g. fireworks/accounts/fireworks/routers/kimi-k3-us.",
		);
	}
	return route;
};
