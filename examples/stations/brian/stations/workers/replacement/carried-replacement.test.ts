import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ActionProps, CarriedLoadInput, CarriedLoadReceipt, Tend } from "tend";
import { requestTestKit, agentCaller } from "tend/testing";

import { asksRecord } from "../lib/asks-record";
import { heldSession, sessionBoard } from "../../../testing/session-board";
import { answerCarryConflicts, carriedProposal, carriedSlotLink, carryConflictsRecord, type CarryConflict } from "./carried-replacement";
import { replacementActions, replacementsRecord } from "./station-replacement";

const temps: string[] = [];
const STAMP = (): string => "2026-10-09T10:00:00.000Z";
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = realpathSync(mkdtempSync(join(tmpdir(), "tend-carried-replacement-"))); temps.push(path); return path; };
const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const put = (root: string, path: string, text: string): void => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };

const machineWithSlot = () => {
	const root = temp();
	const environment = { XDG_STATE_HOME: join(root, "state") };
	const slot = join(root, "tend-state", "carried", "pantry", "setup");
	put(slot, "pi/agent/AGENTS.md", "agents");
	put(slot, "pi/lessons.md", "lessons the devbox learned");
	put(slot, "scripts/tunnel", "#!");
	put(slot, "pi/agent/extensions/node_modules/left-pad/index.js", "installed here");
	writeFileSync(`${slot}.ledger.json`, JSON.stringify({ version: 1, files: [
		{ path: "pi/agent/AGENTS.md", byteLength: 6, sha256: sha("agents") },
		{ path: "pi/lessons.md", byteLength: 20, sha256: sha("lessons from the Mac") },
		{ path: "scripts/tunnel", byteLength: 2, sha256: sha("#!") },
	] }));
	put(join(root, "tend-state", "carried", "pantry", ".staging", "setup", "e".repeat(64)), "manifest.json", JSON.stringify({ version: 1, digest: "e".repeat(64), run: [], files: [
		{ path: "pi/agent/AGENTS.md", byteLength: 6, sha256: sha("agents"), executable: false },
		{ path: "pi/lessons.md", byteLength: 23, sha256: sha("lessons the Mac rewrote"), executable: false },
		{ path: "scripts/tunnel", byteLength: 2, sha256: sha("#!"), executable: true },
	] }));
	mkdirSync(dirname(carriedSlotLink(environment, "pantry", "setup")), { recursive: true });
	symlinkSync(slot, carriedSlotLink(environment, "pantry", "setup"));
	return { root, environment, slot };
};

const LESSONS_CONFLICT = { path: "pi/lessons.md", carried: sha("lessons the Mac rewrote"), onMachine: sha("lessons the devbox learned") };

test("a carry-conflict from the carrying station launches one Worker with the brief that names each file, both digests and the subtree to propose, and is answered with its slot", async () => {
	const { root } = machineWithSlot();
	const kit = requestTestKit({ stations: ["pantry", "workers"] });
	await kit.handle("pantry").open({ to: "workers", kind: "carry-conflict", id: "carry-conflict-setup-1", input: { slot: "setup", files: [LESSONS_CONFLICT] } });
	await kit.person().open({ to: "workers", kind: "carry-conflict", id: "carry-conflict-by-hand", input: { slot: "setup", files: [LESSONS_CONFLICT] } });
	const record = carryConflictsRecord({ path: join(root, "carry-conflicts.json") });
	const launched: { conflict: CarryConflict; brief: string }[] = [];
	await answerCarryConflicts({ tend: { requests: kit.handle("workers") }, ctx: { id: "workers", ...kit.props("workers") } }, {
		record, workers: "workers", now: STAMP,
		launch: async (conflict, brief) => { launched.push({ conflict, brief }); return { slot: "w-carry" }; },
	});

	expect(launched.map(({ conflict }) => conflict)).toEqual([{ requestId: "carry-conflict-setup-1", stationId: "pantry", slot: "setup", files: [LESSONS_CONFLICT], at: STAMP() }]);
	const brief = launched[0]!.brief;
	expect(brief).toContain("pantry's carried \"setup\" tree: 1 file differ");
	expect(brief).toContain(`- pi/lessons.md: carried ${LESSONS_CONFLICT.carried.slice(0, 12)}, here ${LESSONS_CONFLICT.onMachine.slice(0, 12)}`);
	expect(brief).toContain('actions.workers.replaceStation { stationId: "pantry", carried: { slot: "setup", path: "pi" }, message }');
	const outcomes = Object.fromEntries(kit.standing.map((request) => [request.id, request.outcome]));
	expect(outcomes["carry-conflict-setup-1"]).toMatchObject({ state: "settled", result: { slot: "w-carry" } });
	expect(outcomes["carry-conflict-by-hand"]).toMatchObject({ state: "refused", refusal: "A carry-conflict comes from the station that carries the tree." });
	expect(await record.latest("pantry", "setup")).toMatchObject({ requestId: "carry-conflict-setup-1" });
});

