import { describe, expect, test } from "bun:test";

import { gateFixesOf, gateKey, gatePatternRefusal, gateRefusal, liftedOf, withGate, withoutGate } from "./pr-gates";
import type { Gate, LeaseBook } from "./pr-leases";
import { NO_RULES } from "./merge-rules";

const AT = "2026-10-23T11:09:05.000Z";
const HEAD = "a".repeat(40);
const ATTACK: Gate = { name: "attack", until: { kind: "file", pattern: "handoffs/the-6234/attack-*.md" }, setBy: "sess-puffin", at: AT };
const book = (gates: Gate[]): LeaseBook => ({
	version: 1,
	leases: [{ pr: 4058, branch: "brian/the-6234", project: "document-identity", holder: { kind: "session", id: "sess-puffin", name: "windy-puffin" }, since: AT, head: HEAD, headAt: AT, delegated: [], gates, rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] }],
});

describe("a gate keeps its PR a draft with auto-merge off", () => {
	test("an open gate puts back the draft and turns auto-merge off; an ungated PR is left alone", () => {
		expect(gateFixesOf(book([ATTACK]), [{ number: 4058, isDraft: false, isAutoMergeOn: true }])).toEqual([
			{ pr: 4058, write: "draft", gate: ATTACK },
			{ pr: 4058, write: "auto-merge off", gate: ATTACK },
		]);
		expect(gateFixesOf(book([ATTACK]), [{ number: 4058, isDraft: true, isAutoMergeOn: false }])).toEqual([]);
		expect(gateFixesOf(book([]), [{ number: 4058, isDraft: false, isAutoMergeOn: true }])).toEqual([]);
	});

	test("the refusal names the gate, what it waits for, and how Brian lifts it", () => {
		expect(gateRefusal(4058, ATTACK)).toBe("#4058 is gated by attack (until handoffs/the-6234/attack-*.md is filed): it stays a draft with auto-merge off, and it does not merge, until then. Brian can lift the gate with actions.fixers.liftGate({ pr: 4058, name: \"attack\" }).");
	});
});

describe("setting and lifting gates", () => {
	test("a gate with the same name replaces the old one, and lifting removes it", () => {
		const replaced = withGate(book([ATTACK]), 4058, { ...ATTACK, until: { kind: "check", name: "e2e" } });
		expect(replaced.leases[0]!.gates).toEqual([{ ...ATTACK, until: { kind: "check", name: "e2e" } }]);
		expect(withoutGate(replaced, 4058, "attack").leases[0]!.gates).toEqual([]);
	});

	test("a met gate lifts and is fed as no new work; a gate replaced since it was met stays", () => {
		const { book: after, fed } = liftedOf(book([ATTACK]), new Set([gateKey(4058, ATTACK)]), AT, "fixers");
		expect(after.leases[0]!.gates).toEqual([]);
		expect(fed).toEqual([{ pr: 4058, at: AT, by: "fixers", what: "gate attack lifted", fromHead: HEAD, toHead: HEAD, newWork: false }]);
		expect(liftedOf(book([ATTACK]), new Set(), AT, "fixers").fed).toEqual([]);
		const replaced: Gate = { ...ATTACK, until: { kind: "check", name: "e2e" }, at: "2026-10-23T11:10:00.000Z" };
		expect(liftedOf(book([replaced]), new Set([gateKey(4058, ATTACK)]), AT, "fixers").book.leases[0]!.gates).toEqual([replaced]);
	});

	test("a file gate names a plain path under the Workers state directory", () => {
		expect(gatePatternRefusal("handoffs/the-6234/attack-*.md")).toBeNull();
		for (const pattern of ["", "/etc/passwd", "../secrets/*", "handoffs/*/attack.md", "handoffs//x"]) expect(gatePatternRefusal(pattern)).not.toBeNull();
	});
});
