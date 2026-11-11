import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { REQUEST_ID_PATTERN } from "tend";

import { memoryLeases } from "./testing/leases";
import { leasePushRefusal } from "../pr-leases";
import { progressOf } from "./progress";
import { REBASED_HEAD, tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const BRANCH = "brian/the-6234";
const PUFFIN = "sess-puffin";
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }] });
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
	test("stalled on its lease, the ladder asks the holder once when it lets go and how, never Brian, and the PR waits", async () => {
		const tend = await standing({ prs: [{ number: 4058, author: ME, ci: "green", reviewBot: "reviewedHead", branch: BRANCH, remembered: { selfReviewedAtHead: true } }] });
		await tend.tick();
		const asked: unknown[] = [];
		const asker = { ask: async (request: unknown) => { asked.push(request); return { id: "ask-1" }; }, answerOf: () => null, isOpen: () => false, withdraw: null, raised: () => [] };
		for (let pass = 0; pass < 4; pass += 1) await tend.climb(asker);
		expect(asked).toEqual([]);
		expect(tend.leases.told()).toEqual([{ to: PUFFIN, requestId: expect.any(String), body: "The fixers station needs #4058 to move it on, and you hold its lease. Once you are done with #4058, let it go with actions.fixers.releaseLease({ pr: 4058 }); the station needs no answer." }]);
		expect(tend.leases.told()[0]!.body).not.toMatch(/\?|\brepl(y|ies)\b/i);
		const pr = tend.store().listed().find((each) => each.gh.number === 4058)!;
		expect(progressOf(pr, ME, pr.readAt ?? 0)).toMatchObject({ kind: "waiting", reason: "asked windy-puffin for its lease" });
	});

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
			expect.objectContaining({ pr: 4058, by: "fixers", what: "lease to the fixers station: windy-puffin was archived", newWork: false }),
			expect.objectContaining({ pr: 4058, by: "fixers", what: "rebase", fromHead: headOf(4058), toHead: REBASED_HEAD, newWork: false }),
			expect.objectContaining({ by: "fixers", what: "auto-merge on" }),
		]);
		expect(tend.leases.told()).toEqual([]);
	});

	test("a holder archived away from every roster frees the lease on the next pass, the lead hears once, and the lead may push", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined })] });
		await tend.tick();
		tend.leases.archivedAway(PUFFIN);
		await tend.tick();
		await tend.tick();
		const book = await tend.leases.book();
		expect(book.leases).toEqual([expect.objectContaining({ pr: 4058, holder: { kind: "station", id: "fixers" } })]);
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ pr: 4058, by: "fixers", what: "lease to the fixers station: windy-puffin was archived" })]);
		expect(tend.leadMails().filter((mail) => mail.body.includes("was archived"))).toEqual([expect.objectContaining({ body: "#4058's lease is free: windy-puffin was archived." })]);
		expect(leasePushRefusal(book, { sessionId: "sess-lead", stationId: "fixers" }, [BRANCH], "fixers")).toBeNull();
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
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("The fixers station rebased #4058 onto main at") }),
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("would switch its auto-merge") }),
		]);
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ by: "fixers", what: "rebase", newWork: false })]);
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
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
	});

	test("a session asking for a lease whose holder hands the PR to Pull Requests gets it, and both hear", async () => {
		const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] }, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }, { sessionId: "sess-mink", slot: "sess-mink", branch: "brian/the-6240", ahead: 0 }] });
		stands.push(tend);
		await tend.tick();
		await tend.press.askLease(4058, "sess-mink", "I answer a review thread on #4058.");
		await tend.adopt(4058, PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: "sess-mink", name: "sess-mink" });
		expect(tend.leases.told()).toEqual(expect.arrayContaining([
			expect.objectContaining({ to: "sess-mink", body: expect.stringContaining("#4058's lease is yours") }),
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("You no longer hold #4058") }),
		]));
	});

	test("with no one asking, a holder that hands its PR to Pull Requests leaves the lease with the station and hears it", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await tend.adopt(4058, PUFFIN);
		await tend.tick();
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("You no longer hold #4058") })]);
	});

	test("archiving the holder of a draft with no supervisor gives its lease to the fixers station", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		tend.leases.archive(PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
	});

	test("asking for a held lease tells its holder, and only the holder lets it go", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		expect(await tend.press.askLease(4058, "sess-mink", "I restack it onto #3974.")).toEqual({ pr: 4058, state: "asked", holder: "windy-puffin" });
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("asks for #4058's lease: I restack it onto #3974.") })]);
		await expect(tend.press.releaseLease(4058, "sess-mink")).rejects.toThrow("windy-puffin");
		expect(await tend.press.releaseLease(4058, PUFFIN)).toEqual({ pr: 4058, holder: "no one" });
	});

	test("a Worker that lets go is not handed the lease back while it sits on the branch, and the feed says who let it go", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await tend.press.releaseLease(4058, PUFFIN);
		await tend.tick();
		await tend.tick();
		expect(await holder(tend)).toBeNull();
		expect(await tend.leases.feed()).toEqual([expect.objectContaining({ pr: 4058, by: PUFFIN, what: expect.stringMatching(/^released by windy-puffin at \d\d:\d\d$/), newWork: false })]);
	});

	test("a Worker that let go gets the lease back by asking for it", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await tend.press.releaseLease(4058, PUFFIN);
		expect(await tend.press.askLease(4058, PUFFIN, "I found one more fix.")).toEqual({ pr: 4058, state: "granted" });
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});

	describe("with sessions waiting on askLease", () => {
		const MINK = "sess-mink";
		const OTTER = "sess-otter";
		const LEAD = "sess-lead";
		const MINK_HOLDER = { kind: "session", id: MINK, name: "quiet-mink" } as const;
		const waiting = async (over: Partial<WorldPull> = {}): Promise<Tend> => {
			const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, isDraft: true, ...over })] }, { workers: [
				{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 },
				{ sessionId: MINK, slot: "quiet-mink", branch: "brian/the-6240", ahead: 0 },
				{ sessionId: OTTER, slot: "brave-otter", branch: "brian/the-6241", ahead: 0 },
				{ sessionId: LEAD, slot: "steady-lead", branch: "brian/lead", ahead: 0 },
			] });
			stands.push(tend);
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
			tend.leases.unpushed(PUFFIN, BRANCH, 0);
			return tend;
		};
		const toMink = (tend: Tend) => tend.leases.told().filter((each) => each.to === MINK && each.body.includes("#4058's lease is yours"));

		test("a release grants the oldest asker at once, clears its ask, and tells it once who let it go", async () => {
			const tend = await waiting();
			await tend.press.askLease(4058, MINK, "I answer a review thread on #4058.");
			tend.wait(1);
			await tend.press.askLease(4058, OTTER, "I restack onto #4058.");
			expect(await tend.press.releaseLease(4058, PUFFIN)).toEqual({ pr: 4058, holder: "quiet-mink" });
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toEqual(MINK_HOLDER);
			expect(await tend.leases.asks()).toEqual([]);
			expect(toMink(tend)).toEqual([expect.objectContaining({ body: expect.stringContaining("#4058's lease is yours now: windy-puffin let it go") })]);
		});

		test("a lease the station took when its holder came to rest goes to a session asking for it on the next pass", async () => {
			const tend = await waiting({ isDraft: false });
			tend.leases.rests(PUFFIN);
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
			expect(await tend.press.askLease(4058, MINK, "I fix the review thread on #4058.")).toMatchObject({ pr: 4058, state: "asked" });
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toEqual(MINK_HOLDER);
			expect(await tend.leases.asks()).toEqual([]);
			expect(toMink(tend)).toHaveLength(1);
		});

		test("an archived or stopped holder's lease goes to the asker, not to its supervisor", async () => {
			for (const drop of [async (tend: Tend) => tend.leases.archive(PUFFIN), async (tend: Tend) => { tend.leases.exits(PUFFIN); await tend.tick(); tend.wait(31) }]) {
				const tend = await waiting({ isDraft: false });
				tend.leases.supervisedBy(PUFFIN, LEAD);
				await tend.press.askLease(4058, MINK, "I take #4058 over.");
				await tend.tick();
				await drop(tend);
				await tend.tick();
				await tend.tick();
				expect(await holder(tend)).toEqual(MINK_HOLDER);
				expect(toMink(tend)).toHaveLength(1);
			}
		});

		test("the supervisor of an archived holder releases its lease before the next pass, to the oldest asker, and the feed names both", async () => {
			const tend = await waiting();
			tend.leases.supervisedBy(PUFFIN, LEAD);
			await tend.press.askLease(4058, MINK, "I answer a review thread on #4058.");
			tend.wait(1);
			await tend.press.askLease(4058, OTTER, "I restack onto #4058.");
			tend.leases.archive(PUFFIN);
			expect(await tend.press.releaseLease(4058, LEAD)).toEqual({ pr: 4058, holder: "quiet-mink" });
			expect(await holder(tend)).toEqual(MINK_HOLDER);
			expect(await tend.leases.feed()).toContainEqual(expect.objectContaining({ pr: 4058, by: LEAD, what: expect.stringMatching(/^released by steady-lead for windy-puffin at \d\d:\d\d$/) }));
		});

		test("a lead releasing a lease the station does not hold grants nothing: the asker holds it plainly", async () => {
			const tend = await waiting();
			tend.leases.supervisedBy(PUFFIN, LEAD);
			await tend.press.askLease(4058, MINK, "I answer a review thread on #4058.");
			tend.leases.archive(PUFFIN);
			expect(await tend.press.releaseLease(4058, LEAD, true)).toEqual({ pr: 4058, holder: "quiet-mink" });
			expect((await tend.press.leases(4058)).leases[0]?.held).toBeNull();
		});

		test("a session that neither holds an archived holder's lease nor supervises it is refused, told who may release it", async () => {
			const tend = await waiting();
			tend.leases.supervisedBy(PUFFIN, LEAD);
			tend.leases.archive(PUFFIN);
			await expect(tend.press.releaseLease(4058, OTTER)).rejects.toThrow("Only #4058's lease holder windy-puffin, its supervisor steady-lead, or Brian with reassignLease releases it.");
			expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		});

		test("with no one asking, a resting supervised holder out of draft frees the lease to the station, not its supervisor", async () => {
			const tend = await waiting({ isDraft: false });
			tend.leases.supervisedBy(PUFFIN, LEAD, "frontline");
			tend.leases.rests(PUFFIN);
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
			expect(tend.leases.told()).toContainEqual(expect.objectContaining({ to: LEAD, body: expect.stringContaining("windy-puffin came to rest, so the fixers station holds #4058's lease now") }));
		});

		test("a session that let go is never handed it back by its own old ask, and hears no grant", async () => {
			const tend = await waiting();
			await tend.adopt(4058, PUFFIN);
			await tend.tick();
			await tend.press.askLease(4058, PUFFIN, "I keep working on #4058.");
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
			expect(await tend.press.releaseLease(4058, PUFFIN)).toEqual({ pr: 4058, holder: "no one" });
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toBeNull();
			expect(tend.leases.told().filter((each) => each.to === PUFFIN && each.body.includes("lease is yours"))).toHaveLength(1);
		});
	});

	describe("a lease Brian gave to the fixers station", () => {
		const MINK = "sess-mink";
		const OTTER = "sess-otter";
		const LEAD = "sess-lead";
		const WAITS = "Brian gave #4058's lease to the fixers station; your ask waits for its lead or Brian.";
		const PRS = { kind: "station", id: "fixers" } as const;
		const keptForPrs = async (): Promise<Tend> => {
			const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, isDraft: false })] }, { workers: [
				{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 },
				{ sessionId: MINK, slot: "quiet-mink", branch: "brian/the-6240", ahead: 0 },
				{ sessionId: OTTER, slot: "brave-otter", branch: "brian/the-6241", ahead: 0 },
				{ sessionId: LEAD, slot: "steady-lead", branch: "brian/lead", ahead: 0 },
			] });
			stands.push(tend);
			await tend.tick();
			await tend.press.reassignLease(4058, "fixers");
			return tend;
		};
		const asksMail = (tend: Tend) => tend.leadMails().filter((mail) => mail.body.includes("asks for #4058's lease"));

		test("stays with the fixers station across passes while a session asks, the asker hears it waits, and the lead hears each new ask once", async () => {
			const tend = await keptForPrs();
			expect(await tend.press.askLease(4058, MINK, "I fix the review thread on #4058.")).toEqual({ pr: 4058, state: "asked", holder: "the fixers station", waits: WAITS });
			expect(await tend.press.askLease(4058, MINK, "Still want it.")).toEqual({ pr: 4058, state: "asked", holder: "the fixers station", waits: WAITS });
			await tend.tick();
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toEqual(PRS);
			expect(await tend.leases.asks()).toEqual([expect.objectContaining({ pr: 4058, by: expect.objectContaining({ id: MINK }) })]);
			expect(tend.leases.told().filter((each) => each.to === MINK && each.body.includes("lease is yours"))).toEqual([]);
			expect(asksMail(tend)).toEqual([expect.objectContaining({ body: expect.stringContaining("quiet-mink asks for #4058's lease") })]);
			await tend.press.askLease(4058, OTTER, "I restack onto #4058.");
			expect(asksMail(tend)).toHaveLength(2);
		});

		test("the read shows it held for the fixers station by Brian since the reassign", async () => {
			const tend = await keptForPrs();
			const read = await tend.press.leases(4058);
			expect(read).toMatchObject({ leases: [{ holder: "the fixers station", held: expect.stringMatching(/^held for the fixers station by Brian since \d\d:\d\d$/) }] });
		});

		test("when the Fixers lead lets it go, the oldest asker gets it", async () => {
			const tend = await keptForPrs();
			await tend.press.askLease(4058, MINK, "I fix the review thread on #4058.");
			tend.wait(1);
			await tend.press.askLease(4058, OTTER, "I restack onto #4058.");
			await expect(tend.press.releaseLease(4058, OTTER)).rejects.toThrow();
			expect(await tend.press.releaseLease(4058, LEAD, true)).toEqual({ pr: 4058, holder: "quiet-mink" });
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: MINK, name: "quiet-mink" });
			expect((await tend.press.leases(4058)).leases[0]?.held).toMatch(/^granted to quiet-mink by the fixers lead since \d\d:\d\d$/);
		});

		const grantedToPuffin = async (): Promise<Tend> => {
			const tend = await keptForPrs();
			await tend.adopt(4058, PUFFIN);
			await tend.tick();
			await tend.press.askLease(4058, PUFFIN, "I push my fix to #4058 myself.");
			expect(await tend.press.releaseLease(4058, LEAD, true)).toEqual({ pr: 4058, holder: "windy-puffin" });
			return tend;
		};

		test("the lead's grant to the session the PR was handed to survives the next passes, even while it rests, and the read says who granted it", async () => {
			const tend = await grantedToPuffin();
			await tend.tick();
			tend.leases.rests(PUFFIN);
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
			expect((await tend.press.leases(4058)).leases[0]?.held).toMatch(/^granted to windy-puffin by the fixers lead since \d\d:\d\d$/);
		});

		test("once the granted session pushes the PR's head, the lease goes back to the station", async () => {
			const tend = await grantedToPuffin();
			await tend.tick();
			tend.leases.pushed(PUFFIN, [BRANCH]);
			tend.github(4058, { head: "c".repeat(40) });
			await tend.tick();
			expect(await holder(tend)).toEqual(PRS);
			expect((await tend.press.leases(4058)).leases[0]?.held).toBeNull();
		});

		test("when the Fixers lead hands it on with delegateLease, the hold ends and the oldest asker gets it on the next pass", async () => {
			const tend = await keptForPrs();
			await tend.press.askLease(4058, MINK, "I fix the review thread on #4058.");
			await tend.press.delegateLease(4058, LEAD, [], true);
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: MINK, name: "quiet-mink" });
		});

		test("when Brian reassigns it again to a session, that session holds it and keeps it", async () => {
			const tend = await keptForPrs();
			await tend.press.askLease(4058, MINK, "I fix the review thread on #4058.");
			await tend.press.reassignLease(4058, OTTER);
			await tend.tick();
			await tend.tick();
			expect(await holder(tend)).toEqual({ kind: "session", id: OTTER, name: "brave-otter" });
		});
	});

	describe("a ready its holder refused stays refused once the holder lets go", () => {
		const draft = () => ejected({ dequeuedReason: undefined, isDraft: true, isApproved: false, remembered: {} });
		const readies = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft" && !event.draft);
		const rowOf = (tend: Tend) => tend.store().listed().find((each) => each.gh.number === 4058)!.memory.actionError;
		const approved = async (tend: Tend) => {
			await tend.tick();
			const reviewer = tend.happened.find((event) => event.kind === "started");
			await tend.reports.review(reviewer!.session, { pr: 4058, event: "APPROVE", why: "clean and small" });
			tend.worker(reviewer!.session, "resting");
			await tend.tick();
		};

		test("refused as LeaseHeld, it is never marked ready over the next two passes after the release, and its row keeps the reason", async () => {
			const tend = await standing({ prs: [draft()] });
			await approved(tend);
			expect(rowOf(tend)).toContain("asked it rather than writing");
			await tend.press.releaseLease(4058, PUFFIN);
			await tend.tick();
			await tend.tick();
			expect(readies(tend)).toEqual([]);
			expect(rowOf(tend)).toContain("asked it rather than writing");
		});

		test("refused with declineLease, it is never marked ready after the release, and the decline stays on the head", async () => {
			const tend = await standing({ prs: [draft()] });
			await approved(tend);
			await tend.press.declineLease(4058, PUFFIN, "ready", "my brief allows drafts only");
			await tend.press.releaseLease(4058, PUFFIN);
			await tend.tick();
			await tend.tick();
			expect(readies(tend)).toEqual([]);
			expect(rowOf(tend)).toContain("my brief allows drafts only");
			expect((await tend.leases.book()).leases[0]!.declined).toEqual([{ verb: "ready", why: "my brief allows drafts only", by: PUFFIN, at: expect.any(String), head: headOf(4058) }]);
		});

		test("a push to a new head with no lease held is self-reviewed and marked ready as usual", async () => {
			const tend = await standing({ prs: [draft()] });
			await approved(tend);
			await tend.press.declineLease(4058, PUFFIN, "ready", "drafts only");
			await tend.press.releaseLease(4058, PUFFIN);
			await tend.tick();
			const reviewer = tend.happened.find((event) => event.kind === "started")!.session;
			tend.github(4058, { head: "c".repeat(40), lastCommitBy: ME });
			await tend.refresh();
			await tend.press.review(4058);
			await tend.tick();
			await tend.reports.review(reviewer, { pr: 4058, head: "c".repeat(40), event: "APPROVE", why: "still clean" });
			tend.worker(reviewer, "resting");
			await tend.tick();
			expect(readies(tend)).toEqual([{ kind: "setDraft", pr: 4058, draft: false }]);
		});
	});
});

