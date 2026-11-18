import type { SessionAskRequest } from "tend";

import { messageOf } from "../errors";
import { isRecord } from "../decode";
import type { Actor, Lease } from "../pr-leases";
import type { Io } from "./lanes";
import { eventOf, type Deploy, type PreviewComment } from "./preview-events";

export type { Deploy, PreviewComment } from "./preview-events";

export type PreviewOutcome = "passed" | "failed";
export type PreviewAsk = { id: string; question: string };
export type PreviewResult = { outcome: PreviewOutcome; report: string; link: string | null };
export type Round = { pr: number; head: string; runner: string; deploy: Deploy; askedAt: number; retried: boolean; seen: string | null; ask: PreviewAsk | null; result: PreviewResult | null };
export type TestedCheck = { check: string; result: string; evidence: string };
export type Finish = { outcome: PreviewOutcome; report: string; tested: readonly TestedCheck[] };
export type PreviewCaller = { kind: "brian" } | { kind: "session"; id: string; isLead: boolean };
export type PreviewAsker = { ask: (request: SessionAskRequest) => Promise<{ id: string } | null>; answerOf: (ask: string) => string | null };

export const NEVER_ARMED_MS = 10 * 60_000;
const PREVIEW = "/preview";
const PREVIEW_DOWN = "/preview down";
const TESTED_HEADING = "## How this PR was tested";

const short = (head: string) => head.slice(0, 7);

export const stateOf = (round: Round, head: string): string => {
	if (round.result?.outcome === "passed" && round.head !== head) return `stale, passed at ${short(round.head)}; the head is ${short(head)}`;
	if (round.result !== null) return `${round.result.outcome} at ${short(round.head)}`;
	if (round.ask !== null) return `waiting on Brian at ${short(round.head)}`;
	return `${round.deploy} at ${short(round.head)}`;
};
export const lineOf = (round: Round, head: string): string => `Preview round: ${stateOf(round, head)}`;

export type PreviewFacts = { head: string; isCiGreen: boolean; comments: readonly PreviewComment[] };
export type Advanced = { round: Round; mail: string | null; asks: boolean };
const HELD_BY_CI: readonly Deploy[] = ["waiting for CI", "requested", "never armed"];
const unmoved = (round: Round): Advanced => ({ round, mail: null, asks: false });
const heldByCi = (round: Round, facts: PreviewFacts, now: number): Advanced | null => {
	if (round.result !== null || !HELD_BY_CI.includes(round.deploy)) return null;
	if (!facts.isCiGreen) {
		if (round.deploy === "waiting for CI" && round.head === facts.head) return unmoved(round);
		return { round: { ...round, head: facts.head, deploy: "waiting for CI", retried: false, seen: null }, mail: null, asks: false };
	}
	if (round.deploy !== "waiting for CI") return null;
	return { round: { ...round, head: facts.head, deploy: "requested", askedAt: now, retried: false, seen: null }, mail: null, asks: true };
};
export const advanced = (round: Round, facts: PreviewFacts, now: number): Advanced => {
	const events = facts.comments.flatMap((each) => {
		const event = eventOf(each.body);
		const isOwnHead = event !== null && (event.commit === null || round.head.startsWith(event.commit));
		return each.at > round.askedAt && isOwnHead ? [{ id: each.id, deploy: event.deploy }] : [];
	});
	const last = events.at(-1);
	if (last !== undefined && !(last.id === round.seen && last.deploy === round.deploy)) {
		const next = { ...round, deploy: last.deploy, seen: last.id };
		return { round: next, mail: last.deploy === round.deploy ? null : `#${round.pr}'s preview ${last.deploy === "live" ? "is live" : `is ${last.deploy}`} (round at ${short(round.head)}).`, asks: false };
	}
	const held = heldByCi(round, facts, now);
	if (held !== null) return held;
	if (last !== undefined || round.deploy !== "requested" || now - round.askedAt < NEVER_ARMED_MS) return unmoved(round);
	if (!round.retried) return { round: { ...round, askedAt: now, retried: true }, mail: null, asks: true };
	return { round: { ...round, deploy: "never armed" }, mail: `#${round.pr}'s /preview comment never armed: no deploy reply came within 10 minutes, twice, with CI green at ${short(round.head)}. Read the preview workflow's runs on the PR, then start the round again with actions.fixers.startPreview({ pr: ${round.pr} }).`, asks: false };
};

