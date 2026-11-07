/** Ogimap's contract, as Workers reads it: `GET /api/state` and `POST /api/turn` of the
 *  Ogimap that `ogidoc map` serves (labs/ogimap/contract.ts in github.com/brianjmeier/ogidoc).
 *  Ogimap decides what the map means; Workers only lays it out and reports the person's
 *  edits. The decoder refuses any other version, or any other shape, by name. */

export const OGIMAP_API = 1;

export type BoxState = "built" | "to build" | "proposed" | "code changed";
export type BoxLine = { readonly text: string; readonly mark: "added" | "removed" | null };
export type BoxView = {
	readonly id: string;
	readonly name: string;
	readonly parent: string | null;
	readonly kind: string;
	readonly state: BoxState;
	readonly lines: readonly BoxLine[];
	readonly ways: number;
	readonly inTask: boolean;
};
export type MapView = {
	readonly title: string;
	readonly standing: string;
	readonly failed: boolean;
	readonly boxes: readonly BoxView[];
	readonly edges: readonly { readonly from: string; readonly to: string; readonly label?: string }[];
};
export type OgimapState = {
	readonly api: typeof OGIMAP_API;
	readonly busy: string | null;
	readonly view: MapView | null;
	readonly task: { readonly phase: string; readonly title?: string; readonly prompt: string } | null;
	readonly last: { readonly summary: string; readonly error?: string } | null;
};

/** What the person did on the board, as Ogimap takes it. A box drawn in the same hand-over
 *  is named by its `key` in later edits; Ogimap gives it its id. */
export type Edit =
	| { readonly op: "pseudo"; readonly id: string; readonly lines: readonly string[] }
	| { readonly op: "rename"; readonly id: string; readonly name: string }
	| { readonly op: "remove"; readonly id: string }
	| { readonly op: "add"; readonly key: string; readonly name: string; readonly parent: string | null; readonly lines: readonly string[] }
	| { readonly op: "connect"; readonly from: string; readonly to: string; readonly label?: string }
	| { readonly op: "disconnect"; readonly from: string; readonly to: string };

export const UPDATE_OGIDOC = "Install or update ogidoc on the machine Workers runs on: npm install -g ogidoc (Ogimap ships in it from 0.3.0).";

/** Whether `ogidoc map --api` printed the version this Workers speaks; the refusal says
 *  what to do when it didn't. */
export const apiRefusalOf = (printed: string, exitCode: number): string | null => {
	if (exitCode !== 0) return `This machine's ogidoc has no Ogimap. ${UPDATE_OGIDOC}`;
	const api = Number(printed.trim().split("\n").at(-1));
	if (api === OGIMAP_API) return null;
	return `This machine's Ogimap speaks contract ${printed.trim() || "?"}; Workers speaks ${OGIMAP_API}. ${api > OGIMAP_API ? "Update Workers to match." : UPDATE_OGIDOC}`;
};

const refuse = (where: string): never => {
	throw new Error(`Ogimap answered something Workers cannot read (${where}). ${UPDATE_OGIDOC}`);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const STATES: readonly string[] = ["built", "to build", "proposed", "code changed"];
const MARKS: readonly unknown[] = ["added", "removed", null];

const boxOf = (value: unknown, at: number): BoxView => {
	if (!isRecord(value)) return refuse(`box ${at}`);
	const { id, name, parent, kind, state, lines, ways, inTask } = value;
	if (typeof id !== "string" || typeof name !== "string" || typeof kind !== "string") return refuse(`box ${at}'s id, name or kind`);
	if (parent !== null && typeof parent !== "string") return refuse(`${id}'s parent`);
	if (typeof state !== "string" || !STATES.includes(state)) return refuse(`${id}'s state`);
	if (!Array.isArray(lines) || !lines.every((line) => isRecord(line) && typeof line.text === "string" && MARKS.includes(line.mark))) return refuse(`${id}'s lines`);
	if (typeof ways !== "number" || typeof inTask !== "boolean") return refuse(`${id}'s ways or inTask`);
	return { id, name, parent, kind, state: state as BoxState, lines: lines as BoxLine[], ways, inTask };
};

const viewOf = (value: unknown): MapView | null => {
	if (value === null) return null;
	if (!isRecord(value)) return refuse("view");
	const { title, standing, failed, boxes, edges } = value;
	if (typeof title !== "string" || typeof standing !== "string" || typeof failed !== "boolean") return refuse("view's title, standing or failed");
	if (!Array.isArray(boxes) || !Array.isArray(edges)) return refuse("view's boxes or edges");
	if (!edges.every((edge) => isRecord(edge) && typeof edge.from === "string" && typeof edge.to === "string" && (edge.label === undefined || typeof edge.label === "string"))) return refuse("view's edges");
	return { title, standing, failed, boxes: boxes.map(boxOf), edges: edges as MapView["edges"] };
};

/** Ogimap's `GET /api/state` as Workers relies on it, or a refusal naming what is off. */
export const decodeState = (value: unknown): OgimapState => {
	if (!isRecord(value)) return refuse("state");
	if (value.api !== OGIMAP_API) throw new Error(`Ogimap speaks contract ${String(value.api ?? "none")}; Workers speaks ${OGIMAP_API}. ${UPDATE_OGIDOC}`);
	const { busy, task, last } = value;
	if (busy !== null && typeof busy !== "string") return refuse("busy");
	if (task !== null && !(isRecord(task) && typeof task.phase === "string" && typeof task.prompt === "string" && (task.title === undefined || typeof task.title === "string"))) return refuse("task");
	if (last !== null && !(isRecord(last) && typeof last.summary === "string" && (last.error === undefined || typeof last.error === "string"))) return refuse("last");
	return {
		api: OGIMAP_API,
		busy,
		view: viewOf(value.view),
		task: task === null ? null : { phase: task.phase as string, prompt: task.prompt as string, ...(typeof task.title === "string" ? { title: task.title } : {}) },
		last: last === null ? null : { summary: last.summary as string, ...(typeof last.error === "string" ? { error: last.error } : {}) },
	};
};
