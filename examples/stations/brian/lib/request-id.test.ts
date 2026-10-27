import { describe, expect, test } from "bun:test";
import { REQUEST_ID_PATTERN } from "tend";

import { requestIdFrom } from "./request-id";

describe("a request id built from parts", () => {
	test("an ISO time becomes a valid id", () => {
		const id = requestIdFrom("lease-wrote", 3995, "ready", "2026-10-27T14:53:29.123Z");
		expect(id).toMatch(REQUEST_ID_PATTERN);
		expect(id).toBe("lease-wrote-3995-ready-2026-10-27T14-53-29.123Z");
	});

	test("spaces, hashes and colons become dashes", () => {
		expect(requestIdFrom("gate-lifted", 12, "attack #2", "a:b")).toBe("gate-lifted-12-attack--2-a-b");
	});

	test("an id over 128 characters is cut to 128 or less and two long inputs stay different", () => {
		const one = requestIdFrom("watch", "x".repeat(200), "1");
		const two = requestIdFrom("watch", "x".repeat(200), "2");
		expect(one.length).toBeLessThanOrEqual(128);
		expect(one).toMatch(REQUEST_ID_PATTERN);
		expect(two).toMatch(REQUEST_ID_PATTERN);
		expect(one).not.toBe(two);
	});

	test("the same input always gives the same id", () => {
		const long = ["lease-granted", 1, "y".repeat(300)] as const;
		expect(requestIdFrom(...long)).toBe(requestIdFrom(...long));
		expect(requestIdFrom("a", "b:c")).toBe(requestIdFrom("a", "b:c"));
	});
});
