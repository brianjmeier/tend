import { describe, expect, test } from "bun:test";

import { askOf, decodeKeeperBook, EMPTY_KEEPERS, keeperBookText, settledOf, withAsk, type KeeperBook, type LeaseAsk } from "./pr-keeper";
import type { Holder, Lease, LeaseBook, SessionHolder } from "./pr-leases";
import { restacksOf } from "./pr-restacks";
import { NO_RULES } from "./merge-rules";

const AT = "2026-10-26T21:00:00.000Z";
const session = (id: string): SessionHolder => ({ kind: "session", id, name: id.replace("sess-", "") });
const PUFFIN = session("sess-puffin");
const MINK = session("sess-mink");
const OTTER = session("sess-otter");
const lease = (pr: number, holder: Holder | null, branch = `b-${pr}`): Lease => ({ pr, branch, project: "doc-id", holder, since: AT, head: "a".repeat(40), headAt: AT, delegated: [], gates: [], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] });
const book = (...leases: Lease[]): LeaseBook => ({ version: 1, leases });
const ask = (by: SessionHolder): LeaseAsk => ({ pr: 4058, by, why: "a fix", at: AT });

describe("asking for a lease", () => {
	test("code grants an unheld lease and wakes the keeper only for the first ask on a held one", () => {
		expect(askOf(book(lease(4058, null)), EMPTY_KEEPERS, 4058, MINK)).toEqual({ kind: "granted" });
		expect(askOf(book(lease(4058, PUFFIN)), EMPTY_KEEPERS, 4058, PUFFIN)).toEqual({ kind: "yours" });
		expect(askOf(book(lease(4058, PUFFIN)), EMPTY_KEEPERS, 4058, MINK)).toEqual({ kind: "contested", holder: PUFFIN, wake: true });
		const asked: KeeperBook = withAsk(EMPTY_KEEPERS, ask(MINK));
		expect(askOf(book(lease(4058, PUFFIN)), asked, 4058, OTTER)).toEqual({ kind: "contested", holder: PUFFIN, wake: false });
		expect(askOf(book(lease(4058, PUFFIN)), asked, 4058, MINK)).toEqual({ kind: "waiting", holder: PUFFIN });
		expect(askOf(book(), EMPTY_KEEPERS, 4058, MINK).kind).toBe("refused");
	});

	test("the keepers' book reads back what it wrote", () => {
		const kept: KeeperBook = { version: 1, keepers: [{ project: "doc-id", session: "sess-keeper" }], asks: [ask(MINK)] };
		expect(decodeKeeperBook(keeperBookText(kept))).toEqual(kept);
		expect(() => decodeKeeperBook("{\"version\":1}")).toThrow("malformed");
	});
});

describe("the keeper's verdicts", () => {
	const held = lease(4058, PUFFIN);
	test("grant goes to an asker, transfer (Brian's alone) to a live session, deny keeps the holder; each needs a reason", () => {
		expect(settledOf(held, [ask(MINK)], [], { verdict: "grant", to: "mink", reason: "r" }, AT, "lock keeper").holder).toEqual(MINK);
		expect(() => settledOf(held, [ask(MINK)], [OTTER], { verdict: "grant", to: "otter", reason: "r" }, AT, "lock keeper")).toThrow("one of its askers: mink");
		expect(settledOf(held, [ask(MINK)], [OTTER], { verdict: "transfer", to: "otter", reason: "r" }, AT, "brian").holder).toEqual(OTTER);
		expect(() => settledOf(held, [ask(MINK)], [OTTER], { verdict: "transfer", to: "otter", reason: "r" }, AT, "lock keeper")).toThrow("Only Brian gives #4058 to a session that did not ask");
		expect(() => settledOf(held, [], [], { verdict: "transfer", to: "ghost", reason: "r" }, AT, "brian")).toThrow("ghost is not one");
		const denied = settledOf(held, [ask(MINK)], [], { verdict: "deny", to: null, reason: "Puffin finishes first." }, AT, "brian");
		expect(denied.holder).toEqual(PUFFIN);
		expect(denied.fed).toEqual(expect.objectContaining({ by: "brian", what: "lease kept (deny)", newWork: false }));
		expect(denied.told.map((told) => told.to)).toEqual(["sess-mink", "sess-puffin"]);
		expect(() => settledOf(held, [ask(MINK)], [], { verdict: "deny", to: null, reason: " " }, AT, "brian")).toThrow("reason");
	});
});

describe("restacks", () => {
	const pr = (number: number, branch: string, base: string, head = "a".repeat(40)) => ({ number, branch, base, head, isDraft: true, project: "doc-id" });
	const moved = (number: number) => ({ pr: number, at: AT, by: "sess-puffin", what: "push", fromHead: "a".repeat(40), toHead: "c".repeat(40), newWork: true });
	test("a move tells the session holding each PR directly above, lowest first; station holders and PRs elsewhere hear nothing", () => {
		const prs = [pr(1, "one", "main"), pr(2, "two", "one"), pr(3, "three", "two"), pr(4, "four", "one"), pr(5, "five", "main")];
		const leases = book(lease(1, PUFFIN, "one"), lease(2, MINK, "two"), lease(3, OTTER, "three"), lease(4, { kind: "station", id: "fixers" }, "four"), lease(5, OTTER, "five"));
		expect(restacksOf(leases, prs, [moved(1)]).map((restack) => [restack.pr, restack.holder.id])).toEqual([[2, "sess-mink"]]);
		expect(restacksOf(leases, prs, [moved(2), moved(1)]).map((restack) => restack.pr)).toEqual([2, 3]);
		expect(restacksOf(leases, prs, [{ ...moved(1), toHead: "a".repeat(40) }])).toEqual([]);
	});
});
