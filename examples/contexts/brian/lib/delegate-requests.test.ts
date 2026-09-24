/**
 * How the Backlog gets a builder without ever calling Workers: it opens a
 * delegate request in Workers' inbox; Workers' tick launches the Worker as
 * its own and answers with the slot; the Backlog reads the slot back and
 * finds the session on Workers' roster. A launch that fails answers with
 * the reason; a request that does not read as a delegation is refused, not
 * skipped.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { delegations, launchRequested, type Delegation } from "./delegate-requests";
import { requests } from "./requests";
import type { RosterEntry } from "./worker-roster";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const root = (): string => {
	const path = mkdtempSync(join(tmpdir(), "tend-delegate-"));
	garbage.push(path);
	return path;
};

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
	test("the Backlog opens the request; Workers' tick launches it as its own and answers with the slot; the Backlog finds the session through Workers' roster", async () => {
		const state = root();
		const backlog = delegations(requests("workers", { root: state }), "backlog");
		backlog.open("start-the-1-a", delegation("THE-1"));
		expect(backlog.standing([])).toEqual([{ state: "pending", id: "start-the-1-a" }]);

		const launched: Delegation[] = [];
		await launchRequested(requests("workers", { root: state }), async (request) => {
			launched.push(request.input);
			return { slot: "slot-1" };
		});
		expect(launched).toEqual([delegation("THE-1")]);
		expect(launched[0]!.refs[0]!.target).toEqual({ context: "backlog", desk: "THE-1" });

		expect(backlog.standing([entry("slot-1")])).toMatchObject([{ state: "launched", id: "start-the-1-a", slot: "slot-1", entry: { slot: "slot-1" } }]);
		expect(backlog.standing([entry("slot-1", "sess-9")])).toMatchObject([{ state: "launched", slot: "slot-1", entry: { sessionId: "sess-9" } }]);
		expect(backlog.standing([])).toMatchObject([{ state: "launched", slot: "slot-1", entry: null }]);
	});

	test("a launch Workers could not accept answers with the reason, and the next tick launches nothing twice", async () => {
		const state = root();
		const backlog = delegations(requests("workers", { root: state }), "backlog");
		backlog.open("start-the-2-a", delegation("THE-2"));
		let launches = 0;
		const launch = async () => { launches += 1; throw new Error("The workflow repository is not managed: nowhere."); };
		await launchRequested(requests("workers", { root: state }), launch);
		await launchRequested(requests("workers", { root: state }), launch);
		expect(launches).toBe(1);
		expect(backlog.standing([])).toEqual([{ state: "refused", id: "start-the-2-a", refusal: "The workflow repository is not managed: nowhere." }]);
		backlog.forget("start-the-2-a");
		expect(backlog.standing([])).toEqual([]);
	});

	test("a request that does not read as a delegation is refused by Workers, never launched; another context's requests are not the Backlog's to read", async () => {
		const state = root();
		const inbox = requests("workers", { root: state });
		inbox.open("delegate", { role: "background", goal: "no" }, { id: "odd-1", from: "prs" });
		let launches = 0;
		await launchRequested(inbox, async () => { launches += 1; return { slot: "never" }; });
		expect(launches).toBe(0);
		expect(inbox.status("odd-1")?.outcome).toMatchObject({ state: "refused", refusal: "Invalid delegate request." });
		expect(delegations(inbox, "backlog").standing([])).toEqual([]);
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
