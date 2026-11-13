import type { StationActionListing, Tend } from "tend";

import { messageOf } from "./errors";
import { isLeadSession } from "./lead-ref";
import { SETTLE_REFUSAL, type PendingEntries, type PendingProgram, type PendingPrograms } from "./pending-programs";

export const switchProgramInput = {
	program: { type: "string", description: "The program id to move the Workers onto, such as claude-code." },
	model: { type: "string", description: "The exact model value the program should run; an empty string keeps the program's own model." },
	scope: { type: "string", enum: ["all", "named"] as const, description: "all: every Worker of this station that is not archived and not already on the program and model; named: only the sessions in ids." },
	ids: { type: "array", items: { type: "string" }, description: "The Worker session ids to move when scope is named; ignored for all." },
} as const;

export type SwitchProgramInput = { program: string; model: string; scope: "all" | "named"; ids: string[] };

export type ProgramSwitch = {
	switched: string[];
	pending: string[];
	skipped: { id: string; reason: string }[];
	failed: { id: string; message: string }[];
};

export type StationSwitch = { station: string } & ProgramSwitch;

type Switching = Pick<Tend["sessions"], "configure" | "programs">;

type Switched = { kind: "switched" } | { kind: "pending" } | { kind: "skipped"; reason: string } | { kind: "failed"; message: string };

export const SWITCH_PROGRAM = "switchProgram";

const GONE_WORKER_STATES: readonly string[] = ["archived", "departed", "leaving"];

export const isGoneState = (state: string): boolean => GONE_WORKER_STATES.includes(state);

type Wearing = { id: string; refs?: readonly { kind: string; id: string }[] };

export const heldWorkersOf = (workers: readonly { sessionId: string | null; state: string }[], sessions: readonly Wearing[]): string[] => {
	const leads = new Set(sessions.filter(isLeadSession).map((session) => session.id));
	return workers.flatMap((worker) => (worker.sessionId === null || isGoneState(worker.state) || leads.has(worker.sessionId) ? [] : [worker.sessionId]));
};

export const stationLeadOf = (sessions: readonly Wearing[], leadRef: string): string | null =>
	sessions.find((session) => (session.refs ?? []).some((ref) => ref.kind === leadRef))?.id ?? null;

const same = (current: PendingProgram | undefined, expected: PendingProgram): boolean =>
	current !== undefined && current.program === expected.program && current.model === expected.model;

const without = (all: PendingEntries, ids: readonly string[]): PendingEntries =>
	Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id)));

const configurationOf = (id: string, program: string, model: string) => ({
	id,
	setting: "program",
	value: program,
	...(model === "" ? {} : { targetModel: { value: model } }),
});

const MODEL_CHANGE_REFUSAL = "configure its model directly";

const onProgram = async (sessions: Switching, id: string, program: string, model: string): Promise<Switched> => {
	if (model === "") return { kind: "skipped", reason: `already on ${program}` };
	try {
		await sessions.configure(configurationOf(id, program, model));
		return { kind: "skipped", reason: `already on ${program} with ${model}` };
	} catch (error) {
		if (!messageOf(error).includes(MODEL_CHANGE_REFUSAL)) throw error;
	}
	await sessions.configure({ id, setting: "model", value: model });
	return { kind: "switched" };
};

const attempt = async (sessions: Switching, id: string, program: string, model: string): Promise<Switched> => {
	try {
		if ((await sessions.programs({ id })).currentProgram === program) return await onProgram(sessions, id, program, model);
		await sessions.configure(configurationOf(id, program, model));
		return { kind: "switched" };
	} catch (error) {
		return messageOf(error).includes(SETTLE_REFUSAL) ? { kind: "pending" } : { kind: "failed", message: messageOf(error) };
	}
};

export const switchArrived = async (sessions: Switching, id: string, runs: readonly string[], pending: PendingPrograms, warn: (line: string) => void): Promise<void> => {
	const program = runs[0];
	if (program === undefined) return;
	if (runs.includes((await sessions.programs({ id })).currentProgram)) return;
	const outcome = await attempt(sessions, id, program, "");
	if (outcome.kind !== "pending" && outcome.kind !== "failed") return;
	const failure = outcome.kind === "failed" ? outcome.message : null;
	if (failure !== null) warn(`The switch of ${id} to ${program} on arrival failed: ${failure}`);
	await pending.change((all) => ({ ...all, [id]: { program, model: "", failure } }));
};

export const pendingStandingOf = (
	workers: readonly { sessionId: string | null; state: string }[],
	sessions: readonly Wearing[],
): { held: string[]; idle: string[] } => {
	const standing = sessions.filter((session) => !isLeadSession(session)).flatMap((session) => {
		const worker = workers.find((candidate) => candidate.sessionId === session.id);
		return worker !== undefined && isGoneState(worker.state) ? [] : [{ id: session.id, running: worker?.state === "running" }];
	});
	return { held: standing.map((one) => one.id), idle: standing.filter((one) => !one.running).map((one) => one.id) };
};

