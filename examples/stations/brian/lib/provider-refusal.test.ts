import { describe, expect, test } from "bun:test";

import { providerRefusalOf } from "./provider-refusal";

const BUDGET_EXCEEDED = `429 {"error":{"message":"Budget has been exceeded! Current cost: 400.08, Max budget: 400.0 for key_alias=brian-prs-automation-key","type":"budget_exceeded","param":null,"code":"429"}}`;

describe("a model provider's refusal", () => {
	test("a 429 over budget is a lasting refusal that names the budget and the key", () => {
		expect(providerRefusalOf(BUDGET_EXCEEDED)).toEqual({ status: 429, key: "brian-prs-automation-key", lasting: true, upstream: false, routeDown: true, modelMissing: false, retryAfterMs: null, line: "the model provider answered 429 (budget exceeded) for key brian-prs-automation-key" });
	});

	test("a budget word in the message counts without the provider's type, and a masked key is named as masked", () => {
		expect(providerRefusalOf("Error: 429 ExceededTokenBudget: Current spend for token sk-...x9Zq is over its max budget")).toMatchObject({ status: 429, key: "sk-...x9Zq", lasting: true, line: "the model provider answered 429 (budget exceeded) for key sk-...x9Zq" });
	});

	test("LiteLLM's Key= alias is named before the masked key beside it", () => {
		expect(providerRefusalOf(`429 {"message":"Budget has been exceeded! Key=brian-prs-automation-key (sk-...QwkQ) Current cost: 400.08, Max budget: 400.0","type":"budget_exceeded"}`)).toMatchObject({ key: "brian-prs-automation-key", line: "the model provider answered 429 (budget exceeded) for key brian-prs-automation-key" });
	});

	test("401 and 403 are lasting refusals of the key", () => {
		expect(providerRefusalOf(`401 {"error":{"message":"Authentication Error, Invalid proxy server token passed. key_alias=old-key"}}`)).toMatchObject({ lasting: true, line: "the model provider answered 401 (unauthorized) for key old-key" });
		expect(providerRefusalOf("403 Forbidden")).toMatchObject({ lasting: true, line: "the model provider answered 403 (forbidden)" });
	});

	test("a rate limit, a 500 and a timeout are not lasting, and keep the provider's words", () => {
		expect(providerRefusalOf(`429 {"error":{"message":"Rate limit reached for requests","type":"rate_limit_error"}}`)).toMatchObject({ lasting: false, upstream: false, line: "the model provider answered 429 (rate limited): Rate limit reached for requests" });
		expect(providerRefusalOf(`500 {"error":{"message":"Internal server error"}}`)).toMatchObject({ lasting: false, line: "the model provider answered 500: Internal server error" });
		expect(providerRefusalOf("Request timed out.")).toEqual({ status: null, key: null, lasting: false, upstream: true, routeDown: true, modelMissing: false, retryAfterMs: null, line: "the model provider's call failed: Request timed out." });
	});

	test("upstream trouble is told apart: 5xx, a bad gateway, unavailable, overloaded, a timeout, a refused or reset connection", () => {
		for (const text of [
			`502 {"error":{"message":"litellm.BadGatewayError: Fireworks_aiException - BAD_GATEWAY","type":null,"param":null,"code":"502"}}`,
			"503 Service Unavailable",
			"504 Gateway Timeout",
			`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`,
			"Connection error: read ECONNRESET",
			"connect ECONNREFUSED 127.0.0.1:4000",
			"Upstream connect error: connection reset by peer",
			"The model is temporarily unavailable",
		]) expect(providerRefusalOf(text)).toMatchObject({ lasting: false, upstream: true });
	});

	test("a bad request, a refused key and an over-budget key are never upstream trouble", () => {
		expect(providerRefusalOf(`400 {"error":{"message":"Invalid request: prompt too long"}}`)).toMatchObject({ status: 400, lasting: false, upstream: false });
		expect(providerRefusalOf("401 Unauthorized: the service is unavailable to this key")).toMatchObject({ lasting: true, upstream: false });
		expect(providerRefusalOf(BUDGET_EXCEEDED)).toMatchObject({ lasting: true, upstream: false });
		expect(providerRefusalOf("the agent stopped")).toBeNull();
	});

	test("a refusal of the route, not the request, is routeDown: any 429, 401, 403, 404, and upstream trouble", () => {
		for (const text of [
			`API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account's rate limit."}}`,
			BUDGET_EXCEEDED,
			"401 Unauthorized",
			"403 Forbidden",
			`API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: haiku"}}`,
			"503 Service Unavailable",
		]) expect(providerRefusalOf(text)).toMatchObject({ routeDown: true });
	});

	test("a malformed request is not routeDown", () => {
		expect(providerRefusalOf(`400 {"error":{"message":"Invalid request: prompt too long"}}`)).toMatchObject({ routeDown: false, modelMissing: false });
		expect(providerRefusalOf(`422 {"error":{"message":"Unprocessable entity"}}`)).toMatchObject({ routeDown: false, modelMissing: false });
	});

	test("a 404 on the model, or the model said not found without a status, is a missing model and never upstream", () => {
		expect(providerRefusalOf(`API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: haiku"}}`)).toEqual({ status: 404, key: null, lasting: false, upstream: false, routeDown: true, modelMissing: true, retryAfterMs: null, line: "the model provider answered 404 (model not found): model: haiku" });
		expect(providerRefusalOf("There's an issue with the selected model (haiku). It may not exist or you may not have access to it.")).toMatchObject({ status: null, routeDown: true, modelMissing: true, upstream: false });
	});

	test("a rate limit's retry-after is read in milliseconds, and is null when the provider gives none", () => {
		expect(providerRefusalOf(`429 Too Many Requests retry-after: 30 {"error":{"message":"Rate limited"}}`)).toMatchObject({ retryAfterMs: 30_000, lasting: false, routeDown: true });
		expect(providerRefusalOf(`429 {"error":{"message":"Rate limited","retry_after":12}}`)).toMatchObject({ retryAfterMs: 12_000 });
		expect(providerRefusalOf(`429 {"error":{"message":"Rate limited"}}`)).toMatchObject({ retryAfterMs: null });
	});
});
