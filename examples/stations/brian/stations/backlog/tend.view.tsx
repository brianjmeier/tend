import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";
import { Desk as BacklogDesk } from "./region";
export { default, present } from "./region";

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
