/**
 * The dry run over the live evidence (devbox, 2026-09-11; audit F1/F2): six
 * merged PRs — 3129, 3268, 3307, 3253, 3078, 3293 — whose sessions the prs
 * roster still held and whose clones still stood, sixteen prs-fixing
 * directories the board's inventory knew seven of, and reports of merged PRs
 * in board.json since 08-31. The planner must name exactly what the cleanup
 * should adopt, tie every directory to its PR, and claim nothing on a guess.
 * Slots and session ids are the live ones; nothing here is secret.
 */

import { describe, expect, test } from "bun:test";

import {
	claimOrphanedWorkspaces,
	FINISHED_RECORD_GRACE_MS,
	finishedRecordPrs,
	managedCheckoutOf,
	prOfGoal,
	workspaceSlotFor,
	type RosterWorker,
	type WorkspacePool,
} from "./finished-pr-cleanup";

const ROOT = "/home/brian_theoai_ai/.local/state/tend";
const checkoutOf = (pool: WorkspacePool, slot: string): string =>
	`${ROOT}/${pool === "fix" ? "prs-fixing" : "prs-review"}/workspaces/${slot}/checkout`;

/* The prs roster, reduced to what a claim reads: PR, pool, clone slot, and
   the sessions delegated into it (a null session is a delegation that never
   got one). The six merged PRs first, then rows the inventory already knows,
   then rows that must be ignored. */
const ROSTER: [number, WorkspacePool, string, (string | null)[]][] = [
	[3129, "fix", "64796161-686e-8b06-a497-4ffc00f14d6b", ["sess-a66b9bec-7ae3", "sess-9ad9a6a4-896e", "sess-e4b70d85-2b84", "sess-cab04acc-fc59", "sess-7100667c-d988", "sess-d6f9fac1-e14b", "sess-cf2a6d65-d055", "sess-576296b9-e939", "sess-1cf904aa-4b16", "sess-e83ed8af-4920", "sess-a3420fb7-865a", "sess-a0540ae1-36da", "sess-b924f4aa-f608", "sess-d88ee789-6bc5"]],
	[3129, "review", "3383ad40-6fa0-8b46-8f7e-440281bfd3c3", ["sess-ebf2a1be-8bf5", "sess-4f52ff70-6baf"]],
	[3268, "fix", "b52603f4-6eab-85ae-b1b8-0b14cc6a7f3d", ["sess-650a815c-54cc", "sess-16843d0c-bf74", "sess-edd9d828-33fd", "sess-504c44c0-a2a9"]],
	[3307, "fix", "7105d3a0-7923-82d3-9a2e-b0db2c4fa15e", ["sess-9ee7c221-77c0", "sess-2bcd5148-06ca", "sess-c77e0f1d-800d", "sess-81e15fcd-6bb9", null]],
	[3253, "review", "dff1d386-e4a8-805f-8baf-2c433c1a63da", ["sess-cba74d08-c2c7"]],
	[3078, "fix", "8fd999b3-a748-83ab-8769-4f5cbf82801b", ["sess-e6324580-ed85"]],
	[3293, "fix", "3bd9fd1b-8ec6-819e-8e03-f8a9f081c43e", ["sess-9c680cb4-f212", "sess-e1416deb-b52d", "sess-933c306d-29fc"]],
	[3218, "fix", "5c3348f9-7027-8c50-a792-ef18d5b26a39", ["sess-d7b781e1-d142", "sess-67e7b512-d0d6"]],
	[3080, "fix", "db1528c9-ef91-88ea-af6c-1be4d92b6fbe", ["sess-d4185ab1-0d39", "sess-b46c2b6a-b766"]],
	[3202, "fix", "54cc3a02-3718-84af-b474-40ded3a6f20c", ["sess-592d40c8-e407", "sess-d91dc02f-0350"]],
	[2362, "fix", "55a89c98-0106-8325-9b64-bb574c1b2272", ["sess-16d71e16-9ad5", "sess-3df615c9-9601", "sess-68f78a9a-44c8"]],
	[3318, "fix", "8cdee6c7-1573-8da3-9034-0601f0d7c384", ["sess-ccddbe89-f4b4", "sess-44486ec1-5a7e"]],
	[3280, "review", "234bc848-cec4-884f-a6fd-9669d0096a8e", ["sess-5a1310ad-c2cc"]],
	/* Known to the inventory already: the cleanup gathers these itself. */
	[3467, "fix", "aba98e6c-9f91-8a8a-9a68-8d6fb3c53730", ["sess-84d713ae-59e2"]],
	[3394, "fix", "73a9c896-43ec-8b01-984c-da3e2b4194b8", ["sess-5edde41c-02fd"]],
	[3452, "review", "b40536c1-1426-8717-92ed-2650f2304df4", ["sess-4cfee423-a7e6"]],
];
const workers: RosterWorker[] = [
	...ROSTER.flatMap(([pr, pool, slot, sessions]) =>
		sessions.map((sessionId, index): RosterWorker => ({
			slot: `${slot.slice(0, 8)}-worker-${index}`,
			sessionId,
			origin: { kind: "context", contextId: "prs", goal: pool === "fix" ? `Fix PR #${pr} · Review · @alanpog · 3 threads` : `PR #${pr}` },
			workspace: { mode: "shared", cwd: checkoutOf(pool, slot) },
			createdAt: `2026-09-0${1 + (index % 9)}T12:00:00Z`,
		})),
	),
	/* A babysitter in a Workers clone: borrowed, never this context's to reclaim. */
	{ slot: "882482aa-d355-44a7-be71-657f994111a4", sessionId: "sess-84ac0634-1111", origin: { kind: "context", contextId: "prs", goal: "Babysit PR #3467" }, workspace: { mode: "shared", cwd: `${ROOT}/workers/workspaces/882482aa-d355-44a7-be71-657f994111a4/checkout` } },
	/* Another context's worker that happens to sit in a prs clone: not ours. */
	{ slot: "other-1", sessionId: "sess-other-1", origin: { kind: "context", contextId: "workers", goal: "Refactor PR #3129 helpers" }, workspace: { mode: "shared", cwd: checkoutOf("fix", "64796161-686e-8b06-a497-4ffc00f14d6b") } },
	/* A user-delegated worker: no PR to speak of. */
	{ slot: "user-1", sessionId: "sess-user-1", origin: { kind: "user" }, workspace: { mode: "isolated", cwd: checkoutOf("fix", "ffffffff-0000-8000-8000-000000000001"), repository: "monorepo", branch: "main" } as never },
];

