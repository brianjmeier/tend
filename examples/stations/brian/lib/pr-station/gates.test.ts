import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { ME, type World, type WorldPull } from "./testing/world";

const BRANCH = "brian/the-6234";
const PUFFIN = "sess-puffin";
const AS_PUFFIN = { kind: "session", id: PUFFIN } as const;
const ATTACK = { name: "attack", file: "handoffs/the-6234/attack-*.md" };
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }] });
	stands.push(tend);
	return tend;
};
const draft4058 = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4058, author: ME, ci: "green", isApproved: true, isDraft: true, branch: BRANCH, remembered: { selfReviewedAtHead: true }, ...over });
const writes = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft" || event.kind === "autoMerge");
const fedWhat = async (tend: Tend) => (await tend.leases.feed()).map((entry) => `${entry.by} ${entry.what}`);

describe("#4058: an attack gate holds the merge until the attack report is filed", () => {
	test("undrafting is put back and fed, auto-merge is refused by the gate's name, and filing the report lifts it", async () => {
		const tend = await standing({ prs: [draft4058()] });
		await tend.tick();
		await tend.press.setGate(4058, AS_PUFFIN, ATTACK);

		tend.github(4058, { isDraft: false, isAutoMergeOn: true });
		await tend.tick();
		expect(writes(tend)).toEqual([
			{ kind: "setDraft", pr: 4058, draft: true },
			{ kind: "autoMerge", pr: 4058, on: false, method: null },
		]);
		expect(await fedWhat(tend)).toEqual(["fixers draft (gate attack)", "fixers auto-merge off (gate attack)"]);

		await expect(tend.press.autoMerge(4058, true, AS_PUFFIN)).rejects.toThrow("#4058 is gated by attack (until handoffs/the-6234/attack-*.md is filed)");
		await expect(tend.press.autoMerge(4058, true)).rejects.toThrow("gated by attack");

		tend.leases.file("handoffs/the-6234/attack-preview-1.md");
		await tend.tick();
		expect(await fedWhat(tend)).toContain("fixers gate attack lifted");
		await tend.press.autoMerge(4058, true, AS_PUFFIN);
		expect(writes(tend).slice(-1)).toEqual([{ kind: "autoMerge", pr: 4058, on: true, method: null }]);
	});

	test("the requeue lane leaves a gated PR's auto-merge off", async () => {
		const tend = await standing({ prs: [draft4058({ isDraft: false })] });
		await tend.tick();
		await tend.press.setGate(4058, { kind: "brian" }, ATTACK);
		await tend.tick();
		await tend.tick();
		expect(writes(tend)).toEqual([{ kind: "setDraft", pr: 4058, draft: true }]);
	});
});

describe("who sets and lifts a gate", () => {
	test("the holder or Brian sets it; another session is refused", async () => {
		const tend = await standing({ prs: [draft4058()] });
		await tend.tick();
		await expect(tend.press.setGate(4058, { kind: "session", id: "sess-mink" }, ATTACK)).rejects.toThrow("windy-puffin");
		await tend.press.setGate(4058, { kind: "brian" }, { name: "e2e", check: "test" });
		expect((await tend.leases.book()).leases[0]!.gates).toEqual([expect.objectContaining({ name: "e2e", setBy: "brian", until: { kind: "check", name: "test" } })]);
	});

	test("a holder cannot replace a gate Brian set, only its own", async () => {
		const tend = await standing({ prs: [draft4058()] });
		await tend.tick();
		await tend.press.setGate(4058, { kind: "brian" }, ATTACK);
		await expect(tend.press.setGate(4058, AS_PUFFIN, { name: "attack", check: "test" })).rejects.toThrow("only they or Brian replace it");
		await tend.press.setGate(4058, AS_PUFFIN, { name: "e2e", check: "test" });
		await tend.press.setGate(4058, AS_PUFFIN, { name: "e2e", check: "lint" });
		expect((await tend.leases.book()).leases[0]!.gates.map((gate) => [gate.name, gate.setBy, gate.until])).toEqual([
			["attack", "brian", { kind: "file", pattern: ATTACK.file }],
			["e2e", PUFFIN, { kind: "check", name: "lint" }],
		]);
	});

	test("a check gate lifts when its check passes at the head", async () => {
		const tend = await standing({ prs: [draft4058({ ci: "running" })] });
		await tend.tick();
		await tend.press.setGate(4058, AS_PUFFIN, { name: "e2e", check: "test" });
		await tend.tick();
		expect((await tend.leases.book()).leases[0]!.gates).toHaveLength(1);
		tend.github(4058, { ci: "green" });
		await tend.tick();
		expect((await tend.leases.book()).leases[0]!.gates).toEqual([]);
		expect(tend.leases.told()).toEqual([expect.objectContaining({ to: PUFFIN, body: expect.stringContaining("e2e gate on #4058 lifted") })]);
	});

	test("Brian lifts a gate by name, and the lift is fed", async () => {
		const tend = await standing({ prs: [draft4058()] });
		await tend.tick();
		await tend.press.setGate(4058, AS_PUFFIN, ATTACK);
		await tend.press.liftGate(4058, "attack");
		expect((await tend.leases.book()).leases[0]!.gates).toEqual([]);
		expect(await fedWhat(tend)).toEqual(["brian gate attack lifted"]);
	});

	test("a file gate must name a plain path under the Workers state directory", async () => {
		const tend = await standing({ prs: [draft4058()] });
		await tend.tick();
		await expect(tend.press.setGate(4058, AS_PUFFIN, { name: "attack", file: "../../.ssh/*" })).rejects.toThrow("not a plain path");
	});
});
