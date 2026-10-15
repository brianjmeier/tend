import { useEffect, useRef, useSyncExternalStore } from "react";
import { Composer, Press, ProgramMark, sessionKey, useMintId, useStationView, UserTurn, type DeskProps, type IntakePrefill } from "tend/kit";
import type { AgentLaunchPreview } from "../../../../../packages/protocol/src/agents-wire";

import type { WorkerCard, WorkerRegion } from "./controller";
import { DraftBar, defaultWorkspaceOf, draftWorkspaceOf, letDraftGo, sessionIdOf, slotOf, workspaceWire, type DraftWorkspace } from "./intake";
import { messageOf } from "./lib/errors";
import { draftLaunchPreview } from "./lib/roster-entry";
import { isOpenDraft } from "./lib/draft-session";
import { slotFromDisplayName } from "./lib/worker-identity";

export const NEW_WORKER_DESK = "New worker";

type Dispatch = DeskProps<WorkerRegion, WorkerCard>["dispatch"];
type Stage = DeskProps<WorkerRegion, WorkerCard>["stage"];
type Sessions = DeskProps<WorkerRegion, WorkerCard>["sessions"];

export type PendingDraft = {
	readonly requestId: string;
	readonly preview: AgentLaunchPreview | null;
	readonly workspace: DraftWorkspace;
	readonly chosen: DraftWorkspace;
	readonly words: string;
	readonly sent: string | null;
	readonly slot: string | null;
	readonly sessionId: string | null;
	readonly handoff: "waiting" | "sending" | "held" | "refused-send" | "refused-hold";
	readonly refusal: string | null;
};

let pending: PendingDraft | null = null;
const listeners = new Set<() => void>();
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

export const forgetPendingDraft = (): void => {
	discarded.clear();
	publish(null);
};

const sameWorkspace = (a: DraftWorkspace, b: DraftWorkspace): boolean =>
	a.mode === b.mode && (a.mode === "conversation" || (b.mode === "isolated" && a.repository === b.repository));

const standingDraftOf = (draw: WorkerRegion | null, sessions: Sessions): { readonly slot: string; readonly workspace: DraftWorkspace; readonly preview: AgentLaunchPreview | null } | undefined => {
	const drafts = (draw?.drafts ?? []).filter((draft) => draft.failure === undefined);
	const draft = [...drafts].reverse().find((candidate) => candidate.sessionId === undefined || sessions.some((session) => session.id === candidate.sessionId && isOpenDraft(session)));
	if (draft === undefined) return undefined;
	const session = sessions.find((candidate) => candidate.id === draft.sessionId) ?? sessions.find((candidate) => isOpenDraft(candidate) && slotFromDisplayName(candidate.displayName) === draft.slot);
	return { slot: draft.slot, workspace: draftWorkspaceOf(draft.workspace), preview: draftLaunchPreview(draft.launchPreview, session?.conversation) ?? null };
};

type DraftLink = NonNullable<IntakePrefill["link"]>;

export type DraftOpening = { readonly kind: "reopen" } | { readonly kind: "shaped"; readonly words: string; readonly link: DraftLink | null };

const ask = (dispatch: Dispatch, action: "newWorker" | "prestart", requestId: string, workspace: DraftWorkspace, link: DraftLink | null): void => {
	void dispatch(action, { requestId, workspace: workspaceWire(workspace), ...(link === null ? {} : { link }) }).then(
		(answer) => {
			const slot = slotOf(answer);
			if (discarded.has(requestId)) {
				discarded.delete(requestId);
				if (slot !== null) letDraftGo(dispatch, slot);
				return;
			}
			const sessionId = sessionIdOf(answer);
			const accepted = "launchPreview" in answer && typeof answer.launchPreview === "object" && answer.launchPreview !== null
				? answer.launchPreview as AgentLaunchPreview : null;
			change(requestId, { ...(slot === null ? {} : { slot }), ...(sessionId === null ? {} : { sessionId }), ...(accepted === null ? {} : { preview: accepted }) });
		},
		(error: unknown) => {
			discarded.delete(requestId);
			change(requestId, { refusal: messageOf(error) });
		},
	);
};

export const beginNewWorker = ({ dispatch, draw, sessions, requestId, preview, opening }: {
	readonly dispatch: Dispatch;
	readonly draw: WorkerRegion | null;
	readonly sessions: Sessions;
	readonly requestId: string;
	readonly preview: AgentLaunchPreview | null;
	readonly opening: DraftOpening;
}): void => {
	if (opening.kind === "shaped") {
		if (pending !== null && pending.slot !== null) letDraftGo(dispatch, pending.slot);
		const workspace = defaultWorkspaceOf(draw);
		publish({ requestId, preview, workspace, chosen: workspace, words: opening.words, sent: null, slot: null, sessionId: null, handoff: "waiting", refusal: null });
		ask(dispatch, "prestart", requestId, workspace, opening.link);
		return;
	}
	if (pending !== null && pending.refusal === null) return;
	const standing = standingDraftOf(draw, sessions);
	const workspace = standing?.workspace ?? defaultWorkspaceOf(draw);
	publish({ requestId, preview: standing === undefined ? preview : standing.preview, workspace, chosen: workspace, words: pending?.words ?? "", sent: null, slot: standing?.slot ?? null, sessionId: null, handoff: "waiting", refusal: null });
	ask(dispatch, "newWorker", requestId, workspace, null);
};

const landedOf = (draft: PendingDraft, sessions: Sessions): Sessions[number] | undefined =>
	sessions.find((session) => session.id === draft.sessionId) ??
	(draft.slot === null ? undefined : sessions.find((session) => isOpenDraft(session) && slotFromDisplayName(session.displayName) === draft.slot));

