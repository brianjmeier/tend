import { UNSPLIT } from "./testing/side"
import { FIXERS, REVIEWERS } from "./side"
import { afterEach, describe, expect, test } from "bun:test";

import { handOn, speakable } from "../lead";
import { overviewOf, prsLead, prSubject, PR_FACTS } from "./lead";
import { STATION_LEAD_ON_PROJECTS } from "../projects/peer-guidance";
import { R16_DRIVES_WORK } from "../../testing/r16-fence";
import { NO_MONITORS } from "../../testing/monitors";
import { ungrantedActions } from "../lead-grants";
import { attentionOf } from "./page";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type WorldPull } from "./testing/world";

const WATCH = { root: "/no-watches", facts: { subject: "pull request", facts: PR_FACTS, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" };

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (prs: WorldPull[]): Promise<Tend> => {
	const tend = await tendOf({ prs });
	stands.push(tend);
	return tend;
};
const brian = (word: string, pr: { number: number; isAdr: boolean }) => handOn(prSubject({ ...pr, callsigns: [] }), [word]);

describe("the Fixers lead", () => {
	test("keeps the ref it shipped with and wears no shared leads ref, and holds every PR press and the three reads, never a worker's report or babysit", () => {
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).refs()).toEqual([{ kind: "fixers-lead", id: "lead" }]);
		expect([...UNSPLIT.lead.actions].sort()).toEqual(["answer", "auto-merge", "block", "choose", "clearReviewerRule", "close", "delegateLease", "discard", "dismissFindings", "explain", "finishPreview", "fix", "fixing", "followups", "inspectPr", "leases", "mergeRules", "mute", "overview", "post", "previewAsk", "push", "reassignLease", "rebase", "refile", "refresh", "releaseLease", "requestReview", "resolveCodeRabbit", "review", "reviewing", "ruleMet", "send", "set-draft", "setReviewerRule", "setRulings", "settleEffect", "squash", "startPreview", "stop", "to-workers", "unblock", "unmute", "verdict", "watchPrs"]);
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).grants("lead-1")[0]!.operations).toEqual(expect.arrayContaining([...UNSPLIT.lead.actions.map((action) => `actions.fixers.${action}`), "actions.backlog.collaborate"]));
	});

	test("holds releaseLease and delegateLease, so it hands on a lease Brian gave to Pull Requests as its skill says", () => {
		expect(UNSPLIT.lead.actions).toContain("releaseLease");
		expect(UNSPLIT.lead.actions).toContain("delegateLease");
	});

	test("is granted every action its skill names, in every section", () => {
		expect(ungrantedActions(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS))).toEqual([]);
	});

	test("holds watchPrs and the timers every lead holds, and its skill points CI and review-bot waits at watchPrs", () => {
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).grants("lead-1")[0]!.operations).toEqual(expect.arrayContaining(["actions.fixers.watchPrs", "actions.fixers.wakeAt", "actions.fixers.listMonitors", "actions.fixers.removeMonitor"]));
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill).toContain("Use it, not `watch`, for CI and review-bot conditions.");
	});

	test("holds resolveCodeRabbit, never the general comment", () => {
		expect(UNSPLIT.lead.actions).toContain("resolveCodeRabbit");
		expect(UNSPLIT.lead.actions).not.toContain("comment" as never);
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).grants("lead-1")[0]!.operations).not.toContain("actions.fixers.comment");
	});

	test("its skill shows a new-head watch that asks CodeRabbit to resolve, and says requestReview acts only on reviewers Brian chose", () => {
		const skill = prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain('{name, prs: ["3580", "3997"], require: ["new-head"], then: {kind: "act", action: "actions.fixers.resolveCodeRabbit", input: {}}}');
		expect(skill).not.toContain("actions.fixers.comment");
		expect(skill).toContain("`actions.fixers.requestReview` is a watch's act only when Brian chose those reviewers");
		expect(skill).toContain("one action per watch");
	});

	test("its skill names every read and press", () => {
		for (const side of [FIXERS, REVIEWERS]) for (const action of side.lead.actions) expect(prsLead(side, side.name, WATCH, NO_MONITORS).skill).toContain(`actions.${side.name}.${action}`);
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill).toContain("actions.backlog.collaborate");
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill).toContain(STATION_LEAD_ON_PROJECTS);
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill).not.toMatch(R16_DRIVES_WORK);
		expect(prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill).toContain("use your program's own Slack plugin or MCP tool directly");
	});

	test("Brian names a PR by its number, matched whole", () => {
		expect(brian("push #412 please", { number: 412, isAdr: false }).kind).toBe("user");
		expect(() => brian("push 4120", { number: 412, isAdr: false })).toThrow("Brian has not named #412");
	});

	test("Brian may name a PR by one of its workers' callsigns too", () => {
		expect(handOn(prSubject({ number: 412, isAdr: false, callsigns: ["amber-otter"] }), ["tell @amber-otter to rebase"]).kind).toBe("user");
	});

	test("on an ADR PR the lead stays an agent: Push and words there are Brian's own", () => {
		const hand = brian("push 7", { number: 7, isAdr: true });
		expect(hand.kind).toBe("agent");
		expect(() => speakable(hand, "ship it")).toThrow("adr label");
	});

	test("an ADR refusal names the adr label as its reason", () => {
		expect(brian("push 4062", { number: 4062, isAdr: true }).reserved).toBe("#4062 has the adr label, so its worker's words and its Push are Brian's own, from its desk.");
	});

	test("its skill reports a refused press as refused, with Brian's next step, never as work started", () => {
		const skill = prsLead(UNSPLIT, "fixers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain("A press is done only when its answer says so.");
		expect(skill).toContain("Tell Brian a refused press was refused, with its reason and what he must do instead: on an ADR PR, push from that PR's desk.");
		expect(skill).toContain("Never report work as started from the press alone.");
	});
});

describe("the lead's press is the same press", () => {
	test("Push on Brian's word tells the fixer to push, as his own Push does", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "resting", role: "fix" }, landing: { by: "fix", land: false, why: "held for your eyes", heldFor: ["bigger-than-ask"] } } }]);
		await tend.press.push(412, brian("push 412", { number: 412, isAdr: false }).kind);
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: "Push it.", from: "station" }]);
	});

	test("words the lead speaks to a worker reach it in the lead's own voice", async () => {
		const tend = await standing([{ number: 412, author: ME, remembered: { session: { id: "fixer-412", state: "running", role: "fix" } } }]);
		await tend.press.talk(412, "rebase onto main", "lead");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "spoken")).toMatchObject([{ session: "fixer-412", words: "rebase onto main", from: "agent" }]);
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
