import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandRunner } from "../managed-command";
import type { ManagedWorkspaces } from "../managed-workspaces";
import { createProfileWorkers } from "../profile-workers";
import { createWorkflowProfile } from "../workflow-profile";
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings";
import { stationIoFixture } from "../../testing/station-io";
import fixers from "../../stations/fixers/tend.station";
import reviewers from "../../stations/reviewers/tend.station";

let scratch = "";
let environment: Readonly<Record<string, string>> = {};
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-own-clone-")));
	environment = { XDG_STATE_HOME: join(scratch, "state") };
});
afterEach(async () => {
	await rm(scratch, { recursive: true, force: true });
});

const git: ManagedCommandRunner = {
	run: async (argv) => ({ exitCode: 0, stdout: argv[3] === "branch" ? "feat/x\n" : "", stderr: "" }),
};

for (const side of ["fixers", "reviewers"] as const) {
	test(`a ${side} session in a shared checkout is moved into a clone of its own in ${side}' roster and ${side}' clones`, async () => {
		const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);
		const prepared: { namespace: string; slot: string; repository: string; branch?: string }[] = [];
		const workspacesFor = (_tend: unknown, namespace: string): ManagedWorkspaces => ({
			prepare: async (input) => {
				prepared.push({ namespace, slot: input.slot, repository: input.repository, ...(input.branch === undefined ? {} : { branch: input.branch }) });
				return { slot: input.slot, repository: input.repository, branch: input.branch ?? "main", checkout: "/clones/own", head: "abc", created: true };
			},
			remove: async () => {},
			list: async () => [],
		});
		const workers = createProfileWorkers(profile, { namespace: side, environment, now: () => 0, idleClones: "reclaim", finishedPrs: "station", checksRestedWork: false, runnerFor: () => git, workspacesFor });
		await workers.roster.mutate(() => ({ entries: [{ slot: "pr-1", sessionId: "pr-session", role: "background", origin: { kind: "user" }, supervisor: null, root: "pr-1", goal: "Fix it", workspace: { mode: "isolated", cwd: "/clones/shared", repository: "monorepo", branch: "feat/x" } }], result: undefined }));
		const { note } = await workers.ownCheckout({} as never, "pr-session");
		expect((await workers.roster.entries())[0]!.workspace).toEqual({ mode: "isolated", cwd: "/clones/own", repository: "monorepo", branch: "feat/x" });
		expect(prepared).toEqual([{ namespace: workers.cloneNamespace, slot: "pr-1", repository: "monorepo", branch: "feat/x" }]);
		expect(workers.cloneNamespace).toContain(side);
		expect(note.startsWith("You now stand in your own clone at /clones/own (monorepo on feat/x): ")).toBe(true);
	});
}

test("Fixers and Reviewers each offer their own sessions the move into a clone of their own", () => {
	expect(fixers.actions!.ownClone!.access).toBe("station");
	expect(reviewers.actions!.ownClone!.access).toBe("station");
});
