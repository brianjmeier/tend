import type { ActionCaller, ActionSection, CheckedCall, ConversationTranscriptRow, Skills, Tend } from "tend";

import { findOrCreateSession } from "./find-or-create-session";
import { outOfLeads } from "./among-leads";
import { BOARD_HELPERS } from "./board-helpers";
import { USAGE_LIMIT_LINE } from "./usage-limit-guidance";
import { callerRefsOf, callerStationOf } from "./caller";
import { LEADS_KIND, leadRefOf, RETIRED_STATION_LEADS_KIND, STATION_TROUBLE_TAG } from "./lead-ref";
import { createLeadTalkBack } from "./lead-talk-back";
import { rosterUpkeepOf } from "./worker-roster";
import { createLeadWatches, factLinesOf, WATCH_ACTIONS, type LeadWatchConfig } from "./lead-watch";
import { leadMonitorActions } from "./lead-monitors";
import type { PrHead } from "./monitor-kinds";
import type { SessionMonitors } from "./session-monitors";
import { renameSession } from "./session-identity";
import { SCHEDULED_SEND_GRANTS } from "./scheduled-send-words";
import type { WorkerSession, WorkerTend } from "./worker-tend";

export type { LeadWatchConfig };

export type HandKind = "user" | "agent";

/** Whose hand a press is made with. `reserved` is the station's reason when
 *  the lead stands as an agent on this subject and may not speak words there. */
export type Hand = { kind: HandKind; reserved: string | null };

export type Subject = { label: string; names: readonly string[]; reserved: string | null };

/** What a station's lead is told about the station: who it watches, what it
 *  reads, what it presses, and the station's own rules. */
export type LeadSkill = { who: string; reads: readonly string[]; presses: readonly string[]; rules: readonly string[]; monitors: readonly string[] };

/** A lead is the same code on every station: this is all a station gives it. */
export type LeadConfig = {
	station: string;
	name: string;
	ref: string;
	/** The seat its station spawns it into; null where the station's own fence serves. */
	seat: string | null;
	actions: readonly string[];
	extraActions: readonly string[];
	skill: LeadSkill;
	/** The lead's caveman voice, beside its own skill. */
	voice?: Skills;
	watch: LeadWatchConfig;
	monitors: SessionMonitors;
};

type Worn = { id: string; refs?: readonly { kind: string }[] };

type Reader = { transcript(input: { id: string }): Promise<{ items: readonly ConversationTranscriptRow[] }> };

const MAIL = "[tend mail]";

/** The monitors every lead holds on its own station: timers that wake it, and its own list. */
export const LEAD_MONITOR_ACTIONS = ["wakeAt", "listMonitors", "removeMonitor"] as const;

const BOARD_TOOLS = ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"] as const;

const textOf = (row: ConversationTranscriptRow): string =>
	row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n");

const isStartedOver = (row: ConversationTranscriptRow): boolean =>
	row.item.parts.some((part) => part.kind === "note" && part.note === "restart");

const sinceStartedOver = (items: readonly ConversationTranscriptRow[]): readonly ConversationTranscriptRow[] => {
	let start = items.length;
	while (start > 0 && !isStartedOver(items[start - 1]!)) start -= 1;
	return items.slice(start);
};

export const wordsOf = (items: readonly ConversationTranscriptRow[]): readonly string[] =>
	sinceStartedOver(items).filter((row) => row.item.role === "user").map(textOf).filter((text) => !text.startsWith(MAIL));

const escaped = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const namesSubject = (word: string, names: readonly string[]): boolean =>
	names.some((name) => name.trim() !== "" && new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, "i").test(word));

export const GROUP_NAMING = "Naming a folder or a root Worker covers archiving and filing every Worker in it, running ones skipped; it never covers replying to or answering them.";

export const leadPolicyOf = (name: string): string =>
	`When the ${name} calls this, it acts with Brian's own hand. Allow it only on a subject Brian asked about in any of his messages to the ${name}, not only the newest, and never on one he said to leave alone.`;

const handFor = (subject: Subject): Hand =>
	subject.reserved === null ? { kind: "user", reserved: null } : { kind: "agent", reserved: subject.reserved };

/** Words the hand may speak: refused where the lead stands only as an agent. */
export const speakable = (hand: Hand, words: string): string => {
	if (hand.reserved !== null) throw new Error(hand.reserved);
	return words;
};

