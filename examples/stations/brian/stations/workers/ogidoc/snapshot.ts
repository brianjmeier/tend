export type PlanLine = { readonly text: string; readonly kind: string | null; readonly status: string | null };
export type PlanBox = { readonly name: string; readonly lines: readonly PlanLine[]; readonly status: string };
export type ThreadMessage = { readonly by: string; readonly text: string };
export type PlanThread = { readonly id: string; readonly line: number; readonly resolved: boolean; readonly messages: readonly ThreadMessage[] };
export type PlanChoice = { readonly id: string; readonly line: number; readonly current: number; readonly options: readonly (readonly string[])[] };
export type LastTurn = { readonly summary: string; readonly commit: string | null; readonly error: string | null };

export type OgidocSnapshot = {
	readonly name: string;
	readonly planPath: string;
	readonly agent: string;
	readonly turn: number;
	readonly lines: readonly PlanLine[];
	readonly boxes: readonly PlanBox[];
	readonly threads: readonly PlanThread[];
	readonly choices: readonly PlanChoice[];
	readonly last: LastTurn | null;
	readonly working: boolean;
	readonly activity: readonly string[];
	readonly canUndo: boolean;
	readonly done: boolean;
	readonly finished: boolean;
};

type Loose = Record<string, unknown>;

const record = (value: unknown, where: string): Loose => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`Ogidoc's ${where} is not an object.`);
	return value as Loose;
};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

const lineOf = (value: unknown): PlanLine => {
	const line = record(value, "plan line");
	return { text: text(line.text), kind: textOrNull(line.kind), status: textOrNull(line.status) };
};

const lastOf = (value: unknown): LastTurn | null => {
	if (value === null || value === undefined) return null;
	const last = record(value, "last turn");
	return { summary: text(last.summary), commit: textOrNull(last.commit), error: textOrNull(last.error) };
};

export const decodeSnapshot = (value: unknown): OgidocSnapshot => {
	const s = record(value, "state");
	if (typeof s.name !== "string" || typeof s.turn !== "number" || !Array.isArray(s.lines)) throw new Error("Ogidoc's state has no name, turn or plan lines.");
	return {
		name: s.name,
		planPath: text(s.planPath),
		agent: text(s.agent),
		turn: s.turn,
		lines: s.lines.map(lineOf),
		boxes: list(s.boxes).map((value) => {
			const box = record(value, "box");
			return { name: text(box.name), lines: list(box.lines).map(lineOf), status: text(box.status) };
		}),
		threads: list(s.threads).map((value) => {
			const thread = record(value, "thread");
			return {
				id: text(thread.id),
				line: typeof thread.line === "number" ? thread.line : 0,
				resolved: thread.resolved === true,
				messages: list(thread.messages).map((value) => {
					const message = record(value, "thread message");
					return { by: text(message.by), text: text(message.text) };
				}),
			};
		}),
		choices: list(s.choices).map((value) => {
			const choice = record(value, "choice");
			return {
				id: text(choice.id),
				line: typeof choice.line === "number" ? choice.line : 0,
				current: typeof choice.current === "number" ? choice.current : 0,
				options: list(choice.options).map((option) => list(option).map((line) => typeof line === "string" ? line : text(record(line, "choice line").text))),
			};
		}),
		last: lastOf(s.last),
		working: s.working === true,
		activity: list(s.activity).map(text),
		canUndo: s.canUndo === true,
		done: s.done === true,
		finished: s.finished === true,
	};
};
