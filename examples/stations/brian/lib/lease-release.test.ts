import { expect, test } from "bun:test";

import { releaseLeasesOf } from "./lease-release";
import { NO_RULES } from "./merge-rules";
import type { Holder, LeaseBook } from "./pr-leases";

const bookOf = (holders: Readonly<Record<number, Holder | null>>): LeaseBook => ({
	version: 1,
	leases: Object.entries(holders).map(([pr, holder]) => ({ pr: Number(pr), branch: `brian/b-${pr}`, project: "packs", holder, since: "2026-10-30T13:00:00.000Z", head: "b".repeat(40), headAt: "2026-10-30T13:00:00.000Z", delegated: [], gates: [], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] })),
});
const BUILDER: Holder = { kind: "session", id: "sess-builder", name: "bf6f1418" };

test("a leaving session releases every lease it holds, and only those", async () => {
	const released: number[] = [];
	await releaseLeasesOf({ book: async () => bookOf({ 3605: BUILDER, 3606: { kind: "station", id: "fixers" }, 3607: BUILDER, 3608: null }), release: async (_as, pr) => { released.push(pr); }, warn: () => {} })("sess-builder");
	expect(released).toEqual([3605, 3607]);
});

test("a refused release is said and the rest still go", async () => {
	const released: number[] = [];
	const warned: string[] = [];
	await releaseLeasesOf({
		book: async () => bookOf({ 3605: BUILDER, 3607: BUILDER }),
		release: async (_as, pr) => { if (pr === 3605) throw new Error("no such action"); released.push(pr); },
		warn: (line) => { warned.push(line); },
	})("sess-builder");
	expect(released).toEqual([3607]);
	expect(warned).toEqual(["could not release #3605's lease for sess-builder: no such action"]);
});

test("an unreadable lease book is said and the session still leaves", async () => {
	const warned: string[] = [];
	await releaseLeasesOf({ book: async () => { throw new Error("malformed"); }, release: async () => {}, warn: (line) => { warned.push(line); } })("sess-builder");
	expect(warned).toEqual(["could not read the PR lease book before sess-builder leaves: malformed"]);
});
