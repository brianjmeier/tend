import type { FilterAdapter } from "./lib/filter-kit";
import type { WorkerOrigin } from "./lib/roster-entry";
import type { RowWork, WorkerRow } from "./view-model-rows";

const STATE_WORD: Readonly<Record<RowWork, string>> = { needs: "Needs you", working: "Working", done: "Done", idle: "Idle" };
const STATES: readonly RowWork[] = ["needs", "working", "done", "idle"];
const YOU = "you";
const A_SESSION = "session";
const THIS_MACHINE = "this machine";

const startedBy = (origin: WorkerOrigin | undefined): string => {
	if (origin === undefined || origin.kind === "user") return YOU;
	return origin.kind === "station" ? origin.stationId : A_SESSION;
};

const startedWord = (value: string): string => (value === YOU ? "You" : value === A_SESSION ? "Another session" : value);

const machineOf = (row: WorkerRow): string => row.machine ?? THIS_MACHINE;

const sorted = (values: readonly string[]): string[] => [...new Set(values)].sort((left, right) => left.localeCompare(right));

export const workersFilter = (rows: readonly WorkerRow[], origins: ReadonlyMap<string, WorkerOrigin>): FilterAdapter<WorkerRow> => ({
	title: "Workers",
	placeholder: "Filter workers…",
	facets: [
		{ id: "station", label: "Started by", icon: "package", multi: true, any: "Anyone" },
		{ id: "state", label: "State", icon: "list", multi: true, any: "Any" },
		{ id: "machine", label: "Machine", icon: "terminal", multi: true, any: "Any" },
	],
	choices: (facet) => {
		if (facet === "state") return STATES.map((state) => ({ value: state, title: STATE_WORD[state] }));
		if (facet === "machine") return sorted(rows.map(machineOf)).map((machine) => ({ value: machine, title: machine }));
		return sorted(rows.map((row) => startedBy(origins.get(row.slot)))).map((value) => ({ value, title: startedWord(value) }));
	},
	word: (facet, value) => (facet === "state" ? STATE_WORD[value as RowWork] ?? value : facet === "station" ? startedWord(value) : value),
	options: [],
	clauses: "one",
	matching: {
		kind: "items",
		values: (row, facet) => {
			if (facet === "state") return [row.work];
			if (facet === "machine") return [machineOf(row)];
			return [startedBy(origins.get(row.slot))];
		},
		text: (row) => [row.name, row.word, row.branch ?? "", row.hand ?? "", row.project?.name ?? "", machineOf(row)],
	},
});
