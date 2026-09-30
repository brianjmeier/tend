/**
 * The reason a clone is kept, as the row prints it (R7): a fragment beside
 * the controller's sentence, and the way back from a sentence alone — the
 * roster recorded sentences before there were fragments.
 */

import { describe, expect, test } from "bun:test";

import { CLONE_RETENTION, couldNotVerify, diskSize, retentionOf } from "./clone-retention";

describe("clone retention", () => {
	test("a clone's size reads in the unit a person would say it in", () => {
		expect(diskSize(1_503_238_553)).toBe("1.4 GB");
		expect(diskSize(431_964_160)).toBe("412 MB");
		expect(diskSize(8_192)).toBe("8 KB");
		expect(diskSize(0)).toBe("0 KB");
	});

	test("every verdict carries a fragment and a sentence, and the fragment is never the sentence", () => {
		for (const each of Object.values(CLONE_RETENTION)) {
			expect(each.fragment.length).toBeGreaterThan(0);
			expect(each.sentence.endsWith(".")).toBe(true);
			expect(each.fragment).not.toBe(each.sentence);
		}
		expect(CLONE_RETENTION.dirty.fragment).toBe("changed or untracked files");
		expect(couldNotVerify("git failed.")).toEqual({ fragment: "could not verify", sentence: "Could not verify the checkout: git failed." });
	});

	test.each([
		["Already removed.", "already removed"],
		["Clone retained: The checkout contains changed, untracked, or ignored files.", "changed or untracked files"],
		["Local commits or stashes are not covered by the recorded origin refs.", "local commits outside origin"],
		["This clone has no confirmed removed owner; it may still be in use.", "workspace not owned"],
		["Clone retained: Could not verify the checkout: git failed.", "could not verify"],
		["Something nobody wrote down.", "could not verify"],
	])("a record from before R7, %s → %s", (sentence, fragment) => {
		const read = retentionOf({ reason: sentence });
		expect(read.fragment).toBe(fragment);
		expect(read.sentence).toBe(sentence.replace(/^Clone retained: /, ""));
	});

	test("a record that carries its fragment is read as written, never looked up", () => {
		expect(retentionOf({ reason: "Something nobody wrote down.", fragment: "files outside the checkout" })).toEqual({ fragment: "files outside the checkout", sentence: "Something nobody wrote down." });
	});
});
