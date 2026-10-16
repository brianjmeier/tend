import type { MemoryAskAnswer, StationRequest, StationRequestOutcome } from "tend";

import { engineFor, type Gate, type Shown } from "./lib/rules-engine";
import { covers, NEEDS, type Configured, type DatabaseConnect, type LeaseAsk } from "./lib/pantry-protocol";
import type { Instance, PoolState } from "./pool";

export const LEASE_SCENARIOS = ["as-listed", "capacity-available"] as const;
export type LeaseScenario = typeof LEASE_SCENARIOS[number];

type Placement = { kind: "reuse"; instance: Instance } | { kind: "prepare" } | { kind: "recycle"; instance: Instance } | { kind: "wait" };

type PlacementFacts = { shared: Instance | null; hasCapacity: boolean; idle: Instance | null };

const placement = engineFor<PlacementFacts>();
const hasMatchingSharedDatabase = placement.guard("hasMatchingSharedDatabase", "No shared database has this schema and what it needs.", (facts): facts is PlacementFacts & { shared: Instance } => facts.shared !== null);
const hasCapacity = placement.check("hasCapacity", "Every database slot is occupied.", (facts) => facts.hasCapacity);
const hasIdleDatabase = placement.guard("hasIdleDatabase", "No idle shared database can make room.", (facts): facts is PlacementFacts & { idle: Instance } => facts.idle !== null);

const PLACEMENT = placement.table<Placement>([
	placement.branch("reuse", [hasMatchingSharedDatabase], (facts) => ({ kind: "reuse", instance: facts.shared })),
	placement.branch("prepare", [hasCapacity], () => ({ kind: "prepare" })),
	placement.branch("recycle", [hasIdleDatabase], (facts) => ({ kind: "recycle", instance: facts.idle })),
], placement.otherwise("wait", () => ({ kind: "wait" })));

export const isUsable = (instance: Instance): boolean => instance.state === "starting" || instance.state === "ready" || instance.state === "stopped";

const isRunning = (instance: Instance): boolean => instance.state === "starting" || instance.state === "ready";

export const placementOf = (
	state: PoolState,
	ask: Pick<LeaseAsk, "mode" | "needs">,
	digest: string,
	maxInstances: number,
	inFlight: ReadonlySet<string>,
	capacityAvailable: boolean,
): Shown<Placement> => {
	const covering = ask.mode === "shared"
		? state.instances.filter((instance) => instance.mode === "shared" && instance.digest === digest && isUsable(instance) && covers(instance.needs, ask.needs))
		: [];
	const shared = covering.sort((left, right) => Number(isRunning(right)) - Number(isRunning(left)) || NEEDS.indexOf(left.needs) - NEEDS.indexOf(right.needs))[0] ?? null;
	const hasCapacity = state.instances.filter(isRunning).length < maxInstances || capacityAvailable;
	const idle = state.instances
		.filter((instance) => instance.mode === "shared" && instance.state === "ready" && !state.leases.some((lease) => lease.instance === instance.id) && !inFlight.has(instance.id))
		.sort((left, right) => (left.idleSince ?? "").localeCompare(right.idleSince ?? ""))[0] ?? null;
	return placement.show(PLACEMENT, { shared, hasCapacity, idle });
};

type Readiness = { kind: "ready"; instance: Instance; connection: DatabaseConnect } | { kind: "wait" } | { kind: "refuse"; reason: string };

const LOST = "Pantry lost the database before it was ready.";
const readiness = engineFor<Instance | null>();
const isLost = readiness.check("isLost", "Pantry still has the database.", (database) => database === null);
const hasFailed = readiness.guard("hasFailed", "The database has not failed.", (database): database is Instance & { state: "failed" } => database !== null && database.state === "failed");
const isReady = readiness.guard("isReady", "The database is still starting.", (database): database is Instance & { state: "ready" } => database !== null && database.state === "ready");
const hasConnection = readiness.guard("hasConnection", "The database has not supplied its connection yet.", (database): database is Instance & { connect: DatabaseConnect } => database !== null && database.connect !== undefined);

const failedReason = (database: Instance): string => database.error === undefined ? LOST : `The database failed to start: ${database.error}`;

const READINESS = readiness.table<Readiness>([
	readiness.branch("lost", [isLost], () => ({ kind: "refuse", reason: LOST })),
	readiness.branch("failed", [hasFailed], (database) => ({ kind: "refuse", reason: failedReason(database) })),
	readiness.branch("ready", [isReady, hasConnection], (database) => ({ kind: "ready", instance: database, connection: database.connect })),
], readiness.otherwise("wait", () => ({ kind: "wait" })));

export const readinessOf = (instance: Instance | null): Shown<Readiness> => readiness.show(READINESS, instance);

type ConfigurationFacts = { configured: Configured | undefined; request: StationRequest | null; requestId: string };
type AnsweredRequest<S extends StationRequestOutcome["state"]> = StationRequest & { outcome: Extract<StationRequestOutcome, { state: S }> };
type Configuration =
	| { kind: "done"; configured: Configured }
	| { kind: "open"; requestId: string }
	| { kind: "wait" }
	| { kind: "refuse"; requestId: string; refusal: string }
	| { kind: "read-result"; requestId: string; result: unknown };

const configuration = engineFor<ConfigurationFacts>();
const isConfigured = configuration.guard("isConfigured", "The clone still needs its database configuration.", (facts): facts is ConfigurationFacts & { configured: Configured } => facts.configured !== undefined);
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

export type QueueFacts = { at: number; openedAt: number; maxWaitMs: number };
export type QueueDecision = "wait" | "refuse";

const queue = engineFor<QueueFacts>();
const QUEUE = queue.table<QueueDecision>([
	queue.branch("wait", [queue.wait("isWithinWait", "No database became available within the wait limit.", (facts) => facts.at - facts.openedAt <= facts.maxWaitMs)], () => "wait"),
], queue.otherwise("refuse", () => "refuse"));

export const queueDecisionOf = (facts: QueueFacts): Shown<QueueDecision> => queue.show(QUEUE, facts);

export type StartDecision = "start" | "wait for memory";

const starting = engineFor<{ memory: MemoryAskAnswer }>();
const START = starting.table<StartDecision>([
	starting.branch("start", [starting.wait("hasMemory", "Starting it now would leave its machine under the memory floor.", (facts) => facts.memory.state === "admitted")], () => "start"),
], starting.otherwise("wait for memory", () => "wait for memory"));

export const startOf = (memory: MemoryAskAnswer): Shown<StartDecision> => starting.show(START, { memory });

const admission = engineFor<{ isAnswered: boolean }>();
const ADMISSION = [admission.check("isPending", "This lease request is already answered.", (facts) => !facts.isAnswered)];

export const leaseAdmissionOf = (isAnswered: boolean): Gate<"refused"> => admission.gate(ADMISSION, { isAnswered });
