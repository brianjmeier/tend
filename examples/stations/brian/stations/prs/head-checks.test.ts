import { expect, test } from "bun:test";

import type { ManagedCommandResult } from "./lib/managed-command";
import { runChecked } from "./lib/managed-command";
import { prMatches } from "./lib/monitor-kinds";
import type { MonitorRecord } from "./lib/worker-monitors";
import { factsOf, IN_HOURS } from "./facts";
import { headChecksOf, NOT_ASKED, REQUIRED_CHECK, type Dispatched } from "./head-checks";
import { prMonitor } from "./checks";
import { prReads } from "./reads";
import { overviewOf } from "./lead";
import { nodeOf, tendOf } from "./testing/tend";
import { ME } from "./testing/world";

const HEAD = "b091d1b0c".padEnd(40, "0");
const RUN_URL = "https://github.com/acme/widgets/actions/runs/41664347018/job/9";
const NOW = Date.parse("2026-11-03T16:00:00Z");

const rollupRun = (name: string) => ({ __typename: "CheckRun", databaseId: 1, name, status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-11-03T15:00:00Z", detailsUrl: `https://ci/${name}` });
const TWELVE = Array.from({ length: 12 }, (_, index) => rollupRun(`pr-check-${index}`));
const rest = (name: string, conclusion: string | null, startedAt = "2026-11-03T15:30:00Z", status = "completed") => ({ id: 9, name, status, conclusion, started_at: startedAt, html_url: RUN_URL });
const FAILED_DISPATCH = [rest("call-ci / integration-tests", "failure"), rest(REQUIRED_CHECK, "failure")];
const lines = (runs: readonly unknown[]) => runs.map((run) => JSON.stringify(run)).join("\n");

const ok = (stdout: string): ManagedCommandResult => ({ exitCode: 0, stdout, stderr: "" });
const isRest = (argv: readonly string[]) => argv.some((part) => part.includes("/check-runs"));

const stacked = (base: string) => ({
	data: { repository: { pullRequest: {
		number: 4060, title: "Stacked", state: "OPEN", isDraft: false, url: "https://github.com/acme/widgets/pull/4060", baseRefName: base, headRefName: "topic", headRefOid: HEAD,
		commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { contexts: { totalCount: 12, pageInfo: { hasNextPage: false, endCursor: null }, nodes: TWELVE } } } }] },
	} } },
});

const world = (base: string, answerRest: () => ManagedCommandResult | Error) => {
	let at = NOW;
	const calls: (readonly string[])[] = [];
	const runner = {
		run: async (argv: readonly string[]) => {
			calls.push(argv);
			if (!isRest(argv)) return ok(JSON.stringify(stacked(base)));
			const answer = answerRest();
			if (answer instanceof Error) throw answer;
			return answer;
		},
	};
	const headChecks = headChecksOf({ now: () => at, run: (argv) => runChecked(runner, argv) });
	return {
		reads: prReads({ runner, repository: "acme/widgets", managed: ["acme/widgets"], headChecks }),
		headChecks,
		restCalls: () => calls.filter(isRest).length,
		pass: (ms: number) => { at += ms; },
	};
};

const checksOfView = async (reads: ReturnType<typeof prReads>) => {
	const answer = await reads.view({ pr: 4060, include: ["checks"] }) as { checks: { summary: string; items: { name: string; state: string; url: string | null }[] } };
	return answer.checks;
};

const WHO = { me: "brian", reviewBot: "bot", now: NOW, reviewHours: IN_HOURS };
const stackedNode = () => {
	const node = nodeOf({ number: 4060, base: "topic-parent", ci: "green" }, { prs: [{ number: 4060 }] }, NOW, NOW - 3_600_000);
	return { ...node, baseRefName: "topic-parent" };
};
const dispatchedOf = async (runs: readonly unknown[]): Promise<Dispatched> =>
	headChecksOf({ now: () => NOW, run: async () => lines(runs) })("acme/widgets", HEAD, "topic-parent");

test("a rollup of 12 successes hides a failed dispatched required-ci: the view says failing and names it with its run", async () => {
	const { reads } = world("topic-parent", () => ok(lines(FAILED_DISPATCH)));
	const checks = await checksOfView(reads);
	expect(checks.summary).toBe("failing");
	expect(checks.items.find((item) => item.name === REQUIRED_CHECK)).toMatchObject({ state: "failing", url: RUN_URL });
	expect(checks.items.find((item) => item.name === "call-ci / integration-tests")).toMatchObject({ state: "failing", url: RUN_URL });
});

test("the same answers make the facts failing and not green", async () => {
	const facts = factsOf(stackedNode(), WHO, await dispatchedOf(FAILED_DISPATCH));
	expect(facts.isCiFailing).toBe(true);
	expect(facts.isCiGreen).toBe(false);
	expect(facts.isCiDoneAndGreen).toBe(false);
	expect(facts.ciGap).toBe("none");
});

