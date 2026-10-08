import { afterEach, describe, expect, test } from "bun:test";

import { isLead, LEAD_ACTIONS, leadBrief, leadGrants, leadHandOn, leadOf, leadRefs, overviewOf, lastWordOf, VIA_LEAD } from "./lead";
import { attentionOf } from "./page";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type WorldPull } from "./testing/world";

const said = (role: "user" | "agent", text: string) => ({ item: { role, parts: [{ kind: "text" as const, text }] } });
const mail = (text: string) => said("user", `[tend mail]\nfrom station prs · message 3\n\n${text}`);

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (prs: WorldPull[]): Promise<Tend> => {
	const tend = await tendOf({ prs });
	stands.push(tend);
	return tend;
};

describe("the lead is one conversation the PRs station owns", () => {
	test("its ref marks it, and only the session wearing it is the lead", () => {
		const sessions = [{ id: "lead-1", refs: leadRefs() }, { id: "fixer", refs: [{ kind: "pr", id: "#412" }] }];
		expect(isLead(sessions[0]!)).toBe(true);
		expect(isLead(sessions[1]!)).toBe(false);
		expect(leadOf({ kind: "agent", sessionId: "lead-1" }, sessions)).toBe("lead-1");
		expect(leadOf({ kind: "agent", sessionId: "fixer" }, sessions)).toBeNull();
		expect(leadOf({ kind: "user" }, sessions)).toBeNull();
	});

	test("it is granted the PR presses and the two reads, never the switches, a worker's report or babysit", () => {
		expect(leadGrants("lead-1", "prs")).toEqual([
			{ operations: LEAD_ACTIONS.map((action) => `actions.prs.${action}`), resources: ["@action"] },
			{ operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: ["lead-1"] },
			{ operations: ["sessions.await"], resources: ["@tool"] },
		]);
		expect([...LEAD_ACTIONS].sort()).toEqual(["answer", "auto-merge", "close", "discard", "fix", "inspect", "mute", "overview", "post", "push", "refresh", "review", "send", "send-review", "set-draft", "stop", "unmute"]);
	});

	test("its brief names its reads and presses, says it acts only on Brian's word, and carries no number a fence could mistake for his", () => {
		const brief = leadBrief("prs");
		for (const action of LEAD_ACTIONS) expect(brief).toContain(`actions.prs.${action}`);
		expect(brief).toContain("only when Brian tells you to");
		expect(brief).not.toMatch(/\d/);
	});
});

describe("Brian's word", () => {
	test("is his newest typed message: the lead's own words and mail delivered to it are not his", () => {
		expect(lastWordOf([said("user", "push 412"), said("agent", "Pushing 412."), mail("CI went green on 418")])).toBe("push 412");
		expect(lastWordOf([said("user", "post the review on 3462"), said("user", "and then 418")])).toBe("and then 418");
		expect(lastWordOf([said("agent", "hello")])).toBeNull();
	});

	test("naming the PR makes the lead's press Brian's own, its words marked as relayed by the lead", () => {
		const hand = leadHandOn({ number: 412, isAdr: false }, "push #412 please");
		expect(hand.kind).toBe("user");
		expect(hand.said("rebase onto main")).toBe(`${VIA_LEAD} rebase onto main`);
		expect(leadHandOn({ number: 412, isAdr: false }, "412 and 418 can go").kind).toBe("user");
	});

	test("a word that does not name the PR refuses, and a number is matched whole", () => {
		expect(() => leadHandOn({ number: 412, isAdr: false }, "push 4120")).toThrow("Brian has not named #412");
		expect(() => leadHandOn({ number: 412, isAdr: false }, "push 1412")).toThrow("Brian has not named #412");
		expect(() => leadHandOn({ number: 412, isAdr: false }, null)).toThrow("Brian has not named #412");
	});

	test("on an ADR PR the lead stays an agent: Push and words there are Brian's own", () => {
		const hand = leadHandOn({ number: 7, isAdr: true }, "push 7");
		expect(hand.kind).toBe("agent");
		expect(() => hand.said("ship it")).toThrow("ADR");
	});
});

describe("the lead's press is the same press", () => {
	test("Push on Brian's word tells the fixer to push, as his own Push does", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "resting", role: "fix" }, landing: { by: "fix", land: false, why: "held for your eyes", heldFor: ["bigger-than-ask"] } } }]);
		const hand = leadHandOn({ number: 412, isAdr: false }, "push 412");
		await tend.press.push(412, hand.kind);
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: "Push it.", from: "station" }]);
	});

	test("words to a worker reach it in Brian's voice, marked as relayed", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "running", role: "fix" } } }]);
		const hand = leadHandOn({ number: 412, isAdr: false }, "tell 412 to rebase");
		await tend.press.talk(412, hand.said("rebase onto main"), hand.kind);
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: `${VIA_LEAD} rebase onto main`, from: "user" }]);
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
		const fixing = overview.find((pr) => pr.number === 412)!;
		const row = rows.find((candidate) => candidate.number === 412)!;
		expect(fixing).toMatchObject({ title: "the registry", isMine: true, attention: attentionOf(row), plate: row.plate, headline: row.headline, press: row.press, ticket: row.ticket, project: row.project, isLanding: row.isLanding, workers: [{ lane: "fix", sessionId: "fixer-412", running: true }] });
		expect(overview.find((pr) => pr.number === 3462)).toMatchObject({ isMine: false, workers: [] });
	});
});
