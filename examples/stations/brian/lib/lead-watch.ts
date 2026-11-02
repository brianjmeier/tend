import type { ActionCaller } from "tend";

import { exactKeys, isRecord, isStringArray, isTimestamp } from "./decode";
import { messageOf } from "./errors";
import { requestIdFrom } from "./request-id";
import { keepAll, shelveNothing, listShapeOf, privateListOf } from "./private-list";

/** One fact a station lets its lead watch, the values it takes, and what it
 *  means in the station's own words. */
export type WatchedFact = { means: string; values: readonly string[] };

/** What a station publishes for its lead to watch: what its subjects are
 *  called, the facts it declares, and those facts as they stand now. A
 *  subject the station no longer holds still answers, with the facts that
 *  say so. */
export type LeadFacts = {
	subject: string;
	facts: Readonly<Record<string, WatchedFact>>;
	/** Which of these ids name a subject the station holds now. */
	held(ids: readonly string[]): Promise<readonly string[]>;
	read(ids: readonly string[]): Promise<ReadonlyMap<string, Readonly<Record<string, string>>>>;
};

export type WatchClause = { fact: string; in: readonly string[] };

export type LeadWatchRecord = {
	id: string;
	lead: string;
	subjects: readonly string[];
	when: readonly WatchClause[];
	at: string;
	/** Set once the watch is met: the mail as worded then, kept until it is
	 *  sent under the watch's own key, so a re-run after a crash sends it once. */
	met?: { body: string };
};

/** Where a lead's watches live and what its station lets them watch. */
export type LeadWatchConfig = { root: string; facts: LeadFacts; now: () => string; newId: () => string };

type WatchFailure = { id: string; message: string };

export const WATCH_TAG = "watch";
const WATCHES_PER_LEAD = 10;

/** The facts a station declares, one line each, as a lead reads them. */
export const factLinesOf = (facts: LeadFacts): string[] =>
	Object.entries(facts.facts).map(([fact, declared]) => `\`${fact}\` (${declared.values.join(" | ")}) — ${declared.means}`);
export const WATCH_ACTIONS = ["watch", "unwatch"] as const;

const WATCHES_FILE = "lead-watches.json";
const STATE_ERROR = "The lead's watches are not private owned state.";
const SHAPE_ERROR = "The lead's watches file is not valid station state.";

const shape = (): never => {
	throw new Error(SHAPE_ERROR);
};

const text = (value: unknown): string => (typeof value === "string" && value !== "" ? value : shape());

const exactly = (value: unknown, keys: readonly string[]): Record<string, unknown> =>
	isRecord(value) && exactKeys(value, keys, []) ? value : shape();

const exactClause = (value: unknown): WatchClause => {
	const clause = exactly(value, ["fact", "in"]);
	return { fact: text(clause.fact), in: isStringArray(clause.in) ? clause.in : shape() };
};

const exactMet = (value: unknown): { body: string } => ({ body: text(exactly(value, ["body"]).body) });

const exactWatch = (value: unknown): LeadWatchRecord => {
	const watch = isRecord(value) && exactKeys(value, ["id", "lead", "subjects", "when", "at"], ["met"]) ? value : shape();
	if (!isStringArray(watch.subjects) || !Array.isArray(watch.when) || !isTimestamp(watch.at)) return shape();
	return { id: text(watch.id), lead: text(watch.lead), subjects: watch.subjects, when: watch.when.map(exactClause), at: watch.at, ...(watch.met === undefined ? {} : { met: exactMet(watch.met) }) };
};

/** A subject meets a watch when any one clause holds for it; a watch fires
 *  when every subject meets it. */
const meets = (when: readonly WatchClause[], facts: Readonly<Record<string, string>> | undefined): boolean =>
	facts !== undefined && when.some((clause) => clause.in.includes(facts[clause.fact] ?? ""));

const isDue = (watch: LeadWatchRecord, standing: ReadonlyMap<string, Readonly<Record<string, string>>>): boolean =>
	watch.subjects.every((subject) => meets(watch.when, standing.get(subject)));

const refusalOf = (declared: LeadFacts, subjects: readonly string[], when: readonly WatchClause[]): string | null => {
	if (subjects.length === 0) return `Name at least one ${declared.subject} to watch.`;
	if (when.length === 0) return "Say what to wait for: at least one { fact, in } clause.";
	const unknown = when.find((clause) => declared.facts[clause.fact] === undefined);
	if (unknown !== undefined) return `There is no fact "${unknown.fact}" to watch; the facts are ${Object.keys(declared.facts).join(", ")}.`;
	const loose = when.find((clause) => clause.in.length === 0 || clause.in.some((value) => !declared.facts[clause.fact]!.values.includes(value)));
	if (loose !== undefined) return `"${loose.fact}" takes ${declared.facts[loose.fact]!.values.join(", ")}.`;
	return null;
};

const bodyOf = (declared: LeadFacts, watch: LeadWatchRecord, standing: ReadonlyMap<string, Readonly<Record<string, string>>>): string => {
	const lines = watch.subjects.map((subject) => {
		const facts = standing.get(subject) ?? {};
		return `- ${subject}: ${Object.keys(declared.facts).map((fact) => `${fact} ${facts[fact] ?? "unknown"}`).join(", ")}`;
	});
	const waited = watch.when.map((clause) => `${clause.fact} ${clause.in.join(" or ")}`).join("; or ");
	return [`Your watch ${watch.id} on ${watch.subjects.length === 1 ? `one ${declared.subject}` : `${watch.subjects.length} ${declared.subject}s`} is met (${waited}):`, ...lines].join("\n");
};