describe("a holder that declines a write", () => {
	const draft = () => ejected({ dequeuedReason: undefined, isDraft: true, isApproved: false, remembered: {} });
	const readyAsks = (tend: Tend) => tend.leases.told().filter((told) => told.body.includes("mark it ready"));
	const readies = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft" && !event.draft);
	const approved = async (tend: Tend) => {
		await tend.tick();
		const reviewer = tend.happened.find((event) => event.kind === "started");
		await tend.reports.review(reviewer!.session, { pr: 4058, event: "APPROVE", why: "clean and small" });
		tend.worker(reviewer!.session, "resting");
		await tend.tick();
	};

	test("without a decline, the approved self-review asks the holder once per head and is settled, not station trouble", async () => {
		const tend = await standing({ prs: [draft()] });
		await approved(tend);
		await tend.tick();
		await tend.tick();
		expect(readies(tend)).toEqual([]);
		expect(readyAsks(tend)).toHaveLength(1);
		expect(readyAsks(tend)[0]!.body).toContain(`actions.fixers.declineLease({ pr: 4058, verb: "ready", why })`);
		expect(tend.troubles()).not.toContain("asked it rather than writing");
		expect((await tend.remembered(4058)).kept).toEqual({ head: headOf(4058), event: "APPROVE" });
	});

	test("once the holder declines ready, the settlement writes nothing, asks nothing more and records no station trouble, and the row says why", async () => {
		const tend = await standing({ prs: [draft()] });
		await approved(tend);
		await tend.press.declineLease(4058, PUFFIN, "ready", "my brief allows drafts only");
		const asked = readyAsks(tend).length;
		await tend.tick();
		await tend.tick();
		expect(readies(tend)).toEqual([]);
		expect(readyAsks(tend)).toHaveLength(asked);
		expect(tend.troubles()).toBe("");
		expect((await tend.leases.book()).leases[0]!.declined).toEqual([{ verb: "ready", why: "my brief allows drafts only", by: PUFFIN, at: expect.any(String), head: headOf(4058) }]);
		await tend.press.setDraft(4058, false, { kind: "session", id: "sess-mink" }).catch(() => undefined);
		expect(readyAsks(tend)).toHaveLength(asked);
		expect(tend.store().listed().find((each) => each.gh.number === 4058)!.memory.actionError).toContain("my brief allows drafts only");
	});

	test("a push to a new head clears the decline, and the station asks again", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await tend.press.declineLease(4058, PUFFIN, "ready", "drafts only");
		await tend.press.setDraft(4058, false, { kind: "session", id: "sess-mink" }).catch(() => undefined);
		expect(readyAsks(tend)).toEqual([]);
		tend.github(4058, { head: "c".repeat(40) });
		await tend.tick();
		expect((await tend.leases.book()).leases[0]!.declined).toEqual([]);
		await tend.press.setDraft(4058, false, { kind: "session", id: "sess-mink" }).catch(() => undefined);
		expect(readyAsks(tend)).toHaveLength(1);
	});

	test("only the lease holder declines", async () => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] });
		await tend.tick();
		await expect(tend.press.declineLease(4058, "sess-mink", "ready", "not mine")).rejects.toThrow("Only #4058's lease holder");
		expect((await tend.leases.book()).leases[0]!.declined).toEqual([]);
	});
});

