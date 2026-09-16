import { EmptyState, Press, sessionOfKey, useContextView, type DeskProps } from "tend/kit";
import { Desk as FindingDesk } from "./region";
export { default, present } from "./region";

/**
 * A worker on the desk (DK-09): every way into a session lands on its own
 * context's desk, and this context's desks are keyed by finding id, so a
 * key naming a session gets that worker's conversation — the run's worker
 * from the run row, a finding's discussion from Discuss — rather than a
 * staged finding that does not exist.
 */
function WorkerDesk({ id, Conversation, stage }: { readonly id: string; readonly Conversation: DeskProps["Conversation"]; readonly stage: DeskProps["stage"] }) {
	const board = useContextView();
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
			<Conversation sessionId={session.id} />
		</div>
	);
}

export function Desk(props: Parameters<typeof FindingDesk>[0]) {
	const staged = sessionOfKey(props.staged);
	if (staged !== null) return <WorkerDesk id={staged} Conversation={props.Conversation} stage={props.stage} />;
	return <FindingDesk {...props} />;
}
