
export type LeaseModeDrawn = "shared" | "isolated";

export type PantryEvent = { at: string; text: string };

export type Stray = { project: string; containers: number; running: number };

export type DrawnLease = { id: string; holder: string; name: string; station: string; since: string; configured: boolean };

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
	queue: { request: string; holder: string; name: string; mode: LeaseModeDrawn; since: string }[];
	strays: Stray[];
	events: PantryEvent[];
	checkedAt: string;
	strayError?: string;
};

export const NOT_YET_DRAWN: PantryDraw = { max: 0, instances: [], queue: [], strays: [], events: [], checkedAt: "" };

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export const subtitleOf = (draw: PantryDraw): string => {
	const running = draw.instances.filter((instance) => instance.state === "starting" || instance.state === "ready").length;
	const waiting = draw.queue.length === 0 ? "" : ` · ${draw.queue.length} waiting`;
	const runningStrays = draw.strays.filter((stray) => stray.running > 0).length;
	const strays = runningStrays === 0 ? "" : ` · ${counted(runningStrays, "other stack running", "other stacks running")}`;
	return `${running} of ${draw.max} databases running${waiting}${strays}`;
};