describe("a PR's own fixer", () => {
	const FULL = "f".repeat(40);
	const draftFix = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 3995, author: ME, ci: "failing", failingChecks: ["unit"], branch: BRANCH, ...over, remembered: { selfReviewedAtHead: true, ...over.remembered } });
	const fixing = async (world: World): Promise<Tend> => {
		const tend = await tendOf(world);
		stands.push(tend);
		return tend;
	};

	test("a pushed report whose head is not a full commit id is refused, and nothing is filed", async () => {
		const tend = await fixing({ switches: { fixing: "on" }, prs: [draftFix()] });
		await tend.tick();
		await expect(tend.reports.fix("sess-1", { pr: 3995, verdict: "fixed", pushed: "bd00f996a1" })).rejects.toThrow("head must be the full 40-character commit id");
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3995)?.landing ?? null).toBeNull();
	});

	const ownFixer = () => standing({ switches: { fixing: "on" }, prs: [draftFix({ remembered: { session: { id: PUFFIN, state: "resting" } } })] });

	test("a lease its own fixer holds does not keep that PR's fix waiting", async () => {
		const tend = await ownFixer();
		await tend.tick();
		expect((await tend.leases.book()).leases).toEqual([expect.objectContaining({ pr: 3995, holder: expect.objectContaining({ id: PUFFIN }) })]);
		expect(tend.store().explain(3995).lanes.fix?.decision).not.toMatchObject({ name: "isLeasedHere" });
		expect(tend.happened).toContainEqual(expect.objectContaining({ kind: "spoken", session: PUFFIN }));
	});

	test("once its pushed report settles, the lease no longer names the fixer and its worker is retired", async () => {
		const tend = await ownFixer();
		await tend.tick();
		await tend.reports.fix(PUFFIN, { pr: 3995, verdict: "fixed", pushed: FULL });
		tend.github(3995, { head: FULL, lastCommitBy: ME, ci: "green" });
		tend.worker(PUFFIN, "resting");
		await tend.tick();
		await tend.tick();
		expect((await tend.leases.book()).leases[0]?.holder?.id).not.toBe(PUFFIN);
		expect(tend.happened).toContainEqual({ kind: "retired", session: PUFFIN });
	});

	test("a fixer mid-turn when its push settles is retired once it rests", async () => {
		const tend = await ownFixer();
		await tend.tick();
		await tend.reports.fix(PUFFIN, { pr: 3995, verdict: "fixed", pushed: FULL });
		tend.github(3995, { head: FULL, lastCommitBy: ME, ci: "green" });
		await tend.tick();
		expect(tend.happened).not.toContainEqual({ kind: "retired", session: PUFFIN });
		tend.worker(PUFFIN, "resting");
		await tend.tick();
		expect(tend.happened).toContainEqual({ kind: "retired", session: PUFFIN });
	});

	test("a report settlement drops says why on the PR", async () => {
		const tend = await fixing({ switches: { fixing: "on" }, prs: [draftFix()] });
		await tend.tick();
		tend.reports.unadmitted("sess-1", { kind: "pushed", head: FULL, summary: "done", why: "one-line fix", assignmentId: "no-such-assignment" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3995)?.failures.fix?.why).toBe("#3995's fix report was dropped at settlement: it names no assignment the station knows.");
	});
});

