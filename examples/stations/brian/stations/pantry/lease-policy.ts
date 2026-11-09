import type { MemoryAskAnswer, StationRequest, StationRequestOutcome } from "tend";

import { engineFor, type Gate, type Shown } from "./lib/rules-engine";
import { covers, NEEDS, type Configured, type DatabaseConnect, type LeaseAsk } from "./lib/pantry-protocol";
import type { Golden, ReadyGolden } from "./golden";
import type { Instance, PoolState } from "./pool";

type Schema = { kind: "ready"; golden: ReadyGolden } | { kind: "build" } | { kind: "refuse"; reason: string } | { kind: "wait" };

const schema = engineFor<Golden | null>();
const isPrepared = schema.guard("isPrepared", "The schema is not prepared yet.", (golden): golden is ReadyGolden => golden !== null && golden.state === "ready");
const hasFailedToPrepare = schema.guard("hasFailedToPrepare", "The schema has not failed to prepare.", (golden): golden is Golden & { state: "failed" } => golden !== null && golden.state === "failed");
const isUnprepared = schema.check("isUnprepared", "Pantry holds this schema already.", (golden) => golden === null);

const SCHEMA = schema.table<Schema>([
	schema.branch("ready", [isPrepared], (golden) => ({ kind: "ready", golden })),
	schema.branch("refuse", [hasFailedToPrepare], (golden) => ({ kind: "refuse", reason: `The schema failed to prepare: ${golden.error}` })),
	schema.branch("build", [isUnprepared], () => ({ kind: "build" })),
], schema.otherwise("wait", () => ({ kind: "wait" })));

export const schemaOf = (golden: Golden | null): Shown<Schema> => schema.show(SCHEMA, golden);

type Placement = { kind: "reuse"; instance: Instance } | { kind: "prepare" };

type PlacementFacts = { shared: Instance | null };

const placement = engineFor<PlacementFacts>();
const hasMatchingSharedDatabase = placement.guard("hasMatchingSharedDatabase", "No shared database has this schema and what it needs.", (facts): facts is PlacementFacts & { shared: Instance } => facts.shared !== null);

const PLACEMENT = placement.table<Placement>([
	placement.branch("reuse", [hasMatchingSharedDatabase], (facts) => ({ kind: "reuse", instance: facts.shared })),
], placement.otherwise("prepare", () => ({ kind: "prepare" })));

export type Freeable = { kind: "database"; instance: Instance } | { kind: "schema"; golden: Golden };
type Disk = { kind: "proceed" } | { kind: "free"; freeable: Freeable } | { kind: "wait" } | { kind: "refuse" };
type DiskFacts = { free: number | null; needed: number; floor: number; freeable: Freeable | null; waitedMs: number; maxWaitMs: number };

const disk = engineFor<DiskFacts>();
const isUnread = disk.check("isUnread", "Pantry read its machine's free disk.", (facts) => facts.free === null);
const hasRoom = disk.check("hasRoom", "Starting it would leave its machine under the disk floor.", (facts) => facts.free !== null && facts.free - facts.needed >= facts.floor);
const hasFreeable = disk.guard("hasFreeable", "Pantry holds no database nobody leases and no unused schema it can remove.", (facts): facts is DiskFacts & { freeable: Freeable } => facts.freeable !== null);
const isWithinDiskWait = disk.wait("isWithinDiskWait", "The disk did not free up within the wait limit.", (facts) => facts.waitedMs <= facts.maxWaitMs);

const DISK = disk.table<Disk>([
	disk.branch("unread", [isUnread], () => ({ kind: "proceed" })),
	disk.branch("proceed", [hasRoom], () => ({ kind: "proceed" })),
	disk.branch("free", [hasFreeable], (facts) => ({ kind: "free", freeable: facts.freeable })),
	disk.branch("wait", [isWithinDiskWait], () => ({ kind: "wait" })),
], disk.otherwise("refuse", () => ({ kind: "refuse" })));