const KNOWN_FIX = ["11f67a9a-4c17-8c29-a0ed-f67fc5c59677", "73a9c896-43ec-8b01-984c-da3e2b4194b8", "20a33255-a6e7-86d4-9c9c-0f37236ad9ef", "aba98e6c-9f91-8a8a-9a68-8d6fb3c53730", "a64ee17a-b9d7-87fb-af51-5ee249a1ac7f", "503c50f7-16d6-8eb0-ad97-3ad1be09d475"];
const KNOWN_REVIEW = ["b40536c1-1426-8717-92ed-2650f2304df4", "76eef3d8-a986-8cf4-acf3-5f77cf40f574"];
const inventory = new Set([...KNOWN_FIX.map((slot) => `fix:${slot}`), ...KNOWN_REVIEW.map((slot) => `review:${slot}`)]);

/* The sixteen prs-fixing directories: the six the board knew, the five the
   audit named for the merged PRs, five more the roster names — plus one no
   session ever ran in, which the fix list still names (#3431's slot), and one
   nothing names at all. */
const ORPHAN_FIX = ["64796161-686e-8b06-a497-4ffc00f14d6b", "b52603f4-6eab-85ae-b1b8-0b14cc6a7f3d", "7105d3a0-7923-82d3-9a2e-b0db2c4fa15e", "8fd999b3-a748-83ab-8769-4f5cbf82801b", "3bd9fd1b-8ec6-819e-8e03-f8a9f081c43e", "5c3348f9-7027-8c50-a792-ef18d5b26a39", "db1528c9-ef91-88ea-af6c-1be4d92b6fbe", "54cc3a02-3718-84af-b474-40ded3a6f20c", "55a89c98-0106-8325-9b64-bb574c1b2272", "8cdee6c7-1573-8da3-9034-0601f0d7c384"];
const SLOT_3431 = workspaceSlotFor("fix", "monorepo", 3431);
const STRAY = "0f0f0f0f-0f0f-8f0f-8f0f-0f0f0f0f0f0f";
const listed = {
	fix: [...KNOWN_FIX, ...ORPHAN_FIX, SLOT_3431, STRAY].map((slot) => ({ slot, checkout: checkoutOf("fix", slot) })),
	review: [...KNOWN_REVIEW, "dff1d386-e4a8-805f-8baf-2c433c1a63da", "3383ad40-6fa0-8b46-8f7e-440281bfd3c3", "234bc848-cec4-884f-a6fd-9669d0096a8e"].map((slot) => ({ slot, checkout: checkoutOf("review", slot) })),
};
/* The ledger's rows and the fix list's entries name these. */
const namedPrs = [3280, 3303, 3305, 3313, 3339, 3445, 3451, 3452, 3455, 3459, 3462, 3075, 3394, 3402, 3407, 3431, 3439, 3467];

