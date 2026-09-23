/**
 * A context's last word on what waits for it: a request of a kind none of
 * its protocols reads is refused, saying so, so a stray ask never holds the
 * context's room for good. The daemon is tend/testing's request kit.
 */

import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";

import { answerFor, refuseUnread, type RequestPass } from "./request-pass";

const pass = (kit: ReturnType<typeof requestTestKit>, contextId: string): RequestPass => ({
	tend: { requests: kit.handle(contextId) },
	ctx: { id: contextId, ...kit.props(contextId) },
});

describe("what a context does not read", () => {
	test("is refused in one line, and what it reads is left to its protocols", async () => {
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		await kit.handle("backlog").open({ to: "workers", kind: "delegate", input: {}, id: "read" });
		await kit.handle("backlog").open({ to: "workers", kind: "x", input: {}, id: "stray" });
		await refuseUnread(pass(kit, "workers"), ["delegate"], "Workers");
		expect(kit.props("workers").requests.map((request) => request.id)).toEqual(["read"]);
		expect(kit.props("backlog").asked.find((request) => request.id === "stray")!.outcome).toMatchObject({
			state: "refused",
			refusal: "Workers reads no x requests.",
			by: { kind: "context", contextId: "workers" },
		});
	});

	test("an error's several lines become the one line the verb takes", () => {
		expect(answerFor({ refusal: "No machine\n  is free." })).toEqual({ refusal: "No machine is free." });
		expect(answerFor({ result: { slot: "a" } })).toEqual({ result: { slot: "a" } });
	});
});