export const testedCommentOf = (round: Round, finish: Finish): string => [
	TESTED_HEADING,
	"",
	`**Head:** \`${short(round.head)}\`. Verdict: ${finish.outcome}. ${finish.report}`,
	"",
	"| Check | Result | Evidence |",
	"| -- | -- | -- |",
	...finish.tested.map((each) => `| ${cell(each.check)} | ${cell(each.result)} | ${cell(each.evidence)} |`),
].join("\n");
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export const previewsPath = (statePath: string): string => `${statePath}.previews.json`;
const DEPLOYS: readonly Deploy[] = ["waiting for CI", "requested", "deploying", "live", "failed", "torn down", "never armed"];
const isText = (value: unknown): value is string => typeof value === "string";
const isAsk = (value: unknown): value is PreviewAsk => isRecord(value) && isText(value.id) && isText(value.question);
const isResult = (value: unknown): value is PreviewResult => isRecord(value) && (value.outcome === "passed" || value.outcome === "failed") && isText(value.report) && (value.link === null || isText(value.link));
const isRound = (value: unknown): value is Round =>
	isRecord(value) && Number.isSafeInteger(value.pr) && isText(value.head) && isText(value.runner) && DEPLOYS.some((each) => each === value.deploy) &&
	typeof value.askedAt === "number" && typeof value.retried === "boolean" && (value.seen === null || isText(value.seen)) && (value.ask === null || isAsk(value.ask)) && (value.result === null || isResult(value.result));
export const readRounds = (text: string | null, warn: (line: string) => void): Round[] => {
	if (text === null) return [];
	try {
		const value: unknown = JSON.parse(text);
		if (isRecord(value) && value.version === 1 && Array.isArray(value.rounds)) return value.rounds.filter(isRound);
	} catch (error) {
		warn(`the preview rounds file does not read: ${messageOf(error)}`);
		return [];
	}
	warn("the preview rounds file is not version 1; starting with no rounds");
	return [];
};
const roundsText = (rounds: readonly Round[]): string => JSON.stringify({ version: 1, rounds });

export type PreviewDeps = {
	io: Pick<Io, "file" | "now" | "github" | "callers" | "settings">;
	repository: string;
	leaseOf: (pr: number) => Promise<Lease | null>;
	selfReviewerOf: (pr: number) => string | null;
	requirePreview: (pr: number, actor: Actor) => Promise<void>;
	met: (pr: number, actor: Actor, link: string) => Promise<void>;
	changed: () => void;
};

const actorOf = (caller: PreviewCaller): Actor => (caller.kind === "brian" ? { kind: "brian" } : { kind: "session", id: caller.id });
const byOf = (caller: PreviewCaller): string => (caller.kind === "brian" ? "brian" : caller.id);