describe("the orphaned clones and sessions of finished PRs (F1)", () => {
	test("the slot derivations agree with the live paths", () => {
		expect(workspaceSlotFor("fix", "monorepo", 3394)).toBe("73a9c896-43ec-8b01-984c-da3e2b4194b8");
		expect(workspaceSlotFor("review", "monorepo", 3452)).toBe("b40536c1-1426-8717-92ed-2650f2304df4");
		expect(managedCheckoutOf(checkoutOf("fix", "64796161-686e-8b06-a497-4ffc00f14d6b"))).toEqual({ pool: "fix", slot: "64796161-686e-8b06-a497-4ffc00f14d6b" });
		expect(managedCheckoutOf(`${ROOT}/workers/workspaces/882482aa-d355-44a7-be71-657f994111a4/checkout`)).toBeUndefined();
		expect(managedCheckoutOf(`${ROOT}/prs-fixing/workspaces/x`)).toBeUndefined();
		expect(prOfGoal("Fix PR #3467 · CI · 1 failing suite")).toBe(3467);
		expect(prOfGoal("Work with Brian on PR #3402: feat")).toBe(3402);
		expect(prOfGoal("tidy the desk")).toBeUndefined();
	});

	test("dry run over the live evidence: every merged PR's clone and sessions are claimed, the directory the fix list names is tied to its PR, and the stray is reported, not claimed", () => {
		const plan = claimOrphanedWorkspaces({ inventory, workers, listed, namedPrs, workspaceRepo: "monorepo" });
		const byKey = new Map(plan.claims.map((claim) => [`${claim.pool}:${claim.slot}`, claim]));
		/* The six merged PRs the audit named. */
		expect(byKey.get("fix:64796161-686e-8b06-a497-4ffc00f14d6b")?.pr).toBe(3129);
		expect(byKey.get("fix:64796161-686e-8b06-a497-4ffc00f14d6b")?.sessions).toHaveLength(14);
		expect(byKey.get("review:3383ad40-6fa0-8b46-8f7e-440281bfd3c3")?.pr).toBe(3129);
		expect(byKey.get("fix:b52603f4-6eab-85ae-b1b8-0b14cc6a7f3d")?.sessions).toContain("sess-edd9d828-33fd");
		expect(byKey.get("fix:7105d3a0-7923-82d3-9a2e-b0db2c4fa15e")?.sessions).toEqual(["sess-9ee7c221-77c0", "sess-2bcd5148-06ca", "sess-c77e0f1d-800d", "sess-81e15fcd-6bb9"]);
		expect(byKey.get("review:dff1d386-e4a8-805f-8baf-2c433c1a63da")?.pr).toBe(3253);
		expect(byKey.get("fix:8fd999b3-a748-83ab-8769-4f5cbf82801b")?.pr).toBe(3078);
		expect(byKey.get("fix:3bd9fd1b-8ec6-819e-8e03-f8a9f081c43e")?.pr).toBe(3293);
		/* The four sessions still listed as the context's, per the audit. */
		const sessions = new Set(plan.claims.flatMap((claim) => claim.sessions));
		for (const id of ["sess-1cf904aa-4b16", "sess-b924f4aa-f608", "sess-edd9d828-33fd", "sess-81e15fcd-6bb9"]) expect(sessions.has(id)).toBe(true);
		/* Nothing the inventory holds is claimed twice; borrowed and foreign
		   workers claim nothing; the other context's worker adds no session. */
		for (const key of inventory) expect(byKey.has(key)).toBe(false);
		expect(sessions.has("sess-84ac0634-1111")).toBe(false);
		expect(sessions.has("sess-other-1")).toBe(false);
		expect(sessions.has("sess-user-1")).toBe(false);
		/* A directory no session names is still #3431's by its slot. */
		expect(byKey.get(`fix:${SLOT_3431}`)).toEqual({ pr: 3431, pool: "fix", slot: SLOT_3431, checkout: checkoutOf("fix", SLOT_3431), sessions: [] });
		/* The stray is nobody's: reported for the strip, never deleted on a guess. */
		expect(plan.unclaimed).toEqual([{ pool: "fix", slot: STRAY, checkout: checkoutOf("fix", STRAY) }]);
		/* What would go: 10 roster-named fix clones + #3431's, 3 review clones. */
		expect(plan.claims.filter((claim) => claim.pool === "fix").map((claim) => claim.pr).sort((a, b) => a - b)).toEqual([2362, 3078, 3080, 3129, 3202, 3218, 3268, 3293, 3307, 3318, 3431]);
		expect(plan.claims.filter((claim) => claim.pool === "review").map((claim) => claim.pr)).toEqual([3129, 3253, 3280]);
		expect(plan.claims.every((claim) => claim.startedAt === undefined || claim.startedAt.startsWith("2026-09-01"))).toBe(true);
	});

	test("a roster claim outlives its directory: the sessions still need archiving when the clone is already gone", () => {
		const plan = claimOrphanedWorkspaces({ inventory, workers, listed: { fix: [], review: [] }, namedPrs: [], workspaceRepo: "monorepo" });
		expect(plan.claims.map((claim) => claim.pr)).toContain(3129);
		expect(plan.unclaimed).toEqual([]);
	});
});