test("a Worker stages the merged subtree from the slot behind one confirm ask, and the press lands it through stations.load with carried naming the slot and the subtree, against the owner's tree as last carried", async () => {
	const { root, environment, slot } = machineWithSlot();
	const conflicts = carryConflictsRecord({ path: join(root, "carry-conflicts.json") });
	await conflicts.hold({ requestId: "carry-conflict-setup-1", stationId: "pantry", slot: "setup", files: [LESSONS_CONFLICT], at: STAMP() });
	const asks = asksRecord({ path: join(root, "asks.json"), now: STAMP });
	const loads: CarriedLoadInput[] = [];
	const tend = {
		stations: {
			source: async (input: { stationId: string }) => ({ stationId: input.stationId, destinationName: "pantry", sourceDigest: "f".repeat(64), manifest: { version: 1, files: [] } }),
			load: async (input: CarriedLoadInput): Promise<CarriedLoadReceipt> => {
				loads.push(input);
				return { requestId: input.requestId, stationId: "pantry", sourceDigest: "d".repeat(64), destinationName: "pantry", carried: { ...input.operation.carried, from: "/Users/someone/setup", files: 2, skipped: [] } };
			},
		},
	} as unknown as Tend<unknown, unknown>;
	const board = sessionBoard("workers");
	Object.assign(tend, { sessions: { ask: board.raise } });
	const actions = replacementActions<unknown, unknown>({ record: replacementsRecord({ path: join(root, "replacements.json"), now: STAMP }), asks, environment, conflicts });
	const worker: ActionProps = { machine: "brian@dev", id: "workers", title: "Workers", get sessions() { return [heldSession("sess-1", board.asks())]; }, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } };
	const carried = { slot: "setup", path: "pi" };
	const message = { subject: "Keep the lessons the devbox learned", body: "Merged the Mac's rewrite with the devbox's lesson." };

	expect(await actions.stationSource.run(tend, { stationId: "pantry", carried } as never, worker)).toMatchObject({ stationId: "pantry", carried, directory: join(slot, "pi"), files: 2, changed: ["pi/lessons.md"] });
	await expect(actions.replaceStation.run(tend, { stationId: "pantry", carried, directory: slot, message } as never, worker)).rejects.toThrow("name carried or directory, not both");
	await expect(actions.replaceStation.run(tend, { stationId: "pantry", carried: { slot: "setup", path: "scripts" }, message } as never, worker)).rejects.toThrow("No file under scripts changed on this machine");
	await expect(actions.replaceStation.run(tend, { stationId: "pantry", carried: { slot: "other", path: "pi" }, message } as never, worker)).rejects.toThrow("No carry-conflict from pantry about its other slot");

	put(slot, "pi/lessons.md", "lessons the Mac rewrote, and the devbox's lesson");
	const staged = (await actions.replaceStation.run(tend, { stationId: "pantry", carried, message } as never, worker)) as { askId: string; changed: string[] };
	expect(staged).toMatchObject({ askId: "ask:core-1", carried, changed: ["pi/lessons.md"], files: 2 });
	expect(board.asks()[0]!.questions[0]!.question).toBe("Carry pi of pantry's setup back?");
	const stagedRecord = await replacementsRecord({ path: join(root, "replacements.json"), now: STAMP }).find("ask:core-1");
	expect((await actions.confirmFor(stagedRecord!)).context).toContain("Changed on this machine: pi/lessons.md.");
	expect(board.asks()[0]!.context).toStartWith(`Carrying pi of pantry's setup back: ${message.subject}. Changed on this machine: pi/lessons.md. 2 files,`);
	expect(board.asks()[0]!.context).toContain(message.body);
	await expect(actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).rejects.toThrow("still open");

	board.answer("ask:core-1", ["Yes"], { kind: "person" });
	put(slot, "pi/lessons.md", "edited again after the press was asked for");
	await expect(actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).rejects.toThrow("changed since the person saw it");
	put(slot, "pi/lessons.md", "lessons the Mac rewrote, and the devbox's lesson");
	const receipt = await actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker);
	expect(receipt).toMatchObject({ carried: { slot: "setup", path: "pi", files: 2 } });
	const merged = "lessons the Mac rewrote, and the devbox's lesson";
	expect(loads).toEqual([{
		requestId: "carry-core-1",
		source: { machine: "brian@dev", directory: join(slot, "pi"), expectedManifest: { version: 1, files: [
			{ path: "agent/AGENTS.md", byteLength: 6, sha256: sha("agents"), executable: false },
			{ path: "lessons.md", byteLength: Buffer.byteLength(merged), sha256: sha(merged), executable: false },
		] } },
		destinationName: "pantry",
		operation: { kind: "replace", expectedStationId: "pantry", carried,
			expectedSourceDigest: sha(JSON.stringify({ files: [["agent/AGENTS.md", sha("agents"), false], ["lessons.md", LESSONS_CONFLICT.carried, false]] })) },
		change: message,
	}]);
	expect(await actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).toEqual(receipt);
	expect(loads).toHaveLength(1);
});

