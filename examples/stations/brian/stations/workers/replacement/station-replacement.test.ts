import { afterEach, expect, test } from "bun:test";
import { agentCaller } from "tend/testing";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActionProps, StationChange, StationLoadInput, StationLoadReceipt, Tend } from "tend";

import { asksRecord } from "../lib/asks-record";
import { moveOpenAsks } from "../lib/asks-move";
import { heldSession, sessionBoard } from "../../../testing/session-board";
import { carryConflictsRecord } from "./carried-replacement";
import { digestTree, draftDirectory, readDraft, replacementActions, replacementsRecord, stagedConfirm } from "./station-replacement";

const temps: string[] = [];
const STAMP = (): string => "2026-09-16T10:00:00.000Z";
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-station-replacement-")); temps.push(path); return path; };

const entry = (version: string) => `export default { id: "workers", version: ${JSON.stringify(version)} }\n`;
const encoded = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, contents: Buffer.from(text).toString("base64") }));
const bytesOf = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => ({ path, bytes: Buffer.from(text) }));
const DAEMON_DIGEST_OF_THREE = "4be7659af1667b81f45cb7f47a5f1bcb84fb5d811daa49c318f94d62e3ba7c3c";
const DAEMON_DIGEST_OF_OWNER = "af967537101ab18d63429e386916354d42cd2efc754df5d581d32f5594bf671e";

test("a draft is digested exactly as the daemon digests a transfer, and read with the source filesystem's refusals", async () => {
	const root = temp();
	const files = { "tend.station.ts": entry("one"), "lib/helper.ts": "export const helper = 1\n", "README.md": "# Workers\n" };
	for (const [path, text] of Object.entries(files)) { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text); }
	const draft = await readDraft(root);
	expect(draft.sourceDigest).toBe(DAEMON_DIGEST_OF_THREE);
	expect(digestTree(bytesOf(files))).toBe(draft.sourceDigest);
	expect(draft.manifest.files.map((file) => file.path)).toEqual(["README.md", "lib/helper.ts", "tend.station.ts"]);
	expect(draft.manifest.files[2]!).toMatchObject({ byteLength: Buffer.byteLength(files["tend.station.ts"]) });

	symlinkSync(join(root, "lib"), join(root, "shared"));
	await expect(readDraft(root)).rejects.toThrow("it is a symlink");
	rmSync(join(root, "shared"));
	writeFileSync(join(root, ".profile.json"), "{}");
	await expect(readDraft(root)).rejects.toThrow("a dot-name");
	rmSync(join(root, ".profile.json"));
	rmSync(join(root, "tend.station.ts"));
	await expect(readDraft(root)).rejects.toThrow("has no tend.station.ts");
});

