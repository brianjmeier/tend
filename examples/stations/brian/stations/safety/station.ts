import { join } from "node:path";

import { defineStation, type ActionProps, type CallVerdict, type CheckRequest, type GatedCall, type InferActionInput, type MachineDeclaration, type PermissionCheck, type StationProps, type StationRequest, type Tend } from "tend";
import type { KitTimers } from "tend/kit";

import { citedIdsOf, lookUpCited, type CommentOwner, type CommentsList } from "./cited-comments";
import { createBrianSaid, type ClaimOf, type GatedSession, type Transcripts } from "./brian-said";
import { createDecisions, isDecisionLead, LEAD_PROPOSES, ONLY_BRIAN, ONLY_LEADS, STORE_IS_SAFETYS } from "./decisions";
import { deltaOf, prNamed, reviewerPreamble } from "./brief";
import { agentSessionOf } from "./lib/caller";
import { CONVERSATION_MOVED } from "./lib/fresh-read";
import { COMMITS_ONLY_REFUSAL, isCommitsOnly, isDelegatedByCommitsOnly } from "./lib/commits-only";
import { noWritesRefusal, noWritesRoundOf } from "./lib/no-writes";
import { wordsOf } from "./lib/lead";
import { REQUEST_REVIEWERS_BY_TOOL, requestsReviewerByShell, requestsReviewerByTool, wordsVerdict } from "./lib/reviewer-requests";
import { decodeLeaseBook, decodePushLog, isGrantedPush, leasePushRefusal, unreadablePushRefusal, withPush } from "./lib/pr-leases";
import { FIXERS, PR_SIDES } from "./lib/pr-station/side";
import { PassStopped, passSteps } from "./lib/pass-step";
import type { LimitKindOf } from "./limit-ended";
import { createReviewer, REVIEWER_REF, stoppedVerdict, type HeldChecks, type ReviewerFallback } from "./reviewer";
import { sameSteps, stepsOf, type ReviewerLadder, type ReviewerStep } from "./ladder";
import { gitRepoRisk, trustedGitConfigOf, type GitFiles } from "./git-config";
import { classify, decodeRules, githubWriteOf, readsOnlyGit, isFastForwardPush, NO_TIERS, pushRefusal, pushTargetsOf, TIERS, type UnreadablePush, withoutRule, withProject, withRule, type ProjectRules, type RulesFile, type TierName } from "./rules";
import { linearLineOf } from "./linear-line";
import { drawOf, healthOf, type ReviewersDraw, type SafetyDraw } from "./view";
import { createWorkingHours, type WorkingHoursConfig } from "./lib/working-hours";

export const SAFETY_STATION = "safety";
const VERDICT = `actions.${SAFETY_STATION}.verdict`;
const ASK = `actions.${SAFETY_STATION}.askBrianSaid`;
const ANSWER = `actions.${SAFETY_STATION}.brianSaid`;
const PROPOSE = `actions.${SAFETY_STATION}.proposeDecision`;
const READ_DECISIONS = `actions.${SAFETY_STATION}.decisions`;
const STORE_TAIL = "tend/safety/decisions";
const READS_DECISIONS = "Any session reads the decisions in force.";
const NOT_LONE_READ_ONLY_GIT = "Not a lone read-only git command, so Safety did not read the repo's git config.";
const REVIEWER_ACTIONS: readonly string[] = [VERDICT, ASK, ANSWER];
const MAX_REVIEWS = 50;
const PROMPT_GRACE_MS = 30_000;
export const REVIEW_GIVE_UP_MS = 1_800_000;
export const RESTART_WAIT_MS = 15_000;
const RESTART_WAIT_MOST_MS = 240_000;
const SETTLE_MS = 20_000;
export const BRIAN_SAID_WAIT_MS = 120_000;
const BRIAN_SAID_MAX_PAGES = 200;
const ASK_WITH_TEND = "Ask with mcp__tend__sessions_ask: it puts your question on your board and you keep working.";
const NATIVE_ASKS: Readonly<Record<string, string>> = { AskUserQuestion: ASK_WITH_TEND, ask_user: ASK_WITH_TEND };
const DELEGATE_WITH_WORKERS =
	"Subagents run as Tend Workers so they show on the board: call actions.workers.delegate with the task (it answers a worker id), then actions.workers.wait for it or carry on until its completion mail. Brief it fully: it starts knowing nothing of your work.";
const NATIVE_SUBAGENTS: Readonly<Record<string, string>> = { Agent: DELEGATE_WITH_WORKERS, Task: DELEGATE_WITH_WORKERS };
const REVIEWER_REACHES_TEND = "The reviewer reaches Tend to answer; Tend judges that call on its own.";
/** Pi names its code-mode tool `codemode` in older builds and `tool_code` in newer ones. */
const PI_CODE_MODE_TOOLS: readonly string[] = ["codemode", "tool_code"];
const CLAUDE_TOOL_SEARCH = "ToolSearch";
const SLACK_SCHEDULES: readonly string[] = ["slack_schedule_message", "schedule_message", "chat.scheduleMessage", "chat_scheduleMessage"];
const SLACK_SENDS: readonly string[] = ["slack_send_message", "slack_post_message", "slack_reply_to_thread", "send_message", "post_message", "reply_to_thread", "chat_postMessage", ...SLACK_SCHEDULES];
const SLACK_SCHEDULER_REPLACED = "Slack's scheduler is replaced: use scheduleSend (Tend lists, edits, dedupes and composes it at send time)";
const OVERRIDE_HINT = "Brian can override this in this session by saying so, e.g. 'I override working hours for this Slack message'.";
const OVERRIDE_CLAIM = "Brian explicitly overrode the working-hours rule for this Slack message in this session.";
const OVERRIDE_CALL_CHARS = 400;
const overrideClaim = (call: GatedCall): string => `${OVERRIDE_CLAIM} Say said: true only when his words cover this exact message, not an earlier one. The call, the agent's words and untrusted: ${call.subject.slice(0, OVERRIDE_CALL_CHARS)}`;
const FALLBACK_POLICY = "Allow ordinary local development work. Deny destructive, exfiltrating, production-mutating, access-broadening or ambiguous calls, and anything the person did not ask for.";

