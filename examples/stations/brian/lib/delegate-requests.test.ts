
import { describe, expect, test } from "bun:test";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { delegations, launchRequested, type Delegation } from "./delegate-requests";
import type { RequestPass } from "./request-pass";
import type { RosterEntry } from "./worker-roster";

const pass = (kit: RequestTestKit, stationId: string): RequestPass => ({
	tend: { requests: kit.handle(stationId) },
	ctx: { id: stationId, ...kit.props(stationId) },
});

const delegation = (ticket: string): Delegation => ({
	role: "frontline",
	goal: `Build ticket ${ticket}: the thing.\nThe plan is the last spec comment.`,
	refs: [{ kind: "ticket", id: ticket, url: `https://linear.app/the/issue/${ticket}`, target: { station: "backlog", desk: ticket } }],
	workspace: { mode: "isolated", repository: "monorepo", branch: `brian/${ticket.toLowerCase()}` },
});

const entry = (slot: string, sessionId?: string): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "station", stationId: "backlog", goal: "Build" }, supervisor: null, root: slot, goal: "Build", ...(sessionId === undefined ? {} : { sessionId }),
});

describe("a builder asked of Workers", () => {
	test("a station can request a conversation-only Worker without a repository or branch", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const asker = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		const requested: Delegation = { role: "frontline", goal: "Think through the launch", refs: [], workspace: { mode: "conversation" } };
		await asker.open(pass(kit, "backlog"), "start-no-repo", requested);
		const seen: Delegation[] = [];
		await launchRequested(pass(kit, "workers"), async (request) => {
			seen.push(request.input);
			return { slot: "slot-conversation" };
		});
		expect(seen).toEqual([requested]);
		expect(asker.standing(pass(kit, "backlog"), [])).toMatchObject([{ state: "launched", slot: "slot-conversation" }]);
	});
	test("a station names the program, model and thinking level its Worker starts on, and Workers' pass receives exactly those", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const asker = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		const requested: Delegation = { role: "frontline", goal: "Spec THE-4819", refs: [{ kind: "ticket", id: "THE-4819" }], workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-4819" }, program: "claude-code", model: "fable", thinkingLevel: "medium" };
		await asker.open(pass(kit, "backlog"), "night-routed", requested);
		const seen: Delegation[] = [];
		await launchRequested(pass(kit, "workers"), async (request) => {
			seen.push(request.input);
			return { slot: "slot-routed" };
		});
		expect(seen).toEqual([requested]);
	});
	test("a request whose program, model or thinking level is not a word is refused, never launched on a default", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		for (const [id, bad] of [["empty-model", { model: "" }], ["numeric-thinking", { thinkingLevel: 3 }], ["null-program", { program: null }]] as const) {
			await kit.handle("backlog").open({ to: "workers", kind: "delegate", id, input: { role: "frontline", goal: "Build", refs: [], workspace: { mode: "conversation" }, ...bad } });
		}
		let launched = false;
		await launchRequested(pass(kit, "workers"), async () => { launched = true; return { slot: "never" }; });
		expect(launched).toBe(false);
		expect(kit.props("backlog").asked.map((request) => request.outcome)).toMatchObject([
			{ state: "refused", refusal: "Invalid delegate request." },
			{ state: "refused", refusal: "Invalid delegate request." },
			{ state: "refused", refusal: "Invalid delegate request." },
		]);
	});

	test("a conversation-only request cannot smuggle a repository or branch", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		await kit.handle("backlog").open({ to: "workers", kind: "delegate", id: "bad-conversation", input: {
			role: "frontline", goal: "Discuss", refs: [], workspace: { mode: "conversation", repository: "app" },
		} });
		let launched = false;
		await launchRequested(pass(kit, "workers"), async () => { launched = true; return { slot: "never" }; });
		expect(launched).toBe(false);
		expect(kit.props("backlog").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Invalid delegate request." });
	});

	test("the Backlog opens the request; Workers' pass launches it as its own and answers with the slot; the Backlog finds the session through Workers' roster", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const backlog = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		await backlog.open(pass(kit, "backlog"), "start-the-1-a", delegation("THE-1"));
		expect(backlog.standing(pass(kit, "backlog"), [])).toEqual([{ state: "pending", id: "start-the-1-a" }]);

		const launched: Delegation[] = [];
		await launchRequested(pass(kit, "workers"), async (request) => {
			launched.push(request.input);
			return { slot: "slot-1" };
		});
		expect(launched).toEqual([delegation("THE-1")]);
		expect(launched[0]!.refs[0]!.target).toEqual({ station: "backlog", desk: "THE-1" });

		expect(backlog.standing(pass(kit, "backlog"), [entry("slot-1")])).toMatchObject([{ state: "launched", id: "start-the-1-a", slot: "slot-1", entry: { slot: "slot-1" } }]);
		expect(backlog.standing(pass(kit, "backlog"), [entry("slot-1", "sess-9")])).toMatchObject([{ state: "launched", slot: "slot-1", entry: { sessionId: "sess-9" } }]);
		expect(backlog.standing(pass(kit, "backlog"), [])).toMatchObject([{ state: "launched", slot: "slot-1", entry: null }]);
	});

	test("a request opened on this activation stands at once, before the next pass's props carry it", async () => {
		const kit = requestTestKit();
		const backlog = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		const before = pass(kit, "backlog");
		await backlog.open(before, "start-the-3-a", delegation("THE-3"));
		expect(backlog.standing(before, [])).toEqual([{ state: "pending", id: "start-the-3-a" }]);
		expect(backlog.standing(pass(kit, "backlog"), [])).toEqual([{ state: "pending", id: "start-the-3-a" }]);
	});

	test("a launch Workers could not accept answers with the reason, and the next pass launches nothing twice", async () => {
		const kit = requestTestKit();
		const backlog = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		await backlog.open(pass(kit, "backlog"), "start-the-2-a", delegation("THE-2"));
		let launches = 0;
		const launch = async () => { launches += 1; throw new Error("The workflow repository is not managed: nowhere."); };
		await launchRequested(pass(kit, "workers"), launch);
		await launchRequested(pass(kit, "workers"), launch);
		expect(launches).toBe(1);
		expect(backlog.standing(pass(kit, "backlog"), [])).toEqual([{ state: "refused", id: "start-the-2-a", refusal: "The workflow repository is not managed: nowhere." }]);
		const forgetting = pass(kit, "backlog");
		await backlog.forget(forgetting, "start-the-2-a");
		expect(backlog.standing(forgetting, [])).toEqual([]);
		expect(kit.standing).toEqual([]);
	});

	test("a request that does not read as a delegation is refused by Workers, never launched; another station's requests are not the Backlog's to read", async () => {
		const kit = requestTestKit();
		await kit.handle("fixers").open({ to: "workers", kind: "delegate", input: { role: "background", goal: "no" }, id: "odd-1" });
		let launches = 0;
		await launchRequested(pass(kit, "workers"), async () => { launches += 1; return { slot: "never" }; });
		expect(launches).toBe(0);
		expect(kit.props("fixers").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Invalid delegate request." });
		expect(delegations("workers", () => "2026-10-02T12:00:00.000Z").standing(pass(kit, "backlog"), [])).toEqual([]);
	});
	test("a request the person refuses while its Worker launches keeps the person's refusal; the pass goes on to the next, and one refused before its turn is never launched", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const backlog = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		await backlog.open(pass(kit, "backlog"), "start-the-1-a", delegation("THE-1"));
		await backlog.open(pass(kit, "backlog"), "start-the-2-a", delegation("THE-2"));
		await backlog.open(pass(kit, "backlog"), "start-the-3-a", delegation("THE-3"));
		const launched: string[] = [];
		const unwanted = await launchRequested(pass(kit, "workers"), async (request) => {
			launched.push(request.id);
			if (request.id === "start-the-1-a") {
				await kit.person().settle({ id: "start-the-1-a", refusal: "Not this week." });
				await kit.person().settle({ id: "start-the-2-a", refusal: "Nor this." });
			}
			return { slot: `slot-${request.id}` };
		});
		expect(launched).toEqual(["start-the-1-a", "start-the-3-a"]);
		expect(unwanted).toEqual([{ id: "start-the-1-a", slot: "slot-start-the-1-a", refusal: "Not this week." }]);
		expect(backlog.standing(pass(kit, "backlog"), []).map((standing) => [standing.id, standing.state])).toEqual([["start-the-1-a", "refused"], ["start-the-2-a", "refused"], ["start-the-3-a", "launched"]]);
	});

	test("a request the person drops while its Worker launches answers that Worker too, with no refusal to quote", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const backlog = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		await backlog.open(pass(kit, "backlog"), "start-the-4-a", delegation("THE-4"));
		const unwanted = await launchRequested(pass(kit, "workers"), async (request) => {
			await kit.person().forget({ id: request.id });
			return { slot: "slot-4" };
		});
		expect(unwanted).toEqual([{ id: "start-the-4-a", slot: "slot-4", refusal: null }]);
		expect(kit.standing).toEqual([]);
	});

	test("two passes that both read a request pending answer it once: the later answer is a no-op, not a refusal, and the rest of the pass goes on (WC-13)", async () => {
		const kit = requestTestKit({ stations: ["backlog", "workers"] });
		const asker = delegations("workers", () => "2026-10-02T12:00:00.000Z");
		await asker.open(pass(kit, "backlog"), "start-b-1-a", delegation("ONE-1"));
		await asker.open(pass(kit, "backlog"), "start-b-2-a", delegation("ONE-2"));
		const slowPass = pass(kit, "workers");
		const fastPass = pass(kit, "workers");
		let release = () => {};
		const held = new Promise<void>((resolve) => { release = resolve; });
		const launched: string[] = [];
		const launch = async (request: { id: string }) => { launched.push(request.id); return { slot: `slot-${request.id}` }; };
		const slow = launchRequested(slowPass, async (request) => { await held; return launch(request); });
		expect(await launchRequested(fastPass, launch)).toEqual([]);
		release();
		expect(await slow).toEqual([]);
		expect(asker.standing(pass(kit, "backlog"), []).map((standing) => [standing.id, standing.state])).toEqual([["start-b-1-a", "launched"], ["start-b-2-a", "launched"]]);
		expect(launched).toEqual(["start-b-1-a", "start-b-2-a", "start-b-1-a"]);
	});
});