test("a slot the setup's run: step never linked is refused with where the link belongs", async () => {
	const root = temp();
	const environment = { XDG_STATE_HOME: join(root, "state") };
	const conflicts = carryConflictsRecord({ path: join(root, "carry-conflicts.json") });
	await conflicts.hold({ requestId: "r", stationId: "pantry", slot: "setup", files: [LESSONS_CONFLICT], at: STAMP() });
	const actions = replacementActions<unknown, unknown>({ record: replacementsRecord({ path: join(root, "replacements.json"), now: STAMP }), asks: asksRecord({ path: join(root, "asks.json"), now: STAMP }), environment, conflicts });
	const worker: ActionProps = { machine: "brian@dev", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } };
	await expect(actions.stationSource.run({} as Tend<unknown, unknown>, { stationId: "pantry", carried: { slot: "setup", path: "pi" } } as never, worker))
		.rejects.toThrow(`${carriedSlotLink(environment, "pantry", "setup")} is missing: the setup's .tend-carry run: step links it`);
});

const carriedActions = (root: string, environment: Record<string, string>, conflicts: ReturnType<typeof carryConflictsRecord>) =>
	replacementActions<unknown, unknown>({ record: replacementsRecord({ path: join(root, "replacements.json"), now: STAMP }), asks: asksRecord({ path: join(root, "asks.json"), now: STAMP }), environment, conflicts });

const tendLoading = (loads: CarriedLoadInput[], board: ReturnType<typeof sessionBoard> = sessionBoard("workers")) => ({
	sessions: { ask: board.raise },
	stations: {
		source: async (input: { stationId: string }) => ({ stationId: input.stationId, destinationName: "pantry", sourceDigest: "f".repeat(64), manifest: { version: 1, files: [] } }),
		load: async (input: CarriedLoadInput): Promise<CarriedLoadReceipt> => {
			loads.push(input);
			return { requestId: input.requestId, stationId: "pantry", sourceDigest: "d".repeat(64), destinationName: "pantry", carried: { ...input.operation.carried, from: "/Users/someone/setup", files: 0, skipped: [] } };
		},
	},
}) as unknown as Tend<unknown, unknown>;

const machineWorker = (board: ReturnType<typeof sessionBoard> = sessionBoard("workers")): ActionProps => ({ machine: "brian@dev", id: "workers", title: "Workers", get sessions() { return [heldSession("sess-1", board.asks())]; }, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } });

