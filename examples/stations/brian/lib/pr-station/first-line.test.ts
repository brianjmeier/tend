import { afterEach, describe, expect, test } from "bun:test";

import { commitsOnlyRefOf } from "../commits-only";
import { reportOf, reportOnto, reportRefusalOf, ReportRefused } from "./report";
import { tendOf, type Tend } from "./testing/tend";
import { ME, type WorldPull } from "./testing/world";
import { EMPTY_MEMORY, NO_CLIMB, type PullRequest } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world";
import { factsOf } from "./testing/board";

const HEAD = "a".repeat(40);
const stands: Tend[] = [];
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose(); });
const standing = async (prs: WorldPull[]): Promise<Tend> => {
	const tend = await tendOf({ switches: { fixing: "on" }, prs });
	stands.push(tend);
	return tend;
};
const red = (number: number): WorldPull => ({ number, author: ME, ci: "failing", failingChecks: ["unit"] });
const pr = (number: number): PullRequest => ({ gh: factsOf({ number, author: ME }, { prs: [{ number, author: ME }] }), memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS });
const standingOf = () => ({ actions: { refuse: async () => {} } });
const station = (isCommitsOnly: boolean) => ({ canGuide: true, askDrawn: () => Promise.resolve(true), isCommitsOnly });

describe("a first-line fixer's two reports", () => {
	test("committed names the full commit and what it did; escalate names what it tried and why it stopped", () => {
		expect(reportOf({ kind: "committed", head: HEAD, summary: "guarded the empty split" }, "fix")).toEqual({ kind: "committed", head: HEAD, summary: "guarded the empty split" });
		expect(reportOf({ kind: "escalate", tried: "rebased twice", why: "the migration order is a design call" }, "fix")).toEqual({ kind: "escalate", tried: "rebased twice", why: "the migration order is a design call" });
		expect(() => reportOf({ kind: "committed", head: "abc1234", summary: "s" }, "fix")).toThrow("the full 40-character commit id");
		expect(() => reportOf({ kind: "committed", head: HEAD }, "fix")).toThrow("needs `summary`");
		expect(() => reportOf({ kind: "escalate", why: "w" }, "fix")).toThrow("needs `tried`");
		expect(() => reportOf({ kind: "escalate", tried: "t" }, "fix")).toThrow("needs `why`");
	});

	test("only the fix lane files them", () => {
		for (const report of [{ kind: "committed" as const, head: HEAD, summary: "s" }, { kind: "escalate" as const, tried: "t", why: "w" }]) {
			expect(reportRefusalOf(pr(1), "fix", report)).toBeNull();
			expect(reportRefusalOf(pr(1), "review", report)).toBe(`cannot file ${report.kind} from the review assignment`);
		}
	});
});

describe("a session wearing commits-only cannot push through its report", () => {
	test("pushed, ready and a question offering push are refused from it; committed is not", async () => {
		const refusedFrom = async (input: Parameters<typeof reportOnto>[2]) => reportOnto(standingOf(), 1, input, "fix", station(true));
		await expect(refusedFrom({ kind: "pushed", head: HEAD, summary: "s", why: "w" })).rejects.toThrow("cannot file pushed: the station pushes this fix after a second pass");
		await expect(refusedFrom({ kind: "ready", head: HEAD, summary: "s", why: "w", heldFor: ["first-time"] })).rejects.toBeInstanceOf(ReportRefused);
		await expect(refusedFrom({ kind: "question", question: "Push?", head: HEAD, options: [{ label: "Push it", consequence: "pushes", press: "push" }] })).rejects.toThrow("offers `push`");
		await expect(refusedFrom({ kind: "committed", head: HEAD, summary: "s" })).resolves.toMatchObject({ kind: "committed" });
	});

	test("a fixer started before this rule, wearing no ref, still files pushed and settles", async () => {
		await expect(reportOnto(standingOf(), 1, { kind: "pushed", head: HEAD, summary: "s", why: "w" }, "fix", station(false))).resolves.toMatchObject({ kind: "pushed" });
		const tend = await standing([red(1)]);
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: "e".repeat(40) });
		tend.github(1, { head: "e".repeat(40), ci: "green", failingChecks: [] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.seen().find((row) => row.number === 1)?.plate).toBe("landed");
	});

	test("through the report action, a fixer wearing the ref is refused pushed, and its committed waits for its second pass, not for Push", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		tend.wear("sess-1", [commitsOnlyRefOf(1)]);
		await expect(tend.reports.filed("sess-1", { kind: "pushed", head: "e".repeat(40), summary: "done", why: "one-line fix" })).rejects.toThrow("the station pushes this fix after a second pass");
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(1)?.landing).toMatchObject({ by: "fix", land: false });
		await expect(tend.press.push(1)).rejects.toThrow("second pass is still reading the fix");
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([]);
	});
});

describe("a new first-line fixer launches on the setup's first line", () => {
	const FIRST_LINE = { model: "litellm/fireworks/global/deepseek-v4-1-flash", thinkingLevel: "xhigh" };
	const startedOf = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
	const launched = async (firstLine: typeof FIRST_LINE | null) => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [red(1)], ...(firstLine === null ? {} : { firstLine }) });
		stands.push(tend);
		await tend.tick();
		return tend;
	};

	test("a new fixer's spawn carries the model and level; with none chosen it carries neither", async () => {
		expect(startedOf(await launched(FIRST_LINE))[0]).toMatchObject({ session: "sess-1", ...FIRST_LINE });
		const onTheLadder = startedOf(await launched(null))[0]!;
		expect(onTheLadder).not.toHaveProperty("model");
		expect(onTheLadder).not.toHaveProperty("thinkingLevel");
	});

	test("woken for a later round, the fixer is the same session, and no new launch is made; its second pass carries no model", async () => {
		const tend = await launched(FIRST_LINE);
		await tend.reports.fix("sess-1", { pr: 1, verdict: "already-fixed", summary: "flaky" });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: "d".repeat(40), ci: "failing", failingChecks: ["e2e"] });
		await tend.tick();
		await tend.tick();
		expect(startedOf(tend)).toHaveLength(1);
		expect(tend.happened).toContainEqual(expect.objectContaining({ kind: "spoken", session: "sess-1", words: expect.stringContaining("Fix PR #1") }));
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		const [, pass] = startedOf(tend);
		expect(pass).toMatchObject({ goal: expect.stringContaining("You are the second pass.") });
		expect(pass).not.toHaveProperty("model");
	});
});
