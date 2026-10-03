/**
 * New worker, at the press: the draft's desk and composer stand the moment
 * it is asked for, wearing the program, model and effort the draft will
 * start on, while the draft's clone and session are made behind it. Words
 * typed meanwhile stay; words sent meanwhile go the moment the session
 * stands; a refusal stands beside the draft with Discard as the way out.
 *
 * One draft is asked for at a time, so what is under way lives here, in
 * the view's module: the page that pressed and the desk that shows it read
 * the same record, and a desk opened again — its tab put back, ⌘K — finds
 * its words where it left them.
 */
import { useEffect, useSyncExternalStore } from "react";
import { Composer, Press, ProgramMark, sessionKey, useStationView, UserTurn, type DeskProps, type TendBoardSession } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { DraftBar, defaultWorkspaceOf, draftWorkspaceOf, letDraftGo, sessionIdOf, slotOf, workspaceWire, type DraftWorkspace } from "./intake";
import { messageOf } from "./lib/errors";
import { slotFromDisplayName } from "./lib/worker-identity";

/** The desk a New worker press opens before its session stands. */
export const NEW_WORKER_DESK = "New worker";

type Dispatch = DeskProps<WorkerRegion, WorkerCard>["dispatch"];
type Stage = DeskProps<WorkerRegion, WorkerCard>["stage"];
type Sessions = DeskProps<WorkerRegion, WorkerCard>["sessions"];

/** A draft asked for and not yet landed on its desk. */
export type PendingDraft = {
	readonly requestId: string;
	/** Where the asked-for draft works. */
	readonly workspace: DraftWorkspace;
	/** Where the person wants it to work; a difference starts it over there once it stands. */
	readonly chosen: DraftWorkspace;
	readonly words: string;
	/** Words sent before the session stood. */
	readonly sent: string | null;
	readonly slot: string | null;
	readonly sessionId: string | null;
	readonly handoff: "waiting" | "sending" | "refused-send" | "refused-hold";
	readonly refusal: string | null;
};

let pending: PendingDraft | null = null;
const listeners = new Set<() => void>();
/** Requests let go before their answer came: the answer's draft goes the moment it is named. */
const discarded = new Set<string>();