test("a carried file the machine no longer holds as a file is expected on the owner with the mode the owner carried it with, executable included", async () => {
	const { root, environment, slot } = machineWithSlot();
	rmSync(join(slot, "scripts", "tunnel"));
	mkdirSync(join(slot, "scripts", "tunnel"));
	const conflicts = carryConflictsRecord({ path: join(root, "carry-conflicts.json") });
	await conflicts.hold({ requestId: "carry-conflict-setup-2", stationId: "pantry", slot: "setup", files: [{ path: "scripts/tunnel", carried: sha("#!"), onMachine: null }], at: STAMP() });
	const actions = carriedActions(root, environment, conflicts);
	const loads: CarriedLoadInput[] = [];
	const board = sessionBoard("workers");
	const carried = { slot: "setup", path: "scripts" };
	await actions.replaceStation.run(tendLoading(loads, board), { stationId: "pantry", carried, message: { subject: "Drop the tunnel script", body: "The devbox replaced it." } } as never, machineWorker(board));
	board.answer("ask:core-1", ["Yes"], { kind: "person" });
	await actions.landReplacement.run(tendLoading(loads, board), { askId: "ask:core-1" } as never, machineWorker(board));
	expect(loads.map((load) => [load.source.expectedManifest, load.operation.expectedSourceDigest])).toEqual([
		[{ version: 1, files: [] }, sha(JSON.stringify({ files: [["tunnel", sha("#!"), true]] }))],
	]);
});

test("a staged carry naming a link is ignored when the owner's mode of a carried file is read, so it is never proposed", async () => {
	const root = temp();
	const slot = join(root, "tend-state", "carried", "pantry", "setup");
	put(slot, "pi/agent/AGENTS.md", "agents");
	writeFileSync(`${slot}.ledger.json`, JSON.stringify({ version: 1, files: [{ path: "pi/agent/AGENTS.md", byteLength: 6, sha256: sha("agents") }] }));
	const link = "AGENTS.md";
	put(join(root, "tend-state", "carried", "pantry", ".staging", "setup", "e".repeat(64)), "manifest.json", JSON.stringify({ version: 1, digest: "e".repeat(64), run: [], files: [
		{ path: "pi/agent/AGENTS.md", byteLength: 6, sha256: sha("agents"), executable: false, link: null },
		{ path: "pi/agent/linked.md", byteLength: Buffer.byteLength(link), sha256: sha(link), executable: false, link },
	] }));
	const conflict: CarryConflict = { requestId: "carry-conflict-setup-9", stationId: "pantry", slot: "setup", files: [{ path: "pi/agent/linked.md", carried: sha(link), onMachine: null }], at: STAMP() };
	await expect(carriedProposal(slot, conflict, "pi/agent"))
		.rejects.toThrow(`No staged carry of pantry's setup slot names pi/agent/linked.md at ${sha(link).slice(0, 12)}, so its mode on the owner is unknown`);
});

test("a carried file whose mode on the owner no staged carry records is refused with what to do, never guessed", async () => {
	const { root, environment, slot } = machineWithSlot();
	rmSync(join(root, "tend-state", "carried", "pantry", ".staging"), { recursive: true });
	rmSync(join(slot, "scripts", "tunnel"));
	mkdirSync(join(slot, "scripts", "tunnel"));
	const conflicts = carryConflictsRecord({ path: join(root, "carry-conflicts.json") });
	await conflicts.hold({ requestId: "carry-conflict-setup-3", stationId: "pantry", slot: "setup", files: [{ path: "scripts/tunnel", carried: sha("#!"), onMachine: null }], at: STAMP() });
	await expect(carriedActions(root, environment, conflicts).replaceStation.run(tendLoading([]), { stationId: "pantry", carried: { slot: "setup", path: "scripts" }, message: { subject: "Drop it", body: "Gone." } } as never, machineWorker()))
		.rejects.toThrow(`No staged carry of pantry's setup slot names scripts/tunnel at ${sha("#!").slice(0, 12)}, so its mode on the owner is unknown: this carry-conflict is older than what the slot staged since. Answer the next carry-conflict of the slot, which names a staged carry.`);
});