test("a pending required-ci is pending in the view and not green in the facts", async () => {
	const pending = [rest(REQUIRED_CHECK, null, "2026-11-03T15:30:00Z", "in_progress")];
	const { reads } = world("topic-parent", () => ok(lines(pending)));
	expect((await checksOfView(reads)).summary).toBe("pending");
	const facts = factsOf(stackedNode(), WHO, await dispatchedOf(pending));
	expect(facts.isCiGreen).toBe(false);
	expect(facts.isCiFailing).toBe(false);
});

test("a later dispatch at the same head passing reads green, whichever order GitHub answers in", async () => {
	const runs = [rest(REQUIRED_CHECK, "success", "2026-11-03T16:30:00Z"), rest(REQUIRED_CHECK, "failure", "2026-11-03T15:30:00Z")];
	const { reads } = world("topic-parent", () => ok(lines(runs)));
	expect((await checksOfView(reads)).summary).toBe("passing");
	const facts = factsOf(stackedNode(), WHO, await dispatchedOf(runs));
	expect(facts).toMatchObject({ isCiFailing: false, isCiGreen: true, ciGap: "none" });
});

test("a re-dispatch after a finished failure is seen on the station's pacing, without a new head", async () => {
	let runs = FAILED_DISPATCH;
	const { reads, pass } = world("topic-parent", () => ok(lines(runs)));
	expect((await checksOfView(reads)).summary).toBe("failing");
	runs = [rest(REQUIRED_CHECK, "success", "2026-11-03T16:30:00Z"), rest("call-ci / integration-tests", "success", "2026-11-03T16:30:00Z")];
	pass(2 * 60_000);
	expect((await checksOfView(reads)).summary).toBe("passing");
});

test("required-ci absent on a stacked PR says not run at this head, never passing; the lanes read it as today", async () => {
	const { reads } = world("topic-parent", () => ok(lines([rest("lint", "success")])));
	expect((await checksOfView(reads)).summary).toBe("required-ci: not run at this head");
	const facts = factsOf(stackedNode(), WHO, await dispatchedOf([rest("lint", "success")]));
	expect(facts.ciGap).toBe("not-run");
	expect(facts.isCiGreen).toBe(true);
	expect(facts.isCiFailing).toBe(false);
});

test("a main-base PR makes no REST call, and reads as its rollup", async () => {
	const { reads, restCalls } = world("main", () => { throw new Error("no REST call belongs here"); });
	expect((await checksOfView(reads)).summary).toBe("passing");
	expect(restCalls()).toBe(0);
});

test("a stable head with finished runs makes one REST call across several passes", async () => {
	const { reads, restCalls, pass } = world("topic-parent", () => ok(lines([rest(REQUIRED_CHECK, "success")])));
	for (let index = 0; index < 4; index += 1) {
		expect((await checksOfView(reads)).summary).toBe("passing");
		pass(30 * 60_000);
	}
	expect(restCalls()).toBe(1);
});

test("while a run is unfinished or required-ci absent, the read repeats only on the pacing", async () => {
	const { headChecks, restCalls, pass } = world("topic-parent", () => ok(lines([rest("lint", "success")])));
	await headChecks("acme/widgets", HEAD, "topic-parent");
	await headChecks("acme/widgets", HEAD, "topic-parent");
	expect(restCalls()).toBe(1);
	pass(2 * 60_000);
	await headChecks("acme/widgets", HEAD, "topic-parent");
	expect(restCalls()).toBe(2);
});

test("a REST failure says checks unknown, never passing, and the facts stop reading green", async () => {
	const { reads } = world("topic-parent", () => new Error("HTTP 502"));
	expect((await checksOfView(reads)).summary).toBe("checks unknown");
	const unknown = await headChecksOf({ now: () => NOW, run: async () => { throw new Error("HTTP 502"); } })("acme/widgets", HEAD, "topic-parent");
	const facts = factsOf(stackedNode(), WHO, unknown);
	expect(facts).toMatchObject({ ciGap: "unknown", isCiGreen: false, isCiFailing: false, isCiDoneAndGreen: false });
});

test("an answer this station cannot read says checks unknown", async () => {
	const { reads } = world("topic-parent", () => ok(lines([{ id: 1, name: "x", status: "completed", conclusion: "brand_new" }])));
	expect((await checksOfView(reads)).summary).toBe("checks unknown");
});

test("find's rows say the same as the view", async () => {
	const { reads } = world("topic-parent", () => ok(lines(FAILED_DISPATCH)));
	const node = stacked("topic-parent").data.repository.pullRequest;
	const row = { ...node, repository: { nameWithOwner: "acme/widgets" }, updatedAt: "2026-11-03T15:00:00Z", reviewDecision: null, reviewThreads: { totalCount: 0, nodes: [] } };
	const searching = prReads({
		runner: { run: async (argv: readonly string[]) => ok(isRest(argv) ? lines(FAILED_DISPATCH) : JSON.stringify({ data: { search: { issueCount: 1, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [row] } } })) },
		repository: "acme/widgets",
		managed: ["acme/widgets"],
		headChecks: headChecksOf({ now: () => NOW, run: async () => lines(FAILED_DISPATCH) }),
	});
	expect((await searching.find({})).items[0]!.ci).toBe("failing");
	expect((await checksOfView(reads)).summary).toBe("failing");
});

