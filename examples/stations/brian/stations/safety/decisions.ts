import type { GatedCaller } from "tend";

import { isRecord, isString, isStringArray } from "./lib/decode";
import { inSeries } from "./lib/in-series";
import { boundedProse } from "./lib/durable-file";
import { messageOf } from "./lib/errors";
import { wearsItsStationsLeadRef } from "./lib/station-leads";

export const LEAD_PROPOSES = "A lead proposes a decision; it grants nothing until Brian saves it.";
export const ONLY_LEADS = "Only a Lead Worker or the Fixers or Reviewers lead proposes a decision: ask yours to, or ask Brian.";
export const STORE_IS_SAFETYS = "The decisions store is Safety's own: read it with actions.safety.decisions, and Brian changes it on the Safety page.";
export const ONLY_BRIAN = "Only Brian's own press on the Safety page saves, discards or revokes a decision.";
const MAX_TEXT_CHARS = 2_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type DecisionScope = "everyone" | readonly string[];
export type Decision = { id: string; text: string; expiresAt: string; scope: DecisionScope; proposedBy: string; savedAt: string | null; revokedAt: string | null; replaces: readonly string[] };
export type DecisionInForce = Pick<Decision, "id" | "text" | "expiresAt" | "scope"> & { savedAt: string };
export type ReplacedLine = { id: string; firstLine: string };
export type ProposedLine = Pick<Decision, "id" | "text" | "expiresAt" | "scope" | "proposedBy"> & { replaces: readonly ReplacedLine[] };
export type SavedLine = Pick<Decision, "id" | "text" | "expiresAt" | "scope"> & { timeLeft: string };
export type DecisionsDraw = { machine: string; proposed: readonly ProposedLine[]; saved: readonly SavedLine[]; unreadable: string | null };
export type DecisionVerdict = { check: string; allow: boolean; reason: string; decision?: string };

export type DecisionsOptions = {
	path: string;
	files: { read(path: string): Promise<string | null>; write(path: string, text: string): Promise<void> };
	now: () => number;
	newId: () => string;
	report: (line: string) => void;
};

export const isDecisionLead = (caller: GatedCaller): boolean => wearsItsStationsLeadRef(caller.stationId, caller.refs);

const isScope = (value: unknown): value is DecisionScope => value === "everyone" || isStringArray(value);
const isStamp = (value: unknown): value is string | null => value === null || (isString(value) && !Number.isNaN(Date.parse(value)));
type StoredDecision = Omit<Decision, "replaces"> & { replaces?: readonly string[] };
const isDecision = (value: unknown): value is StoredDecision =>
	isRecord(value) && isString(value.id) && isString(value.text) && isString(value.expiresAt) && !Number.isNaN(Date.parse(value.expiresAt)) && isScope(value.scope) && isString(value.proposedBy) && isStamp(value.savedAt) && isStamp(value.revokedAt) && (value.replaces === undefined || isStringArray(value.replaces));

const decoded = (path: string, text: string | null): Decision[] => {
	if (text === null) return [];
	const parsed = JSON.parse(text) as unknown;
	if (!isRecord(parsed) || !Array.isArray(parsed.decisions) || !parsed.decisions.every(isDecision)) throw new Error(`${path} does not hold decisions.`);
	return parsed.decisions.map((decision) => ({ ...decision, replaces: decision.replaces ?? [] }));
};

const textOf = (value: string): string => boundedProse(value, "decision's text", MAX_TEXT_CHARS);

const futureExpiry = (value: string, now: number): string => {
	const at = Date.parse(value);
	if (Number.isNaN(at)) throw new Error(`A decision's expiry must be a date and time: ${value} is not one.`);
	if (at <= now) throw new Error(`A decision's expiry must be in the future: ${value} has passed.`);
	return new Date(at).toISOString();
};

const scopeOf = (scope: readonly string[] | undefined): DecisionScope => {
	if (scope === undefined) return "everyone";
	if (scope.length === 0) throw new Error("A decision's scope names at least one station; leave it out for everyone.");
	return scope;
};

const inForce = (decision: Decision, now: number): boolean =>
	decision.savedAt !== null && decision.revokedAt === null && Date.parse(decision.expiresAt) > now;

const isWaiting = (decision: Decision): boolean => decision.savedAt === null;

const replacesOf = (ids: readonly string[] | undefined, decisions: readonly Decision[], now: number): readonly string[] => {
	const named = [...new Set(ids ?? [])];
	const bad = named.find((id) => !decisions.some((decision) => decision.id === id && (inForce(decision, now) || isWaiting(decision))));
	if (bad !== undefined) throw new Error(`A proposal replaces only decisions in force or waiting: ${bad} is neither. Read them with actions.safety.decisions.`);
	return named;
};

const firstLineOf = (text: string): string => text.split("\n")[0]!.trim();

const replacedLinesOf = (decision: Decision, decisions: readonly Decision[]): readonly ReplacedLine[] =>
	decision.replaces.map((id) => ({ id, firstLine: firstLineOf(decisions.find((one) => one.id === id)?.text ?? "no longer held") }));

const covers = (scope: DecisionScope, station: string): boolean => scope === "everyone" || scope.includes(station);

