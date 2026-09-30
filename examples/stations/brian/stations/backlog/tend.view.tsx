import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";
import { Desk as BacklogDesk } from "./region";
export { default, present } from "./region";

/**
 * A lane's worker on the desk (DK-09): every way into a session lands on
 * its own station's desk, and this station's desks are keyed by ticket id,
 * so a key naming a session gets that worker's conversation rather than a
 * staged ticket that does not exist.
 */
function WorkerDesk({ id, Conversation, stage }: { readonly id: string; readonly Conversation: DeskProps["Conversation"]; readonly stage: DeskProps["stage"] }) {
	const board = useStationView();
	const session = board.sessions.find((candidate) => candidate.id === id);
	if (session === undefined) {
		return (
			<EmptyState icon="users" verb={<Press kind="quiet" size="sm" onClick={() => stage.close()}>Back to the board</Press>}>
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

export function Desk(props: Parameters<typeof BacklogDesk>[0]) {
	const staged = sessionOfKey(props.staged);
	if (staged !== null) return <WorkerDesk id={staged} Conversation={props.Conversation} stage={props.stage} />;
	return <BacklogDesk {...props} />;
}