export const freeableOf = (state: PoolState, busy: { instances: ReadonlySet<string>; goldens: ReadonlySet<string> }, keep: string | null): Freeable | null => {
	const unheld = state.instances.filter((instance) => instance.mode === "shared" && !busy.instances.has(instance.id) && !state.leases.some((lease) => lease.instance === instance.id));
	const stopped = unheld
		.filter((instance) => instance.state === "stopped")
		.sort((left, right) => (left.stoppedAt ?? "").localeCompare(right.stoppedAt ?? ""))[0];
	if (stopped !== undefined) return { kind: "database", instance: stopped };
	const idle = unheld
		.filter((instance) => instance.state === "ready")
		.sort((left, right) => (left.idleSince ?? "").localeCompare(right.idleSince ?? ""))[0];
	if (idle !== undefined) return { kind: "database", instance: idle };
	const unused = state.goldens
		.filter((golden) => (golden.state === "ready" || golden.state === "failed") && golden.key !== keep && !busy.goldens.has(golden.key) && !state.instances.some((instance) => instance.golden === golden.key))
		.sort((left, right) => left.lastUsedAt.localeCompare(right.lastUsedAt))[0];
	return unused === undefined ? null : { kind: "schema", golden: unused };
};

export const diskOf = (facts: DiskFacts): Shown<Disk> => disk.show(DISK, facts);

export const isUsable = (instance: Instance): boolean => instance.state === "starting" || instance.state === "ready" || instance.state === "stopped";

export const isRunning = (instance: Instance): boolean => instance.state === "starting" || instance.state === "ready";

const runsStorage = (instance: Pick<Instance, "storage" | "needs">): boolean => instance.storage !== null && instance.needs !== "db";

export const admitsStorage = (instance: Pick<Instance, "storage" | "needs">, ask: Pick<LeaseAsk, "storage">): boolean => ask.storage !== null || !runsStorage(instance);

export const changesStorage = (instance: Pick<Instance, "storage" | "needs">, ask: Pick<LeaseAsk, "storage">): boolean => instance.needs !== "db" && (instance.storage === null) !== (ask.storage === null);

export const placementOf = (
	state: PoolState,
	ask: Pick<LeaseAsk, "mode" | "needs" | "fresh" | "storage">,
	golden: string,
): Shown<Placement> => {
	const covering = ask.mode === "shared" && !ask.fresh
		? state.instances.filter((instance) => instance.mode === "shared" && instance.golden === golden && isUsable(instance) && covers(instance.needs, ask.needs) && admitsStorage(instance, ask))
		: [];
	const shared = covering.sort((left, right) => Number(isRunning(right)) - Number(isRunning(left)) || NEEDS.indexOf(left.needs) - NEEDS.indexOf(right.needs))[0] ?? null;
	return placement.show(PLACEMENT, { shared });
};

type Room = { kind: "stop"; instance: Instance } | { kind: "wait" };
type RoomFacts = { isWaitingForRoom: boolean; idle: Instance | null };

const room = engineFor<RoomFacts>();
const isWaitingForRoom = room.check("isWaitingForRoom", "No database waits for memory or for room under the running cap.", (facts) => facts.isWaitingForRoom);
const hasIdleDatabase = room.guard("hasIdleDatabase", "No idle shared database can make room.", (facts): facts is RoomFacts & { idle: Instance } => facts.idle !== null);

const ROOM = room.table<Room>([
	room.branch("stop", [isWaitingForRoom, hasIdleDatabase], (facts) => ({ kind: "stop", instance: facts.idle })),
], room.otherwise("wait", () => ({ kind: "wait" })));

export const roomOf = (state: PoolState, isWaiting: boolean, inFlight: ReadonlySet<string>): Shown<Room> => {
	const idle = state.instances
		.filter((instance) => instance.mode === "shared" && instance.state === "ready" && !state.leases.some((lease) => lease.instance === instance.id) && !inFlight.has(instance.id))
		.sort((left, right) => (left.idleSince ?? "").localeCompare(right.idleSince ?? ""))[0] ?? null;
	return room.show(ROOM, { isWaitingForRoom: isWaiting, idle });
};

type Readiness = { kind: "ready"; instance: Instance; connection: DatabaseConnect } | { kind: "wait" } | { kind: "refuse"; reason: string };

const LOST = "Pantry lost the database before it was ready.";
const readiness = engineFor<Instance | null>();
const isLost = readiness.check("isLost", "Pantry still has the database.", (database) => database === null);
const hasFailed = readiness.guard("hasFailed", "The database has not failed.", (database): database is Instance & { state: "failed" } => database !== null && database.state === "failed");
const isReady = readiness.guard("isReady", "The database is still starting.", (database): database is Instance & { state: "ready" } => database !== null && database.state === "ready");
const hasConnection = readiness.guard("hasConnection", "The database has not supplied its connection yet.", (database): database is Instance & { connect: DatabaseConnect } => database !== null && database.connect !== undefined);

