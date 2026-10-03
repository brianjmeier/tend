import type { ReactNode } from "react";
import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";
import { Desk as FindingDesk, FindingHead } from "./desk";
import { stagedFindingOf } from "./view";
export { default, present } from "./region";

function WorkerDesk({ id, head, Conversation, stage }: { readonly id: string; readonly head?: ReactNode; readonly Conversation: DeskProps["Conversation"]; readonly stage: DeskProps["stage"] }) {
	const board = useStationView();
	const session = board.sessions.find((candidate) => candidate.id === id);
	if (session === undefined) {
		return (
			<EmptyState icon="users" verb={<Press kind="quiet" size="sm" icon="x" onClick={() => stage.close()}>Back to the board</Press>}>
				This worker is no longer on the board
			</EmptyState>
		);
	}
	return (
		<div className="flex min-h-0 flex-1 flex-col" data-worker-desk={session.id}>
			<Conversation sessionId={session.id} {...(head === undefined ? {} : { head })} />
		</div>
	);
}

export function Desk(props: Parameters<typeof FindingDesk>[0]) {
	const board = useStationView();
	const staged = sessionOfKey(props.staged);
	if (staged !== null) return <WorkerDesk id={staged} Conversation={props.Conversation} stage={props.stage} />;
	const found = props.draw === null ? null : stagedFindingOf(props.draw, props.staged);
	const discussion = found?.finding.discussion ?? null;
	if (found === null || discussion === null || !board.sessions.some((candidate) => candidate.id === discussion.id)) return <FindingDesk {...props} />;
	return <WorkerDesk id={discussion.id} head={<FindingHead finding={found.finding} run={found.run} />} Conversation={props.Conversation} stage={props.stage} />;
}
