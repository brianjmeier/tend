// view.ts — the shape Pantry draws and its page reads: one type file both
// import, so the view bundle reaches no station code.

export type LeaseModeDrawn = "shared" | "isolated";

export type PantryEvent = { at: string; text: string };

/** A project the Supabase CLI started that Pantry does not hold. */
export type Stray = { project: string; containers: number; running: number };

export type DrawnLease = { id: string; holder: string; station: string; since: string; configured: boolean };

export type DrawnInstance = {
	id: string;
	mode: LeaseModeDrawn;
	state: "starting" | "ready" | "stopped" | "failed";
	block: number;
	dirty: boolean;
	digest: string;
	apiUrl?: string;
	idleSince?: string;
	stoppedAt?: string;
	error?: string;
	leases: DrawnLease[];
};

export type PantryDraw = {
	max: number;
	instances: DrawnInstance[];
	/** Lease requests still waiting for a database, oldest first. */
	queue: { request: string; holder: string; mode: LeaseModeDrawn; since: string }[];
	strays: Stray[];
	events: PantryEvent[];
	checkedAt: string;
	strayError?: string;
};

export const NOT_YET_DRAWN: PantryDraw = { max: 0, instances: [], queue: [], strays: [], events: [], checkedAt: "" };

/** The chip tone a database's state wears. */
export type ChipToneOfState = "neutral" | "accent" | "green" | "amber" | "red";

const TONES: Record<DrawnInstance["state"], ChipToneOfState> = { starting: "amber", ready: "green", stopped: "neutral", failed: "red" };

export const stateTone = (state: DrawnInstance["state"]): ChipToneOfState => TONES[state];

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** The page's subtitle: what runs against the cap, and who waits. */
export const subtitleOf = (draw: PantryDraw): string => {
	const running = draw.instances.filter((instance) => instance.state === "starting" || instance.state === "ready").length;
	const waiting = draw.queue.length === 0 ? "" : ` · ${draw.queue.length} waiting`;
	const strays = draw.strays.length === 0 ? "" : ` · ${counted(draw.strays.length, "stray stack", "stray stacks")}`;
	return `${running} of ${draw.max} databases running${waiting}${strays}`;
};