const failedReason = (database: Instance): string => database.error === undefined ? LOST : `The database failed to start (${database.error}).`;

const READINESS = readiness.table<Readiness>([
	readiness.branch("lost", [isLost], () => ({ kind: "refuse", reason: LOST })),
	readiness.branch("failed", [hasFailed], (database) => ({ kind: "refuse", reason: failedReason(database) })),
	readiness.branch("ready", [isReady, hasConnection], (database) => ({ kind: "ready", instance: database, connection: database.connect })),
], readiness.otherwise("wait", () => ({ kind: "wait" })));

export const readinessOf = (instance: Instance | null): Shown<Readiness> => readiness.show(READINESS, instance);

type ConfigurationFacts = { configured: Configured | null | undefined; request: StationRequest | null; requestId: string };
type AnsweredRequest<S extends StationRequestOutcome["state"]> = StationRequest & { outcome: Extract<StationRequestOutcome, { state: S }> };
type Configuration =
	| { kind: "done"; configured: Configured | null }
	| { kind: "open"; requestId: string }
	| { kind: "wait" }
	| { kind: "refuse"; requestId: string; refusal: string }
	| { kind: "read-result"; requestId: string; result: unknown };

const configuration = engineFor<ConfigurationFacts>();
const isConfigured = configuration.guard("isConfigured", "The clone still needs its database configuration.", (facts): facts is ConfigurationFacts & { configured: Configured | null } => facts.configured !== undefined);
const hasNoRequest = configuration.check("hasNoRequest", "Workers already has the configuration request.", (facts) => facts.request === null);
const isRefused = configuration.guard("isRefused", "Workers did not refuse the configuration.", (facts): facts is ConfigurationFacts & { request: AnsweredRequest<"refused"> } => facts.request !== null && facts.request.outcome.state === "refused");
const isSettled = configuration.guard("isSettled", "Workers has not supplied the configuration result.", (facts): facts is ConfigurationFacts & { request: AnsweredRequest<"settled"> } => facts.request !== null && facts.request.outcome.state === "settled");

const CONFIGURATION = configuration.table<Configuration>([
	configuration.branch("done", [isConfigured], (facts) => ({ kind: "done", configured: facts.configured })),
	configuration.branch("open", [hasNoRequest], (facts) => ({ kind: "open", requestId: facts.requestId })),
	configuration.branch("refuse", [isRefused], (facts) => ({ kind: "refuse", requestId: facts.requestId, refusal: facts.request.outcome.refusal })),
	configuration.branch("read-result", [isSettled], (facts) => ({ kind: "read-result", requestId: facts.requestId, result: facts.request.outcome.result })),
], configuration.otherwise("wait", () => ({ kind: "wait" })));

export const configurationOf = (facts: ConfigurationFacts): Shown<Configuration> => configuration.show(CONFIGURATION, facts);

export type StartDecision = "start" | "wait for memory" | "wait for room";

type StartFacts = { running: number; maxRunning: number; memory: MemoryAskAnswer | null };
const starting = engineFor<StartFacts>();
const isUnderCap = starting.check("isUnderCap", "Pantry already runs as many databases as its running cap allows.", (facts) => facts.running < facts.maxRunning);
const hasMemory = starting.wait("hasMemory", "Starting it now would leave its machine under the memory floor.", (facts) => facts.memory !== null && facts.memory.state === "admitted");
const START = starting.table<StartDecision>([
	starting.branch("start", [isUnderCap, hasMemory], () => "start"),
	starting.branch("wait for memory", [isUnderCap], () => "wait for memory"),
], starting.otherwise("wait for room", () => "wait for room"));

export const startOf = (facts: StartFacts): Shown<StartDecision> => starting.show(START, facts);

const admission = engineFor<{ isAnswered: boolean }>();
const ADMISSION = [admission.check("isPending", "This lease request is already answered.", (facts) => !facts.isAnswered)];

export const leaseAdmissionOf = (isAnswered: boolean): Gate<"refused"> => admission.gate(ADMISSION, { isAnswered });