const failureOf = (draft: PendingDraft, draw: WorkerRegion | null): string | undefined =>
	draft.slot === null ? undefined : draw?.drafts?.find((candidate) => candidate.slot === draft.slot)?.failure;

const land = (draft: PendingDraft, session: Sessions[number], sessions: Sessions, dispatch: Dispatch, requestId: () => string, preview: AgentLaunchPreview | null): void => {
	const slot = slotFromDisplayName(session.displayName) ?? draft.slot;
	if (!sameWorkspace(draft.chosen, draft.workspace)) {
		const next = requestId();
		publish({ ...draft, requestId: next, preview, workspace: draft.chosen, slot: null, sessionId: null, handoff: "waiting" });
		if (slot !== null) letDraftGo(dispatch, slot);
		ask(dispatch, "prestart", next, draft.chosen, null);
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
		change(draft.requestId, { handoff: "held", sessionId: session.id, words: "", sent: null });
		for (const other of sessions) {
			const otherSlot = isOpenDraft(other) ? slotFromDisplayName(other.displayName) : undefined;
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

const discard = (draft: PendingDraft, dispatch: Dispatch, stage: Stage): void => {
	publish(null);
	if (draft.slot !== null) letDraftGo(dispatch, draft.slot);
	else if (draft.refusal === null) discarded.add(draft.requestId);
	stage.close();
};

const showings = new Map<string, number>();

const useDraftPresence = (dispatch: Dispatch, slot: string | null, shown: boolean, landed: Sessions[number] | undefined): void => {
	const latest = useRef({ dispatch, landed });
	latest.current = { dispatch, landed };
	useEffect(() => {
		if (slot === null || !shown) return;
		showings.set(slot, (showings.get(slot) ?? 0) + 1);
		return () => {
			showings.set(slot, (showings.get(slot) ?? 1) - 1);
			queueMicrotask(() => {
				if ((showings.get(slot) ?? 0) > 0) return;
				showings.delete(slot);
				const left = latest.current.landed;
				if (left !== undefined && isOpenDraft(left)) void latest.current.dispatch("restDraft", { slot }).catch(() => {});
			});
		};
	}, [slot, shown]);
	useEffect(() => {
		if (slot !== null && shown && landed?.alive === false) void dispatch("reviveDraft", { slot }).catch(() => {});
	}, [slot, shown, landed?.alive]);
};

export function NewWorkerDesk(props: DeskProps<WorkerRegion, WorkerCard>) {
	const { draw, sessions, dispatch, stage, Conversation } = props;
	const requestId = useMintId();
	const station = useStationView();
	const draft = usePendingDraft();
	const landed = draft === null ? undefined : landedOf(draft, sessions);
	const failure = draft === null ? undefined : failureOf(draft, draw);
	useDraftPresence(dispatch, draft?.slot ?? null, props.active !== false, landed);
	useEffect(() => {
		if (draft === null) beginNewWorker({ dispatch, draw, sessions, requestId: requestId(), preview: station.launchPreview ?? null, opening: { kind: "reopen" } });
	}, []);
	useEffect(() => {
		if (draft !== null && landed !== undefined && failure === undefined) land(draft, landed, sessions, dispatch, requestId, station.launchPreview ?? null);
	}, [draft?.requestId, landed?.id, draft?.chosen, draft?.handoff, draft?.sent, failure]);
	useEffect(() => {
		if (draft?.handoff !== "held" || landed === undefined || isOpenDraft(landed)) return;
		publish(null);
		stage.open(sessionKey(landed.id), "replace");
	}, [draft?.handoff, landed?.id, landed?.unlisted]);
	if (draft === null) return null;
	const refusal = draft.refusal ?? failure ?? null;
	const bar = <DraftBar
		workspace={draft.chosen}
		repositories={draw?.repositories ?? []}
		onChoose={(workspace) => change(draft.requestId, { chosen: workspace })}
		onDiscard={() => discard(draft, dispatch, stage)}
		refusal={refusal}
	/>;
	if (draft.handoff === "held" && landed !== undefined) {
		return <section aria-label="New worker draft" data-new-worker="" className="flex min-h-0 min-w-0 flex-1 flex-col">
			<Conversation sessionId={landed.id} head={bar} />
		</section>;
	}
	const preview = draftLaunchPreview(draft.preview ?? undefined, landed?.conversation) ?? null;
	let model = "Model not known yet";
	if (preview?.model.kind === "named") model = preview.model.name;
	if (preview?.model.kind === "selected") model = "Model name unavailable";
	let effort = "Effort not known yet";
	if (preview?.effort.kind === "named") effort = preview.effort.name;
	if (preview?.effort.kind === "not-offered") effort = "";
	const send = () => {
		const text = draft.words.trim();
		if (text === "" || draft.sent !== null) return;
		change(draft.requestId, { sent: text, words: "", handoff: "waiting", refusal: null });
	};
	return <section aria-label="New worker draft" data-new-worker="" className="flex min-h-0 min-w-0 flex-1 flex-col">
		{bar}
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
				provider={preview === null
					? <span className="text-note text-muted">Agent choice not known yet</span>
					: <span className="inline-flex h-6 items-center px-[6px] text-muted" title={preview.program.label}><ProgramMark program={preview.program.id} label={preview.program.label} {...(preview.program.icon === undefined ? {} : { icon: preview.program.icon })} size={14} standalone /></span>}
				model={model}
				level={effort}
			/>
		</div>
	</section>;
}