describe("a lease held by the PR's own settled session", () => {
	const ROSY = "sess-1";
	const STATION = { kind: "station", id: "fixers" } as const;
	const holderOf = async (tend: Tend) => (await tend.leases.book()).leases[0]?.holder ?? null;
	const reviewed = async (): Promise<Tend> => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: 4054, author: ME, ci: "green", branch: BRANCH, reviewBot: "reviewedHead" }] }, { workers: [{ sessionId: ROSY, slot: "rosy-moose", branch: BRANCH, ahead: 1 }] });
		stands.push(tend);
		await tend.tick();
		expect(await holderOf(tend)).toEqual({ kind: "session", id: ROSY, name: "rosy-moose" });
		await tend.reports.review(ROSY, { pr: 4054 });
		tend.worker(ROSY, "resting");
		await tend.tick();
		return tend;
	};
	const fixerOf = (tend: Tend) => tend.store().read().memories.get(4054)!.sessions.fix!.id;
	const heldForQuestion = async (): Promise<Tend> => {
		const tend = await reviewed();
		tend.github(4054, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		await tend.reports.fix(fixerOf(tend), { pr: 4054, verdict: "ready", heldFor: ["question-open"], why: "the ask left a question open" });
		tend.worker(fixerOf(tend), "resting");
		await tend.tick();
		return tend;
	};
	const pushesTold = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken" && event.words.startsWith("Push it."));

	test("starting a fix lane moves the lease from its finished self-review to the station first", async () => {
		const tend = await reviewed();
		tend.github(4054, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		expect(fixerOf(tend)).not.toBe(ROSY);
		expect(await holderOf(tend)).toEqual(STATION);
	});

	test("Push on a fix held for an open question moves the lease to the station, then pushes it", async () => {
		const tend = await heldForQuestion();
		await tend.press.push(4054);
		expect(await holderOf(tend)).toEqual(STATION);
		expect(tend.happened).toContainEqual(expect.objectContaining({ kind: "gitPushed", branch: BRANCH }));
	});

	test("Push again while a fixer from before the split, told to push, rests without having pushed pushes it", async () => {
		const tend = await heldForQuestion();
		tend.wear(fixerOf(tend)!, []);
		await tend.tick();
		tend.gitRefusesPushOnce("the permission gate refused the push");
		await tend.press.push(4054);
		expect(pushesTold(tend)).toHaveLength(1);
		await tend.press.push(4054);
		expect(await holderOf(tend)).toEqual(STATION);
		expect(tend.happened).toContainEqual(expect.objectContaining({ kind: "gitPushed", branch: BRANCH }));
	});

	test("a lease an unrelated session holds is not moved", async () => {
		const tend = await standing({ prs: [{ number: 4054, author: ME, branch: BRANCH, remembered: { session: { id: "fixer", state: "resting", role: "fix" }, landing: { by: "fix", land: false, why: "the ask left a question open", heldFor: ["question-open"] } } }] });
		await tend.tick();
		await tend.press.push(4054);
		await tend.tick();
		expect(await holderOf(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});
});

describe("Push's refusals", () => {
	const SHORT = headOf(4054).slice(0, 7);
	const held = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4054, author: ME, remembered: { session: { id: "fixer", state: "resting", role: "fix" }, landing: { by: "fix", land: false, why: "the ask left a question open", heldFor: ["question-open"] } }, ...over });
	const tendWith = async (pull: WorldPull): Promise<Tend> => {
		const tend = await tendOf({ prs: [pull] });
		stands.push(tend);
		await tend.tick();
		return tend;
	};

	test("with no fix landing at the head, it says so", async () => {
		const tend = await tendWith({ number: 4054, author: ME });
		await expect(tend.press.push(4054)).rejects.toThrow(`PR #4054 has no fix landing at head ${SHORT}.`);
	});

	test("once the head moved past the told fix, it says the fixer already pushed it", async () => {
		const tend = await tendWith(held());
		await tend.press.push(4054);
		tend.github(4054, { head: "c".repeat(40) });
		await tend.tick();
		await expect(tend.press.push(4054)).rejects.toThrow(`PR #4054's fixer already pushed its fix: the head moved from ${SHORT} to ccccccc.`);
	});

	test("while the told fixer is at work, it says the fixer is still working", async () => {
		const tend = await tendWith(held());
		await tend.press.push(4054);
		await tend.tick();
		await expect(tend.press.push(4054)).rejects.toThrow("PR #4054's fixer is still working on the push it was told to make.");
	});
});