export const handOn = (subject: Subject, words: readonly string[]): Hand => {
	if (!words.some((word) => namesSubject(word, subject.names))) throw new Error(`Brian has not named ${subject.label} in this conversation: act on it only when he names it.`);
	return handFor(subject);
};

const sameHand = (kind: HandKind): Hand => ({ kind, reserved: null });

type Called = { caller: ActionCaller; sessions: readonly Worn[]; checked: CheckedCall | null };

const asPersonCtx = <C extends Called,>(ctx: C): C => ({ ...ctx, caller: { kind: "user" } });

const fingerprintOf = (text: string): string => {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
	return hash.toString(36);
};

type LeadTend = Pick<Tend, "sessions" | "grants">;

type TalkBackTend = WorkerTend & { sessions: Pick<Tend["sessions"], "peers"> };

const isAmongRef = (ref: { kind: string }): boolean => ref.kind === LEADS_KIND || ref.kind === RETIRED_STATION_LEADS_KIND;

export const createLead = (spec: LeadConfig) => {
	const skill = leadSkillOf({ ref: spec.ref, station: spec.station, name: spec.name, ...spec.skill, waits: { subject: spec.watch.facts.subject, facts: factLinesOf(spec.watch.facts) } });
	const isLead = (session: Worn): boolean => session.refs?.some((ref) => ref.kind === spec.ref) ?? false;
	const leadOf = (caller: ActionCaller, sessions: readonly Worn[]): string | null =>
		caller.kind === "agent" && ((callerStationOf(caller) === spec.station && isLead({ id: caller.sessionId, refs: callerRefsOf(caller) })) || sessions.some((session) => session.id === caller.sessionId && isLead(session))) ? caller.sessionId : null;
	const handsOfLead = async (sessions: Reader, lead: string, checked: CheckedCall | null, subjects: readonly Subject[]): Promise<Hand[]> => {
		if (checked !== null && checked !== undefined) return subjects.map(handFor);
		const words = wordsOf((await sessions.transcript({ id: lead })).items);
		return subjects.map((subject) => handOn(subject, words));
	};
	const handOfLead = async (sessions: Reader, lead: string, checked: CheckedCall | null, subject: Subject): Promise<Hand> =>
		(await handsOfLead(sessions, lead, checked, [subject]))[0]!;
	const operations = [...spec.actions.map((action) => `actions.${spec.station}.${action}`), ...spec.extraActions];
	const epoch = `lead-${fingerprintOf(operations.join(","))}`;
	const userGrant = (sessionId: string) => ({ sessionId, for: "user" as const, resources: ["@action"], operations: [...operations], epoch });
	const authorized = new Set<string>();
	const authorize = async (tend: Pick<Tend, "grants">, sessionId: string): Promise<void> => {
		if (authorized.has(sessionId)) return;
		await tend.grants.mint(userGrant(sessionId));
		authorized.add(sessionId);
	};
	const reached = new Set<string>();
	const reach = async (tend: Pick<Tend, "grants">, sessionId: string, reachable: readonly string[]): Promise<void> => {
		const epoch = `reach-${fingerprintOf(reachable.join(","))}`;
		if (reachable.length === 0 || reached.has(`${sessionId}:${epoch}`)) return;
		await tend.grants.mint({ sessionId, for: "user", resources: ["@action"], operations: [...reachable], epoch });
		reached.add(`${sessionId}:${epoch}`);
	};
	const refs = () => [leadRefOf(spec.ref)];
	const spawn = async (tend: LeadTend, cloneOf: () => Promise<string>): Promise<{ id: string }> =>
		tend.sessions.spawn({ displayName: spec.name, refs: refs(), conversation: { keepAlive: false, cwd: await cloneOf(), skills: { ...spec.voice, [spec.ref]: skill }, ...(spec.seat === null ? {} : { seat: spec.seat }) } });
	const talkBack = createLeadTalkBack({ root: spec.watch.root, name: "lead-talk-back.json", upkeep: rosterUpkeepOf(() => Date.parse(spec.watch.now()), spec.station) });
	const watches = createLeadWatches({ ...spec.watch, leadOf });
	const monitors = leadMonitorActions(spec.monitors, leadOf);
	const open = async (tend: LeadTend, onBoard: readonly Worn[], cloneOf: () => Promise<string>): Promise<{ sessionId: string }> => {
		const standing = onBoard.find(isLead);
		const provided = await findOrCreateSession(tend.sessions, standing?.id ?? null, () => spawn(tend, cloneOf));
		await authorize(tend, provided.id);
		return { sessionId: provided.id };
	};
	return {
		spec,
		skill,
		/** The lead's watches: the watch and unwatch actions the station
		 *  serves, and the pass that mails each watch that is met. */
		watches,
		passWatches: async (tend: Pick<Tend, "sessions">, sessions: readonly { id: string }[]): Promise<void> => {
			for (const failure of await watches.pass((input) => tend.sessions.send(input), sessions)) console.warn(`[${spec.station}] ${spec.name}'s watch ${failure.id} could not mail: ${failure.message}`);
		},
		/** The lead's monitors: the actions a station serves for it, and the
		 *  pass that mails each timer due and each PR watch newly met. */
		monitors,
		passMonitors: async (tend: Pick<Tend, "sessions" | "actions">, sessions: readonly { id: string }[], prs?: readonly PrHead[]): Promise<void> => {
			const reach = { send: (mail: Parameters<Tend["sessions"]["send"]>[0]) => tend.sessions.send(mail), invoke: (as: string, operation: string, input: Record<string, unknown>) => tend.actions.invoke({ as, operation, input }) };
			for (const failure of await spec.monitors.pass(reach, sessions.map((session) => session.id), prs)) console.warn(`[${spec.station}] ${spec.name}'s monitor ${failure.id} could not mail: ${failure.message}`);
		},
		passTalkBack: async (tend: TalkBackTend, sessions: readonly WorkerSession[]): Promise<void> => {
			const lead = sessions.find(isLead);
			if (lead === undefined) return;
			for (const failure of await talkBack.pass(tend, [{ slot: spec.ref, station: spec.station, name: spec.name, session: lead }], sessions)) console.warn(`[${spec.station}] ${spec.name}'s talk-back could not mail: ${failure.message}`);
		},
		isLead,
		leadOf,
		policed: <Region, Card>(actions: Record<string, ActionSection<Region, Card>>): Record<string, ActionSection<Region, Card>> =>
			Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, spec.actions.includes(name) ? { ...action, policy: { callerRef: spec.ref, words: leadPolicyOf(spec.name) } } : action])),
		refs,
		grants: (sessionId: string) => [
			{ operations: [...new Set([...spec.actions, ...WATCH_ACTIONS, ...LEAD_MONITOR_ACTIONS, ...BOARD_HELPERS])].map((action) => `actions.${spec.station}.${action}`).concat([...spec.extraActions, ...SCHEDULED_SEND_GRANTS]), resources: ["@action"] },
			{ operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
			{ operations: ["sessions.await"], resources: ["@tool"] },
			{ operations: [...BOARD_TOOLS], resources: ["@tool", sessionId] },
		],
		hand: async (sessions: Reader, caller: ActionCaller, onBoard: readonly Worn[], checked: CheckedCall | null, subject: () => Subject, own: HandKind): Promise<Hand> => {
			const lead = leadOf(caller, onBoard);
			return lead === null ? sameHand(own) : handOfLead(sessions, lead, checked, subject());
		},
		press: <T extends { sessions: Reader }, I, C extends Called, R>(
			run: (tend: T, input: I, ctx: C) => R,
			subjectsOf: (input: I, ctx: C) => readonly Subject[] | Promise<readonly Subject[]>,
		) => async (tend: T, input: I, ctx: C): Promise<Awaited<R>> => {
			const lead = leadOf(ctx.caller, ctx.sessions);
			if (lead === null) return await run(tend, input, ctx);
			const hands = await handsOfLead(tend.sessions, lead, ctx.checked, await subjectsOf(input, ctx));
			return await run(tend, input, hands.every((hand) => hand.kind === "user") ? asPersonCtx(ctx) : ctx);
		},
		asPerson: <T, I, C extends Called, R>(run: (tend: T, input: I, ctx: C) => R) => (tend: T, input: I, ctx: C): R =>
			run(tend, input, leadOf(ctx.caller, ctx.sessions) === null ? ctx : asPersonCtx(ctx)),
		userGrant,
		authorize,
		reach,
		tick: async (tend: LeadTend, onBoard: readonly Worn[]): Promise<void> => {
			for (const session of onBoard.filter(isLead)) {
				await authorize(tend, session.id);
				if ((session.refs ?? []).some(isAmongRef)) await renameSession(tend.sessions, session.id, outOfLeads);
			}
		},
		open,
		mailTrouble: async (tend: LeadTend, onBoard: readonly Worn[], cloneOf: () => Promise<string>, body: string, requestId: string): Promise<void> => {
			const { sessionId } = await open(tend, onBoard, cloneOf);
			await tend.sessions.send({ id: sessionId, body, delivery: "queue", when: "now", requestId, tags: [STATION_TROUBLE_TAG] });
		},
		reset: async (tend: LeadTend, onBoard: readonly Worn[], cloneOf: () => Promise<string>): Promise<{ sessionId: string }> => {
			const standing = onBoard.find(isLead);
			const id = standing === undefined ? (await spawn(tend, cloneOf)).id : standing.id;
			if (standing !== undefined) await tend.sessions.restart(standing.id);
			await authorize(tend, id);
			return { sessionId: id };
		},
	};
};