export const previewRounds = (deps: PreviewDeps) => {
	const { io } = deps;
	const path = previewsPath(io.settings.statePath);
	let rounds = new Map<number, Round>();
	const save = async (next: Map<number, Round>) => {
		await io.file.write(path, roundsText([...next.values()]));
		rounds = next;
		deps.changed();
	};
	const put = (round: Round) => save(new Map(rounds).set(round.pr, round));
	const tell = async (round: Round, body: string, key: string) => {
		if (round.runner === "brian") return;
		try { await io.callers.mail(round.runner, body, `preview-${round.pr}-${short(round.head)}-${key}`); }
		catch (error) { console.warn(`[prs] could not mail #${round.pr}'s preview runner: ${messageOf(error)}`); }
	};
	const allowed = async (pr: number, caller: PreviewCaller): Promise<Lease> => {
		const lease = await deps.leaseOf(pr);
		if (lease === null) throw new Error(`#${pr} has no lease: Fixers runs preview rounds only on your open pull requests.`);
		if (caller.kind === "brian" || caller.isLead) return lease;
		const holder = lease.holder?.kind === "session" ? lease.holder.id : null;
		if (caller.id === holder || caller.id === deps.selfReviewerOf(pr) || caller.id === rounds.get(pr)?.runner) return lease;
		throw new Error(`Only #${pr}'s lease holder, its self-reviewer, the Lead or Brian starts, asks for or finishes its preview round.`);
	};
	const roundOn = (pr: number): Round => {
		const round = rounds.get(pr);
		if (round === undefined) throw new Error(`#${pr} has no preview round; start one with actions.fixers.startPreview({ pr: ${pr} }).`);
		return round;
	};
	const linkOf = (pr: number, id: number) => `https://github.com/${deps.repository}/pull/${pr}#issuecomment-${id}`;

	return {
		load: async () => { rounds = new Map(readRounds(await io.file.read(path), (line) => console.warn(`[prs] ${line}`)).map((round) => [round.pr, round])); },
		lineOf: (pr: number, head: string): string | null => {
			const round = rounds.get(pr);
			return round === undefined ? null : lineOf(round, head);
		},
		start: async (pr: number, caller: PreviewCaller) => {
			const lease = await allowed(pr, caller);
			const round: Round = { pr, head: lease.head, runner: byOf(caller), deploy: "waiting for CI", askedAt: io.now(), retried: false, seen: null, ask: null, result: null };
			await put(round);
			await deps.requirePreview(pr, actorOf(caller));
			return { pr, round: lineOf(round, lease.head) };
		},
		ask: async (pr: number, caller: PreviewCaller, question: string, asker: PreviewAsker) => {
			await allowed(pr, caller);
			const round = roundOn(pr);
			if (round.result !== null) throw new Error(`#${pr}'s preview round is already finished; start a new one to ask again.`);
			const raised = await asker.ask({
				context: `#${pr}'s preview round at ${short(round.head)} needs this from you before it can finish.`,
				questions: [{ question, options: [{ label: "Done", consequence: `Fixers tells the round's runner it is done, and the round goes on.` }, { label: "Not now", consequence: `Fixers tells the runner, and the round reports that check as not run.` }] }],
				waits: false,
				assumption: `#${pr} does not merge until its preview round passes.`,
			});
			if (raised === null) throw new Error(`No Lead is on the board to carry #${pr}'s question; open the Lead, then ask again.`);
			const next = { ...round, ask: { id: raised.id, question } };
			await put(next);
			return { pr, round: lineOf(next, round.head) };
		},
		finish: async (pr: number, caller: PreviewCaller, finish: Finish) => {
			const lease = await allowed(pr, caller);
			const round = roundOn(pr);
			if (round.result !== null) throw new Error(`#${pr}'s preview round at ${short(round.head)} is already finished: ${round.result.outcome}.`);
			const isPassAtHead = finish.outcome === "passed" && round.head === lease.head;
			const link = isPassAtHead ? linkOf(pr, await io.github.postComment(pr, testedCommentOf(round, finish))) : null;
			const next: Round = { ...round, ask: null, result: { outcome: finish.outcome, report: finish.report, link } };
			await put(next);
			if (link !== null) await deps.met(pr, actorOf(caller), link);
			await io.github.comment(pr, PREVIEW_DOWN);
			const why = finish.outcome === "passed" && link === null ? ` It passed at ${short(round.head)}, but the head is ${short(lease.head)} now, so the preview rule stays unmet: start a round at this head.` : "";
			return { pr, round: lineOf(next, lease.head), link, note: why.trim() };
		},
		pass: async (factsOf: (pr: number) => PreviewFacts | null) => {
			for (const round of rounds.values()) {
				const facts = factsOf(round.pr);
				if (facts === null) {
					const kept = new Map(rounds);
					kept.delete(round.pr);
					await save(kept);
					continue;
				}
				const moved = advanced(round, facts, io.now());
				if (moved.round === round) continue;
				try {
					if (moved.asks) await io.github.comment(round.pr, PREVIEW);
					await put(moved.round);
				} catch (error) {
					console.warn(`[prs] could not move #${round.pr}'s preview round: ${messageOf(error)}`);
					continue;
				}
				if (moved.mail !== null) await tell(moved.round, moved.mail, moved.round.deploy.replace(/\s/g, "-"));
			}
		},
		deliver: async (asker: PreviewAsker) => {
			for (const round of rounds.values()) {
				if (round.ask === null) continue;
				const answer = asker.answerOf(round.ask.id);
				if (answer === null) continue;
				await put({ ...round, ask: null });
				await tell(round, `Brian answered #${round.pr}'s preview question ("${round.ask.question}"): ${answer}`, `answer-${round.ask.id}`);
			}
		},
	};
};
export type PreviewRounds = ReturnType<typeof previewRounds>;