describe("a Worker on a PR's branch", () => {
	const holder = async (tend: Tend) => (await tend.leases.book()).leases.find((lease) => lease.pr === 4058)?.holder ?? null;
	const onDraft = async (ahead: number): Promise<Tend> => {
		const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, isDraft: true })] }, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead }] });
		stands.push(tend);
		await tend.tick();
		return tend;
	};

	test("with nothing to push only reads it, and never takes its lease", async () => {
		const tend = await onDraft(0);
		await tend.tick();
		expect(await holder(tend)).toBeNull();
	});

	test("takes its lease once its checkout has commits the PR lacks", async () => {
		const tend = await onDraft(0);
		tend.leases.unpushed(PUFFIN, BRANCH, 2);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});
});

describe("a lease whose holding Worker has stopped", () => {
	const MINK = "sess-mink";
	const holder = async (tend: Tend) => (await tend.leases.book()).leases.find((lease) => lease.pr === 4058)?.holder ?? null;
	const held = async (over: Partial<WorldPull> = {}): Promise<Tend> => {
		const tend = await standing({ prs: [ejected({ dequeuedReason: undefined, ...over })] });
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		tend.leases.unpushed(PUFFIN, BRANCH, 0);
		return tend;
	};

	test("an exited holder of a PR out of draft loses it to the station once the grace has passed, and is told", async () => {
		const tend = await held();
		tend.leases.exits(PUFFIN);
		await tend.tick();
		tend.wait(31);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("You no longer hold #4058's lease") })]);
	});

	test("a holder exited for less than the grace keeps its lease", async () => {
		const tend = await held();
		tend.leases.exits(PUFFIN);
		await tend.tick();
		tend.wait(20);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});

	test("a holder idle at its prompt keeps a draft's lease however long it waits within a day", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.idles(PUFFIN);
		tend.wait(120);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});

	test("a holder Tend parked between turns keeps a draft's lease past the grace, and nobody is told", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.parks(PUFFIN);
		await tend.tick();
		tend.wait(31);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		tend.wait(89);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		expect(tend.leases.told()).toEqual([]);
	});

	test("a holder that pushed, let go and then stopped is never told it lost the lease", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.pushed(PUFFIN, [BRANCH]);
		tend.github(4058, { head: "c".repeat(40) });
		tend.wait(1);
		await tend.press.releaseLease(4058, PUFFIN);
		tend.leases.exits(PUFFIN);
		await tend.tick();
		tend.wait(31);
		await tend.tick();
		tend.wait(60);
		await tend.tick();
		expect(await holder(tend)).toBeNull();
		expect(tend.leases.told()).toEqual([]);
	});

	test("a holder whose session is gone from the board stands no longer", async () => {
		const tend = await held();
		tend.leases.leaves(PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
	});

	test("a draft whose holder exited goes to a Worker standing on its branch, never back to the exited one", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.exits(PUFFIN);
		await tend.tick();
		tend.wait(31);
		await tend.tick();
		expect(await holder(tend)).toBeNull();
		tend.leases.worker(MINK, "calm-mink", BRANCH);
		tend.leases.unpushed(MINK, BRANCH, 2);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: MINK, name: "calm-mink" });
	});
});