test("stationSource copies the owner's source into a draft; replaceStation refuses an unchanged draft, stages a changed one behind a confirm question on the Worker's board; landReplacement trusts only Brian's answer there and the bytes he saw", async () => {
	const state = temp();
	const environment = { XDG_STATE_HOME: state };
	const asks = asksRecord({ path: join(state, "asks.json"), now: STAMP });
	const record = replacementsRecord({ path: join(state, "replacements.json"), now: STAMP });
	const owner = { "tend.station.ts": entry("one"), "lib/helper.ts": "export const helper = 1\n" };
	const ownerDigest = DAEMON_DIGEST_OF_OWNER;
	expect(digestTree(bytesOf(owner))).toBe(ownerDigest);
	const loads: StationLoadInput[] = [];
	const receipt: StationLoadReceipt = { requestId: "replace-core-1", stationId: "workers", sourceDigest: "x".repeat(64), destinationName: "workers",
		activation: { machine: "brian@dev", fingerprint: "fp-2", revision: 9 }, viewStatus: "built" };
	const tend = {
		stations: {
			source: async (input: { stationId: string; files?: boolean }) => ({ stationId: input.stationId, destinationName: "workers", sourceDigest: ownerDigest,
				manifest: { version: 1, files: bytesOf(owner).map((file) => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: "0".repeat(64) })) },
				...(input.files ? { files: encoded(owner) } : {}) }),
			load: async (input: StationLoadInput) => { loads.push(input); return { ...receipt, requestId: input.requestId }; },
		},
	} as unknown as Tend<unknown, unknown>;
	const board = sessionBoard("workers");
	Object.assign(tend, { sessions: { ask: board.raise } });
	const actions = replacementActions<unknown, unknown>({ record, asks, environment, conflicts: carryConflictsRecord({ path: join(state, "carry-conflicts.json") }) });
	const worker: ActionProps = { machine: "brian@dev", id: "workers", title: "Workers", get sessions() { return [heldSession("sess-1", board.asks())]; }, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } };
	const other: ActionProps = { ...worker, caller: agentCaller("sess-2") };
	const you: ActionProps = { ...worker, caller: { kind: "user" } };

	await expect(actions.stationSource.run(tend, { stationId: "workers" } as never, you)).rejects.toThrow("Only a Worker changes a station");
	const copied = (await actions.stationSource.run(tend, { stationId: "workers" } as never, worker)) as { stationId: string; destinationName: string; directory: string; files: number; sourceDigest: string };
	const directory = draftDirectory("sess-1", "workers", environment);
	expect(copied).toEqual({ stationId: "workers", destinationName: "workers", sourceDigest: ownerDigest, directory, files: 2 });
	expect((await readDraft(directory)).sourceDigest).toBe(ownerDigest);

	const message = { subject: "Run the self review before undrafting", body: "Why: the handoff undrafted before the review ran.\n\nTested: bun test lib/handoff.test.ts" };
	await expect(actions.replaceStation.run(tend, { stationId: "workers", message } as never, worker)).rejects.toThrow("is the running source, unchanged");
	writeFileSync(join(directory, "tend.station.ts"), entry("two"));
	const draft = await readDraft(directory);
	await expect(actions.replaceStation.run(tend, { stationId: "workers", directory: state, message } as never, worker)).rejects.toThrow("is not one of this Worker's drafts");
	await expect(actions.replaceStation.run(tend, { stationId: "workers", message: { subject: "   " } } as never, worker)).rejects.toThrow("one line of at most 72 characters");
	await expect(actions.replaceStation.run(tend, { stationId: "workers", message: { subject: "s".repeat(73) } } as never, worker)).rejects.toThrow("one line of at most 72 characters");
	await expect(actions.replaceStation.run(tend, { stationId: "workers", message: { subject: "Two\nlines" } } as never, worker)).rejects.toThrow("one line of at most 72 characters");
	const staged = (await actions.replaceStation.run(tend, { stationId: "workers", message: { ...message, subject: `  ${message.subject}  ` } } as never, worker)) as { askId: string; next: string; subject: string };
	expect(staged.askId).toBe("ask:core-1");
	expect(staged.subject).toBe(message.subject);
	expect((await record.find("ask:core-1"))!.message).toEqual(message);
	const [ask] = board.asks();
	expect(board.asks()).toHaveLength(1);
	expect(ask).toMatchObject({ raisedBy: { kind: "station", stationId: "workers" }, wait: { waits: true }, answer: null });
	expect(ask!.questions.map((question) => [question.question, question.options.map((option) => option.label)])).toEqual([["Replace workers with this version?", ["Yes", "No"]]]);
	expect(ask!.questions[0]!.options[0]!.consequence).toContain(message.subject);
	expect(ask!.questions[0]!.options[1]!.consequence).toBe("Nothing changes.");
	expect(ask!.context.startsWith(`Replacing station workers: ${message.subject}.`)).toBe(true);
	expect(ask!.context).toContain(message.body);
	expect(ask!.context).toContain(`${ownerDigest.slice(0, 12)} → ${draft.sourceDigest.slice(0, 12)}`);
	expect(asks.all()).toEqual([]);

	await expect(actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).rejects.toThrow("still open");
	await expect(actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, other)).rejects.toThrow("No staged replacement of yours");
	expect(loads).toEqual([]);

	writeFileSync(join(directory, "tend.station.ts"), entry("three"));
	board.answer("ask:core-1", ["Yes"], { kind: "person" });
	await expect(actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).rejects.toThrow("changed since the person saw it");
	writeFileSync(join(directory, "tend.station.ts"), entry("two"));
	const landed = await actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker);
	expect(landed).toEqual({ ...receipt, requestId: "replace-core-1" });
	expect(loads).toEqual([{
		requestId: "replace-core-1",
		source: { machine: "brian@dev", directory, expectedManifest: draft.manifest },
		destinationName: "workers",
		operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: ownerDigest },
		change: message,
	}]);
	expect(await actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker)).toEqual(landed);
	expect(loads).toHaveLength(1);

	const second = (await actions.replaceStation.run(tend, { stationId: "workers", message: { subject: "Try again" } } as never, worker)) as { askId: string };
	expect((await record.find(second.askId))!.message).toEqual({ subject: "Try again" });
	board.answer(second.askId, ["No"], { kind: "person" });
	await expect(actions.landReplacement.run(tend, { askId: second.askId } as never, worker)).rejects.toThrow("The person refused the replacement of workers");
	expect(loads).toHaveLength(1);

	await record.stage({ askId: "ask:legacy", sessionId: "sess-1", stationId: "workers", destinationName: "workers", directory, expectedSourceDigest: ownerDigest, sourceDigest: draft.sourceDigest, manifest: draft.manifest } as never);
	await expect(actions.landReplacement.run(tend, { askId: "ask:legacy" } as never, worker)).rejects.toThrow("staged before commit messages were required; stage it again with replaceStation");
	expect(loads).toHaveLength(1);
});

