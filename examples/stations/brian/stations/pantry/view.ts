/** What a pending ask waits on; Pantry writes its words on the ask as the request's progress. */
export type MachineWait = "memory" | "cpu";
export type WaitingFor = "schema" | "disk" | MachineWait | "room" | "starting";
export const WAITING_WORDS: Record<WaitingFor, string> = { schema: "preparing its schema", disk: "waiting for disk", memory: "waiting for memory", cpu: "waiting for CPU", room: "waiting for another database to stop", starting: "starting its database" };

/** The words for a start held in its machine's line: for CPU, or for memory. */
export const heldWords = (held: { waitingForCpu?: true }): string => (held.waitingForCpu === true ? WAITING_WORDS.cpu : WAITING_WORDS.memory);

export type LeaseModeDrawn = "shared" | "isolated";

export type NeedDrawn = "db" | "auth" | "full";

export type PantryEvent = { at: string; text: string };

export type Stray = { project: string; containers: number; running: number };

export type Figures = { memoryAsked: number; databases: { count: number; bytes: number }; schemas: { count: number; bytes: number }; diskFree: number | null };

export type DrawnSchema = {
	key: string;
	digest: string;
	state: "building" | "ready" | "failed" | "removing";
	lastUsedAt: string;
	databases: number;
	error?: string;
	waitingForMemory?: true;
	waitingForCpu?: true;
};

export type DrawnLease = { id: string; holder: string; name: string; station: string; since: string; configured: boolean; paused: boolean; kept: boolean; lastUsedAt: string };

export type DrawnReclaimed = { name: string; why: string };

const UNUSED_SHOWN_AFTER_MS = 30 * 60_000;

export const unusedWords = (lastUsedAt: string, now: number): string | null => {
	const ms = now - Date.parse(lastUsedAt);
	if (!(ms > UNUSED_SHOWN_AFTER_MS)) return null;
	const minutes = Math.floor(ms / 60_000);
	const hours = Math.floor(minutes / 60);
	return hours === 0 ? `unused for ${minutes}m` : `unused for ${hours}h${String(minutes % 60).padStart(2, "0")}`;
};

export type DrawnInstance = {
	id: string;
	mode: LeaseModeDrawn;
	needs: NeedDrawn;
	state: "preparing" | "starting" | "ready" | "stopped" | "failed" | "removing";
	block: number;
	dirty: boolean;
	digest: string;
	bytes: number;
	address?: string;
	idleSince?: string;
	stoppedAt?: string;
	error?: string;
	/** Due to start, waiting until its machine has the memory, or its CPU is no longer saturated (`waitingForCpu`). */
	waitingForMemory?: true;
	waitingForCpu?: true;
	reclaimed?: DrawnReclaimed;
	leases: DrawnLease[];
};

export type DrawnWaiting = { request: string; holder: string; name: string; mode: LeaseModeDrawn; needs: NeedDrawn; since: string; waitingFor: WaitingFor };

export type PantryDraw = {
	figures: Figures;
	schemas: DrawnSchema[];
	instances: DrawnInstance[];
	queue: DrawnWaiting[];
	strays: Stray[];
	events: PantryEvent[];
	strayError?: string;
	diskError?: string;
};

export const NOT_YET_DRAWN: PantryDraw = { figures: { memoryAsked: 0, databases: { count: 0, bytes: 0 }, schemas: { count: 0, bytes: 0 }, diskFree: null }, schemas: [], instances: [], queue: [], strays: [], events: [] };

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export const gigabytes = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;

export const subtitleOf = (draw: PantryDraw): string => {
	const running = draw.instances.filter((instance) => instance.state === "starting" || instance.state === "ready").length;
	const waiting = draw.queue.length === 0 ? "" : ` · ${draw.queue.length} waiting`;
	const forCpu = draw.instances.filter((instance) => instance.waitingForCpu === true).length;
	const forMemory = draw.instances.filter((instance) => instance.waitingForMemory === true).length - forCpu;
	const memory = `${forMemory === 0 ? "" : ` · ${forMemory} waiting for memory`}${forCpu === 0 ? "" : ` · ${forCpu} waiting for CPU`}`;
	const runningStrays = draw.strays.filter((stray) => stray.running > 0).length;
	const strays = runningStrays === 0 ? "" : ` · ${counted(runningStrays, "other stack running", "other stacks running")}`;
	const free = draw.figures.diskFree === null ? "" : ` · ${gigabytes(draw.figures.diskFree)} free`;
	return `${counted(running, "database", "databases")} running${waiting}${memory}${strays}${free}`;
};
