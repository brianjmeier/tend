import { useMemo, useRef, useState } from "react";
import { EmptyState, Press, sessionKey, StateDot, type ConversationToolBodyProps, type DeskProps } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import { PiConversationToolBody } from "./conversation-pi";
import { FileCueBody } from "./desk/desk-cue-renderer";
import { messageOf } from "./lib/errors";
import { openAskFrom, shapeOf } from "./lib/asks";
import { AskAnswer, useAskSettlementDraw } from "./lib/ask-answer";
import { WorkerDesk, type DeskSession } from "./desk/worker-desk";
import { planOfKey, recordOf, WorkflowDesk, workflowOfKey, WorkflowPlan } from "./workflows/workflow-panel";
import type { WorkerDone } from "./view-model-rows";

/* ————— the desk: one Worker's files, board and chat (docs/pairing-on-workers.md) ————— */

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
	/* A session's name for the workflow's rows: the board's, else the roster's goal, else the id. */
	const nameOf = (id: string): string => {
		const onBoard = sessions.find((candidate) => candidate.id === id);
		if (onBoard !== undefined && onBoard.displayName.length > 0) return onBoard.displayName;
		return draw?.workers.find((candidate) => candidate.sessionId === id)?.goal ?? id;
	};
	/* A node of a Worker's workflow (workflows design v3 §4): the panel, not a session's desk. */
	if (workflowOfKey(props.staged) !== null) {
		return (
			<WorkflowDesk
				workflows={draw?.workflows}
				sessions={sessions}
				staged={props.staged}
				names={nameOf}
				dispatch={props.dispatch}
				stage={props.stage}
				fold={(message) => (
					<EmptyState icon="shapes" verb={<Press kind="quiet" size="sm" icon="x" onClick={props.stage.close}>Back to the board</Press>}>
						{message}
					</EmptyState>
				)}
			/>
		);
	}
	/* The desk hands the root's label as the tree wears it now — the branch
	   git says, once it has answered — so the crumb never names the branch
	   the clone was cut on after a checkout moved it. */
	const crumb = (session: DeskSession, label: string | undefined): string => `Worker · ${session.machine}${label === undefined ? "" : ` · ${label}`}`;
	/* What is read before the words: the Worker's own word that it is done,
	   whose answer is the person's call, made here. */
	const head = (session: DeskSession) => {
		const worker = draw?.workers.find((candidate) => candidate.sessionId === session.id);
		const ask = openAskFrom(draw?.asks ?? [], session.id);
		const personAsk = ask?.to.kind === "you" ? ask : null;
		if (personAsk === null && worker?.done === undefined) return undefined;
		return <>
			{personAsk === null ? null : <WorkerChatAsk key={personAsk.id} sessionId={session.id} epoch={session.conversation?.epoch} name={session.displayName || session.id} question={personAsk.question} ask={shapeOf(personAsk)} dispatch={props.dispatch} />}
			{worker?.done === undefined ? null : <DoneAsk sessionId={session.id} done={worker.done} dispatch={props.dispatch} />}
		</>;
	};
	/* The desk's plan region (workflows design v4 §2): the Worker's workflow
	   as one unit, when it has one. */
	const plan = (session: DeskSession) => {
		const workflow = recordOf(draw?.workflows, session.id);
		return workflow === null ? undefined : <WorkflowPlan record={workflow} stage={props.stage} names={nameOf} />;
	};
	/* A workflow's row lands on its owner's desk, opened on the plan. */
	const planOwner = planOfKey(props.staged);
	const landing = planOwner === null ? {} : { staged: sessionKey(planOwner), openOn: "plan" };
	return <WorkerDesk {...props} Conversation={WorkerConversation} {...landing} toolBody={WorkersToolBody} draw={draw} sessions={sessions} files={files} reveal={draw?.reveal ?? {}} treeMoved={draw?.treeMoved ?? {}} crumb={crumb} head={head} plan={plan} />;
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
 * summary, then his choices. Clean up ends the session and deletes its clone
 * and its children's, local work included; with a PR, Babysit keeps this very
 * session on the PR — compacted, moved into Pull Requests, watching. A fresh
 * session on the PR is the PRs page's own press: clean up here, Fix there.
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
			<div className="flex flex-wrap items-center gap-2">
				{done.pr === null ? null : (
					<Press kind="primary" size="comfortable" icon="eye" busy={busy === "babysit"} disabled={busy !== null} onClick={() => void press("babysit", "babysit", { pr: done.pr, sessionId })}>Babysit #{done.pr} here</Press>
				)}
				<Press kind="ghost" size="comfortable" icon="archive" busy={busy === "cleanUp"} disabled={busy !== null} onClick={() => void press("cleanUp", "cleanUp", { sessionId })}>Clean up</Press>
				<span className="text-note text-muted">{done.pr === null ? "Clean up ends the session and deletes its clone, its subworkers' too." : `Babysit keeps this session on #${done.pr}, compacted and moved into Pull Requests. Clean up ends it and deletes its clone; for a fresh session on the PR, clean up here and press Fix there.`}</span>
			</div>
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