export const switchPrograms = async (
	sessions: Switching,
	offered: readonly string[],
	input: SwitchProgramInput,
	held: readonly string[],
	pending: PendingPrograms,
): Promise<ProgramSwitch> => {
	if (!offered.includes(input.program)) throw new Error(`Workers does not offer the program "${input.program}". Choose one of: ${offered.join(", ")}.`);
	if (input.scope === "named" && input.ids.length === 0) throw new Error("Name at least one Worker session in ids, or choose scope all.");
	const named = input.scope === "all" ? held : input.ids;
	const result: ProgramSwitch = { switched: [], pending: [], skipped: [], failed: [] };
	for (const id of named) {
		const outcome = held.includes(id) ? await attempt(sessions, id, input.program, input.model) : { kind: "skipped" as const, reason: "not a Worker here" };
		if (outcome.kind === "switched") result.switched.push(id);
		if (outcome.kind === "pending") result.pending.push(id);
		if (outcome.kind === "skipped") result.skipped.push({ id, reason: outcome.reason });
		if (outcome.kind === "failed") result.failed.push({ id, message: outcome.message });
	}
	const unreported = Object.entries(await pending.all()).flatMap(([id, wanted]) => (wanted.failure !== null && held.includes(id) && !named.includes(id) ? [{ id, message: wanted.failure }] : []));
	result.failed.push(...unreported);
	const settled = [...named.filter((id) => !result.pending.includes(id)), ...unreported.map((failure) => failure.id)];
	const wanted: PendingEntries = Object.fromEntries(result.pending.map((id) => [id, { program: input.program, model: input.model, failure: null }]));
	await pending.change((all) => {
		const next = { ...without(all, settled), ...wanted };
		return JSON.stringify(next) === JSON.stringify(all) ? null : next;
	});
	return result;
};

export type Telling = { tell: ((body: string) => Promise<void>) | null; titleOf: (sessionId: string) => string };

type Edit = { id: string; expected: PendingProgram; next: PendingProgram | null };

const applied = (all: PendingEntries, edits: readonly Edit[]): PendingEntries | null => {
	const next = edits.reduce<PendingEntries>((acc, edit) => {
		if (!same(acc[edit.id], edit.expected)) return acc;
		return edit.next === null ? without(acc, [edit.id]) : { ...acc, [edit.id]: edit.next };
	}, all);
	return next === all ? null : next;
};

export const applyPendingPrograms = async (
	sessions: Switching,
	pending: PendingPrograms,
	standing: { held: readonly string[]; idle: readonly string[] },
	telling: Telling,
	warn: (line: string) => void,
): Promise<void> => {
	const edits: Edit[] = [];
	for (const [id, wanted] of Object.entries(await pending.all())) {
		const held = standing.held.includes(id);
		const outcome = standing.idle.includes(id) && wanted.failure === null ? await attempt(sessions, id, wanted.program, wanted.model) : null;
		const failure = outcome?.kind === "failed" ? outcome.message : wanted.failure;
		if (outcome?.kind === "failed") warn(`The pending switch of ${id} to ${wanted.program} failed: ${outcome.message}`);
		const told = held && failure !== null && telling.tell !== null
			? await telling.tell(`${telling.titleOf(id)} could not move to ${wanted.program}: ${failure}`).then(() => true, () => false)
			: false;
		const done = !held || told || outcome?.kind === "switched" || outcome?.kind === "skipped";
		if (done) edits.push({ id, expected: wanted, next: null });
		if (!done && failure !== wanted.failure) edits.push({ id, expected: wanted, next: { ...wanted, failure } });
	}
	if (edits.length > 0) await pending.change((all) => applied(all, edits));
};

export type Reach = {
	listing: () => Promise<readonly Pick<StationActionListing, "station" | "action" | "operation" | "runsOn">[]>;
	grant: (operations: readonly string[]) => Promise<void>;
	invoke: (operation: string, input: SwitchProgramInput) => Promise<unknown>;
};

const refusedBy = (station: string, error: unknown): StationSwitch => ({
	station,
	switched: [],
	pending: [],
	skipped: [],
	failed: [{ id: station, message: messageOf(error) }],
});

export const switchOnOtherStations = async (reach: Reach, own: string, input: SwitchProgramInput): Promise<StationSwitch[]> => {
	const offering = (await reach.listing()).filter((listed) => listed.action === SWITCH_PROGRAM && listed.station !== own && listed.runsOn === "here");
	const granted = await reach.grant(offering.map((listed) => listed.operation)).then(() => null, (error: unknown) => error);
	const answers: StationSwitch[] = [];
	for (const listed of offering) {
		try {
			if (granted !== null) throw granted;
			const answer = await reach.invoke(listed.operation, input);
			answers.push({ station: listed.station, ...(answer as ProgramSwitch) });
		} catch (error) {
			answers.push(refusedBy(listed.station, error));
		}
	}
	return answers;
};