/** A lead's watches: armed in one call, kept on disk, and checked on every
 *  station pass against the facts the station publishes. A watch mails its
 *  lead exactly once, when every subject meets it, and is then gone. */
type Standing = readonly { id: string; refs?: readonly { kind: string }[] }[];

export const createLeadWatches = ({ root, facts, now, newId, leadOf }: LeadWatchConfig & { leadOf: (caller: ActionCaller, sessions: Standing) => string | null }) => {
	const list = privateListOf({
		root,
		name: WATCHES_FILE,
		key: "watches",
		decode: listShapeOf("watches", exactWatch, (watch) => watch.id, SHAPE_ERROR),
		item: exactWatch,
		shrink: keepAll,
		shelve: shelveNothing,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
		warn: (line) => console.warn(line),
	});

	const watchInput = {
		subjects: { type: "array", items: { type: "string" }, description: `The ${facts.subject}s to watch, by id.` },
		when: {
			type: "array",
			description: `What to wait for: a ${facts.subject} is met when any one clause holds for it, and the watch mails you once every ${facts.subject} is met. Facts: ${factLinesOf(facts).join("; ")}.`,
			items: { type: "object", properties: { fact: { type: "string", description: "A fact the station publishes." }, in: { type: "array", items: { type: "string" }, description: "The values that meet the clause." } } },
		},
	} as const;
	const unwatchInput = { id: { type: "string", description: "The watch to drop, as watch answered it." } } as const;

	type Called = { caller: ActionCaller; sessions: Standing };
	const leadCalling = (ctx: Called): string => {
		const lead = leadOf(ctx.caller, ctx.sessions);
		if (lead === null) throw new Error("Only the station's lead arms a watch; anyone else waits on their own mail.");
		return lead;
	};

	const watch = async (input: { subjects: readonly string[]; when: readonly WatchClause[] }, ctx: Called): Promise<{ id: string; met: boolean }> => {
		const lead = leadCalling(ctx);
		const refusal = refusalOf(facts, input.subjects, input.when);
		if (refusal !== null) throw new Error(refusal);
		const held = new Set(await facts.held(input.subjects));
		const unknown = input.subjects.filter((subject) => !held.has(subject));
		if (unknown.length > 0) throw new Error(`This station holds no ${facts.subject} ${unknown.join(", ")}.`);
		const record: LeadWatchRecord = { id: newId(), lead, subjects: [...new Set(input.subjects)], when: input.when.map((clause) => ({ fact: clause.fact, in: [...clause.in] })), at: now() };
		await list.mutate((watches) => {
			if (watches.filter((each) => each.lead === lead).length >= WATCHES_PER_LEAD) throw new Error(`You already hold ${WATCHES_PER_LEAD} watches; drop one with unwatch first.`);
			return { items: [...watches, record], result: undefined };
		});
		return { id: record.id, met: isDue(record, await facts.read(record.subjects)) };
	};

	const unwatch = async (input: { id: string }, ctx: Called): Promise<{ dropped: boolean }> => {
		const lead = leadCalling(ctx);
		return list.mutate((watches) => {
			const kept = watches.filter((each) => !(each.id === input.id && each.lead === lead));
			return { items: kept, result: { dropped: kept.length < watches.length } };
		});
	};

	/** Marks each watch now met with its mail, worded from the facts as they
	 *  stand; a watch whose lead left the board is let go. */
	const claim = async (standing: ReadonlyMap<string, Readonly<Record<string, string>>>, leads: ReadonlySet<string>): Promise<void> =>
		list.mutate((watches) => ({
			items: watches.filter((each) => leads.has(each.lead)).map((each) => (each.met === undefined && isDue(each, standing) ? { ...each, met: { body: bodyOf(facts, each, standing) } } : each)),
			result: undefined,
		}));

	const sent = (id: string): Promise<void> => list.mutate((watches) => ({ items: watches.filter((each) => each.id !== id), result: undefined }));

	return {
		actions: {
			watch: {
				description: `Wait without polling: mail me once, when the ${facts.subject}s I name all meet what I wait for. Answers the watch's id, and whether it is met already (then the mail comes on the next pass).`,
				input: watchInput,
				run: (_tend: unknown, input: { subjects: readonly string[]; when: readonly WatchClause[] }, ctx: Called) => watch(input, ctx),
			},
			unwatch: {
				description: "Drop a watch I armed and no longer need.",
				input: unwatchInput,
				run: (_tend: unknown, input: { id: string }, ctx: Called) => unwatch(input, ctx),
			},
		},
		/** One station pass: every watch whose subjects all meet it mails its
		 *  lead exactly once, under the watch's own key, and is then gone. A
		 *  mail that cannot be sent is sent again on the next pass under the
		 *  same key. A watch whose lead no longer stands on the board is let go. */
		pass: async (send: (input: { id: string; body: string; delivery: "steer"; when: "now"; requestId: string; tags: string[] }) => Promise<unknown>, sessions: readonly { id: string }[]): Promise<WatchFailure[]> => {
			const watches = await list.read();
			if (watches.length === 0) return [];
			const leads = new Set(sessions.map((session) => session.id));
			await claim(await facts.read([...new Set(watches.filter((each) => leads.has(each.lead) && each.met === undefined).flatMap((each) => each.subjects))]), leads);
			const failures: WatchFailure[] = [];
			for (const due of (await list.read()).filter((each): each is LeadWatchRecord & { met: { body: string } } => each.met !== undefined)) {
				try {
					await send({ id: due.lead, body: due.met.body, delivery: "steer", when: "now", requestId: requestIdFrom("watch", due.id), tags: [WATCH_TAG] });
					await sent(due.id);
				} catch (error) {
					failures.push({ id: due.id, message: messageOf(error) });
				}
			}
			return failures;
		},
	};
};
