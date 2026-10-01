// friction.ts — DAY-06 (Brian, 2026-10-01: Day and its flows improve themselves, with the Retrospective). A friction record is what an agent in a station's flow noticed was awkward or went wrong — its own judgment, never a rule: the station and flow, the step, what felt wrong and why, the facts the station already had that bear on it, and who noticed. A station asks the Retrospective to look at some of its records through a `retrospect` request (tend.requests) — `{station, title, records, why}`, the station by its id and by the title runs are labelled with (Brian, 2026-10-01) — only on Brian's Take, and to stop the run it started through a `stop-retrospect` request on Brian's undo of that Take (Brian, 2026-10-01: the worker stopped, the run archived); the Retrospective answers with the run it started, and publishes what each such run found and the improvements it proposed (staged behind Brian's Allow through the station-replacement route) for the asker to place in Needs you (the file is retrospects-file.ts). Also the words every agent in a flow is told of friction and of fixing it in the moment. Imports decode, errors, request-pass (types); nothing here reaches node.

import type { StationRequest } from "tend";

import { boundedLine, isInstant, isRecord, isString, isStringArray } from "./decode";
import { messageOf } from "./errors";
import type { Answer } from "./request-pass";

const LINE_AT_MOST = 400;
const PROSE_AT_MOST = 2000;
const EVIDENCE_AT_MOST = 8;
export const RETROSPECT_RECORDS_AT_MOST = 24;

/** One fact a station already held when the friction was noticed — a refusal, an undo, a dropped proposal, a failed start, a held item, a nudge, an error —, as the station names it. */
export type FrictionEvidence = { ref: string; at: number; headline: string };
export type FrictionRecord = { id: string; station: string; flow: string; step: string; what: string; why: string; evidence: FrictionEvidence[]; by: string; at: number };

const isLine = (value: unknown): value is string => boundedLine(value, LINE_AT_MOST) && value.trim() !== "";
const isProse = (value: unknown): value is string => isString(value) && value.trim() !== "" && value.length <= PROSE_AT_MOST;

const evidenceOf = (value: unknown): FrictionEvidence | null =>
	isRecord(value) && isLine(value.ref) && isInstant(value.at) && isLine(value.headline) ? { ref: value.ref, at: value.at, headline: value.headline } : null;

const evidenceListOf = (value: unknown): FrictionEvidence[] | null => {
	if (!Array.isArray(value) || value.length > EVIDENCE_AT_MOST) return null;
	const read = value.map(evidenceOf);
	return read.every((each) => each !== null) ? read as FrictionEvidence[] : null;
};

export const decodeFrictionRecord = (value: unknown): FrictionRecord | null => {
	if (!isRecord(value) || !isLine(value.id) || !isLine(value.station) || !isLine(value.flow) || !isString(value.step) || !isProse(value.what) || !isProse(value.why) || !isLine(value.by) || !isInstant(value.at)) return null;
	const evidence = evidenceListOf(value.evidence);
	if (evidence === null || !(value.step === "" || boundedLine(value.step, LINE_AT_MOST))) return null;
	return { id: value.id, station: value.station, flow: value.flow, step: value.step, what: value.what, why: value.why, evidence, by: value.by, at: value.at };
};

/* ——— what an agent in a station's flow is told ——— */

/** Noticing friction is the agent's judgment, never a rule; the station's facts are evidence it may attach. */
export const frictionBriefLineOf = (station: string): string =>
	`When something in this flow was awkward or went wrong — a step that took several tries, a confusing tool result, a flow that did not fit what was wanted, a workaround you had to invent — record it with actions.${station}.noteFriction: the flow, the step, what felt wrong and why. It is your judgment, not a rule. actions.${station}.frictionFacts lists the facts the station holds (refusals, undos, dropped proposals, failed starts, held items, nudges, errors); attach the ones you judge relevant as evidence.`;