export type Lead = ReturnType<typeof createLead>;

export const pageInput = {
	read: { type: "string", enum: ["recent", "older", "newer", "content"] as const, optional: true, description: "The transcript page: recent (the default), older or newer with its cursor, or content for one oversized item." },
	cursor: { type: "string", optional: true, description: "The older or newer page cursor." },
	contentId: { type: "string", optional: true, description: "The content id for an exact oversized item read." },
	offset: { type: "number", optional: true, description: "Byte offset in an exact content read." },
} as const;

export type Page = { read?: "recent" | "older" | "newer" | "content"; cursor?: string; contentId?: string; offset?: number };

export const readSession = async (tend: Pick<Tend, "sessions" | "board">, sessionId: string, page: Page) => {
	if (page.read === "content") {
		if (page.contentId === undefined) throw new Error("An exact transcript read needs its content id.");
		return { content: await tend.sessions.transcript({ id: sessionId, read: "content", contentId: page.contentId, ...(page.offset === undefined ? {} : { offset: page.offset }) }) };
	}
	const boards = await tend.board.read({ session: sessionId });
	const board = "boards" in boards ? boards.boards : {};
	if (page.read === "older" || page.read === "newer") {
		if (page.cursor === undefined) throw new Error("A transcript page read needs its cursor.");
		return { boards: board, transcript: await tend.sessions.transcript({ id: sessionId, read: page.read, cursor: page.cursor }) };
	}
	return { boards: board, transcript: await tend.sessions.transcript({ id: sessionId }) };
};

