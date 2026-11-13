
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf } from "./managed-repositories";
import { createOwnCheckouts } from "./own-checkout";
import { createWorkspaceStorage } from "./workspace-storage";
import { createWorkerRoster, type RosterEntry } from "./worker-roster";

const catalog = repositoriesOf(["example-org/monorepo"]);
const CHECKOUT = "/clones/shared";
const CLONE = "/clones/own";
const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const entry = (over: Partial<RosterEntry> = {}): RosterEntry => ({
	slot: "w1", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "w1", goal: "w1",
	sessionId: "sess-1", workspace: { mode: "isolated", cwd: CHECKOUT, repository: "monorepo", branch: "feat/x" },
	...over,
});

const runner = (git: { branch?: string | null; dirty?: boolean; pushed?: boolean; cloneBranch?: string }): ManagedCommandRunner => ({
	run: async (argv) => {
		const cwd = argv[2]!;
		const command = argv[3]!;
		if (command === "branch") {
			const branch = cwd === CLONE ? git.cloneBranch ?? "main" : git.branch === null ? "" : git.branch ?? "feat/x";
			return { exitCode: 0, stdout: `${branch}\n`, stderr: "" };
		}
		if (command === "status") return { exitCode: 0, stdout: git.dirty === true ? " M file\n" : "", stderr: "" };
		if (command === "rev-parse") return { exitCode: git.pushed === false ? 1 : 0, stdout: "", stderr: "" };
		return { exitCode: 0, stdout: "", stderr: "" };
	},
});

const harness = async (
	over: Partial<RosterEntry> = {},
	git: { branch?: string | null; dirty?: boolean; pushed?: boolean; cloneBranch?: string } = {},
	carry: (from: string, to: string) => Promise<{ carried: boolean }> = async () => ({ carried: true }),
) => {
	const root = mkdtempSync(join(tmpdir(), "tend-own-checkout-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } });
	await roster.mutate(() => ({ entries: [entry(over)], result: undefined }));
	const asked: { slot: string; repository: string; branch: string }[] = [];
	const carried: { from: string; to: string }[] = [];
	const own = createOwnCheckouts({
		station: "fixers",
		roster,
		commands: runner(git),
		storage: createWorkspaceStorage(() => "temporary", () => 0),
		catalog,
		ownClone: async (slot, repository, branch) => { asked.push({ slot, repository, branch }); return CLONE; },
		carry: async (from, to) => { carried.push({ from, to }); return carry(from, to); },
	});
	return { roster, own, asked, carried };
};

test("a Worker is stood in a clone of its own at its slot, repository and branch, and the note names both checkouts", async () => {
	const h = await harness();
	const { note } = await h.own.give("sess-1");
	expect((await h.roster.entries())[0]!.workspace).toEqual({ mode: "isolated", cwd: CLONE, repository: "monorepo", branch: "feat/x" });
	expect(h.asked).toEqual([{ slot: "w1", repository: "monorepo", branch: "feat/x" }]);
	expect(note).toContain(CLONE);
	expect(note).toContain(CHECKOUT);
});

test("the note names the branch the clone is on, not the one it was cloned from", async () => {
	const h = await harness({}, { cloneBranch: "other" });
	const { note } = await h.own.give("sess-1");
	expect(note).toContain("(monorepo on other)");
	expect(note).not.toContain("on feat/x");
});

test("the work a Worker had not committed is carried into its own clone, and the note says it came with it", async () => {
	const h = await harness();
	const { note } = await h.own.give("sess-1");
	expect((await h.roster.entries())[0]!.workspace).toEqual({ mode: "isolated", cwd: CLONE, repository: "monorepo", branch: "feat/x" });
	expect(h.carried).toEqual([{ from: CHECKOUT, to: CLONE }]);
	expect(note).toContain("The work it had not committed came with you.");
});

test("when there was no work to carry the note does not mention carried work", async () => {
	const h = await harness({}, {}, async () => ({ carried: false }));
	const { note } = await h.own.give("sess-1");
	expect(note).not.toContain("came with you");
});

test("a carry that refuses is the sentence the caller hears, and the roster still names the old checkout", async () => {
	const refusal = "The work /clones/shared had not committed would not replay into /clones/own: git exited with status 1. Commit or push it, then call database again.";
	const h = await harness({}, {}, async () => { throw new Error(refusal); });
	await expect(h.own.give("sess-1")).rejects.toThrow(refusal);
	expect((await h.roster.entries())[0]!.workspace).toEqual({ mode: "isolated", cwd: CHECKOUT, repository: "monorepo", branch: "feat/x" });
});

test("a branch that is not on origin is refused and prepares nothing", async () => {
	const h = await harness({}, { pushed: false });
	await expect(h.own.give("sess-1")).rejects.toThrow("Your branch feat/x is not on origin yet, and a clone of your own is cloned from origin. Push it, then call database again.");
	expect(h.asked).toEqual([]);
});

test("a checkout not on a branch is refused and prepares nothing", async () => {
	const h = await harness({}, { branch: null });
	await expect(h.own.give("sess-1")).rejects.toThrow("That checkout is not on a branch, and a clone of your own is cloned from one. Check out a branch and push it, then call database again.");
	expect(h.asked).toEqual([]);
});

test("a checkout with no managed metadata and no repository in its workspace throws the unnameable-checkout sentence", async () => {
	const h = await harness({ workspace: { mode: "shared", cwd: CHECKOUT } });
	await expect(h.own.give("sess-1")).rejects.toThrow("That checkout is not one of Tend's managed clones, so Workers cannot prepare a clone of it. Delegate a Worker into a clone of its own and run this there.");
	expect(h.asked).toEqual([]);
});

test("a session standing nowhere is refused, naming the session and the roster read", async () => {
	const h = await harness();
	await expect(h.own.give("stranger")).rejects.toThrow("Session stranger stands in no checkout on the fixers roster, so it cannot be moved into a clone of its own.");
	expect(h.asked).toEqual([]);
});
