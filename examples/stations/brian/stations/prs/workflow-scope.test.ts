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

const REFUSAL = "gh exited with status 1. refusing to allow an OAuth App to create or update workflow `.github/workflows/ci-flow.yml` without `workflow` scope";
const NOTICE = "#3709 touches .github/workflows; GitHub needs the workflow scope on the devbox gh login to merge or rebase it: run `gh auth refresh -s workflow` there.";
const BLOCKED = "blocked · GitHub needs the workflow scope on the devbox gh login: run `gh auth refresh -s workflow` there";
const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", isApproved: true, ...over, remembered: { selfReviewedAtHead: true, session: { id: `sess-fix-${number}`, checkout: `/clones/fix-${number}`, state: "resting", role: "fix" }, ...over.remembered } });
const merges = (tend: Tend) => tend.happened.filter((event) => event.kind === "autoMerge");
const gate = (tend: Tend, pr: number, id: string) => tend.rows().find((row) => row.number === pr)?.gates.find((each) => each.id === id);
const owedRequeue = async (tend: Tend, pr: number) => {
	await tend.tick();
	await tend.store().droppingAutoMerge(pr, "draft", "rebase");
};

describe("GitHub refuses a press because the devbox gh login lacks the workflow scope", () => {
	test("the station's own auto-merge press tells the lead once, naming the PR and the command, and the row shows it blocked", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await owedRequeue(tend, 3709);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.tick();
		expect(tend.leadMails()).toHaveLength(1);
		expect(tend.leadMails()[0]!.body.split("\n")[0]).toBe(NOTICE);
		expect(tend.leadMails()[0]!.body).toContain("It blocks: #3709 (auto-merge).");
		expect(gate(tend, 3709, "land")).toMatchObject({ tone: "bad", facts: [BLOCKED] });
		expect(tend.troubles()).toBe("");
	});

	test("while blocked the station does not press again, even at a new head", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await owedRequeue(tend, 3709);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.tick();
		tend.github(3709, { head: "b".repeat(40) });
		await tend.refresh();
		await tend.tick();
		expect(merges(tend)).toEqual([]);
		expect(tend.explain(3709).lanes.requeue.outstanding).toHaveLength(1);
	});

	test("a second refusal the same day blocks that PR too without repeating the notice", async () => {
		const tend = await standing({ prs: [mine(3709), mine(3710)] });
		await owedRequeue(tend, 3709);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.tick();
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await expect(tend.press.autoMerge(3710, true)).rejects.toThrow("without `workflow` scope");
		expect(tend.leadMails()).toHaveLength(1);
		expect(gate(tend, 3710, "land")).toMatchObject({ tone: "bad", facts: [BLOCKED] });
	});

	test("a person's press tries again, and once GitHub takes it the PR is no longer blocked", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await owedRequeue(tend, 3709);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.tick();
		await tend.press.autoMerge(3709, true);
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: 3709, on: true, method: "rebase" }]);
		expect(gate(tend, 3709, "land")).toMatchObject({ tone: "ok" });
	});

	test("the next day the station tries once more, and a refusal then tells the lead again", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await owedRequeue(tend, 3709);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.tick();
		tend.github(3709, { head: "b".repeat(40) });
		tend.wait(24 * 60);
		tend.githubRefusesAutoMergeOnce(REFUSAL);
		await tend.refresh();
		await tend.tick();
		expect(tend.leadMails()).toHaveLength(2);
		expect(merges(tend)).toEqual([]);
	});

	test("a rebase press refused for the scope is blocked on the rebase gate and named in the notice", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await tend.tick();
		tend.githubRefusesRebaseOnce(REFUSAL);
		await expect(tend.press.rebase(3709)).rejects.toThrow("without `workflow` scope");
		expect(tend.leadMails()[0]!.body).toContain("It blocks: #3709 (rebase).");
		expect(gate(tend, 3709, "rebase")).toMatchObject({ tone: "bad", facts: [BLOCKED] });
	});

	test("any other refusal tells no one and blocks nothing", async () => {
		const tend = await standing({ prs: [mine(3709)] });
		await tend.tick();
		tend.githubRefusesAutoMergeOnce("Pull request is in clean status");
		await expect(tend.press.autoMerge(3709, true)).rejects.toThrow("clean status");
		expect(tend.leadMails()).toEqual([]);
		await tend.press.autoMerge(3709, true);
		expect(merges(tend)).toHaveLength(1);
	});
});