export type SkillParts = { ref: string; station: string; name: string; who: string; reads: readonly string[]; presses: readonly string[]; rules: readonly string[]; monitors: readonly string[]; waits: { subject: string; facts: readonly string[] } };

export const LEAD_BOARD_ITEMS = [
	"Every item you put in front of Brian on your board is one of three things, because he reads it cold, without the conversation that led to it:",
	"- self-contained: what the pull request or ticket is, in words and not only its number; the question; the options with what each one does; and your recommendation.",
	"- a link to the board page of the Worker that holds the whole story, saying in one line what is decided there.",
	"- a short-lived deep-dive page of your own, for something too big for one item; take it down once he has decided.",
	"Never a line that assumes earlier conversation (\"Earlier:\"), names a ticket or pull request by its bare number, or ends in \"OK?\" without saying what agreeing does.",
	"Never write: \"Earlier: service-role rules move to #4337, OK? Which ticket tracks the access list (THE-6171 is a duplicate)? Customer admins see which Theo staff added each person, OK?\"",
	"Write instead: \"Access-list pull request (#4337, the customer-admin user list): its reviewer asked to move the service-role database rules out of this PR into their own, so this one stays reviewable. Agree and the Worker splits them into a second PR; refuse and they stay here. I recommend splitting. Separately, two tickets track the access list: 'Customer admins manage their users' (THE-6170) and its duplicate THE-6171. Which should stay open? I'd keep THE-6170, which holds the spec. Last, should a customer admin see which Theo staff member added each person to their list? Yes shows an Added by column; no hides who added them. I recommend yes.\"",
].join("\n");

