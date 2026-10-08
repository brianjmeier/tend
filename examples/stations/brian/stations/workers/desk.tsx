import { useEffect, useMemo, useRef, useState } from "react";
import { Press, StateDot, useMintId, sessionKey, sessionOfKey, type ConversationToolBodyProps, type DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { PiConversationTool, PiConversationToolBody } from "./conversation-pi";
import { FileCueBody } from "./desk/desk-cue-renderer";
import { messageOf } from "./lib/errors";
import { openAskFrom, shapeOf } from "./lib/asks";
import { AskAnswer, useAskSettlementDraw } from "./lib/ask-answer";
import { WorkerDesk, type DeskSession } from "./desk/worker-desk";
import { NEW_WORKER_DESK, NewWorkerDesk } from "./new-worker";
import { DraftBar, defaultWorkspaceOf, draftSessionOf, draftWorkspaceOf, letDraftGo, restDraft, reviveDraft, slotOf, workspaceWire, type DraftWorkspace } from "./intake";
import { slotFromDisplayName } from "./lib/worker-identity";
import type { WorkerDone } from "./view-model-rows";


const draftShowings = new Map<string, number>();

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

export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	return props.staged === NEW_WORKER_DESK ? <NewWorkerDesk {...props} /> : <SessionDeskOf {...props} />;
}

function SessionDeskOf(props: DeskProps<WorkerRegion, WorkerCard>) {
	const { draw, sessions } = props;
	useAskSettlementDraw(draw, sessions);
	useDraftPresence(props);
	const dispatchRef = useRef(props.dispatch);
	dispatchRef.current = props.dispatch;
	const WorkerConversation = useMemo<DeskProps<WorkerRegion, WorkerCard>["Conversation"]>(() => {
		const Base = props.Conversation;
		return ({ sessionId, ...conversationProps }) => (
			<Base
				{...conversationProps}
				sessionId={sessionId}
				onPrompt={async ({ message, attachments, delivery, invocationId }) => {
					await dispatchRef.current("replyToWorker", {
						workerId: sessionId,
						text: message,
						...(attachments === undefined || attachments.length === 0 ? {} : { attachments }),
						delivery,
						...(invocationId === undefined ? {} : { invocationId }),
					});
				}}
			/>
		);
	}, [props.Conversation]);
	const files = draw?.files ?? {};
	const crumb = (session: DeskSession, label: string | undefined): string => `Worker · ${session.machine}${label === undefined ? "" : ` · ${label}`}`;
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

function DraftHead({ session, draw, sessions, dispatch, stage }: {
	readonly session: DeskSession;
	readonly draw: WorkerRegion | null;
	readonly sessions: DeskProps<WorkerRegion, WorkerCard>["sessions"];
	readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"];
	readonly stage: DeskProps<WorkerRegion, WorkerCard>["stage"];
}) {
	const mintId = useMintId();
	const slot = slotFromDisplayName(session.displayName) ?? null;
	const drafted = draw?.drafts?.find((candidate) => candidate.slot === slot)?.workspace;
	const standing = drafted === undefined ? defaultWorkspaceOf(draw) : draftWorkspaceOf(drafted);
	const [chosen, setChosen] = useState<DraftWorkspace | null>(null);
	const [pending, setPending] = useState<string | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const next = draftSessionOf(sessions, pending);
	useEffect(() => {
		if (next === undefined) return;
		stage.open(sessionKey(next.id), "replace");
		if (slot !== null) letDraftGo(dispatch, slot);
	}, [next?.id]);
	const choose = async (workspace: DraftWorkspace) => {
		setChosen(workspace);
		setRefusal(null);
		try {
			const answer = await dispatch("prestart", { requestId: mintId(), workspace: workspaceWire(workspace) });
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
	return <DraftBar workspace={chosen ?? standing} repositories={draw?.repositories ?? []} onChoose={(workspace) => void choose(workspace)} onDiscard={discard} refusal={refusal} />;
}

function WorkerChatAsk({ sessionId, epoch, name, question, ask, dispatch }: {
	readonly sessionId: string;
	readonly epoch?: number;
	readonly name: string;
	readonly question: string;
	readonly ask: ReturnType<typeof shapeOf>;
	readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"];
}) {
	const [refusal, setRefusal] = useState<string | null>(null);
	return <div data-worker-chat-ask="" role="group" aria-label={`Question from ${name}`} className="mx-3 mt-2 flex min-w-0 flex-col gap-2 border-t border-line px-3 py-2">
		<div className="flex items-center gap-2"><StateDot state="needs" /><span className="text-meta font-medium text-ink">Asks you</span></div>
		<p className="m-0 whitespace-pre-wrap text-prose text-ink [overflow-wrap:anywhere]">{question}</p>
		<AskAnswer ask={ask} sessionId={sessionId} epoch={epoch} dispatch={dispatch} onOpen={() => {}} onRefusal={setRefusal} full />
		{refusal === null ? null : <p role="alert" className="m-0 text-note text-red">{refusal}</p>}
	</div>;
}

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
		<div data-done-ask="" className="mx-3 mt-2 flex flex-col gap-2 border-t border-line px-3 py-2">
			<div className="flex items-center gap-2">
				<StateDot state="needs" />
				<span className="text-row-title font-semibold text-ink">done{done.pr === null ? "" : ` · PR #${done.pr}`} · your call</span>
				<span className="ml-auto"><Press kind="quiet" size="sm" icon="x" busy={busy === "close"} onClick={() => void press("close", "closeDone", { sessionId })}>Close</Press></span>
			</div>
			<p className="m-0 text-meta text-ink">{done.summary}</p>
			{done.pr === null ? null : (
				<div className="flex flex-wrap items-center gap-2">
					<Press kind="primary" size="comfortable" icon="eye" busy={busy === "babysit"} onClick={() => void press("babysit", "babysit", { pr: done.pr, sessionId })}>Babysit #{done.pr} here</Press>
					<span className="text-note text-muted">Babysit keeps this session on #{done.pr}, compacted and moved into Pull Requests.</span>
				</div>
			)}
			{refusal === null ? null : <span role="alert" className="text-note text-red">{refusal}</span>}
		</div>
	);
}

function WorkersToolBody(props: ConversationToolBodyProps) {
  return <FileCueBody {...props} Next={PiConversationToolBody} />
}
export const conversation = { Tool: PiConversationTool, ToolBody: WorkersToolBody }
