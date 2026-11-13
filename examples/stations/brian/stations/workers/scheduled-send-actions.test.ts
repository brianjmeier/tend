import { describe, expect, test } from "bun:test";

import type { ManagedCommandRunner } from "./lib/managed-command";
import { liveSendChecks } from "./scheduled-send-actions";

const HEAD = "e7a797f47";
const BOT = "coderabbitai";
const review = (state: string, oid: string, login = BOT) => ({ id: `r-${oid}-${state}`, author: { login }, authorAssociation: "NONE", body: "x".repeat(2048), submittedAt: "2026-11-12T20:00:00Z", includesCreatedEdit: false, reactionGroups: [], state, commit: { oid } });
const busyPr = (reviews: readonly object[]) => ({
	state: "OPEN",
	isDraft: false,
	mergeable: "MERGEABLE",
	headRefOid: HEAD,
	statusCheckRollup: [{ __typename: "CheckRun", name: "required-ci", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-11-12T19:00:00Z", completedAt: "2026-11-12T19:10:00Z", detailsUrl: "https://example.test/run/1", workflowName: "ci" }],
	reviews,
});

const jq = (filter: string, input: string): string => {
	const ran = Bun.spawnSync(["jq", "-c", filter], { stdin: new TextEncoder().encode(input) });
	if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
	return ran.stdout.toString();
};

const fakeGh = (pr: object) => {
	const asked: string[][] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			asked.push([...argv]);
			const fields = argv[argv.indexOf("--json") + 1]!.split(",");
			const selected = JSON.stringify(Object.fromEntries(Object.entries(pr).filter(([key]) => fields.includes(key))));
			const filter = argv.indexOf("--jq") === -1 ? "." : argv[argv.indexOf("--jq") + 1]!;
			return { exitCode: 0, stdout: jq(filter, selected), stderr: "" };
		},
	};
	return { runner, asked };
};

describe("a scheduled send's live read", () => {
	const require = ["open", "not-draft", "coderabbit-approved-at-head"] as const;
	const busy = [...Array.from({ length: 39 }, (_, index) => review(index % 2 === 0 ? "COMMENTED" : "CHANGES_REQUESTED", `old${String(index)}`)), review("APPROVED", HEAD)];

	test("reads only the fields its checks need, reduced by --jq to well under the request limit, and passes on the bot's approval at the head", async () => {
		const { runner, asked } = fakeGh(busyPr(busy));
		expect(await liveSendChecks(runner, "get-theo-ai/monorepo", BOT)([4463], require)).toEqual([{ pr: 4463, failed: [] }]);
		expect(asked).toHaveLength(1);
		const argv = asked[0]!;
		expect(argv[argv.indexOf("--json") + 1]!.split(",").sort()).toEqual(["headRefOid", "isDraft", "reviews", "state"]);
		expect(argv).toContain("--jq");
		const out = await runner.run(argv);
		expect(new TextEncoder().encode(out.stdout).length).toBeLessThan(2048);
	});

	test("a bot review at an older commit still fails coderabbit-approved-at-head", async () => {
		const { runner } = fakeGh(busyPr([review("APPROVED", "older"), review("COMMENTED", HEAD)]));
		expect(await liveSendChecks(runner, "get-theo-ai/monorepo", BOT)([4465], require)).toEqual([{ pr: 4465, failed: ["coderabbit-approved-at-head"] }]);
	});

	test("ci-green reads the rollup reduced to what its check needs", async () => {
		const { runner, asked } = fakeGh(busyPr(busy));
		expect(await liveSendChecks(runner, "get-theo-ai/monorepo", BOT)([4463], ["ci-green", "mergeable"])).toEqual([{ pr: 4463, failed: [] }]);
		const out = (await runner.run(asked[0]!)).stdout;
		expect(out).not.toContain("detailsUrl");
		expect(asked[0]![asked[0]!.indexOf("--json") + 1]!.split(",").sort()).toEqual(["mergeable", "statusCheckRollup"]);
	});

	test("the rollup keeps each check's latest run, so a rerun that passed is green and one still running is not", async () => {
		const run = (conclusion: string | null, startedAt: string, status = "COMPLETED") => ({ __typename: "CheckRun", name: "required-ci", status, conclusion, startedAt, detailsUrl: "https://example.test/run" });
		const status = { __typename: "StatusContext", context: "deploy", state: "SUCCESS", startedAt: "2026-11-12T18:00:00Z", targetUrl: "https://example.test/deploy" };
		const passed = fakeGh({ ...busyPr([]), statusCheckRollup: [run("FAILURE", "2026-11-12T18:00:00Z"), run("SUCCESS", "2026-11-12T19:00:00Z"), status] });
		expect(await liveSendChecks(passed.runner, "get-theo-ai/monorepo", BOT)([4463], ["ci-green"])).toEqual([{ pr: 4463, failed: [] }]);
		const running = fakeGh({ ...busyPr([]), statusCheckRollup: [run("SUCCESS", "2026-11-12T19:00:00Z"), run(null, "2026-11-12T18:00:00Z", "IN_PROGRESS"), status] });
		expect(await liveSendChecks(running.runner, "get-theo-ai/monorepo", BOT)([4463], ["ci-green"])).toEqual([{ pr: 4463, failed: ["ci-green"] }]);
	});
});
