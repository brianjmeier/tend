import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { ME, type World, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const PR = 3709;
const mine = (over: Partial<WorldPull> = {}): WorldPull => ({ number: PR, author: ME, ci: "green", isApproved: true, ...over, remembered: { selfReviewedAtHead: true, session: { id: "sess-fix", checkout: "/clones/fix-3709", state: "resting", role: "fix" }, ...over.remembered } });
const armed = (over: Partial<WorldPull> = {}) => mine({ isAutoMergeOn: true, autoMergeMethod: "rebase", ...over });
const merges = (tend: Tend) => tend.happened.filter((event) => event.kind === "autoMerge");
const landGate = (tend: Tend) => tend.rows().find((row) => row.number === PR)?.gates.find((gate) => gate.id === "land");
const readyAgain = async (tend: Tend, over: Partial<WorldPull> = {}) => {
	tend.github(PR, { isDraft: false, ...over });
	await tend.refresh();
	await tend.tick();
};

describe("auto merge Tend dropped comes back once the PR is ready", () => {
	test("drafted by the move to Workers, then ready and green on main: auto merge is on again with its method", async () => {
		const tend = await standing({ prs: [armed()] });
		await tend.tick();
		await tend.press.toWorkers(PR);
		expect(merges(tend)).toEqual([]);
		await readyAgain(tend);
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: PR, on: true, method: "rebase" }]);
		await tend.refresh();
		await tend.tick();
		expect(merges(tend)).toHaveLength(1);
		expect(landGate(tend)).toMatchObject({ tone: "ok", facts: ["auto merge on"] });
	});

	test("a base change takes it off; while stacked the row says so, and back on main and ready it comes back on", async () => {
		const tend = await standing({ prs: [armed()] });
		await tend.tick();
		await tend.store().droppingAutoMerge(PR, "base", "rebase");
		tend.github(PR, { base: "brian/the-parent", isAutoMergeOn: false });
		await tend.refresh();
		await tend.tick();
		expect(merges(tend)).toEqual([]);
		expect(landGate(tend)).toMatchObject({ tone: "bad", facts: ["auto merge was on before Tend retargeted it; it is off now"] });
		await readyAgain(tend, { base: "main" });
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: PR, on: true, method: "rebase" }]);
	});

	test("a PR that never had auto merge is not armed when it is ready again", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.tick();
		await tend.press.toWorkers(PR);
		await readyAgain(tend);
		await tend.tick();
		expect(merges(tend)).toEqual([]);
		expect(landGate(tend)?.facts).toEqual(["ready"]);
	});

	test("when GitHub refuses to turn it back on, the row says auto merge was dropped, and nothing posts on GitHub", async () => {
		const tend = await standing({ prs: [armed()] });
		await tend.tick();
		await tend.press.toWorkers(PR);
		const before = tend.happened.filter((event) => event.kind === "commented").length;
		tend.githubRefusesAutoMergeOnce("Pull request is in clean status");
		await readyAgain(tend);
		expect(merges(tend)).toEqual([]);
		expect(landGate(tend)).toMatchObject({ tone: "bad", facts: ["auto merge was on before Tend drafted it; it is off now · GitHub refused to turn it back on: Pull request is in clean status"] });
		expect(tend.happened.filter((event) => event.kind === "commented")).toHaveLength(before);
	});

	test("turned back on by hand, the record is let go: a later deliberate switch-off is left alone", async () => {
		const tend = await standing({ prs: [armed()] });
		await tend.tick();
		await tend.press.toWorkers(PR);
		tend.github(PR, { isDraft: false, isAutoMergeOn: true, ci: "running" });
		await tend.refresh();
		await tend.tick();
		tend.github(PR, { isAutoMergeOn: false, ci: "green" });
		await tend.refresh();
		await tend.tick();
		expect(merges(tend)).toEqual([]);
	});
});

describe("the requeue lane owes a ready, green, unarmed PR of mine only the auto merge Tend dropped", () => {
	test("with a recorded drop the lane owes it; without one it owes nothing, which is why these PRs stayed unarmed", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.tick();
		expect(tend.explain(PR).lanes.requeue.outstanding).toEqual([]);
		await tend.store().droppingAutoMerge(PR, "draft", "squash");
		expect(tend.explain(PR).lanes.requeue.outstanding).toHaveLength(1);
		await tend.tick();
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: PR, on: true, method: "squash" }]);
	});
});

describe("a station write GitHub never answers", () => {
	const SILENT = `auto-merge on acme/repo#${PR} refused: gh timed out 3 times, the last after 45000ms.`;
	test("is refused naming its attempts and told to the lead once, across ticks", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.tick();
		await tend.store().droppingAutoMerge(PR, "draft", "squash");
		tend.githubRefusesAutoMergeOnce(SILENT);
		await tend.tick();
		expect(landGate(tend)?.facts.join(" ")).toContain("gh timed out 3 times");
		await tend.store().droppingAutoMerge(PR, "draft", "squash");
		tend.githubRefusesAutoMergeOnce(SILENT);
		await tend.refresh();
		await tend.tick();
		expect(tend.leadMails()).toHaveLength(1);
		expect(tend.leadMails()[0]!.body).toContain(`#${PR}`);
		expect(tend.leadMails()[0]!.body).toContain("gh timed out 3 times");
		expect(merges(tend)).toEqual([]);
	});

	test("a refusal GitHub did answer tells no one", async () => {
		const tend = await standing({ prs: [mine()] });
		await tend.tick();
		await tend.store().droppingAutoMerge(PR, "draft", "squash");
		tend.githubRefusesAutoMergeOnce("Pull request is in clean status");
		await tend.tick();
		expect(tend.leadMails()).toEqual([]);
	});
});
