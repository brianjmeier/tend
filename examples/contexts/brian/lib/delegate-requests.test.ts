/**
 * How the Backlog gets a builder without ever calling Workers: it opens a
 * delegate request to Workers; Workers' pass launches the Worker as its own
 * and answers with the slot; the Backlog reads the slot back and finds the
 * session on Workers' roster. A launch that fails answers with the reason; a
 * request that does not read as a delegation is refused, not skipped. The
 * requests are Tend's (tend/testing's request kit stands for the daemon),
 * reached through the setup's adapter.
 */

import { describe, expect, test } from "bun:test";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { delegations, launchRequested, type Delegation } from "./delegate-requests";
import { requests, type RequestSource } from "./requests";
import type { RosterEntry } from "./worker-roster";

/** One context's pass: its verbs and its props as of now; no old queue on disk. */
const pass = (kit: RequestTestKit, contextId: string): RequestSource => ({
	tend: { requests: kit.handle(contextId) },
	ctx: { id: contextId, ...kit.props(contextId) },
	root: "/nonexistent/tend-requests",
});
/** Workers' inbox for one pass of `contextId`. */
const inboxOf = (kit: RequestTestKit, contextId: string) => requests("workers", pass(kit, contextId));

const delegation = (ticket: string): Delegation => ({
	role: "frontline",
	goal: `Build ticket ${ticket}: the thing.\nThe plan is the last spec comment.`,
	refs: [{ kind: "ticket", id: ticket, url: `https://linear.app/the/issue/${ticket}`, target: { context: "backlog", desk: ticket } }],
	workspace: { mode: "isolated", repository: "monorepo", branch: `brian/${ticket.toLowerCase()}` },
});

const entry = (slot: string, sessionId?: string): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "context", contextId: "backlog", goal: "Build" }, supervisor: null, root: slot, goal: "Build", ...(sessionId === undefined ? {} : { sessionId }),
});

describe("a builder asked of Workers", () => {
	test("the Backlog opens the request; Workers' pass launches it as its own and answers with the slot; the Backlog finds the session through Workers' roster", async () => {
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		const asking = inboxOf(kit, "backlog");
		const backlog = delegations(asking, "backlog");
		backlog.open("start-the-1-a", delegation("THE-1"));
		expect(backlog.standing([])).toEqual([{ state: "pending", id: "start-the-1-a" }]);
		await asking.flush();

		const launched: Delegation[] = [];
		const answering = inboxOf(kit, "workers");
		await launchRequested(answering, async (request) => {
			launched.push(request.input);
			return { slot: "slot-1" };
		});
		await answering.flush();
		expect(launched).toEqual([delegation("THE-1")]);
		expect(launched[0]!.refs[0]!.target).toEqual({ context: "backlog", desk: "THE-1" });

		const later = delegations(inboxOf(kit, "backlog"), "backlog");
		expect(later.standing([entry("slot-1")])).toMatchObject([{ state: "launched", id: "start-the-1-a", slot: "slot-1", entry: { slot: "slot-1" } }]);
		expect(later.standing([entry("slot-1", "sess-9")])).toMatchObject([{ state: "launched", slot: "slot-1", entry: { sessionId: "sess-9" } }]);
		expect(later.standing([])).toMatchObject([{ state: "launched", slot: "slot-1", entry: null }]);
	});

	test("a launch Workers could not accept answers with the reason, and the next pass launches nothing twice", async () => {
		const kit = requestTestKit();
		const asking = inboxOf(kit, "backlog");
		delegations(asking, "backlog").open("start-the-2-a", delegation("THE-2"));
		await asking.flush();
		let launches = 0;
		const launch = async () => { launches += 1; throw new Error("The workflow repository is not managed: nowhere."); };
		for (let tick = 0; tick < 2; tick += 1) {
			const answering = inboxOf(kit, "workers");
			await launchRequested(answering, launch);
			await answering.flush();
		}
		expect(launches).toBe(1);
		const reading = inboxOf(kit, "backlog");
		const backlog = delegations(reading, "backlog");
		expect(backlog.standing([])).toEqual([{ state: "refused", id: "start-the-2-a", refusal: "The workflow repository is not managed: nowhere." }]);
		backlog.forget("start-the-2-a");
		expect(backlog.standing([])).toEqual([]);
		await reading.flush();
		expect(kit.standing).toEqual([]);
	});

	test("a request that does not read as a delegation is refused by Workers, never launched; another context's requests are not the Backlog's to read", async () => {
		const kit = requestTestKit();
		const prs = inboxOf(kit, "prs");
		prs.open("delegate", { role: "background", goal: "no" }, { id: "odd-1", from: "prs" });
		await prs.flush();
		let launches = 0;
		const workers = inboxOf(kit, "workers");
		await launchRequested(workers, async () => { launches += 1; return { slot: "never" }; });
		await workers.flush();
		expect(launches).toBe(0);
		expect(inboxOf(kit, "prs").status("odd-1")?.outcome).toMatchObject({ state: "refused", refusal: "Invalid delegate request." });
		expect(delegations(inboxOf(kit, "backlog"), "backlog").standing([])).toEqual([]);
	});
	test("two ticks that both read a request pending answer it once: the later answer is a no-op, not a refusal, and the rest of the tick goes on (WC-13)", async () => {
		const inbox = requests("workers", { root: root() });
		const day = delegations(inbox, "day");
		day.open("start-b-1-a", delegation("ONE-1"));
		day.open("start-b-2-a", delegation("ONE-2"));
		let release = () => {};
		const held = new Promise<void>((resolve) => { release = resolve; });
		const launched: string[] = [];
		const launch = async (request: { id: string }) => { launched.push(request.id); return { slot: `slot-${request.id}` }; };
		const slow = launchRequested(inbox, async (request) => { await held; return launch(request); });
		await launchRequested(inbox, launch);
		release();
		await slow;
		expect(day.standing([]).map((standing) => [standing.id, standing.state])).toEqual([["start-b-1-a", "launched"], ["start-b-2-a", "launched"]]);
		expect(launched).toEqual(["start-b-1-a", "start-b-2-a", "start-b-1-a"]);
	});
});