const publish = (next: PendingDraft | null): void => {
	pending = next;
	for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const change = (requestId: string, patch: Partial<PendingDraft>): void => {
	if (pending?.requestId !== requestId) return;
	publish({ ...pending, ...patch });
};

export const usePendingDraft = (): PendingDraft | null => useSyncExternalStore(subscribe, () => pending, () => pending);

/** For tests: nothing asked for. */
export const forgetPendingDraft = (): void => {
	discarded.clear();
	publish(null);
};

const sameWorkspace = (a: DraftWorkspace, b: DraftWorkspace): boolean =>
	a.mode === b.mode && (a.mode === "conversation" || (b.mode === "isolated" && a.repository === b.repository));

/** The newest draft whose session already stands here: New worker comes back to it. */
const standingDraftOf = (draw: WorkerRegion | null, sessions: Sessions): { readonly slot: string; readonly workspace: DraftWorkspace } | undefined => {
	const drafts = (draw?.drafts ?? []).filter((draft) => draft.failure === undefined);
	const standing = [...sessions].reverse().find((session) => session.unlisted === true && drafts.some((draft) => draft.slot === slotFromDisplayName(session.displayName)));
	const draft = drafts.find((candidate) => candidate.slot === slotFromDisplayName(standing?.displayName ?? ""));
	return standing === undefined || draft === undefined ? undefined : { slot: draft.slot, workspace: draftWorkspaceOf(draft.workspace) };
};

const ask = (dispatch: Dispatch, action: "newWorker" | "prestart", requestId: string, workspace: DraftWorkspace): void => {
	void dispatch(action, { requestId, workspace: workspaceWire(workspace) }).then(
		(answer) => {
			const slot = slotOf(answer);
			if (discarded.has(requestId)) {
				discarded.delete(requestId);
				if (slot !== null) letDraftGo(dispatch, slot);
				return;
			}
			const sessionId = sessionIdOf(answer);
			change(requestId, { ...(slot === null ? {} : { slot }), ...(sessionId === null ? {} : { sessionId }) });
		},
		(error: unknown) => {
			discarded.delete(requestId);
			change(requestId, { refusal: messageOf(error) });
		},
	);
};

/**
 * Ask for a draft, unless one is already under way: the draft that stood
 * before, if its session is here, else a new one on the station's default
 * workspace. Answers at once; the daemon's answer lands on the record.
 */
export const beginNewWorker = ({ dispatch, draw, sessions, requestId }: {
	readonly dispatch: Dispatch;
	readonly draw: WorkerRegion | null;
	readonly sessions: Sessions;
	readonly requestId: string;
}): void => {
	if (pending !== null && pending.refusal === null) return;
	const standing = standingDraftOf(draw, sessions);
	const workspace = standing?.workspace ?? defaultWorkspaceOf(draw);
	publish({ requestId, workspace, chosen: workspace, words: pending?.words ?? "", sent: null, slot: standing?.slot ?? null, sessionId: null, handoff: "waiting", refusal: null });
	ask(dispatch, "newWorker", requestId, workspace);
};

/** The session the asked-for draft stands as, once the board holds it. */
const landedOf = (draft: PendingDraft, sessions: Sessions): Sessions[number] | undefined =>
	sessions.find((session) => session.id === draft.sessionId) ??
	(draft.slot === null ? undefined : sessions.find((session) => session.unlisted === true && slotFromDisplayName(session.displayName) === draft.slot));

/** The draft's launch refused after its answer: the roster's word for it. */
const failureOf = (draft: PendingDraft, draw: WorkerRegion | null): string | undefined =>
	draft.slot === null ? undefined : draw?.drafts?.find((candidate) => candidate.slot === draft.slot)?.failure;

/**
 * The asked-for draft stood: the desk becomes its session's desk, with the
 * words typed here in its composer, or sent when they were sent. A
 * workspace chosen meanwhile starts it over there first. Every other draft
 * that stood goes, as a workspace switch lets one go.
 */
const land = (draft: PendingDraft, session: Sessions[number], sessions: Sessions, dispatch: Dispatch, stage: Stage, requestId: () => string): void => {
	const slot = slotFromDisplayName(session.displayName) ?? draft.slot;
	if (!sameWorkspace(draft.chosen, draft.workspace)) {
		const next = requestId();
		publish({ ...draft, requestId: next, workspace: draft.chosen, slot: null, sessionId: null, handoff: "waiting" });
		if (slot !== null) letDraftGo(dispatch, slot);
		ask(dispatch, "prestart", next, draft.chosen);
		return;
	}
	if (draft.handoff !== "waiting") return;
	change(draft.requestId, { handoff: "sending" });
	let carry: Promise<unknown> = Promise.resolve();
	if (draft.sent !== null) carry = dispatch("replyToWorker", { workerId: session.id, text: draft.sent, requestId: `first-${draft.requestId}` });
	else if (draft.words !== "") carry = dispatch("holdDraftWords", { workerId: session.id, words: draft.words });
	void carry.then(() => {
		const current = pending;
		if (current?.requestId !== draft.requestId) return;
		if (draft.sent !== null && current.words !== "") {
			change(draft.requestId, { sent: null, handoff: "waiting" });
			return;
		}
		if (draft.sent === null && (current.words !== draft.words || current.sent !== null)) {
			change(draft.requestId, { handoff: "waiting" });
			return;
		}
		publish(null);
		stage.open(sessionKey(session.id), "replace");
		for (const other of sessions) {
			const otherSlot = other.unlisted === true ? slotFromDisplayName(other.displayName) : undefined;
			if (otherSlot !== undefined && otherSlot !== slot) letDraftGo(dispatch, otherSlot);
		}
	}, (error: unknown) => {
		const current = pending;
		if (current?.requestId !== draft.requestId) return;
		if (draft.sent === null && current.sent !== null) {
			change(draft.requestId, { handoff: "waiting" });
			return;
		}
		let words = current.words;
		if (current.sent !== null) words = current.words === "" ? current.sent : `${current.sent}\n${current.words}`;
		change(draft.requestId, { words, sent: null, handoff: draft.sent === null ? "refused-hold" : "refused-send", refusal: messageOf(error) });
	});
};

/** Let the draft go, landed or not, and close its desk. */
const discard = (draft: PendingDraft, dispatch: Dispatch, stage: Stage): void => {
	publish(null);
	if (draft.slot !== null) letDraftGo(dispatch, draft.slot);
	else if (draft.refusal === null) discarded.add(draft.requestId);
	stage.close();
};

/** A model's name as a composer wears it: the route's last part, without the program's parenthetical. */
const modelWordOf = (model: string | undefined): string =>
	(model ?? "").slice((model ?? "").lastIndexOf("/") + 1).replace(/\s*\([^()]*\)\s*$/, "").trim();

/** What the draft will start on, as this station's sessions last started on it: its declared program,
 *  and the model and effort its newest session on that program wears. */
export const launchFaceOf = (station: { readonly agent?: string; readonly agentLabel?: string; readonly agentIcon?: string; readonly sessions: readonly TendBoardSession[] }) => {
	const newest = [...station.sessions]
		.filter((session) => session.conversation !== undefined && (station.agent === undefined || session.conversation.program === station.agent))
		.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0]?.conversation;
	const program = station.agent ?? newest?.program ?? "";
	return {
		program,
		label: station.agentLabel ?? newest?.programLabel ?? program,
		...(station.agentIcon === undefined ? {} : { icon: station.agentIcon }),
		model: modelWordOf(newest?.model),
		effort: newest?.thinkingLevel ?? "",
	};
};