/** Any agent in a flow may propose a fix in the moment, through Workers' station replacement: it lands only on the person's Allow. */
export const fixBriefLineOf = (workersId: string): string =>
	`When you meet friction you can explain and the fix is in a station's own code, you may propose it in the moment: copy the station's source with actions.${workersId}.stationSource, edit the draft, and stage it with actions.${workersId}.replaceStation — the message's subject what the change does, its body what went wrong, the change, and how you tested it. Nothing lands until the person allows it; their answer reaches you as mail, then call actions.${workersId}.landReplacement with the askId.`;

/* ——— the retrospect request ——— */

export const RETROSPECT = "retrospect";

export type Retrospect = { station: string; title: string; records: FrictionRecord[]; why: string };
export type RetrospectAccepted = { accepted: true; run: string };

export const decodeRetrospect = (value: unknown): Retrospect | null => {
	if (!isRecord(value) || !isLine(value.station) || !isLine(value.title) || !isProse(value.why) || !Array.isArray(value.records)) return null;
	if (value.records.length === 0 || value.records.length > RETROSPECT_RECORDS_AT_MOST) return null;
	const records = value.records.map(decodeFrictionRecord);
	return records.every((record) => record !== null) ? { station: value.station, title: value.title, records: records as FrictionRecord[], why: value.why } : null;
};

export const decodeRetrospectAccepted = (value: unknown): RetrospectAccepted | null =>
	isRecord(value) && value.accepted === true && isLine(value.run) ? { accepted: true, run: value.run } : null;

/** Who may ask: the one station whose Take it carries. */
export type RetrospectPolicy = { asker: string };
/** Starts the run asked under a request id — the same run again for the same id — and answers its id; it throws the words of a refusal. */
export type RetrospectRunner = (id: string, asked: Retrospect) => Promise<string>;

const SHAPE = `A retrospect request names one station by its id, { station }, and by its title, { title }, its friction records, { records } — 1 to ${RETROSPECT_RECORDS_AT_MOST}, each with its flow, step, what, why, evidence, by and at —, and { why } the retrospective is asked.`;

type AskedRequest = Pick<StationRequest, "id" | "from" | "input">;
type Answering<A, R> = { notTheAsker: string; decode: (value: unknown) => A | null; shape: string; result: (asked: A) => Promise<R> };

const answerFromAsker = async <A, R>(request: AskedRequest, policy: RetrospectPolicy, answering: Answering<A, R>): Promise<Answer<R>> => {
	if (request.from.kind !== "station" || request.from.stationId !== policy.asker) return { refusal: answering.notTheAsker };
	const asked = answering.decode(request.input);
	if (asked === null) return { refusal: answering.shape };
	try {
		return { result: await answering.result(asked) };
	} catch (error) {
		return { refusal: messageOf(error) };
	}
};

export const answerRetrospect = (request: AskedRequest, policy: RetrospectPolicy, runner: RetrospectRunner): Promise<Answer<RetrospectAccepted>> =>
	answerFromAsker(request, policy, {
		notTheAsker: `Only ${policy.asker} asks for a retrospective on friction, on Brian's Take there.`,
		decode: decodeRetrospect,
		shape: SHAPE,
		result: async (asked) => ({ accepted: true, run: await runner(request.id, asked) }),
	});

/* ——— stopping a run: Brian's undo of the Take that asked it ——— */

export const STOP_RETROSPECT = "stop-retrospect";

export type StopRetrospect = { request: string };
export type StoppedRun = { run: string; withdrawn: string[]; allowed: string[] };
export type RetrospectStopped = { stopped: true } & StoppedRun;

/** The stop's own request id, kept by the retrospect request it stops. */
export const stopRequestOf = (request: string): string => `stop-${request}`;

export const decodeStopRetrospect = (value: unknown): StopRetrospect | null => (isRecord(value) && isLine(value.request) ? { request: value.request } : null);