describe("a stopped Worker with unpushed work on its branch", () => {
	const LEAD = "sess-lead";
	const PUFFIN_HOLDER = { kind: "session", id: PUFFIN, name: "windy-puffin" } as const;
	const holder = async (tend: Tend) => (await tend.leases.book()).leases.find((lease) => lease.pr === 4058)?.holder ?? null;
	const failing = (): WorldPull => ({ number: 4058, author: ME, ci: "failing", failingChecks: ["unit"], branch: BRANCH, remembered: { selfReviewedAtHead: true } });
	const stopped = async (ahead: number, supervised: boolean): Promise<Tend> => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [failing()] }, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }, { sessionId: LEAD, slot: "steady-lead", branch: "brian/lead", ahead: 0 }] });
		stands.push(tend);
		await tend.tick();
		expect(await holder(tend)).toEqual(PUFFIN_HOLDER);
		if (supervised) tend.leases.supervisedBy(PUFFIN, LEAD);
		tend.leases.unpushed(PUFFIN, BRANCH, ahead);
		tend.leases.exits(PUFFIN);
		await tend.tick();
		tend.wait(31);
		await tend.tick();
		return tend;
	};
	const fixers = (tend: Tend) => tend.happened.filter((event) => event.kind === "started" && event.session !== PUFFIN);

	test("keeps its lease, and the fix lane does not start a fixer on its PR", async () => {
		const tend = await stopped(3, false);
		expect(await holder(tend)).toEqual(PUFFIN_HOLDER);
		expect(tend.store().explain(4058).lanes.fix?.decision).toMatchObject({ name: "isLeasedHere" });
		expect(fixers(tend)).toEqual([]);
		expect(tend.leases.told()).toEqual([]);
	});

	test("its checkout's unpushed commits are counted through the git seam, in its own checkout", async () => {
		const tend = await stopped(3, false);
		expect(tend.leases.gitCalls()).toContainEqual({ argv: ["rev-list", "--count", `refs/heads/${BRANCH}`, "--not", expect.stringMatching(/^[0-9a-f]{40}$/)], cwd: "/clones/windy-puffin" });
	});

	test("with nothing unpushed and no supervisor the station takes the lease and may fix it, as before", async () => {
		const tend = await stopped(0, false);
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
		expect(fixers(tend)).not.toEqual([]);
	});

	test("with nothing unpushed the station takes the lease, not its supervisor, and both hear why", async () => {
		const tend = await stopped(0, true);
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
		expect(tend.leases.told()).toEqual([
			expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("your session stopped, so the fixers station holds it now") }),
			expect.objectContaining({ to: LEAD, body: expect.stringContaining("windy-puffin's session stopped, so the fixers station holds #4058's lease now") }),
		]);
	});

	test("after the keep limit its supervisor is asked once, and letting it go frees the PR for the station", async () => {
		const tend = await stopped(3, true);
		tend.wait(12 * 60);
		await tend.tick();
		await tend.tick();
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: LEAD, body: expect.stringContaining("Keep it, or let it go with actions.fixers.releaseLease({ pr: 4058 })") })]);
		expect(await holder(tend)).toEqual(PUFFIN_HOLDER);
		expect(await tend.press.releaseLease(4058, LEAD)).toMatchObject({ pr: 4058, holder: "the fixers station" });
		expect(await holder(tend)).toEqual({ kind: "station", id: "fixers" });
	});

	test("after the keep limit with no supervisor the Fixers lead is asked for Brian", async () => {
		const tend = await stopped(3, false);
		tend.wait(12 * 60);
		await tend.tick();
		expect(tend.leadMails()).toContainEqual(expect.objectContaining({ body: expect.stringContaining("reassignLease({ pr: 4058, to: \"fixers\" })") }));
		expect(await holder(tend)).toEqual(PUFFIN_HOLDER);
	});

	test("another session may not let it go for the Worker", async () => {
		const tend = await stopped(3, false);
		await expect(tend.press.releaseLease(4058, LEAD)).rejects.toThrow("Only #4058's lease holder windy-puffin, the Worker supervising it once it stops or rests, or Brian with reassignLease releases it.");
	});
});

