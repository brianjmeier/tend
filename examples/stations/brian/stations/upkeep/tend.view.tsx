import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";

import { ReportHead } from "./desk";
import { SessionBoardDesk } from "./lib/session-board-desk";
import { caseOfSession, type UpkeepDraw } from "./view";
export { default, present } from "./region";

export function Desk(props: DeskProps<UpkeepDraw>) {
	const board = useStationView();
	const staged = sessionOfKey(props.staged);
	const session = staged === null ? undefined : board.sessions.find((candidate) => candidate.id === staged);
	if (session === undefined) {
		return (
			<EmptyState icon="users" verb={<Press kind="quiet" size="sm" icon="back" onClick={() => props.stage.close()}>Back to the reports</Press>}>
				This uplifter is no longer on the board
			</EmptyState>
		);
	}
	const drawn = props.draw === null ? null : caseOfSession(props.draw, session.id);
	const head = drawn === null ? null : <ReportHead drawn={drawn} dispatch={props.dispatch} back={() => props.stage.close()} />;
	return <SessionBoardDesk session={session} label={session.displayName} head={head} Conversation={props.Conversation} Boards={props.Boards} rememberDesk={props.rememberDesk} />;
}