export const leadSkillOf = (parts: SkillParts): string => [
	"---",
	`name: ${parts.ref}`,
	`description: You are Brian's ${parts.name} in this conversation. Load this skill before you answer him: it is how you read ${parts.station}, help him prioritize, and press only on his word.`,
	"---",
	"",
	`# ${parts.name}`,
	"",
	`You are Brian's ${parts.name}: the one agent with the whole view of ${parts.who}. Your goal is to help him finish and close as much of it as he can. Your working directory is your own clone of the repository: fetch any branch or pull request into it and read the code when a transcript is not enough; never push from it.`,
	"",
	"## Read before you speak",
	...parts.reads.map((line) => `- ${line}`),
	"",
	"## Show the wider picture on your own board",
	"Keep one board that maps the work — what needs him, what runs, what waits and why — and update it as things move. Draw with the board helpers (`boardTable`, `boardFlowchart`, `boardMermaid`, `boardPlace`) or `board.patch`, and read his comments there.",
	LEAD_BOARD_ITEMS,
	"",
	"## Prioritize",
	"When he asks, propose an order to finish the work, one line each on why. If you cannot tell what he values most today, ask him which rule to use — quickest to finish first, oldest first, what unblocks others first, or his own — and keep his rule for this conversation.",
	"",
	"## Speak to a Worker yourself",
	"Words of your own to a Worker are ordinary mail: `sessions.send` with `{id, body, delivery: \"steer\", when: \"now\", requestId}`, a fresh requestId per message (reuse it only to retry that message). Tend stamps you as the sender, as it does any agent, and a resting Worker is revived to read it. Mail is you speaking, not his hand, so it needs no word from Brian. You hear its answer once: its own mail if it writes you, otherwise its last message when it rests (Tend mails it, tagged `talk-back`). Wait for that instead of reading its transcript.",
	"",
	"## You watch; you never coordinate",
	"Mail only your own station's Workers, and only your own words on their work. Never mail another lead, never mail a Worker on another station, and never tell a Worker who does what: who holds a pull request is its lease, which code and the project's lock keeper settle, never a lead. When Brian asks who does what, read it and tell him.",
	"",
	"## Wait without polling",
	`To wait for something on ${parts.station} — a worker to finish, a ${parts.waits.subject} to reach a state — arm a watch: \`actions.${parts.station}.watch\` with \`{subjects, when: [{fact, in}]}\`. A ${parts.waits.subject} is met when any one clause holds for it; the watch mails you once (tagged \`watch\`) when every ${parts.waits.subject} you named is met, then it is gone. Never poll, never re-read in a loop, and never hand the waiting back to Brian: arm the watch, end your turn, and act on the mail. Drop a watch you no longer need with \`actions.${parts.station}.unwatch\` \`{id}\`. The facts you can watch:`,
	...parts.waits.facts.map((line) => `- ${line}`),
	"",
	"## Never wait in the foreground",
	"Brian's next message must never queue behind your own tool call.",
	"- Run every shell command that may take more than a moment in the background: a search, a test, a build, a fetch, or a read of a long file (Claude Code: `run_in_background`; pi: its background job).",
	"- Start every subagent in the background.",
	"- Hand longer work to a Worker through the delegate press rather than doing it in this conversation.",
	"- Then end your turn or go on with what Brian asked, and act on the completion notification when it arrives.",
	"Only an instant read (one small file, a verb call) runs in the foreground.",
	"",
	"## Wake yourself at a time",
	`Nothing else wakes you while you rest, so when Brian wants something done at a time or on a schedule ("post the update at 09:00 every weekday", "check back in an hour"), arm a timer: \`actions.${parts.station}.wakeAt\` with \`{name, at?, everyMinutes?, description?}\` — \`at\` a time with its offset, \`everyMinutes\` how often after. It mails you \`[monitor <name>] it is <time>: <description>\` and revives you; a beat missed while Tend was down fires once. Say in \`description\` what to do when it fires. List yours with \`actions.${parts.station}.listMonitors\` and drop one with \`actions.${parts.station}.removeMonitor\` \`{monitorId}\`; you hold at most five monitors. Never start a script or a background process to wake yourself.`,
	`To send a Slack message later, use the Workers \`scheduleSend\` action with \`{channel, thread?, topic, intent, at, prs, require}\`: Tend checks each PR live at \`at\`, leaves out the ones that fail, and wakes a session to write and post what remains. One topic per channel stays one message: scheduling it again updates it. \`listScheduledSends\` shows every scheduled send, \`editScheduledSend\` and \`cancelScheduledSend\` change one. Never use Slack's scheduler.`,
	...parts.monitors,
	"",
	"## Act only on his word",
	"Act only when Brian tells you to, and only on what he has named in this conversation. Each press is the same one his own hand makes on the page:",
	...parts.presses.map((line) => `- ${line}`),
	"A press on something he did not name is refused; say so, say which one you think he means, and ask him. Never route around a refusal.",
	...parts.rules,
	"After each press, say in one line what you did and what it waits on next.",
	"",
	"Never use gh, git push or a shell to change anything outside your clone: every act goes through the presses above.",
	"",
	USAGE_LIMIT_LINE,
	"",
].join("\n");