describe("a lease follows the Worker that holds it", () => {
	const LEAD = "sess-lead";
	const PRS = { kind: "station", id: "fixers" } as const;
	const holder = async (tend: Tend, pr = 4058) => (await tend.leases.book()).leases.find((lease) => lease.pr === pr)?.holder ?? null;
	const held = async (over: Partial<WorldPull> = {}): Promise<Tend> => {
		const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, ...over })] }, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }, { sessionId: LEAD, slot: "steady-lead", branch: "brian/lead", ahead: 0 }] });
		stands.push(tend);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		tend.leases.unpushed(PUFFIN, BRANCH, 0);
		return tend;
	};

	test("a resting Worker holding a PR out of draft loses the lease to PRs on the next pass, its summary in the feed", async () => {
		const tend = await held();
		tend.leases.rests(PUFFIN, "Opened #4058; it waits on review.");
		await tend.tick();
		expect(await holder(tend)).toEqual(PRS);
		expect(await tend.leases.feed()).toContainEqual(expect.objectContaining({ pr: 4058, what: expect.stringContaining("lease to the fixers station: windy-puffin came to rest") }));
		expect(JSON.stringify(await tend.leases.feed())).toContain("it waits on review.");
	});

	test("a feed damaged by a cut-off write still answers the leases, its writes without the damaged lines, and the skip is logged once", async () => {
		const tend = await held();
		tend.leases.rests(PUFFIN, "Opened #4058; it waits on review.");
		await tend.tick();
		tend.leases.damageFeed(`${"\u0000".repeat(40)}\n{"pr":4058,"at":"2026-11-02T03:0`);
		const read = await tend.press.leases(4058);
		await tend.press.leases(4058);
		expect(read.leases).toMatchObject([{ pr: 4058, holder: "the fixers station" }]);
		expect(read.writes).toContainEqual(expect.objectContaining({ pr: 4058, what: expect.stringContaining("windy-puffin came to rest") }));
		expect(tend.warnings().filter((line) => line.includes("skipped 2 damaged feed lines (likely a cut-off write)"))).toHaveLength(1);
	});

	test("on a draft it keeps the lease until a day idle, is woken once, and then the lease goes free, not to its supervisor", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.supervisedBy(PUFFIN, LEAD, "frontline");
		tend.leases.rests(PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		expect(await tend.press.leases(4058)).toMatchObject({ leases: [{ pr: 4058, holder: "windy-puffin", holderState: "resting", idleSince: expect.any(String) }] });
		tend.wait(24 * 60);
		await tend.tick();
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		expect(tend.leases.told().filter((each) => each.to === PUFFIN)).toEqual([expect.objectContaining({ body: expect.stringContaining("You hold #4058's lease") })]);
		tend.wait(31);
		await tend.tick();
		expect(await holder(tend)).toEqual(PRS);
	});

	test("a returned background Worker keeps a draft's lease while it rests", async () => {
		const tend = await held({ isDraft: true });
		tend.leases.supervisedBy(PUFFIN, LEAD);
		tend.leases.rests(PUFFIN);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});

	test("an archived Worker's leases go to PRs, whether or not it has a supervisor", async () => {
		const supervised = await held({ isDraft: true });
		supervised.leases.supervisedBy(PUFFIN, LEAD);
		supervised.leases.archive(PUFFIN);
		await supervised.tick();
		expect(await holder(supervised)).toEqual(PRS);
		const alone = await held({ isDraft: true });
		alone.leases.archive(PUFFIN);
		await alone.tick();
		expect(await holder(alone)).toEqual(PRS);
	});

	test("a running Worker keeps its leases", async () => {
		const tend = await held();
		tend.wait(48 * 60);
		await tend.tick();
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
		expect(await tend.press.leases(4058)).toMatchObject({ leases: [{ holderState: "running", idleSince: null }] });
	});

	test("Brian reassigns a lease to a session or to PRs, and the old holder hears it", async () => {
		const tend = await held({ isDraft: true });
		expect(await tend.press.reassignLease(4058, LEAD)).toMatchObject({ pr: 4058, holder: "steady-lead" });
		expect(await holder(tend)).toEqual({ kind: "session", id: LEAD, name: "steady-lead" });
		expect(tend.leases.told()).toContainEqual(expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("Brian gave #4058's lease to steady-lead") }));
		expect(await tend.press.reassignLease(4058, "fixers")).toMatchObject({ pr: 4058, holder: "the fixers station" });
		expect(await holder(tend)).toEqual(PRS);
		expect(await tend.leases.feed()).toContainEqual(expect.objectContaining({ by: "brian", what: expect.stringContaining("lease to steady-lead") }));
	});

	test("a stranger may not reassign a lease, nor give it to a session that does not stand", async () => {
		const tend = await held({ isDraft: true });
		await expect(tend.press.reassignLease(4058, LEAD, { kind: "session", id: "sess-mink" })).rejects.toThrow("Only Brian, or a lead acting on his word");
		await expect(tend.press.reassignLease(4058, "sess-nobody")).rejects.toThrow("sess-nobody");
		expect(await holder(tend)).toEqual({ kind: "session", id: PUFFIN, name: "windy-puffin" });
	});

	test("a free lease says so: the next writer takes it", async () => {
		const tend = await held({ isDraft: true });
		await tend.press.releaseLease(4058, PUFFIN);
		expect(await tend.press.leases(4058)).toMatchObject({ leases: [{ holder: null, holderState: "free: the next writer takes it" }] });
	});
});

