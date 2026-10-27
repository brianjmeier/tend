import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { REQUEST_ID_PATTERN } from "tend";

import { memoryLeases } from "./testing/leases";
import { REBASED_HEAD, tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const BRANCH = "brian/the-6234";
const PUFFIN = "sess-puffin";
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH }] });
	stands.push(tend);
	return tend;
};

const ejected = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4058, author: ME, ci: "green", isApproved: true, dequeuedReason: "failed_checks", branch: BRANCH, remembered: { selfReviewedAtHead: true }, ...over });
const rebases = (tend: Tend) => tend.happened.filter((event) => event.kind === "rebased");
const notFlaky = async (tend: Tend) => {
	await tend.tick();
	await tend.reports.ejection("sess-1", { pr: 4058, isFlaky: false, check: "e2e / checkout.spec.ts", why: "the failing test covers this PR's change" });
	tend.worker("sess-1", "resting");
	await tend.tick();
};

describe("a PR a Worker holds", () => {
	test("the station wants to rebase it: it mails the holder instead of calling update-branch", async () => {
		const tend = await standing({ prs: [ejected()] });
		await notFlaky(tend);
		expect(rebases(tend)).toEqual([]);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("you hold #4058's lease") })]);
		expect((await tend.leases.book()).leases).toEqual([expect.objectContaining({ pr: 4058, holder: { kind: "session", id: PUFFIN, name: "windy-puffin" } })]);
	});

	test("once the holder is archived the PR, out of draft, goes to the station, which rebases it and feeds the write", async () => {
		const tend = await standing({ prs: [ejected()] });
		await tend.tick();
		tend.leases.archive(PUFFIN);
		await notFlaky(tend);
		expect(rebases(tend)).toEqual([{ kind: "rebased", pr: 4058 }]);
		await tend.tick();
		expect(await tend.leases.feed()).toEqual([
			expect.objectContaining({ pr: 4058, by: "prs", what: "rebase", fromHead: headOf(4058), toHead: REBASED_HEAD, newWork: false }),
			expect.objectContaining({ by: "prs", what: "auto-merge on" }),
		]);
		expect(tend.leases.told()).toEqual([]);
	});

	test("a head change no one recorded is fed as unattributed and the holder hears of it once", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		tend.github(4058, { head: "c".repeat(40) });
		await tend.tick();
		await tend.tick();
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ pr: 4058, by: "unattributed", what: "push", toHead: "c".repeat(40), newWork: true })]);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("no one Tend knows pushed it") })]);
	});

	test("the holder's own push is fed under its name and tells nobody", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		tend.leases.pushed(PUFFIN, [BRANCH]);
		tend.github(4058, { head: "c".repeat(40) });
		await tend.tick();
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ by: PUFFIN, what: "push" })]);
		expect(tend.leases.told()).toEqual([]);
	});

	test("a delegated rebase runs and the holder is told; an undelegated auto-merge is asked for instead", async () => {
		const tend = await standing({ prs: [ejected()] });
		await tend.tick();
		await tend.press.delegateLease(4058, PUFFIN, ["rebase"]);
		await tend.reports.ejection("sess-1", { pr: 4058, isFlaky: false, check: "e2e / checkout.spec.ts", why: "the failing test covers this PR's change" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(rebases(tend)).toEqual([{ kind: "rebased", pr: 4058 }]);
		await tend.tick();
		expect(tend.leases.told()).toEqual([
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("Pull Requests rebased #4058 onto main at") }),
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("would switch its auto-merge") }),
		]);
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ by: "prs", what: "rebase", newWork: false })]);
	});
});

describe("a write someone asks Pull Requests for", () => {
	test("Brian's ready press on a PR a Worker holds tells the holder with a valid request id", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await tend.press.setDraft(4058, false);
		expect(tend.happened).toContainEqual({ kind: "setDraft", pr: 4058, draft: false });
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, requestId: expect.stringMatching(REQUEST_ID_PATTERN), body: expect.stringContaining("because Brian pressed it") })]);
	});

	test("a ready press whose holder tell is refused still succeeds, and the refusal is warned", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		tend.leases.refuseTells("sessions.send refused");
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		try {
			await tend.press.setDraft(4058, false);
			expect(warn).toHaveBeenCalledWith(expect.stringContaining("sessions.send refused"));
		} finally { warn.mockRestore(); }
		expect(tend.happened).toContainEqual({ kind: "setDraft", pr: 4058, draft: false });
	});

	test("Brian's auto-merge press on a PR a Worker holds resolves and tells the holder", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		await tend.press.autoMerge(4058, true);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, requestId: expect.stringMatching(REQUEST_ID_PATTERN) })]);
	});

	test("the holder's own rebase press runs, fed under its name, and tells nobody", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		await tend.press.rebase(4058, "agent", { kind: "session", id: PUFFIN });
		expect(rebases(tend)).toEqual([{ kind: "rebased", pr: 4058 }]);
		await tend.tick();
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ by: PUFFIN, what: "rebase", newWork: false })]);
		expect(tend.leases.told()).toEqual([]);
	});

	test("Brian's press runs on a PR a Worker holds, and the holder is told", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		await tend.press.rebase(4058);
		await tend.tick();
		expect(rebases(tend)).toEqual([{ kind: "rebased", pr: 4058 }]);
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ by: "brian", what: "rebase" })]);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("because Brian pressed it") })]);
	});

	test("a press's actor reaches only the writes it makes, not work running beside it", async () => {
		const leases = memoryLeases();
		let release = () => {};
		const held = new Promise<void>((resolve) => { release = resolve; });
		const seen: unknown[] = [];
		const pressed = leases.actingAs({ kind: "brian" }, async () => {
			await held;
			seen.push(leases.actor());
		});
		seen.push(leases.actor());
		release();
		await pressed;
		expect(seen).toEqual([null, { kind: "brian" }]);
	});

	test("another session's press is asked of the holder, not written", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		await tend.press.rebase(4058, "agent", { kind: "session", id: "sess-mink" }).catch(() => undefined);
		expect(rebases(tend)).toEqual([]);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("you hold #4058's lease") })]);
	});
});

describe("moving a lease", () => {
	const holder = async (tend: Tend) => (await tend.leases.book()).leases.find((lease) => lease.pr === 4058)?.holder ?? null;

	test("handing the Worker and its PR to Pull Requests moves the lease to the station", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		await tend.adopt(4058, PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "station", id: "prs" });
	});

	test("archiving the holder of a draft lets its lease go, and another session that asks for it gets it", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		tend.leases.archive(PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toBeNull();
		expect(await tend.press.askLease(4058, "sess-mink", "I restack it onto #3974.")).toEqual({ pr: 4058, state: "granted" });
		expect(await holder(tend)).toEqual({ kind: "session", id: "sess-mink", name: "sess-mink" });
	});

	test("asking for a held lease tells its holder, and only the holder lets it go", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		expect(await tend.press.askLease(4058, "sess-mink", "I restack it onto #3974.")).toEqual({ pr: 4058, state: "asked", holder: "windy-puffin" });
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("asks for #4058's lease: I restack it onto #3974.") })]);
		await expect(tend.press.releaseLease(4058, "sess-mink")).rejects.toThrow("windy-puffin");
		expect(await tend.press.releaseLease(4058, PUFFIN)).toEqual({ pr: 4058, holder: "no one" });
	});
});