export const decodeRetrospectStopped = (value: unknown): RetrospectStopped | null =>
	isRecord(value) && value.stopped === true && isLine(value.run) && isStringArray(value.withdrawn) && isStringArray(value.allowed) ? { stopped: true, run: value.run, withdrawn: value.withdrawn, allowed: value.allowed } : null;

/** Stops the run a retrospect request started — the changes its worker staged and still waiting withdrawn, its worker stopped, the run archived — and answers its id, the asks withdrawn and those already allowed; it throws the words of a refusal. */
export type RetrospectStopper = (request: string) => Promise<StoppedRun>;

const STOP_SHAPE = "A stop-retrospect request names the retrospect request whose run it stops, { request }.";

export const answerStopRetrospect = (request: AskedRequest, policy: RetrospectPolicy, stopper: RetrospectStopper): Promise<Answer<RetrospectStopped>> =>
	answerFromAsker(request, policy, {
		notTheAsker: `Only ${policy.asker} stops a retrospective on friction, on Brian's undo there.`,
		decode: decodeStopRetrospect,
		shape: STOP_SHAPE,
		result: async (asked) => ({ stopped: true, ...(await stopper(asked.request)) }),
	});

/* ——— what the Retrospective publishes of those runs ——— */

export type RetrospectState = "working" | "reported" | "gone";
export type PublishedFinding = { id: string; severity: "low" | "medium" | "high"; subject: string; what: string };
/** A change the run's worker staged through the station-replacement route: the person's ask that guards it, the station it replaces, its subject. */
export type PublishedImprovement = { askId: string; stationId: string; subject: string };
export type PublishedRetrospect = { requestId: string; run: string; station: string; session: string; state: RetrospectState; findings: PublishedFinding[]; improvements: PublishedImprovement[] };
export type Retrospects = { publishedAt: number; runs: PublishedRetrospect[] };
export const NO_RETROSPECTS: Retrospects = { publishedAt: 0, runs: [] };
export const RETROSPECTS_FILE = "retrospects.json";

const STATES: readonly RetrospectState[] = ["working", "reported", "gone"];
const SEVERITIES: readonly PublishedFinding["severity"][] = ["low", "medium", "high"];
const RUNS_AT_MOST = 40;

const findingOf = (value: unknown): PublishedFinding | null =>
	isRecord(value) && isLine(value.id) && SEVERITIES.includes(value.severity as PublishedFinding["severity"]) && isLine(value.subject) && isProse(value.what)
		? { id: value.id, severity: value.severity as PublishedFinding["severity"], subject: value.subject, what: value.what }
		: null;

const improvementOf = (value: unknown): PublishedImprovement | null =>
	isRecord(value) && isLine(value.askId) && isLine(value.stationId) && isLine(value.subject) ? { askId: value.askId, stationId: value.stationId, subject: value.subject } : null;

const listOf = <T>(value: unknown, read: (each: unknown) => T | null): T[] => (Array.isArray(value) ? value.map(read).filter((each): each is T => each !== null) : []);

const runOf = (value: unknown): PublishedRetrospect | null =>
	isRecord(value) && isLine(value.requestId) && isLine(value.run) && isLine(value.station) && isLine(value.session) && STATES.includes(value.state as RetrospectState)
		? { requestId: value.requestId, run: value.run, station: value.station, session: value.session, state: value.state as RetrospectState, findings: listOf(value.findings, findingOf), improvements: listOf(value.improvements, improvementOf) }
		: null;

export const decodeRetrospects = (value: unknown): Retrospects =>
	isRecord(value) && isInstant(value.publishedAt) ? { publishedAt: value.publishedAt, runs: listOf(value.runs, runOf).slice(0, RUNS_AT_MOST) } : NO_RETROSPECTS;

export const boundedRetrospects = (retrospects: Retrospects): Retrospects => ({ publishedAt: retrospects.publishedAt, runs: retrospects.runs.slice(0, RUNS_AT_MOST) });