const conversation = { session: { id: "author-4060", state: "resting" as const, role: "fix" as const } };

test("the row, the desk's reading and the lead overview say not run on a stacked PR", async () => {
	const tend = await tendOf({ prs: [{ number: 4060, author: ME, ci: "green", base: "topic-parent", dispatched: { kind: "read", nodes: [] }, remembered: conversation }] });
	await tend.tick();
	const row = tend.rows().find((each) => each.number === 4060)!;
	expect(row.gates.find((gate) => gate.id === "ci")).toMatchObject({ tone: "warn", facts: ["required-ci: not run at this head"] });
	expect(tend.readings()[4060]!.checks).toMatchObject({ kind: "live", checks: { gap: "not-run" } });
	expect(overviewOf(tend.rows(), () => undefined)[0]!.ci).toBe("required-ci: not run at this head");
	tend.dispose();
});

test("a lane that needs green CI behaves as today on a stacked PR waiting for its hand dispatch", async () => {
	const asked = { number: 4060, author: "reviewer-alpha", ci: "green" as const, base: "topic-parent", requestedReviewers: [ME] };
	const waiting = await tendOf({ prs: [{ ...asked, dispatched: { kind: "read", nodes: [] } }] });
	const unbroken = await tendOf({ prs: [asked] });
	await waiting.tick();
	await unbroken.tick();
	const seen = (tend: typeof waiting) => { const { plate, press, headline } = tend.rows().find((each) => each.number === 4060)!; return { plate, press, headline }; };
	expect(seen(waiting)).toEqual(seen(unbroken));
	expect(seen(waiting).headline).not.toContain("CI not green");
	waiting.dispose();
	unbroken.dispose();
});

test("the row turns failing from the dispatched run though the rollup is green", async () => {
	const nodes = [{ __typename: "CheckRun", databaseId: 9, name: REQUIRED_CHECK, status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-09-11T11:30:00Z", detailsUrl: RUN_URL }];
	const tend = await tendOf({ prs: [{ number: 4060, author: ME, ci: "green", base: "topic-parent", dispatched: { kind: "read", nodes } }] });
	await tend.tick();
	const row = tend.rows().find((each) => each.number === 4060)!;
	expect(row.gates.find((gate) => gate.id === "ci")).toMatchObject({ tone: "bad" });
	tend.dispose();
});

test("the row says checks unknown when the dispatched read failed", async () => {
	const tend = await tendOf({ prs: [{ number: 4060, author: ME, ci: "green", base: "topic-parent", dispatched: { kind: "unknown", why: "HTTP 502" } }] });
	await tend.tick();
	expect(tend.rows().find((each) => each.number === 4060)!.gates.find((gate) => gate.id === "ci")).toMatchObject({ facts: ["checks unknown"] });
	tend.dispose();
});

test("the monitor's reading follows the same owner", async () => {
	const monitor = prMonitor(
		{ patch: async () => ({}) as never, read: async () => ({ boards: {} }) as never },
		async () => JSON.stringify({ headRefOid: HEAD, statusCheckRollup: TWELVE }),
		async () => ({ kind: "read", nodes: [{ __typename: "CheckRun", name: REQUIRED_CHECK, status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-03T15:30:00Z" }] }),
	);
	const pr = { gh: { number: 4060, head: HEAD, baseRef: "topic-parent", isMerged: false, isCiFailing: false, isCiGreen: true, hasConflicts: false, queue: { kind: "none" } }, memory: { sessions: { fix: { id: "s", running: false } } } } as never;
	await monitor.tick(NOW, [pr]);
	expect(monitor.readingsOf([pr])[4060]!.checks).toMatchObject({ kind: "live", checks: { failing: [REQUIRED_CHECK], gap: "none" } });
});

test("a ci-green watch does not fire on a stacked PR whose required-ci never ran", () => {
	const record = { kind: "pr", pr: { prs: [1], require: ["ci-green-at-head"], armedHeads: {}, staleHeads: {}, firedHeads: {} } } as unknown as Extract<MonitorRecord, { kind: "pr" }>;
	expect(prMatches([{ number: 1, head: "a", isCiGreen: true, ciGap: "not-run", reviewBotVerdictAtHead: null }], record)).toEqual([]);
	expect(prMatches([{ number: 1, head: "a", isCiGreen: true, ciGap: "none", reviewBotVerdictAtHead: null }], record)).not.toEqual([]);
});

test("NOT_ASKED leaves a main-base PR's facts as they were", () => {
	const node = nodeOf({ number: 7, ci: "green" }, { prs: [{ number: 7 }] }, NOW, NOW - 3_600_000);
	expect(factsOf(node, WHO, NOT_ASKED)).toMatchObject({ isCiGreen: true, ciGap: "none" });
});
