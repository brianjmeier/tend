import { useEffect, useMemo, useRef, useState } from "react";
import { Press, StateDot, sessionKey, sessionOfKey, type ConversationToolBodyProps, type DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { PiConversationToolBody } from "./conversation-pi";
import { FileCueBody } from "./desk/desk-cue-renderer";
import { messageOf } from "./lib/errors";
import { openAskFrom, shapeOf } from "./lib/asks";
import { AskAnswer, useAskSettlementDraw } from "./lib/ask-answer";
import { WorkerDesk, type DeskSession } from "./desk/worker-desk";
import { DraftChoices, defaultWorkspaceOf, draftSessionOf, draftWorkspaceOf, letDraftGo, restDraft, reviveDraft, slotOf, workspaceWire, type DraftWorkspace } from "./intake";
import { slotFromDisplayName } from "./lib/worker-identity";
import type { WorkerDone } from "./view-model-rows";

/* ————— the desk: one Worker's files, board and chat (docs/pairing-on-workers.md) ————— */

/** The desks showing each draft now, by session: a draft rests only when none does. */
const draftShowings = new Map<string, number>();

/** A New worker draft rests when its screen leaves the person — its tab put
 *  behind another, or its desk closed — and stands again when its screen is
 *  back. A desk that stands again in the same commit, a relayout, never left. */
function useDraftPresence(props: DeskProps<WorkerRegion, WorkerCard>) {
	const staged = sessionOfKey(props.staged) ?? props.staged;
	const session = props.sessions.find((candidate) => candidate.id === staged);
	const slot = session?.unlisted === true ? slotFromDisplayName(session.displayName) ?? null : null;
	const isDraft = slot !== null;
	const isShown = props.active !== false;
	const latest = useRef({ slot, dispatch: props.dispatch });
	latest.current = { slot, dispatch: props.dispatch };
	const wasShown = useRef(isShown);
	useEffect(() => {
		const isBack = !wasShown.current && isShown;
		wasShown.current = isShown;
		if (isBack && slot !== null) reviveDraft(props.dispatch, slot);
	}, [isShown]);
	useEffect(() => {
		if (!isDraft || !isShown) return;
		draftShowings.set(staged, (draftShowings.get(staged) ?? 0) + 1);
		return () => {
			draftShowings.set(staged, (draftShowings.get(staged) ?? 1) - 1);
			queueMicrotask(() => {
				if ((draftShowings.get(staged) ?? 0) > 0) return;
				draftShowings.delete(staged);
				const left = latest.current.slot;
				if (left !== null) restDraft(latest.current.dispatch, left);
			});
		};
	}, [staged, isShown, isDraft]);
}

/**
 * The shared pairing desk (`lib/worker-desk.tsx`) over this Worker's own
 * workspace: the draw's `files[sessionId]` is its root — the managed clone
 * or the shared checkout the roster records — and `reveal[sessionId]` its
 * agent's cue. A Worker without a workspace has no Files, and the desk says
 * so.
 */
export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	const { draw, sessions } = props;
	useAskSettlementDraw(draw, sessions);
	useDraftPresence(props);
	const dispatchRef = useRef(props.dispatch);
	dispatchRef.current = props.dispatch;
	/* The shell lends a new dispatcher on each snapshot. Keep the component
	   type standing so those updates cannot replace a focused conversation. */
	const WorkerConversation = useMemo<DeskProps<WorkerRegion, WorkerCard>["Conversation"]>(() => {
		const Base = props.Conversation;
		return ({ sessionId, ...conversationProps }) => (
			<Base
				{...conversationProps}
				sessionId={sessionId}
				onPrompt={async ({ message, attachments, mode, invocationId }) => {
					await dispatchRef.current("replyToWorker", {
						workerId: sessionId,
						text: message,
						...(attachments === undefined || attachments.length === 0 ? {} : { attachments }),
						...(mode === undefined ? {} : { mode }),
						...(invocationId === undefined ? {} : { invocationId }),
					});
				}}
			/>
		);
	}, [props.Conversation]);
	const files = draw?.files ?? {};
	/* The desk hands the root's label as the tree wears it now — the branch
	   git says, once it has answered — so the crumb never names the branch
	   the clone was cut on after a checkout moved it. */
	const crumb = (session: DeskSession, label: string | undefined): string => `Worker · ${session.machine}${label === undefined ? "" : ` · ${label}`}`;
	/* What is read before the words: the Worker's own word that it is done,
	   whose answer is the person's call, made here. */
	const head = (session: DeskSession) => {
		if (session.unlisted === true) return <DraftHead session={session} draw={draw} sessions={sessions} dispatch={props.dispatch} stage={props.stage} />;
		const worker = draw?.workers.find((candidate) => candidate.sessionId === session.id);
		const ask = openAskFrom(draw?.asks ?? [], session.id);
		const personAsk = ask?.to.kind === "you" ? ask : null;
		if (personAsk === null && worker?.done === undefined) return undefined;
		return <>
			{personAsk === null ? null : <WorkerChatAsk key={personAsk.id} sessionId={session.id} epoch={session.conversation?.epoch} name={session.displayName || session.id} question={personAsk.question} ask={shapeOf(personAsk)} dispatch={props.dispatch} />}
			{worker?.done === undefined ? null : <DoneAsk sessionId={session.id} done={worker.done} dispatch={props.dispatch} />}
		</>;
	};
	return <WorkerDesk {...props} Conversation={WorkerConversation} toolBody={WorkersToolBody} draw={draw} sessions={sessions} files={files} reveal={draw?.reveal ?? {}} treeMoved={draw?.treeMoved ?? {}} crumb={crumb} head={head} />;
}