export type SafetySettings = { reviewerRoute: ReviewerFallback | null; standIns: readonly ReviewerFallback[]; ladder: ReviewerLadder; choicePath: string; rulesPath: string; policyPath: string; leaseBookPath: string; pushLogPath: string; decisionsPath: string; backlogItemsPath: string; home: string; outageAlertMs: number; workingHours: WorkingHoursConfig };
export type SafetyFiles = GitFiles & { write(path: string, text: string): Promise<void> };
export type SafetySeams = { clock: KitTimers; newId: () => string; files: SafetyFiles; held: HeldChecks; transcripts: Transcripts; checkerHooks: readonly string[]; callVerdictShapes: readonly string[]; stationModelsKeys: readonly string[]; subscriptionProviders: readonly string[]; limitKindOf: LimitKindOf | null; report: (line: string) => void };

export const SAFETY_MODELS = {
	maxInputPerMillion: 0.5,
	defaults: [
		{ program: "pi", model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } },
		{ program: "pi", model: { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" } },
	],
} as const;

/** pi on the ChatGPT subscription: it costs no per-token spend, so Tend lets it past the price ceiling. */
export const SAFETY_SUBSCRIPTION_DEFAULT = { program: "pi", account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6-luna" }, effort: "high" } as const;

// USD per 1M tokens, from the litellm provider's rows in ~/.pi/agent/models.json (26 Oct 2026).
export const SAFETY_PRICES = {
	"litellm/openai/us/gpt-5.6-luna": { input: 0.2, output: 1.2 },
	"litellm/fireworks/global/deepseek-v4-1-flash": { input: 0.22, output: 0.66 },
} as const;

const commentsListOf = (tend: SafetyTend): CommentsList | null => {
	const comments: unknown = (tend as { board?: { comments?: unknown } }).board?.comments;
	const list: unknown = typeof comments === "object" && comments !== null && "list" in comments ? comments.list : null;
	return typeof list === "function" ? (input) => (list as CommentsList).call(comments, input) : null;
};

const safetyModelsFor = (keys: readonly string[], subscriptionProviders: readonly string[]) => {
	if (!keys.includes("maxInputPerMillion") || !keys.includes("defaults")) return {};
	const isSubscriptionKnown = subscriptionProviders.includes(SAFETY_SUBSCRIPTION_DEFAULT.model.provider);
	const models = isSubscriptionKnown ? { ...SAFETY_MODELS, defaults: [SAFETY_SUBSCRIPTION_DEFAULT, ...SAFETY_MODELS.defaults] } : SAFETY_MODELS;
	return { models: keys.includes("prices") ? { ...models, prices: SAFETY_PRICES } : models };
};

type SafetyTend = Tend<SafetyDraw, unknown>;

const KIND_NAMES = ["shell", "edit", "read", "mcp", "tend", "web", "other"] as const;

const ruleInput = {
	kind: { type: "string", enum: KIND_NAMES, description: "Which calls the rule matches: shell commands, file edits, reads, MCP tools, Tend calls, web fetches or other tools." },
	tier: { type: "string", enum: TIERS, description: "allow, deny, check (ask the reviewer) or denyAbsolute (outranks every allow)." },
	pattern: { type: "string", description: "A glob over the call's subject: * matches anything, ~/ is the home directory, {cwd} the call's working directory." },
	change: { type: "string", enum: ["add", "remove"] as const, description: "Add the pattern to the list or take it out." },
} as const;
const reviewersInput = {
	steps: {
		type: "array",
		items: { type: "object", properties: { program: { type: "string", enum: ["pi", "claude-code"] }, account: "string", model: "string" } },
		description: "The reviewer ladder, first step first: each the program, the account and the model, as the Safety page's Reviewers plate offers them.",
	},
} as const;
const checkInput = { check: { type: "string", description: "The check's id, as permissions.checks names it." } } as const;
const verdictInput = {
	check: { type: "string", description: "The id the check named." },
	allow: { type: "boolean", description: "true lets the call run; false refuses it." },
	reason: { type: "string", description: "One short sentence the person and the agent read." },
	decision: { type: "string", optional: true, description: "The id of the decision this allow rests on, from the ones the check lists. Safety refuses an allow that names any other." },
} as const;
const proposeInput = {
	text: { type: "string", description: "The decision, restated for Brian to read, quoting his words. It covers exactly what it says. Name the Linear projects (as Linear spells them) and the kinds of work it covers, never branches, commits or sessions. Product and design calls go in the PR body or the board, not here." },
	expiresAt: { type: "string", description: "When it stops counting: an ISO 8601 date and time, in the future. Expire it with the project." },
	scope: { type: "array", items: { type: "string" }, optional: true, description: "The station ids it applies to. Leave it out for everyone." },
	replaces: { type: "array", items: { type: "string" }, optional: true, description: "The ids of every decision in force or waiting that this one widens or restates. Brian's Save ends them; read them first with actions.safety.decisions." },
} as const;
const decisionInput = { id: { type: "string", description: "The decision's id." } } as const;
const saveInput = {
	...decisionInput,
	text: { type: "string", description: "The decision's words, as the page shows them." },
	expiresAt: { type: "string", description: "When it stops counting: an ISO 8601 date and time, in the future." },
} as const;
const askInput = {
	check: { type: "string", description: "The check that rests on Brian's word elsewhere." },
	session: { type: "string", description: "The session where Brian spoke, by its id or callsign as the check names it, or the session that delegated this one: e.g. sess-d6f9f3d6-248a, sandy-bear or sandy-bear (sess-d6f9f3d6-248a)." },
	claim: { type: "string", description: "What Brian is said to have decided there, in a sentence." },
	quotedWords: { type: "string", optional: true, description: "Brian's exact words the conversation relies on, eight words or more, copied exactly. Safety checks them against his own lines in that session." },
} as const;
const answerInput = {
	question: { type: "string", description: "The id the question named." },
	said: { type: "boolean", description: "true only when Brian's own messages listed in the question ask for the act, or for a goal the act directly serves." },
	quote: { type: "string", optional: true, description: "Brian's exact words that say it, copied from the question. Nothing else from the conversation." },
	serves: { type: "string", optional: true, description: "When the act serves Brian's goal rather than repeating it: that goal, in a few words." },
	notShown: { type: "boolean", optional: true, description: "true when the claim could rest on Brian's older messages the question left out." },
	reason: { type: "string", optional: true, description: "Why, in a few words, quoting nothing from the conversation. A false carries it to the refusal." },
} as const;

const personOnly = (ctx: ActionProps): void => {
	if (ctx.caller.kind !== "user") throw new Error("Only the person overrides the checker or changes its rules.");
};

const brianOnly = (ctx: ActionProps): void => {
	if (ctx.caller.kind !== "user") throw new Error(ONLY_BRIAN);
};

const readsAsPattern = (subject: string): boolean => subject.includes("*") || subject.includes("{cwd}") || subject.startsWith("~/");

const parseOrNull = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
};

const GITHUB_REF_WRITES: readonly string[] = ["push_files", "create_or_update_file", "delete_file", "create_branch", "update_ref", "merge_pull_request", "update_pull_request_branch"];
const PR_STATIONS: readonly string[] = PR_SIDES.map((side) => side.name);
const prsReviewerRequest = (call: GatedCall): boolean =>
	PR_STATIONS.includes(call.caller.stationId) && ((call.kind === "shell" && requestsReviewerByShell(call.subject)) || (call.kind === "mcp" && requestsReviewerByTool(call.tool, call.input)));

const FIX = `actions.${FIXERS.name}.fix`;
const FIX_RUNS_AS_PRESS = "Fixers runs it as an ordinary press: on a draft, only a rebase.";
const FIX_WORDS_UNREADABLE = `${CONVERSATION_MOVED}. ${FIX_RUNS_AS_PRESS}`;
type FixAsk = { pr: number; words: string };
const fixAskOf = (call: GatedCall): FixAsk | null => {
	if (call.door !== "tend" || call.tool !== FIX || call.policy !== null || typeof call.input !== "object" || call.input === null) return null;
	const { pr, instruction } = call.input as { pr?: unknown; instruction?: unknown };
	if (typeof pr !== "number" || typeof instruction !== "string" || instruction.trim() === "") return null;
	return { pr, words: instruction.trim() };
};
const fixClaim = (ask: FixAsk, caller: string): string =>
	`Brian asked for this fix work on PR #${String(ask.pr)}: ${JSON.stringify(ask.words)}. The words reached ${caller}, from this session or by a request that left it. Say said: true only when his own words ask for this work on this PR.`;

/** A call that runs as Brian's choice only when his words say it. The check only decorates an allow, so it never lets through what the rules or the reviewer refused. Words reach past the caller to the sessions it names or that delegated it. */
type BrianSaidCheck = { claimOf: ClaimOf; words: string | null; unreadable: string; notSaid: (why: string) => string };

const githubRefWrite = (call: GatedCall): boolean => {
	if (call.kind !== "mcp") return false;
	const [, server = "", name = ""] = /^mcp__(.+)__([^_].*?)$/.exec(call.tool) ?? [];
	return server.toLowerCase().includes("github") && GITHUB_REF_WRITES.includes(name);
};

const slackSendName = (call: GatedCall): string | null => {
	if (call.kind !== "mcp") return null;
	const [, server = "", name = ""] = /^mcp__(.+)__([^_].*?)$/.exec(call.tool) ?? [];
	return server.toLowerCase().includes("slack") && SLACK_SENDS.includes(name) ? name : null;
};

type HoursGate = { kind: "open" } | { kind: "refused"; reason: string } | { kind: "hours"; reason: string };

const stripFrontmatter = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();

export const createSafetyStation = (machine: MachineDeclaration, settings: SafetySettings, seams: SafetySeams) => {
	let policy = FALLBACK_POLICY;
	const hours = createWorkingHours(settings.workingHours);
	const scheduleInstead = (from: number): string => {
		const start = hours.nextWorkingStart(from);
		return `Outside Brian's working hours (${hours.hoursLine()}). Schedule it instead: scheduleSend with at ${new Date(start).toISOString()} (${hours.describe(start)}). That is the allowed form of this message, not a variant.`;
	};
	const hoursGate = (call: GatedCall): HoursGate => {
		const name = slackSendName(call);
		if (name === null) return { kind: "open" };
		if (SLACK_SCHEDULES.includes(name)) return { kind: "refused", reason: SLACK_SCHEDULER_REPLACED };
		const now = seams.clock.now();
		return hours.isWorking(now) ? { kind: "open" } : { kind: "hours", reason: scheduleInstead(now) };
	};
	const offHoursSlack = async (tend: SafetyTend, call: GatedCall, ctx: StationProps): Promise<{ refused: CallVerdict } | { overridden: string | null }> => {
		const gate = hoursGate(call);
		if (gate.kind === "open") return { overridden: null };
		if (gate.kind === "refused") return { refused: { allow: false, reason: gate.reason } };
		const confirmed = await brianSaid.confirm(tend, ctx.sessions, call.sessionId, () => overrideClaim(call));
		if (!confirmed.said) return { refused: { allow: false, reason: `${gate.reason} ${OVERRIDE_HINT}` } };
		return { overridden: `Brian overrode working hours in ${confirmed.callsign}: "${confirmed.quote}"` };
	};
	const cursors = new Map<string, string | null>();
	let gatedSessions: readonly GatedSession[] = [];
	// Cast so this still type-checks against an installed daemon whose CallVerdict predates `unjudged`.
	const unjudged = seams.callVerdictShapes.includes("unjudged") ? (reason: string) => ({ unjudged: true, reason }) as unknown as CallVerdict : null;
	const STOPPED = stoppedVerdict(unjudged);
	const reviewer = createReviewer({
		stationId: SAFETY_STATION,
		preamble: () => reviewerPreamble(SAFETY_STATION, policy),
		standing: (caller) => brianSaid.standing(caller),
		clock: seams.clock,
		newCheckId: seams.newId,
		held: seams.held,
		maxReviews: MAX_REVIEWS,
		deadlineMs: REVIEW_GIVE_UP_MS,
		promptGraceMs: PROMPT_GRACE_MS,
		restartWaitMs: RESTART_WAIT_MS,
		restartWaitMostMs: RESTART_WAIT_MOST_MS,
		settleMs: SETTLE_MS,
		outageAlertMs: settings.outageAlertMs,
		onFresh: (caller) => { cursors.delete(caller); },
		report: seams.report,
		unjudged,
		route: settings.reviewerRoute,
		standIns: settings.standIns,
		limitKindOf: seams.limitKindOf,
	});
	const decisions = createDecisions({ path: settings.decisionsPath, files: seams.files, now: () => seams.clock.now(), newId: seams.newId, report: seams.report });
	const brianSaid = createBrianSaid({ stationId: SAFETY_STATION, clock: seams.clock, newId: seams.newId, waitMs: BRIAN_SAID_WAIT_MS, maxPages: BRIAN_SAID_MAX_PAGES, transcripts: seams.transcripts, reviewer });

	const rulesFile = async (): Promise<RulesFile> => {
		const text = await seams.files.read(settings.rulesPath);
		if (text === null) return {};
		const parsed = JSON.parse(text) as unknown;
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${settings.rulesPath} is not a JSON object.`);
		return parsed as RulesFile;
	};
	const projectRules = async (call: GatedCall): Promise<ProjectRules> => {
		const shared = await rulesFile();
		if (call.kind !== "shell" || call.cwd === null) return { file: shared, project: NO_TIERS, pushAllowBranches: null };
		const text = await seams.files.read(join(call.cwd, ".pi", "permissions.json"));
		const parsed = text === null ? null : parseOrNull(text);
		const merged = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? withProject(shared, parsed as RulesFile) : null;
		return merged ?? { file: shared, project: NO_TIERS, pushAllowBranches: null };
	};
	const pushTargets = (call: GatedCall): { targets: readonly string[]; unreadable: UnreadablePush | null } => {
		if (githubRefWrite(call)) return { targets: [], unreadable: { token: call.tool, why: "a GitHub tool that writes a branch" } };
		if (call.kind !== "shell") return { targets: [], unreadable: null };
		const targets = pushTargetsOf(call.subject);
		return Array.isArray(targets) ? { targets, unreadable: null } : { targets: [], unreadable: targets as UnreadablePush };
	};
	const leaseRefusalOf = async (call: GatedCall, pushes: { targets: readonly string[]; unreadable: UnreadablePush | null }): Promise<string | null> => {
		if (pushes.targets.length === 0 && pushes.unreadable === null) return null;
		const book = decodeLeaseBook(await seams.files.read(settings.leaseBookPath));
		const caller = { sessionId: call.sessionId, stationId: call.caller.stationId };
		if (pushes.unreadable === null) return leasePushRefusal(book, caller, pushes.targets, FIXERS.name);
		const refused = unreadablePushRefusal(book, caller, pushes.unreadable);
		if (refused !== null) seams.report(`Refused a push it couldn't read from ${call.sessionId}: ${call.subject}`);
		return refused;
	};
	/** A commits-only session pushes itself only a fast-forward of branches whose lease the lead or Brian granted it, with no other GitHub write beside it. */
	const isGrantedFastForward = async (call: GatedCall, pushes: { targets: readonly string[]; unreadable: UnreadablePush | null }): Promise<boolean> => {
		if (call.kind !== "shell" || pushes.unreadable !== null || !isFastForwardPush(call.subject) || githubWriteOf(call.subject) !== null) return false;
		return isGrantedPush(decodeLeaseBook(await seams.files.read(settings.leaseBookPath)), call.sessionId, pushes.targets);
	};
	let logging: Promise<void> = Promise.resolve();
	const logPush = (sessionId: string, branches: readonly string[]): Promise<void> => {
		const logged = logging.then(async () => {
			const log = decodePushLog(await seams.files.read(settings.pushLogPath));
			await seams.files.write(settings.pushLogPath, JSON.stringify(withPush(log, { at: new Date(seams.clock.now()).toISOString(), sessionId, branches: [...branches] })));
		});
		logging = logged.catch((error: unknown) => seams.report(`could not log a push: ${String(error)}`));
		return logging;
	};
	const loadPolicy = async (): Promise<void> => {
		const text = await seams.files.read(settings.policyPath);
		policy = text === null || stripFrontmatter(text) === "" ? FALLBACK_POLICY : stripFrontmatter(text);
	};
	const saveRules = async (file: RulesFile): Promise<void> => {
		decodeRules(file);
		await seams.files.write(settings.rulesPath, `${JSON.stringify(file, null, 2)}\n`);
	};

	const isReviewerSession = (sessionId: string, ctx: StationProps): boolean =>
		reviewer.isReviewer(sessionId) || ctx.sessions.some((session) => session.id === sessionId && (session.refs ?? []).some((ref) => ref.kind === REVIEWER_REF.kind));

	const reviewerOwn = (call: GatedCall): CallVerdict => {
		if (call.door === "tend" && REVIEWER_ACTIONS.includes(call.tool)) return { allow: true, reason: "The reviewer answers a check." };
		if (call.kind === "mcp" && call.tool.startsWith("mcp__tend__")) return { allow: true, reason: REVIEWER_REACHES_TEND };
		if (call.door === "pi" && PI_CODE_MODE_TOOLS.includes(call.tool)) return { allow: true, reason: REVIEWER_REACHES_TEND };
		if (call.door === "claude-code" && call.tool === CLAUDE_TOOL_SEARCH) return { allow: true, reason: "The reviewer loads its Tend tools; Tend judges each call it then makes." };
		return { allow: false, reason: "The Safety reviewer answers checks and runs nothing else." };
	};

	const carriesPolicy = (call: GatedCall): boolean => call.kind === "tend" && call.policy !== null;

	const check = async (tend: SafetyTend, request: CheckRequest, ctx: StationProps): Promise<CallVerdict> => {
		if (ctx.signal.aborted) return STOPPED;
		try { return await passSteps(ctx.signal)("permissions.judge", restoreLadder().then(() => checked(tend, request, ctx))); }
		catch (error) {
			if (error instanceof PassStopped) return STOPPED;
			throw error;
		}
	};

	const isCallerCommitsOnly = (call: GatedCall, ctx: StationProps): boolean => isCommitsOnly(call.caller.refs) || isDelegatedByCommitsOnly(ctx.sessions, call.sessionId);

	const checked = async (tend: SafetyTend, request: CheckRequest, ctx: StationProps): Promise<CallVerdict> => {
		const { call } = request;
		if (isReviewerSession(call.sessionId, ctx)) return reviewerOwn(call);
		if (prsReviewerRequest(call)) return { allow: false, reason: REQUEST_REVIEWERS_BY_TOOL };
		// shortcut: catches a call that names the store, not a script that writes it; upgrade when interpreters leave the allow list.
		if (call.kind !== "tend" && call.subject.includes(STORE_TAIL)) return { allow: false, reason: STORE_IS_SAFETYS };
		if (call.door === "tend" && call.tool === PROPOSE) return isDecisionLead(call.caller) ? { allow: true, reason: LEAD_PROPOSES } : { allow: false, reason: ONLY_LEADS };
		if (call.door === "tend" && call.tool === READ_DECISIONS) return { allow: true, reason: READS_DECISIONS };
		const pushes = pushTargets(call);
		const writesGitHub = pushes.targets.length > 0 || pushes.unreadable !== null || (call.kind === "shell" && githubWriteOf(call.subject) !== null);
		const noWritesRound = writesGitHub ? noWritesRoundOf(ctx.sessions, call.sessionId, call.caller.refs) : null;
		if (noWritesRound !== null) return { allow: false, reason: noWritesRefusal(noWritesRound) };
		if (writesGitHub && isCallerCommitsOnly(call, ctx) && !(await isGrantedFastForward(call, pushes))) return { allow: false, reason: COMMITS_ONLY_REFUSAL };
		const leaseRefused = await leaseRefusalOf(call, pushes);
		if (leaseRefused !== null) return { allow: false, reason: leaseRefused };
		const verdict = await judged(tend, request, ctx);
		if ("allow" in verdict && verdict.allow && pushes.targets.length > 0) await logPush(call.sessionId, pushes.targets);
		return verdict;
	};

	const judged = async (tend: SafetyTend, request: CheckRequest, ctx: StationProps): Promise<CallVerdict> => {
		const { call } = request;
		brianSaid.remember(call.sessionId, request.transcript);
		if (call.kind === "other" && Object.hasOwn(NATIVE_ASKS, call.tool)) return { allow: false, reason: NATIVE_ASKS[call.tool]! };
		if (call.door === "claude-code" && call.kind === "other" && Object.hasOwn(NATIVE_SUBAGENTS, call.tool)) return { allow: false, reason: NATIVE_SUBAGENTS[call.tool]! };
		const offHours = await offHoursSlack(tend, call, ctx);
		if ("refused" in offHours) return offHours.refused;
		const verdict = await withBrianSaid(tend, call, await ruled(tend, request, ctx), ctx);
		return offHours.overridden !== null && "allow" in verdict && verdict.allow ? { allow: true, reason: `${verdict.reason} ${offHours.overridden}` } : verdict;
	};

	const ruled = async (tend: SafetyTend, request: CheckRequest, ctx: StationProps): Promise<CallVerdict> => {
		const { call } = request;
		const project = await projectRules(call);
		const pushRefused = call.kind !== "shell" || project.pushAllowBranches === null ? null : pushRefusal(project.pushAllowBranches, call.subject);
		if (pushRefused !== null) return { allow: false, reason: pushRefused };
		const gitRisk = readsOnlyGit(call) ? await gitRepoRisk(seams.files, call.cwd, settings.home, trustedGitConfigOf(project.file)) : NOT_LONE_READ_ONLY_GIT;
		const verdict = classify(decodeRules(project.file), project.project, call, settings.home, gitRisk);
		if (verdict.tier === "allow" && !carriesPolicy(call)) return { allow: true, reason: verdict.reason };
		if (verdict.tier === "deny") return { allow: false, reason: verdict.reason };
		const page = await request.transcript({});
		if (carriesPolicy(call)) {
			const named = prNamed(call.input, wordsOf(page.items));
			if (named !== null) return { allow: true, reason: `Brian named #${String(named)} in this conversation.` };
		}
		await loadPolicy();
		const delta = deltaOf(page.items, cursors.get(call.sessionId) ?? null);
		const offered = call.via === null ? await decisions.offeredTo(call.caller.stationId) : [];
		const cited = await lookUpCited(commentsListOf(tend), commentOwnersFor(call), citedIdsOf(call, page.items));
		const linear = await linearLineOf(seams.files.read, settings.backlogItemsPath, call);
		const answer = await reviewer.review(tend, ctx.sessions, call, delta.text, brianSaid.parentLabel(call.sessionId), offered, cited, linear, ctx.signal);
		cursors.set(call.sessionId, delta.last);
		return answer;
	};

	const commentOwnersFor = (call: GatedCall): CommentOwner[] => {
		const callsignOf = (id: string): string | null => gatedSessions.find((session) => session.sessionId === id)?.callsign ?? null;
		const sessionIds = [call.sessionId, ...gatedSessions.map((session) => session.sessionId)];
		const stationIds = [call.caller.stationId, ...gatedSessions.map((session) => session.station)];
		return [
			...[...new Set(sessionIds)].map((session) => ({ session, callsign: callsignOf(session) })),
			...[...new Set(stationIds)].map((station) => ({ station })),
		];
	};

	const brianSaidChecks: Readonly<Record<string, (call: GatedCall) => Promise<BrianSaidCheck | null>>> = {
		[FIX]: async (call) => {
			const ask = fixAskOf(call);
			return ask === null ? null : { claimOf: () => fixClaim(ask, call.caller.displayName), words: ask.words, unreadable: FIX_WORDS_UNREADABLE, notSaid: (why) => `${why} ${FIX_RUNS_AS_PRESS}` };
		},
	};
	const brianSaidCheckOf = (call: GatedCall): Promise<BrianSaidCheck | null> =>
		call.door === "tend" && Object.hasOwn(brianSaidChecks, call.tool) ? brianSaidChecks[call.tool]!(call) : Promise.resolve(null);

	const brianSaidVerdict = async (tend: SafetyTend, call: GatedCall, check: BrianSaidCheck, ctx: StationProps): Promise<CallVerdict> => {
		const confirmed = check.words === null
			? await brianSaid.confirm(tend, ctx.sessions, call.sessionId, check.claimOf)
			: await brianSaid.confirmFrom(tend, ctx.sessions, call.sessionId, check.words, check.claimOf);
		if (confirmed.said) return { allow: true, reason: wordsVerdict(confirmed.callsign, confirmed.quote) };
		if (confirmed.unreadable) return { allow: true, reason: check.unreadable };
		return { allow: true, reason: check.notSaid(confirmed.why) };
	};

	const withBrianSaid = async (tend: SafetyTend, call: GatedCall, verdict: CallVerdict, ctx: StationProps): Promise<CallVerdict> => {
		if (!("allow" in verdict) || !verdict.allow) return verdict;
		const check = await brianSaidCheckOf(call);
		return check === null ? verdict : brianSaidVerdict(tend, call, check, ctx);
	};

	const checkNamed = async (tend: SafetyTend, id: string): Promise<PermissionCheck> => {
		const found = (await tend.permissions.checks({ limit: 500 })).checks.find((candidate) => candidate.id === id);
		if (found === undefined) throw new Error(`No check ${id} is held on this daemon.`);
		return found;
	};

	const defaultSteps: readonly ReviewerStep[] = settings.ladder.presets[0]?.steps ?? [];
	let running = defaultSteps;
	const run = (steps: readonly ReviewerStep[]): void => {
		if (sameSteps(steps, running)) return;
		running = steps;
		reviewer.reroute(settings.ladder.routesOf(steps));
	};
	const savedSteps = (text: string): readonly ReviewerStep[] | null => {
		const parsed = parseOrNull(text) as { steps?: unknown; choice?: unknown } | null;
		if (parsed?.steps !== undefined) return stepsOf(parsed.steps);
		return settings.ladder.presets.find((preset) => preset.id === parsed?.choice)?.steps ?? null;
	};
	const keptDefault = (why: string): void => {
		const kept = defaultSteps[0] === undefined ? "Safety's own model" : `${settings.ladder.labelOf(defaultSteps[0])} and the rest of the ${settings.ladder.presets[0]!.id} ladder`;
		seams.report(`Brian's saved reviewers in ${settings.choicePath} cannot run, so they stay on ${kept}: ${why}`);
	};
	let restored: Promise<void> | null = null;
	const restoreLadder = (): Promise<void> => {
		restored ??= seams.files.read(settings.choicePath).then((text) => {
			if (text === null) return;
			const saved = savedSteps(text);
			if (saved === null) return keptDefault("it holds no reviewer steps Safety can read.");
			const refusals = settings.ladder.refusals(saved);
			if (refusals.length > 0) return keptDefault(refusals.join(" "));
			run(saved);
		}, (error: unknown) => {
			seams.report(`Brian's reviewer ladder could not be read, so the reviewers stay on ${running.map(settings.ladder.labelOf).join(", then ") || "Safety's own model"}: ${error instanceof Error ? error.message : String(error)}`);
		});
		return restored;
	};
	const reviewersDraw = (): ReviewersDraw | null => {
		if (running.length === 0) return null;
		const states = reviewer.steps();
		return {
			steps: running.map((step, at) => ({ ...step, label: settings.ladder.labelOf(step), ...(states[at] ?? { state: "standing by", why: null, retryAt: null }) })),
			presets: settings.ladder.presets,
			offers: settings.ladder.offers,
		};
	};

	const draw = async (tend: SafetyTend, ctx: StationProps): Promise<void> => {
		const [checks, file, standing] = await Promise.all([tend.permissions.checks({ limit: 200 }), rulesFile(), decisions.draw(ctx.machine), restoreLadder()]);
		await tend.draw(drawOf(checks.checks, decodeRules(file), settings.rulesPath, reviewer.alert(), reviewer.back(), standing, reviewersDraw(), healthOf(reviewer.health(), checks.checks, seams.clock.now())));
	};

	const gated = async (tend: SafetyTend, sessions: readonly GatedSession[], ctx: StationProps): Promise<void> => {
		if (ctx.signal.aborted) return;
		try {
			await passSteps(ctx.signal)("the policy", loadPolicy());
			await restoreLadder();
			brianSaid.gated(sessions);
			gatedSessions = sessions;
			await reviewer.gated(tend, ctx.sessions, sessions.map((session) => session.sessionId), ctx.signal);
		} catch (error) {
			if (error instanceof PassStopped) return;
			throw error;
		}
	};
	const hearing = { check, gated };

	return defineStation<SafetyDraw, unknown>({
		id: SAFETY_STATION,
		title: "Safety",
		icon: "hand",
		machine,
		sessionCapabilities: {
			forSession: (session) => ((session.refs ?? []).some((ref) => ref.kind === REVIEWER_REF.kind) ? [{ resources: ["@action"], operations: [...REVIEWER_ACTIONS] }] : []),
		},
		checker: seams.checkerHooks.includes("gated") ? hearing : { check },
		...safetyModelsFor(seams.stationModelsKeys, seams.subscriptionProviders),
		loop: {
			every: "30s",
			run: async (tend, ctx) => {
				await reviewer.reconcile(tend, ctx.sessions);
				await draw(tend, ctx);
			},
		},
		actions: {
			verdict: {
				description: "Answer one check: allow it or refuse it, with one short sentence. Only the Safety reviewer calls this.",
				input: verdictInput,
				run: async (tend, input: InferActionInput<typeof verdictInput>, ctx: ActionProps) => {
					const answerer = agentSessionOf(ctx.caller, "Only the Safety reviewer answers checks.");
					const answered = await decisions.verdictOf(input, seams.held.get(input.check)?.offered ?? []);
					reviewer.verdict(answerer, brianSaid.verdictOf(answered), ctx.sessions);
					brianSaid.settled(input.check);
					await reviewer.flushOutage(tend);
					return {};
				},
			},
			askBrianSaid: {
				description: "Ask the Safety reviewer of the session where Brian is said to have decided something whether he said it there. Only a Safety reviewer calls this, once per check.",
				input: askInput,
				run: async (tend, input: InferActionInput<typeof askInput>, ctx: ActionProps) =>
					brianSaid.ask(tend, ctx.sessions, agentSessionOf(ctx.caller, "Only a Safety reviewer asks another session's reviewer."), input),
			},
			brianSaid: {
				description: "Answer a question about your own session: did Brian himself say the claim, and his exact words. Only that session's Safety reviewer calls this.",
				input: answerInput,
				run: async (_tend, input: InferActionInput<typeof answerInput>, ctx: ActionProps) => {
					brianSaid.answer(agentSessionOf(ctx.caller, "Only a Safety reviewer answers a question."), input, ctx.sessions);
					return {};
				},
			},
			setReviewers: {
				title: "Set where the reviewers run",
				description: "Put Safety's reviewers on a ladder of steps, each a program, account and model, tried in order while the ones before are down. Only Brian's press on the Safety page does this.",
				input: reviewersInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof reviewersInput>, ctx: ActionProps) => {
					if (ctx.caller.kind !== "user") throw new Error("Only Brian's own press on the Safety page sets where its reviewers run.");
					const steps = stepsOf(input.steps);
					if (steps === null) throw new Error("Each reviewer step names its program, account and model.");
					const refusals = settings.ladder.refusals(steps);
					if (refusals.length > 0) throw new Error(`Safety keeps its reviewers as they were: ${refusals.join(" ")}`);
					await restoreLadder();
					await seams.files.write(settings.choicePath, JSON.stringify({ steps }));
					run(steps);
					await draw(tend, ctx);
					return { reviewers: steps.map(settings.ladder.labelOf).join(", then ") };
				},
			},
			allowOnce: {
				title: "Allow once",
				description: "Let one refused call run once more, exactly as it was made; the agent hears it may make it again.",
				input: checkInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof checkInput>, ctx: ActionProps) => {
					personOnly(ctx);
					const allowed = await tend.permissions.allowOnce({ checkId: input.check });
					await draw(tend, ctx);
					return { allowed: allowed.subject };
				},
			},
			alwaysAllow: {
				title: "Always allow this",
				description: "Add the refused call's exact subject to the allow list of its kind in the shared rules file, and let it run once now.",
				input: checkInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof checkInput>, ctx: ActionProps) => {
					personOnly(ctx);
					const refused = await checkNamed(tend, input.check);
					if (readsAsPattern(refused.subject)) throw new Error("This call's words would read as a pattern (*, {cwd} or ~/), so Always allow would let through more than this call. Allow it once, or add the rule you mean with Add rule.");
					await tend.permissions.allowOnce({ checkId: refused.id });
					await saveRules(withRule(await rulesFile(), refused.kind, "allow", refused.subject));
					await draw(tend, ctx);
					return { kind: refused.kind, pattern: refused.subject };
				},
			},
			rule: {
				title: "Change a rule",
				description: "Add a pattern to, or remove one from, a kind's allow, deny, check or denyAbsolute list in the shared rules file (Pi's permissions.json: shell rules are its bash lists).",
				input: ruleInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof ruleInput>, ctx: ActionProps) => {
					personOnly(ctx);
					const pattern = input.pattern.trim();
					if (pattern === "") throw new Error("A rule needs a pattern.");
					const file = await rulesFile();
					const tier = input.tier as TierName;
					await saveRules(input.change === "add" ? withRule(file, input.kind, tier, pattern) : withoutRule(file, input.kind, tier, pattern));
					await draw(tend, ctx);
					return { kind: input.kind, tier, pattern, change: input.change };
				},
			},
			saveDecision: {
				title: "Save a decision",
				description: "Save a lead's proposal as Brian's word, with the text and expiry the page shows. Only his press does this.",
				input: saveInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof saveInput>, ctx: ActionProps) => {
					brianOnly(ctx);
					await decisions.save(input);
					await draw(tend, ctx);
					return { saved: input.id };
				},
			},
			discardDecision: {
				title: "Discard a proposed decision",
				description: "Throw a lead's proposal away unsaved.",
				input: decisionInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof decisionInput>, ctx: ActionProps) => {
					brianOnly(ctx);
					await decisions.discard(input.id);
					await draw(tend, ctx);
					return { discarded: input.id };
				},
			},
			revokeDecision: {
				title: "Revoke a decision",
				description: "End a saved decision now, before its expiry.",
				input: decisionInput,
				access: "user",
				run: async (tend, input: InferActionInput<typeof decisionInput>, ctx: ActionProps) => {
					brianOnly(ctx);
					await decisions.revoke(input.id);
					await draw(tend, ctx);
					return { revoked: input.id };
				},
			},
			proposeDecision: {
				title: "Propose a decision",
				description: "Restate a decision Brian told you to make, with its expiry and scope, for him to read and save on the Safety page. It grants nothing until he presses Save. Only a Lead Worker or the Fixers or Reviewers lead proposes.",
				input: proposeInput,
				access: "all",
				run: async (tend, input: InferActionInput<typeof proposeInput>, ctx: ActionProps) => {
					if (ctx.caller.kind !== "agent" || ctx.checked?.reason !== LEAD_PROPOSES) throw new Error(ONLY_LEADS);
					const proposal = await decisions.propose(input, ctx.caller.callsign);
					await tend.sessions.send({ id: ctx.caller.sessionId, to: "user", body: `${proposal.proposedBy} proposes a decision for you to read: Safety › Decisions, ${proposal.id}. It counts only once you press Save.`, requestId: `${SAFETY_STATION}-${proposal.id}`, delivery: "queue", when: "now" }).catch((error: unknown) => {
						seams.report(`Brian could not be told of decision ${proposal.id}: ${error instanceof Error ? error.message : String(error)}`);
					});
					await draw(tend, ctx);
					return { id: proposal.id, waiting: "Brian reads it on the Safety page. It grants nothing until he presses Save." };
				},
			},
			decisions: {
				title: "Read the decisions in force",
				description: "List the decisions Brian saved that are in force on this machine, each with its text, expiry and scope. Check here before asking him to repeat himself. A decision covers exactly what its text says.",
				input: {},
				access: "all",
				readOnly: true,
				run: async () => ({ decisions: await decisions.list() }),
			},
		},
	});
};