const forceLineOf = (decision: Decision): DecisionInForce => ({ id: decision.id, text: decision.text, expiresAt: decision.expiresAt, scope: decision.scope, savedAt: decision.savedAt ?? "" });

export const timeLeftOf = (expiresAt: string, now: number): string => {
	const left = Date.parse(expiresAt) - now;
	if (left >= 2 * DAY_MS) return `${String(Math.floor(left / DAY_MS))} days left`;
	if (left >= HOUR_MS) return `${String(Math.floor(left / HOUR_MS))} hours left`;
	return `${String(Math.max(1, Math.ceil(left / 60_000)))} minutes left`;
};

export const createDecisions = (options: DecisionsOptions) => {
	const turn = inSeries();
	const read = async (): Promise<Decision[]> => decoded(options.path, await options.files.read(options.path));
	const change = <T>(step: (decisions: readonly Decision[], now: number) => { next: readonly Decision[]; value: T }): Promise<T> => turn(async () => {
		const { next, value } = step(await read(), options.now());
		await options.files.write(options.path, `${JSON.stringify({ decisions: next }, null, 2)}\n`);
		return value;
	});
	const pendingNamed = (decisions: readonly Decision[], id: string): Decision => {
		const found = decisions.find((decision) => decision.id === id && decision.savedAt === null);
		if (found === undefined) throw new Error(`No proposal ${id} is waiting.`);
		return found;
	};
	const list = async (): Promise<DecisionInForce[]> => (await read()).filter((decision) => inForce(decision, options.now())).map(forceLineOf);

	return {
		list,
		offeredTo: async (station: string): Promise<DecisionInForce[]> => {
			try {
				return (await list()).filter((decision) => covers(decision.scope, station));
			} catch (error) {
				options.report(`The decisions in ${options.path} could not be read, so none is offered: ${messageOf(error)}`);
				return [];
			}
		},
		propose: (input: { text: string; expiresAt: string; scope?: readonly string[]; replaces?: readonly string[] }, proposedBy: string): Promise<Decision> => change((decisions, now) => {
			const proposal: Decision = { id: `dec-${options.newId()}`, text: textOf(input.text), expiresAt: futureExpiry(input.expiresAt, now), scope: scopeOf(input.scope), proposedBy, savedAt: null, revokedAt: null, replaces: replacesOf(input.replaces, decisions, now) };
			return { next: [...decisions, proposal], value: proposal };
		}),
		save: (input: { id: string; text: string; expiresAt: string }): Promise<void> => change((decisions, now) => {
			const proposal = pendingNamed(decisions, input.id);
			const at = new Date(now).toISOString();
			const saved: Decision = { ...proposal, text: textOf(input.text), expiresAt: futureExpiry(input.expiresAt, now), savedAt: at };
			const replaced = (decision: Decision): boolean => proposal.replaces.includes(decision.id);
			const next = decisions
				.filter((decision) => !(replaced(decision) && isWaiting(decision)))
				.map((decision) => {
					if (decision === proposal) return saved;
					return replaced(decision) && inForce(decision, now) ? { ...decision, revokedAt: at } : decision;
				});
			return { next, value: undefined };
		}),
		discard: (id: string): Promise<void> => change((decisions) => {
			const proposal = pendingNamed(decisions, id);
			return { next: decisions.filter((decision) => decision !== proposal), value: undefined };
		}),
		revoke: (id: string): Promise<void> => change((decisions, now) => {
			const standing = decisions.find((decision) => decision.id === id && inForce(decision, now));
			if (standing === undefined) throw new Error(`No decision ${id} is in force.`);
			return { next: decisions.map((decision) => (decision === standing ? { ...decision, revokedAt: new Date(now).toISOString() } : decision)), value: undefined };
		}),
		verdictOf: async (input: DecisionVerdict, offered: readonly string[]): Promise<DecisionVerdict> => {
			const { check, allow, reason, decision } = input;
			if (decision === undefined || !allow) return { check, allow, reason };
			const standing = await list().catch(() => []);
			if (offered.includes(decision) && standing.some((one) => one.id === decision)) return { check, allow, reason: `Decision ${decision}: ${reason}`, decision };
			return { check, allow: false, reason: `Decision ${decision} is not in force for this call. Only a decision offered on the check itself counts.` };
		},
		draw: async (machine: string): Promise<DecisionsDraw> => {
			const decisions = await read().catch((error: unknown) => messageOf(error));
			if (typeof decisions === "string") return { machine, proposed: [], saved: [], unreadable: `The decisions in ${options.path} could not be read, so none is in force: ${decisions}` };
			const now = options.now();
			return {
				machine,
				unreadable: null,
				proposed: decisions.filter(isWaiting).map((decision) => ({ id: decision.id, text: decision.text, expiresAt: decision.expiresAt, scope: decision.scope, proposedBy: decision.proposedBy, replaces: replacedLinesOf(decision, decisions) })),
				saved: decisions.filter((decision) => inForce(decision, now)).map(({ id, text, expiresAt, scope }) => ({ id, text, expiresAt, scope, timeLeft: timeLeftOf(expiresAt, now) })),
			};
		},
	};
};

export type Decisions = ReturnType<typeof createDecisions>;
