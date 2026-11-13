import { CALLSIGN_WORDS } from "tend";

import { isRecord, isString } from "./decode";
import { loginKey, type ReviewerSource } from "./reviewer-requests";

/** A Safety decision as its decisions action lists it: Brian saved it when savedAt is set. */
export type SavedDecision = { id: string; text: string; expiresAt: string; savedAt: string | null; revokedAt: string | null };
export type DecisionAsk = { pr: number; logins: readonly string[]; callsign: string; now: number };

const CLAUSE_BREAK = /\n|;|\(\d+\)|(?<=[.!?])\s+/;
const PAIR = /(?<![\w@#/-])[a-z]+-[a-z]+(?![\w-])/gi;
const WORD = /(?<![\w@#/-])[a-z]+(?![\w-])/gi;
const ONE_WORD_CALLSIGNS: ReadonlySet<string> = new Set(CALLSIGN_WORDS);
const lowered = (clause: string, shape: RegExp): string[] => (clause.match(shape) ?? []).map((word) => word.toLowerCase());
const callsignsIn = (clause: string): string[] => [...lowered(clause, PAIR), ...lowered(clause, WORD).filter((word) => ONE_WORD_CALLSIGNS.has(word))];
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namesWord = (text: string, word: string): boolean => new RegExp(`(?<![\\w-])@?${escaped(word)}(?![\\w-])`, "i").test(text);
const namesPr = (text: string, pr: number): boolean => new RegExp(`#${String(pr)}(?!\\d)`).test(text);
const isLive = (decision: SavedDecision, now: number): boolean => decision.savedAt !== null && decision.savedAt !== "" && decision.revokedAt === null && Date.parse(decision.expiresAt) > now;

const clauseNaming = (clause: string, ask: DecisionAsk, login: string): boolean => {
	if (!namesPr(clause, ask.pr) || !namesWord(clause, login) || !/\brequest/i.test(clause) || !/\breview/i.test(clause)) return false;
	const sessions = callsignsIn(clause).filter((word) => !ask.logins.some((asked) => loginKey(asked) === word));
	return sessions.length === 0 || sessions.includes(ask.callsign.toLowerCase());
};

/** Brian's live saved decisions that together name every login asked for on this PR, or null when they do not. */
export const decisionNaming = (decisions: readonly SavedDecision[], ask: DecisionAsk): Extract<ReviewerSource, { kind: "decision" }> | null => {
	const asked = ask.logins.map(loginKey).filter((login) => login !== "");
	const live = decisions.filter((decision) => isLive(decision, ask.now));
	const covering = asked.map((login) => live.find((decision) => decision.text.split(CLAUSE_BREAK).some((clause) => clauseNaming(clause, ask, login))));
	if (asked.length === 0 || covering.some((decision) => decision === undefined)) return null;
	return { kind: "decision", ids: [...new Set(covering.map((decision) => decision!.id))] };
};

const savedDecisionOf = (value: unknown): SavedDecision[] => {
	if (!isRecord(value) || !isString(value.id) || !isString(value.text) || !isString(value.expiresAt)) return [];
	return [{ id: value.id, text: value.text, expiresAt: value.expiresAt, savedAt: isString(value.savedAt) ? value.savedAt : null, revokedAt: isString(value.revokedAt) ? value.revokedAt : null }];
};

/** The decisions in Safety's decisions action's answer; anything else lists none. */
export const savedDecisionsIn = (answer: unknown): readonly SavedDecision[] =>
	isRecord(answer) && Array.isArray(answer.decisions) ? answer.decisions.flatMap(savedDecisionOf) : [];