describe("the records of finished PRs (F2)", () => {
	/* board.json.reports and the ledger rows, live: 3280 merged 08-31; the
	   rest merged 09-08…09-10. */
	const records = [
		{ pr: 3280, at: "2026-08-31T14:02:36Z" },
		{ pr: 3305, at: "2026-09-08T19:34:13Z" },
		{ pr: 3313, at: "2026-09-08T14:03:42.690Z" },
		{ pr: 3451, at: "2026-09-10T19:38:11.082Z" },
		{ pr: 3459, at: "2026-09-10T21:13:02.222Z" },
		{ pr: 3462, at: "2026-09-10T19:59:30.208Z" },
		{ pr: 3462, at: "2026-09-10T19:54:20.341Z" },
		/* Open today: never pruned however old. */
		{ pr: 3303, at: "2026-08-01T00:00:00Z" },
	];
	const merged = new Set([3280, 3305, 3313, 3451, 3459, 3462]);
	const finished = (pr: number) => merged.has(pr);

	test("dry run at the evidence time: only the report older than the grace goes; a week on, all six", () => {
		const today = Date.parse("2026-09-11T12:00:00Z");
		expect(finishedRecordPrs({ records, finished, now: today })).toEqual([3280]);
		expect(finishedRecordPrs({ records, finished, now: today + FINISHED_RECORD_GRACE_MS })).toEqual([3280, 3305, 3313, 3451, 3459, 3462]);
	});

	test("a PR's newest record sets its clock, and a PR not confirmed finished is never pruned", () => {
		const now = Date.parse("2026-09-17T19:56:00Z");
		/* 3462's newer record (19:59:30 on 09-10) is 4 minutes short of the week. */
		expect(finishedRecordPrs({ records, finished, now })).not.toContain(3462);
		expect(finishedRecordPrs({ records, finished: () => false, now: now + FINISHED_RECORD_GRACE_MS })).toEqual([]);
	});
});