test("stationSource answers what last changed the station beside the digest, so a drafting Worker sees it; a station the daemon has no record for answers none", async () => {
	const state = temp();
	const environment = { XDG_STATE_HOME: state };
	const owner = { "tend.station.ts": entry("one") };
	const latestChange: StationChange = { at: "2026-09-19T01:35:00.000Z", requestId: "publication-878ed16f", stationId: "workers", from: "a".repeat(64), to: "b".repeat(64),
		files: { added: [], changed: ["README.md"], removed: [], omitted: 0 }, author: { kind: "session", id: "sess-af640e37-9c18", machine: "brian@dev" },
		subject: "Document the change record for in-place station replacement", body: "Why: a Worker drafting should see what last changed." };
	const tendWith = (recorded: StationChange | undefined) => ({
		stations: {
			source: async (input: { stationId: string; files?: boolean }) => ({ stationId: input.stationId, destinationName: "workers", sourceDigest: DAEMON_DIGEST_OF_OWNER,
				manifest: { version: 1, files: bytesOf(owner).map((file) => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: "0".repeat(64) })) },
				...(input.files ? { files: encoded(owner) } : {}), ...(recorded === undefined ? {} : { latestChange: recorded }) }),
		},
	}) as unknown as Tend<unknown, unknown>;
	const actions = replacementActions<unknown, unknown>({ record: replacementsRecord({ path: join(state, "replacements.json"), now: STAMP }), asks: asksRecord({ path: join(state, "asks.json"), now: STAMP }), environment, conflicts: carryConflictsRecord({ path: join(state, "carry-conflicts.json") }) });
	const worker: ActionProps = { machine: "brian@dev", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } };

	expect(await actions.stationSource.run(tendWith(latestChange), { stationId: "workers" } as never, worker)).toMatchObject({ sourceDigest: DAEMON_DIGEST_OF_OWNER, latestChange });
	expect(await actions.stationSource.run(tendWith(undefined), { stationId: "workers" } as never, worker)).not.toHaveProperty("latestChange");
});

test("a replacement staged before the station rename is found under its old record, as a station", async () => {
	const state = temp();
	writeFileSync(join(state, "context-replacements.json"), JSON.stringify({ version: 1, replacements: [{ askId: "ask-1", sessionId: "s", contextId: "workers", destinationName: "workers" }] }), { mode: 0o600 });
	const record = replacementsRecord({ path: join(state, "station-replacements.json"), now: STAMP });
	expect(await record.find("ask-1")).toMatchObject({ askId: "ask-1", stationId: "workers" });
});

