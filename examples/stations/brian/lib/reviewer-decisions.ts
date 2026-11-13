import { CALLSIGN_WORDS, callsignKey } from "tend";

import { isRecord, isString } from "./decode";
import { loginKey, type ReviewerSource } from "./reviewer-requests";

/** A Safety decision as its decisions action lists it: Brian saved it when savedAt is set. */
export type SavedDecision = { id: string; text: string; expiresAt: string; savedAt: string | null; revokedAt: string | null };
export type DecisionAsk = { pr: number; logins: readonly string[]; callsign: string; now: number };

const CLAUSE_BREAK = /\n|;|\(\d+\)|(?<=[.!?])\s+/;
const PAIR = /(?<![\w@#/-])[a-z]+-[a-z]+(?![\w-])/gi;
const WORD = /(?<![\w@#/-])[a-z]+(?![\w-])/gi;
const ONE_WORD_CALLSIGNS: ReadonlySet<string> = new Set(CALLSIGN_WORDS);
type Run = { words: readonly string[]; end: number };
const plantNamesIn = (clause: string): string[] =>
	[...clause.matchAll(WORD)]
		.filter((match) => ONE_WORD_CALLSIGNS.has(match[0].toLowerCase()))
		.reduce<Run[]>((runs, match) => {
			const last = runs.at(-1);
			const next = { words: [match[0].toLowerCase()], end: match.index + match[0].length };
			if (last === undefined || clause.slice(last.end, match.index) !== " ") return [...runs, next];
			return [...runs.slice(0, -1), { words: [...last.words, ...next.words], end: next.end }];
		}, [])
		.map((run) => run.words.join(" "));
const callsignsIn = (clause: string): string[] => [...(clause.match(PAIR) ?? []).map(callsignKey), ...plantNamesIn(clause)];
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namesWord = (text: string, word: string): boolean => new RegExp(`(?<![\\w-])@?${escaped(word)}(?![\\w-])`, "i").test(text);
const namesPr = (text: string, pr: number): boolean => new RegExp(`#${String(pr)}(?!\\d)`).test(text);
const isLive = (decision: SavedDecision, now: number): boolean => decision.savedAt !== null && decision.savedAt !== "" && decision.revokedAt === null && Date.parse(decision.expiresAt) > now;

const clauseNaming = (clause: string, ask: DecisionAsk, login: string): boolean => {
	if (!namesPr(clause, ask.pr) || !namesWord(clause, login) || !/\brequest/i.test(clause) || !/\breview/i.test(clause)) return false;
	const sessions = callsignsIn(clause).filter((name) => !ask.logins.some((asked) => callsignKey(loginKey(asked)) === name));
	return sessions.length === 0 || sessions.includes(callsignKey(ask.callsign));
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
