
export type LeaseModeDrawn = "shared" | "isolated";

export type NeedDrawn = "db" | "auth" | "full";

export type PantryEvent = { at: string; text: string };

export type Stray = { project: string; containers: number; running: number };

export type WaitingFor = "schema";

export type DrawnSchema = {
	key: string;
	digest: string;
	state: "building" | "ready" | "failed" | "removing";
	lastUsedAt: string;
	databases: number;
	error?: string;
	waitingForMemory?: true;
};

export type DrawnLease = { id: string; holder: string; name: string; station: string; since: string; configured: boolean };

export type DrawnInstance = {
	id: string;
	mode: LeaseModeDrawn;
	needs: NeedDrawn;
	state: "preparing" | "starting" | "ready" | "stopped" | "failed" | "removing";
	block: number;
	dirty: boolean;
	digest: string;
	url?: string;
	idleSince?: string;
	stoppedAt?: string;
	error?: string;
	/** Due to start, waiting until its machine has the memory. */
	waitingForMemory?: true;
	leases: DrawnLease[];
};

export type DrawnWaiting = { request: string; holder: string; name: string; mode: LeaseModeDrawn; needs: NeedDrawn; since: string; waitingFor: WaitingFor };

export type PantryDraw = {
	schemas: DrawnSchema[];
	instances: DrawnInstance[];
	queue: DrawnWaiting[];
	strays: Stray[];
	events: PantryEvent[];
	strayError?: string;
};

export const NOT_YET_DRAWN: PantryDraw = { schemas: [], instances: [], queue: [], strays: [], events: [] };

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export const subtitleOf = (draw: PantryDraw): string => {
	const running = draw.instances.filter((instance) => instance.state === "starting" || instance.state === "ready").length;
	const waiting = draw.queue.length === 0 ? "" : ` · ${draw.queue.length} waiting`;
	const forMemory = draw.instances.filter((instance) => instance.waitingForMemory === true).length;
	const memory = forMemory === 0 ? "" : ` · ${forMemory} waiting for memory`;
	const runningStrays = draw.strays.filter((stray) => stray.running > 0).length;
	const strays = runningStrays === 0 ? "" : ` · ${counted(runningStrays, "other stack running", "other stacks running")}`;
	return `${counted(running, "database", "databases")} running${waiting}${memory}${strays}`;
};
