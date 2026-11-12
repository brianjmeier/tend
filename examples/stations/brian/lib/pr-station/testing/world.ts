import type { Dispatched } from "../head-checks";
import type { ReplyItem } from "../writes"
import type { WorkingHoursConfig } from "../../working-hours";

import type { HeldFor } from "../../landing-judgment";
import type { FileAndSpec, Items } from "../../item-shapes";
import type { SessionPeerRef } from "tend";
import type { BotRounds, QuestionOption } from "../memory";

import type { Plate } from "../view-presentation";
export type { Plate };
export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted";
export type Tone = "bad" | "warn" | "ok" | "none";
export type GateId = "ci" | "review" | "rebase" | "land";
export type Mode = "off" | "on";

export const ME = "me";

export type Pull = {
	number: number;
	title?: string;
	author?: string;
	head?: string;
	branch?: string;
	base?: string;
	dispatched?: Dispatched;
	baseHead?: string;
	isDraft?: boolean;
	isAdr?: boolean;
	labels?: string[];
	isCrossRepository?: boolean;
	isMerged?: boolean;
	isClosed?: boolean;
	ci?: "green" | "failing" | "running" | "unknown";
	failingChecks?: string[];
	/** The review bot's own status check; none means it has not posted one. */
	reviewBotCheck?: "pending" | "failed" | "passed";
	hasConflicts?: boolean;
	conflictsOnRebase?: boolean;
	isBehind?: boolean;
	approvals?: number;
	isApprovalShort?: boolean;
	changesRequestedBy?: string[];
	changeRequestsAtHead?: { id: string; by: string }[];
	changesRequestedAtOlderHeadBy?: string[];
	requestedReviewers?: string[];
	isReviewable?: boolean;
	isQueued?: boolean;
	queuePosition?: number;
	isAutoMergeOn?: boolean;
	autoMergeMethod?: "squash" | "merge" | "rebase";
	wasDequeued?: boolean;
	waitingHours?: number;
	myReviewAt?: string;
	myReviewSubmittedAt?: number;
	myVerdictAt?: string;
	myVerdict?: "APPROVED" | "CHANGES_REQUESTED";
	recordedReviews?: { id: string; head: string; by: string; state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED"; body: string; isBot?: boolean; isOutsider?: boolean }[];
	reviewClaim?: { by: string; agent?: string; hoursAgo?: number; isClosed?: boolean; closedBy?: string; atOlderHead?: boolean; isReviewed?: boolean; wasReviewedBeforeClaim?: boolean };
	rereviewAsk?: { by?: string; words?: string; beforeMyReview?: boolean; at?: number };
	myApprovalIsStale?: boolean;
	needsVolunteer?: boolean;
	waitingOn?: string[];
	isApproved?: boolean;
	lastCommitBy?: string;
	reviewBot?: "pending" | "changesRequested" | "reviewedHead" | "reviewedOlderHead";
	headAgeMinutes?: number;
	hasNudgedThisHead?: boolean;
	dequeuedReason?: string;
	dequeuedEventId?: string;
	threads?: Thread[];
	reviewRequestEvents?: { id: string; at: number; by?: string; reviewer?: string }[];
	rereviewAsks?: { id: string; at: number; by?: string; words?: string }[];
	comments?: { id: string; at: number; by?: string; isBot?: boolean; words?: string }[];
	heldNoticeAt?: number;
};

export type Thread = {
	id?: string;
	lastId?: string;
	by: string;
	isBot?: boolean;
	in?: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED";
	severity?: "P1" | "P2" | "P3";
	lastBy?: string;
	lastByBot?: boolean;
	path?: string;
	line?: number;
	words?: string;
	isResolved?: boolean;
};

export type { HeldFor };

export type FixState = "running" | "queued" | "failed" | "question" | "stopped" | "unanswered";

export type WorkerState = "running" | "resting" | "failed" | "stopped" | "archived";

export type Session = { id: string; checkout?: string; state: WorkerState; role?: "fix" | "review" | "hand" };

export type Remembered = {
	muted?: true;
	fix?: { state: FixState; reason?: string; question?: string; options?: QuestionOption[]; sessionId?: string; heldBy?: string };
	review?: { sessionId?: string };
	draft?: { event: "APPROVE" | "REQUEST_CHANGES"; findings?: number; head?: string; why?: string; heldFor?: HeldFor[] };
	hand?: string;
	session?: Session;
	instruction?: string;
	hasGivenUpAtHead?: boolean;
	isHandledAtHead?: boolean;
	selfReviewedAtHead?: boolean;
	selfReviewedByOlderBuild?: boolean;
	landing?: { by: "fix" | "review" | "self-review"; land: boolean; why: string; verdict?: "APPROVE" | "REQUEST_CHANGES"; heldFor?: HeldFor[] };
	kept?: { event: "APPROVE" | "REQUEST_CHANGES"; summary: string; findings?: number; why: string };
	refusal?: string;
	actionError?: string;
};

export type WorldPull = Pull & { remembered?: Remembered };

export type World = {
	me?: string;
	reviewBot?: string;
	now?: string;
	repository?: string;
	switches?: { fixing?: Mode; reviewing?: Mode };
	capacity?: number;
	selfReview?: { model?: string; thinkingLevel?: string };
	guided?: { model: string; thinkingLevel: string | null };
	firstLine?: { model: string; thinkingLevel: string };
	holdApprovalsFrom?: string[];
	workingHours?: WorkingHoursConfig;
	reviewWindowHours?: number;
	/** What Backlog last published; none means no index. */
	backlog?: Items;
	/** The refs each session wears, by session id; none means no session wears any. */
	refs?: Readonly<Record<string, readonly SessionPeerRef[]>>;
	prs: WorldPull[];
};

export const NOW = "2026-09-11T12:00:00Z";
export const DEV = "brian";

export const headOf = (number: number): string => `${number}deadbeef`.padEnd(40, "0");
export const loginOf = (name: string, dev: string): string => (name === ME ? dev : name);
const hasMyChangeRequest = (pull: WorldPull): boolean => [...(pull.changesRequestedBy ?? []), ...(pull.changesRequestedAtOlderHeadBy ?? [])].includes(ME);
export const myVerdictStateOf = (pull: WorldPull): NonNullable<WorldPull["myVerdict"]> => pull.myVerdict ?? (hasMyChangeRequest(pull) ? "CHANGES_REQUESTED" : "APPROVED");

export type Seen = {
	number: number;
	plate: Plate;
	later: LaterGroup | null;
	headline: string;
	tone: Tone;
	headlineGate: GateId | null;
	press: string | null;
	presses: string[];
	next: string | null;
	then: string[];
	gates: { ci: Tone; review: Tone; rebase: Tone; land: Tone } | null;
	landsAfter: number | null;
	stackedOn: number | null;
	alsoAsked: string[];
	isMuted: boolean;
	landing: { land: boolean; why: string } | null;
	refusal: string | null;
	held: { side: "review" | "fix"; heldFor: HeldFor[]; onlyWaits: boolean; conversation: string | null } | null;
	options: QuestionOption[];
};

export type Happened =
	| { kind: "started"; pr: number; session: string; checkout: string; goal: string; model?: string; thinkingLevel?: string }
	| { kind: "replied"; pr: number; replies: ReplyItem[] }
	| { kind: "cloned"; pr: number }
	| { kind: "gitPushed"; checkout: string; local: string; branch: string; remoteHead: string; rebases: boolean; baseHead: string }
	| { kind: "spoken"; session: string; words: string; from: "station" | "user" | "agent" }
	| { kind: "woken"; session: string }
	| { kind: "restored"; session: string }
	| { kind: "stopped"; session: string }
	| { kind: "aborted"; session: string }
	| { kind: "compacted"; session: string }
	| { kind: "retired"; session: string }
	| { kind: "restarted"; session: string }
	| { kind: "folderReset"; checkout: string; branch: string; head: string }
	| { kind: "movedToWorkers"; session: string }
	| { kind: "posted"; pr: number; head: string; event: string; body: string }
	| { kind: "commented"; pr: number; body: string; id: number }
	| { kind: "commentEdited"; pr: number; id: number; body: string }
	| { kind: "commentDeleted"; pr: number; id: number }
	| { kind: "bodySet"; pr: number; body: string }
	| { kind: "reviewRequested"; pr: number; reviewers: string[] }
	| { kind: "reviewDismissed"; pr: number; review: string; message: string }
	| { kind: "setDraft"; pr: number; draft: boolean }
	| { kind: "label"; pr: number; name: string; on: boolean }
	| { kind: "autoMerge"; pr: number; on: boolean; method: "squash" | "merge" | "rebase" | null }
	| { kind: "ticketFiled"; id: string; input: FileAndSpec }
	| { kind: "revisionUnmoved"; id: string }
	| { kind: "revisionHanded"; id: string; pr: number; head: string; branch: string; brief: string }
	| { kind: "closed"; pr: number }
	| { kind: "rebased"; pr: number }
	| { kind: "squashed"; pr: number; branch: string; base: string; title: string };

export type Memory = {
	session: string | null;
	checkout: string | null;
	draft: { head: string; event: string } | null;
	kept: { head: string; event: string } | null;
	instructions: string[];
	isMuted: boolean;
	landing: { land: boolean; why: string; verdict: string | null } | null;
	failedAt: string | null;
};

export const NO_BOT_ROUNDS: BotRounds = { count: 0, limit: 3, isPaused: false, credited: [], dismissed: [], rulings: [] };