/** A New worker draft's one decision above its words: where it works. A
 *  new place starts the draft over there — the session standing now is let
 *  go the moment the desk moves to the new one. */
function DraftHead({ session, draw, sessions, dispatch, stage }: {
	readonly session: DeskSession;
	readonly draw: WorkerRegion | null;
	readonly sessions: DeskProps<WorkerRegion, WorkerCard>["sessions"];
	readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"];
	readonly stage: DeskProps<WorkerRegion, WorkerCard>["stage"];
}) {
	const slot = slotFromDisplayName(session.displayName) ?? null;
	const drafted = draw?.drafts?.find((candidate) => candidate.slot === slot)?.workspace;
	const standing = drafted === undefined ? defaultWorkspaceOf(draw) : draftWorkspaceOf(drafted);
	const [chosen, setChosen] = useState<DraftWorkspace | null>(null);
	const [pending, setPending] = useState<string | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const next = draftSessionOf(sessions, pending);
	/* Started over on another workspace: the desk moves to the new draft,
	   and the one it leaves is let go — nobody comes back to it. */
	useEffect(() => {
		if (next === undefined) return;
		stage.open(sessionKey(next.id), "replace");
		if (slot !== null) letDraftGo(dispatch, slot);
	}, [next?.id]);
	const choose = async (workspace: DraftWorkspace) => {
		setChosen(workspace);
		setRefusal(null);
		try {
			const answer = await dispatch("prestart", { requestId: crypto.randomUUID(), workspace: workspaceWire(workspace) });
			setPending(slotOf(answer));
		} catch (error) {
			setChosen(null);
			setRefusal(messageOf(error));
		}
	};
	const discard = () => {
		if (slot !== null) letDraftGo(dispatch, slot);
		stage.close();
	};
	return <div className="mx-auto flex w-full max-w-[680px] flex-col gap-2 px-4 pt-3" data-draft-head="">
		<DraftChoices workspace={chosen ?? standing} repositories={draw?.repositories ?? []} onChoose={(workspace) => void choose(workspace)} />
		<div><Press kind="ghost" size="sm" icon="x" onClick={discard}>Discard draft</Press></div>
		{refusal === null ? null : <p role="alert" className="m-0 text-note text-red">{refusal}</p>}
	</div>;
}

/** A Workers-authored ask belongs in the conversation it came from too.
 * It uses the row's answer control and the same station action, so the
 * transcript's tool arguments never become a second source of authority. */
function WorkerChatAsk({ sessionId, epoch, name, question, ask, dispatch }: {
	readonly sessionId: string;
	readonly epoch?: number;
	readonly name: string;
	readonly question: string;
	readonly ask: ReturnType<typeof shapeOf>;
	readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"];
}) {
	const [refusal, setRefusal] = useState<string | null>(null);
	return <div data-worker-chat-ask="" role="group" aria-label={`Question from ${name}`} className="mx-3 mt-2 flex min-w-0 flex-col gap-2 rounded-card border border-line bg-card px-3 py-2">
		<div className="flex items-center gap-2"><StateDot state="needs" /><span className="text-meta font-medium text-ink">Asks you</span></div>
		<p className="m-0 whitespace-pre-wrap text-prose text-ink [overflow-wrap:anywhere]">{question}</p>
		<AskAnswer ask={ask} sessionId={sessionId} epoch={epoch} dispatch={dispatch} onOpen={() => {}} onRefusal={setRefusal} full />
		{refusal === null ? null : <p role="alert" className="m-0 text-note text-red">{refusal}</p>}
	</div>;
}

/**
 * The ask a done Worker makes of the person (docs/pairing-on-workers.md): its
 * summary, then his choice. With a PR, Babysit keeps this very session on the
 * PR — compacted, moved into Pull Requests, watching. Archive is the session's
 * own verb, where it always is.
 */
function DoneAsk({ sessionId, done, dispatch }: { readonly sessionId: string; readonly done: WorkerDone; readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"] }) {
	const [busy, setBusy] = useState<string | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const press = async (verb: string, action: string, input: object) => {
		setBusy(verb);
		setRefusal(null);
		try { await dispatch(action, input); }
		catch (error) { setRefusal(messageOf(error)); }
		finally { setBusy(null); }
	};
	return (
		<div data-done-ask="" className="mx-3 mt-2 flex flex-col gap-2 rounded-card border border-line bg-card px-3 py-2">
			<div className="flex items-center gap-2">
				<StateDot state="needs" />
				<span className="text-row-title font-semibold text-ink">done{done.pr === null ? "" : ` · PR #${done.pr}`} · your call</span>
			</div>
			<p className="m-0 text-meta text-ink">{done.summary}</p>
			{done.pr === null ? null : (
				<div className="flex flex-wrap items-center gap-2">
					<Press kind="primary" size="comfortable" icon="eye" busy={busy === "babysit"} disabled={busy !== null} onClick={() => void press("babysit", "babysit", { pr: done.pr, sessionId })}>Babysit #{done.pr} here</Press>
					<span className="text-note text-muted">Babysit keeps this session on #{done.pr}, compacted and moved into Pull Requests.</span>
				</div>
			)}
			{refusal === null ? null : <span role="alert" className="text-note text-red">{refusal}</span>}
		</div>
	);
}

/** Stable authored composition: readable receipts in every opening, with
 * explicit Pi fallback. The desk binds its own return callback per opening. */
function WorkersToolBody(props: ConversationToolBodyProps) {
  return <FileCueBody {...props} Next={PiConversationToolBody} />
}
export const conversation = { ToolBody: WorkersToolBody }
