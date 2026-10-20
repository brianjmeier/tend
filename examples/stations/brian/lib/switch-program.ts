import type { Tend } from "tend";

import { messageOf } from "./errors";
import { isAmongLeads, isLeadRef } from "./lead-ref";
import { SETTLE_REFUSAL, type PendingPrograms } from "./pending-programs";

export const switchProgramInput = {
	program: { type: "string", description: "The program id to move the Workers onto, such as claude-code." },
	model: { type: "string", description: "The exact model value the program should run; an empty string keeps the program's own model." },
	scope: { type: "string", enum: ["all", "named"] as const, description: "all: every Worker of this station that is not archived and not already on the program; named: only the sessions in ids." },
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

const isLead = (session: Wearing): boolean => isAmongLeads(session.refs ?? []) || (session.refs ?? []).some(isLeadRef);

export const heldWorkersOf = (workers: readonly { sessionId: string | null; state: string }[], sessions: readonly Wearing[]): string[] => {
	const leads = new Set(sessions.filter(isLead).map((session) => session.id));
	return workers.flatMap((worker) => (worker.sessionId === null || isGoneState(worker.state) || leads.has(worker.sessionId) ? [] : [worker.sessionId]));
};

const configurationOf = (id: string, program: string, model: string) => ({
	id,
	setting: "program",
	value: program,
	...(model === "" ? {} : { targetModel: { value: model } }),
});

const attempt = async (sessions: Switching, id: string, program: string, model: string): Promise<Switched> => {
	try {
		if ((await sessions.programs({ id })).currentProgram === program) return { kind: "skipped", reason: `already on ${program}` };
		await sessions.configure(configurationOf(id, program, model));
		return { kind: "switched" };
	} catch (error) {
		return messageOf(error).includes(SETTLE_REFUSAL) ? { kind: "pending" } : { kind: "failed", message: messageOf(error) };
	}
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
		if (outcome.kind === "pending") await pending.set(id, { program: input.program, model: input.model, failure: null });
		if (outcome.kind !== "pending") await pending.clear(id);
		if (outcome.kind === "switched") result.switched.push(id);
		if (outcome.kind === "pending") result.pending.push(id);
		if (outcome.kind === "skipped") result.skipped.push({ id, reason: outcome.reason });
		if (outcome.kind === "failed") result.failed.push({ id, message: outcome.message });
	}
	for (const [id, wanted] of Object.entries(await pending.all())) {
		if (wanted.failure !== null && held.includes(id) && !named.includes(id)) result.failed.push({ id, message: wanted.failure });
		if (wanted.failure !== null && held.includes(id) && !named.includes(id)) await pending.clear(id);
	}
	return result;
};

export const leadOf = (sessions: readonly Wearing[]): string | null => sessions.find(isLead)?.id ?? null;

export type Telling = { tell: ((body: string) => Promise<void>) | null; titleOf: (sessionId: string) => string };

export const applyPendingPrograms = async (
	sessions: Switching,
	pending: PendingPrograms,
	held: readonly string[],
	telling: Telling,
	warn: (line: string) => void,
): Promise<void> => {
	for (const [id, wanted] of Object.entries(await pending.all())) {
		const standing = held.includes(id);
		const outcome = standing && wanted.failure === null ? await attempt(sessions, id, wanted.program, wanted.model) : null;
		const failure = outcome?.kind === "failed" ? outcome.message : wanted.failure;
		if (!standing || outcome?.kind === "switched" || outcome?.kind === "skipped") await pending.clear(id);
		if (outcome?.kind === "failed") warn(`The pending switch of ${id} to ${wanted.program} failed: ${outcome.message}`);
		if (standing && failure !== null) {
			const told = telling.tell === null ? false : await telling.tell(`${telling.titleOf(id)} could not move to ${wanted.program}: ${failure}`).then(() => true, () => false);
			if (told) await pending.clear(id);
			if (!told) await pending.set(id, { ...wanted, failure });
		}
	}
};

export type Reach = {
	listing: () => Promise<readonly { station: string; action: string; operation: string }[]>;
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
	const offering = (await reach.listing()).filter((listed) => listed.action === SWITCH_PROGRAM && listed.station !== own);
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