describe("a push to a PR by someone other than its owner Worker", () => {
	const WOMBAT = "sess-wombat";
	const BEAR = "sess-bear";
	const PUSHED = "c".repeat(40);
	const CHANGES = { subjects: ["refactor(db): re-export the pool from one module"], files: 2, additions: 3, deletions: 4 };
	const owned = async (supervised: boolean) => {
		const workers = [{ sessionId: WOMBAT, slot: "nimble-wombat", branch: BRANCH, ahead: 0 }, ...(supervised ? [{ sessionId: BEAR, slot: "sandy-bear", branch: "main", ahead: 0 }] : [])];
		const tend = await tendOf({ prs: [ejected({ dequeuedReason: undefined, isDraft: true, isApproved: false, remembered: {} })] }, { workers });
		stands.push(tend);
		if (supervised) tend.leases.supervisedBy(WOMBAT, BEAR, "frontline");
		await tend.tick();
		const reviewer = tend.happened.find((event) => event.kind === "started")!.session;
		tend.pushesBring(PUSHED, CHANGES);
		return { tend, reviewer };
	};
	const pushedBy = async (tend: Tend, sessionId: string) => {
		tend.leases.pushed(sessionId, [BRANCH]);
		tend.github(4058, { head: PUSHED });
		await tend.tick();
		await tend.tick();
	};
	const pushMails = (tend: Tend) => [...tend.leases.told().filter((told) => told.body.includes("re-run your gate")), ...tend.leadMails().filter((mail) => mail.body.includes("re-run your gate"))];

	test("a self-review push mails the owner the new head, its commits, its diffstat, who pushed it and why", async () => {
		const { tend, reviewer } = await owned(false);
		await pushedBy(tend, reviewer);
		const told = tend.leases.told().filter((each) => each.to === WOMBAT);
		expect(told).toHaveLength(1);
		const body = told[0]!.body;
		expect(body).toContain(`#4058 moved from ${headOf(4058).slice(0, 7)} to ${PUSHED.slice(0, 7)}`);
		expect(body).toContain(`${reviewer} pushed it, a self-review simplification`);
		expect(body).toContain("- refactor(db): re-export the pool from one module");
		expect(body).toContain("2 files changed, +3 -4");
		expect(body).toContain("re-run your gate");
		expect(body).toContain("coderabbitai");
	});

	test("with a Lead over the owner, the Lead gets the same mail; without one, the Fixers Lead does", async () => {
		const supervised = await owned(true);
		await pushedBy(supervised.tend, supervised.reviewer);
		const toBear = supervised.tend.leases.told().filter((each) => each.to === BEAR);
		expect(toBear).toHaveLength(1);
		expect(toBear[0]!.body).toContain("nimble-wombat works on #4058 and was told:");
		expect(toBear[0]!.body).toContain("- refactor(db): re-export the pool from one module");
		expect(supervised.tend.leadMails().filter((mail) => mail.body.includes("re-run your gate"))).toEqual([]);

		const alone = await owned(false);
		await pushedBy(alone.tend, alone.reviewer);
		expect(alone.tend.leadMails().filter((mail) => mail.body.includes("re-run your gate"))).toEqual([expect.objectContaining({ body: expect.stringContaining("nimble-wombat works on #4058 and was told:") })]);
	});

	test("a push by the owner itself mails nobody", async () => {
		const { tend } = await owned(true);
		await pushedBy(tend, WOMBAT);
		expect(pushMails(tend)).toEqual([]);
	});

	test("commits GitHub cannot list still leave the owner told, saying so", async () => {
		const { tend, reviewer } = await owned(false);
		tend.pushesBring(PUSHED, null);
		await pushedBy(tend, reviewer);
		expect(tend.leases.told().filter((each) => each.to === WOMBAT)).toEqual([expect.objectContaining({ body: expect.stringContaining("GitHub did not list its commits") })]);
	});
});