test("a confirm the person's double answered never lands a replacement: it is not the person's Yes", async () => {
	const state = temp();
	const board = sessionBoard("workers");
	const raised = await board.raise("sess-1", { context: "c", questions: [{ question: "Replace workers with this version?", options: [{ label: "Yes", consequence: "Lands" }, { label: "No", consequence: "Nothing changes." }] }], waits: true });
	board.answer(raised.id, ["Yes"], { kind: "session", sessionId: "lead", name: "Lead" });
	const asks = asksRecord({ path: join(state, "asks.json"), now: STAMP });
	const actions = replacementActions<unknown, unknown>({ record: replacementsRecord({ path: join(state, "replacements.json"), now: STAMP }), asks, environment: { XDG_STATE_HOME: state }, conflicts: carryConflictsRecord({ path: join(state, "carry-conflicts.json") }) });
	const directory = temp();
	writeFileSync(join(directory, "tend.station.ts"), entry("two"));
	const draft = await readDraft(directory);
	await replacementsRecord({ path: join(state, "replacements.json"), now: STAMP }).stage({ askId: raised.id, sessionId: "sess-1", stationId: "workers", destinationName: "workers", directory, carried: null, expectedSourceDigest: "0".repeat(64), sourceDigest: draft.sourceDigest, manifest: draft.manifest, message: { subject: "Two" } });
	const worker: ActionProps = { machine: "brian@dev", id: "workers", title: "Workers", sessions: [heldSession("sess-1", board.asks())], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } };
	await expect(actions.landReplacement.run({} as Tend<unknown, unknown>, { askId: raised.id } as never, worker)).rejects.toThrow("The person refused the replacement of workers");
});

test("an open replacement confirm in the old record moves to the Worker's board once, and landReplacement then trusts the board's Yes under the old askId or the new one", async () => {
	const state = temp();
	const asks = asksRecord({ path: join(state, "asks.json"), now: STAMP });
	const replacements = replacementsRecord({ path: join(state, "replacements.json"), now: STAMP });
	const directory = temp();
	writeFileSync(join(directory, "tend.station.ts"), entry("two"));
	const draft = await readDraft(directory);
	asks.open({ id: "ask:old", from: { kind: "session", id: "sess-1" }, about: { kind: "station", id: "workers" }, to: { kind: "you" }, question: "Replace station workers: Two?", kind: "confirm", options: [] });
	await replacements.stage({ askId: "ask:old", sessionId: "sess-1", stationId: "workers", destinationName: "workers", directory, carried: null, expectedSourceDigest: "0".repeat(64), sourceDigest: draft.sourceDigest, manifest: draft.manifest, message: { subject: "Two" } });
	const board = sessionBoard("workers");
	const world = { record: asks, sessions: [heldSession("sess-1", [])], raise: board.raise, station: "workers", title: "Workers", requestFor: async (ask: { id: string }) => { const staged = await replacements.find(ask.id); return staged === null ? null : stagedConfirm(staged, []); } };
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([{ from: "ask:old", to: "ask:core-1" }]);
	expect(asks.openAsks()).toEqual([]);
	expect(asks.find("ask:old")?.movedTo).toBe("ask:core-1");
	expect(board.asks().map((ask) => [ask.context, ask.wait, ask.questions[0]!.question, ask.questions[0]!.options.map((option) => option.label)])).toEqual([[expect.stringContaining("Replacing station workers: Two."), { waits: true }, "Replace workers with this version?", ["Yes", "No"]]]);
	expect(await moveOpenAsks({ ...world, sessions: [heldSession("sess-1", board.asks())] })).toEqual([]);
	expect(board.asks()).toHaveLength(1);

	const loads: StationLoadInput[] = [];
	const tend = { stations: { load: async (input: StationLoadInput) => { loads.push(input); return { requestId: input.requestId, stationId: "workers", sourceDigest: "x".repeat(64), destinationName: "workers", activation: { machine: "brian@dev", fingerprint: "fp", revision: 1 }, viewStatus: "built" }; } } } as unknown as Tend<unknown, unknown>;
	const actions = replacementActions<unknown, unknown>({ record: replacements, asks, environment: { XDG_STATE_HOME: state }, conflicts: carryConflictsRecord({ path: join(state, "carry-conflicts.json") }) });
	const worker = (): ActionProps => ({ machine: "brian@dev", id: "workers", title: "Workers", sessions: [heldSession("sess-1", board.asks())], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller("sess-1"), checked: null, agentChoice: { kind: "not-requested" } });
	await expect(actions.landReplacement.run(tend, { askId: "ask:old" } as never, worker())).rejects.toThrow("still open");
	board.answer("ask:core-1", ["Yes"], { kind: "person" });
	await actions.landReplacement.run(tend, { askId: "ask:core-1" } as never, worker());
	expect(loads.map((load) => load.requestId)).toEqual(["replace-old"]);
	await actions.landReplacement.run(tend, { askId: "ask:old" } as never, worker());
	expect(loads).toHaveLength(1);
});
