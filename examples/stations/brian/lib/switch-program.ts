import type { Tend } from "tend";

export const OTHER_PROGRAM_STATIONS = ["prs", "backlog", "retrospective", "upkeep"] as const;

export const SWITCH_PROGRAM_OPERATIONS = OTHER_PROGRAM_STATIONS.map((station) => `actions.${station}.switchProgram`);

export const switchProgramInput = {
	program: { type: "string", description: "The program id to move the Workers onto, such as claude-code." },
	model: { type: "string", description: "The exact model value the program should run; an empty string keeps the program's own model." },
	sessions: { type: "array", items: { type: "string" }, description: 'The Worker session ids to move, or ["all"] for every Worker that is not archived and not already on the program.' },
} as const;

export type ProgramSwitch = {
	switched: string[];
	skipped: { id: string; reason: string }[];
	failed: { id: string; message: string }[];
};

type Switching = Pick<Tend["sessions"], "configure" | "programs">;

type Switched = { kind: "switched" } | { kind: "skipped"; reason: string } | { kind: "failed"; message: string };

export const ALL_WORKERS = "all";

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
		return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
	}
};

export const switchPrograms = async (
	sessions: Switching,
	offered: readonly string[],
	input: { program: string; model: string; sessions: readonly string[] },
	held: readonly string[],
): Promise<ProgramSwitch> => {
	if (!offered.includes(input.program)) throw new Error(`Workers does not offer the program "${input.program}". Choose one of: ${offered.join(", ")}.`);
	const everyone = input.sessions.length === 1 && input.sessions[0] === ALL_WORKERS;
	const named = everyone ? held : input.sessions;
	const result: ProgramSwitch = { switched: [], skipped: [], failed: [] };
	for (const id of named) {
		const outcome = held.includes(id) ? await attempt(sessions, id, input.program, input.model) : { kind: "skipped" as const, reason: "not a Worker here" };
		if (outcome.kind === "switched") result.switched.push(id);
		if (outcome.kind === "skipped") result.skipped.push({ id, reason: outcome.reason });
		if (outcome.kind === "failed") result.failed.push({ id, message: outcome.message });
	}
	return result;
};

export type StationSwitch = { station: string } & ProgramSwitch;

type Reaching = Pick<Tend["actions"], "invoke">;

const refusedBy = (station: string, error: unknown): StationSwitch => ({
	station,
	switched: [],
	skipped: [],
	failed: [{ id: station, message: error instanceof Error ? error.message : String(error) }],
});

export const switchOnOtherStations = async (
	tend: { actions: Reaching },
	lead: string | null,
	input: { program: string; model: string; sessions: string[] },
	stations: readonly string[],
): Promise<StationSwitch[]> => {
	const answers: StationSwitch[] = [];
	for (const station of stations) {
		try {
			if (lead === null) throw new Error("No Lead Worker stands to reach this station: open it first.");
			const answer = await tend.actions.invoke({ as: lead, operation: `actions.${station}.switchProgram`, input });
			answers.push({ station, ...(answer as ProgramSwitch) });
		} catch (error) {
			answers.push(refusedBy(station, error));
		}
	}
	return answers;
};
