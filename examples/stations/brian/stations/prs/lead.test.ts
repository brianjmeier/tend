import { afterEach, describe, expect, test } from "bun:test";

import { handOn, viaOf } from "./lib/lead";
import { LEAD_ACTIONS, LEAD_NAME, overviewOf, prsLead, prSubject } from "./lead";
import { attentionOf } from "./page";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type WorldPull } from "./testing/world";

const NO_RELAYS = { note: async () => {} };

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (prs: WorldPull[]): Promise<Tend> => {
	const tend = await tendOf({ prs });
	stands.push(tend);
	return tend;
};
const brian = (word: string, pr: { number: number; isAdr: boolean }) => handOn(prSubject({ ...pr, callsigns: [] }), [word], LEAD_NAME);

describe("the PRs lead", () => {
	test("keeps the ref it shipped with, and holds every PR press and the three reads, never a worker's report or babysit", () => {
		expect(prsLead("prs", NO_RELAYS).refs()).toEqual([{ kind: "prs-lead", id: "lead" }]);
		expect([...LEAD_ACTIONS].sort()).toEqual(["answer", "auto-merge", "choose", "close", "discard", "explain", "fix", "fixing", "inspectPr", "mute", "overview", "post", "push", "rebase", "reconcile", "refresh", "review", "reviewing", "send", "set-draft", "squash", "stop", "to-workers", "unmute"]);
		expect(prsLead("prs", NO_RELAYS).grants("lead-1")[0]!.operations).toEqual(expect.arrayContaining([...LEAD_ACTIONS.map((action) => `actions.prs.${action}`), "actions.backlog.collaborate"]));
	});

	test("its skill names every read and press", () => {
		for (const action of LEAD_ACTIONS) expect(prsLead("prs", NO_RELAYS).skill).toContain(`actions.prs.${action}`);
		expect(prsLead("prs", NO_RELAYS).skill).toContain("actions.backlog.collaborate");
		expect(prsLead("prs", NO_RELAYS).skill).toContain("use your program's own Slack plugin or MCP tool directly");
	});

	test("Brian names a PR by its number, matched whole", () => {
		expect(brian("push #412 please", { number: 412, isAdr: false }).kind).toBe("user");
		expect(() => brian("push 4120", { number: 412, isAdr: false })).toThrow("Brian has not named #412");
	});

	test("Brian may name a PR by one of its workers' callsigns too", () => {
		expect(handOn(prSubject({ number: 412, isAdr: false, callsigns: ["amber-otter"] }), ["tell @amber-otter to rebase"], LEAD_NAME).kind).toBe("user");
	});

	test("on an ADR PR the lead stays an agent: Push and words there are Brian's own", () => {
		const hand = brian("push 7", { number: 7, isAdr: true });
		expect(hand.kind).toBe("agent");
		expect(() => hand.said("ship it")).toThrow("ADR");
	});
});

describe("the lead's press is the same press", () => {
	test("Push on Brian's word tells the fixer to push, as his own Push does", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "resting", role: "fix" }, landing: { by: "fix", land: false, why: "held for your eyes", heldFor: ["bigger-than-ask"] } } }]);
		await tend.press.push(412, brian("push 412", { number: 412, isAdr: false }).kind);
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: "Push it.", from: "station" }]);
	});

	test("words to a worker reach it in Brian's voice, marked as relayed", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "running", role: "fix" } } }]);
		const hand = brian("tell 412 to rebase", { number: 412, isAdr: false });
		await tend.press.talk(412, hand.said("rebase onto main"), hand.kind);
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: `${viaOf(LEAD_NAME)} rebase onto main`, from: "user" }]);
	});
});

describe("the overview", () => {
	test("is every row as the page shows it, with the workers on each PR", async () => {
		const tend = await standing([
			{ number: 412, title: "the registry", author: ME, remembered: { session: { id: "fixer-412", state: "running", role: "fix" } } },
			{ number: 3462, title: "drop the banners", requestedReviewers: [ME] },
		]);
		const rows = tend.store().rows();
		const overview = overviewOf(rows, (pr) => tend.store().read().memories.get(pr));
		expect(overview.map((pr) => pr.number).sort((a, b) => a - b)).toEqual([412, 3462]);
		const row = rows.find((candidate) => candidate.number === 412)!;
		expect(overview.find((pr) => pr.number === 412)).toMatchObject({ title: "the registry", isMine: true, attention: attentionOf(row), plate: row.plate, headline: row.headline, press: row.press, ticket: row.ticket, project: row.project, isLanding: row.isLanding, workers: [{ lane: "fix", sessionId: "fixer-412", running: true }] });
		expect(overview.find((pr) => pr.number === 3462)).toMatchObject({ isMine: false, workers: [] });
	});
});