/** The New worker desk before its session stands: the draft's choices and its composer, nothing else. */
export function NewWorkerDesk(props: DeskProps<WorkerRegion, WorkerCard> & { readonly requestId?: () => string }) {
	const { draw, sessions, dispatch, stage } = props;
	const requestId = props.requestId ?? (() => crypto.randomUUID());
	const station = useStationView();
	const draft = usePendingDraft();
	const landed = draft === null ? undefined : landedOf(draft, sessions);
	const failure = draft === null ? undefined : failureOf(draft, draw);
	useEffect(() => {
		if (draft === null) beginNewWorker({ dispatch, draw, sessions, requestId: requestId() });
	}, []);
	useEffect(() => {
		if (draft !== null && landed !== undefined && failure === undefined) land(draft, landed, sessions, dispatch, stage, requestId);
	}, [draft?.requestId, landed?.id, draft?.chosen, draft?.handoff, draft?.sent, failure]);
	if (draft === null) return null;
	const face = launchFaceOf(station);
	const refusal = draft.refusal ?? failure ?? null;
	const send = () => {
		const text = draft.words.trim();
		if (text === "" || draft.sent !== null) return;
		change(draft.requestId, { sent: text, words: "", handoff: "waiting", refusal: null });
	};
	return <section aria-label="New worker draft" data-new-worker="" className="flex min-h-0 min-w-0 flex-1 flex-col">
		<DraftBar
			workspace={draft.chosen}
			repositories={draw?.repositories ?? []}
			onChoose={(workspace) => change(draft.requestId, { chosen: workspace })}
			onDiscard={() => discard(draft, dispatch, stage)}
			refusal={refusal}
		/>
		{draft.handoff !== "refused-hold" || draft.words === "" || landed === undefined ? null : (
			<div className="mx-auto w-full max-w-[680px] px-4"><Press kind="ghost" size="sm" icon="send" onClick={() => change(draft.requestId, { handoff: "waiting", refusal: null })}>Keep draft and open Worker</Press></div>
		)}
		<div className="mx-auto flex min-h-0 w-full max-w-[680px] flex-1 flex-col justify-end px-4">
			{draft.sent === null ? null : <UserTurn pending>{draft.sent}</UserTurn>}
		</div>
		<div className="mx-auto w-full max-w-[680px]">
			<Composer
				value={draft.words}
				onChange={(words) => change(draft.requestId, { words })}
				onSend={send}
				attachable={false}
				provider={face.program === "" ? undefined : <span className="inline-flex h-6 items-center px-[6px] text-muted" title={face.label}><ProgramMark program={face.program} label={face.label} {...(face.icon === undefined ? {} : { icon: face.icon })} size={14} standalone /></span>}
				model={face.model}
				level={face.effort}
			/>
		</div>
	</section>;
}
