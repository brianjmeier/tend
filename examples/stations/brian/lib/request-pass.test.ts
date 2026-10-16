
import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";

import { answerFor, refuseUnread, settleOnce, type RequestPass } from "./request-pass";

const pass = (kit: ReturnType<typeof requestTestKit>, stationId: string): RequestPass => ({
	tend: { requests: kit.handle(stationId) },
	ctx: { id: stationId, ...kit.props(stationId) },
});

describe("what a station does not read", () => {
	test("is refused in one line, and what it reads is left to its protocols", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		await kit.handle("backlog").open({ to: "workers", kind: "delegate", input: {}, id: "read" });
		await kit.handle("backlog").open({ to: "workers", kind: "x", input: {}, id: "stray" });
		await refuseUnread(pass(kit, "workers"), ["delegate"], "Workers");
		expect(kit.props("workers").requests.map((request) => request.id)).toEqual(["read"]);
		expect(kit.props("backlog").asked.find((request) => request.id === "stray")!.outcome).toMatchObject({
			state: "refused",
			refusal: "Workers reads no x requests.",
			by: { kind: "station", stationId: "workers" },
		});
	});

	test("a request the person refused while the station worked on it keeps the person's answer: the station's is dropped, not thrown, and the rest goes on", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		await kit.handle("backlog").open({ to: "workers", kind: "x", input: {}, id: "refused" });
		await kit.handle("backlog").open({ to: "workers", kind: "x", input: {}, id: "stray" });
		const stale = pass(kit, "workers");
		await kit.person().settle({ id: "refused", refusal: "Not now." });
		expect(await settleOnce(stale.tend.requests, "refused", { result: { slot: "a" } })).toBe(false);
		expect(kit.props("backlog").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Not now.", by: { kind: "user" } });
		await refuseUnread(stale, [], "Workers");
		expect(kit.props("backlog").asked[1]!.outcome).toMatchObject({ state: "refused", refusal: "Workers reads no x requests." });
	});

	test("a settle that fails with the request still waiting is thrown", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		await kit.handle("backlog").open({ to: "workers", kind: "x", input: {}, id: "waiting" });
		const gone = { ...kit.handle("workers"), settle: async () => { throw new Error("The daemon is gone."); } };
		await expect(settleOnce(gone, "waiting", { result: {} })).rejects.toThrow("The daemon is gone.");
		expect(await settleOnce(kit.handle("workers"), "waiting", { result: {} })).toBe(true);
	});

	test("an error's several lines become the one line the verb takes", () => {
		expect(answerFor({ refusal: "No machine\n  is free." })).toEqual({ refusal: "No machine is free." });
		expect(answerFor({ result: { slot: "a" } })).toEqual({ result: { slot: "a" } });
	});

	test("a refusal too long for one line keeps what failed and how it ended", () => {
		const { refusal } = answerFor({ refusal: `The database failed to start: ${"pulling ".repeat(300)}ERROR: the migration failed.` }) as { refusal: string };
		expect(refusal).toStartWith("The database failed to start: pulling");
		expect(refusal).toEndWith("ERROR: the migration failed.");
		expect(refusal).toContain("…");
		expect(refusal.length).toBe(1_000);
	});
});
