import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";

import { FixHead, ReportHead } from "./desk";
import { SessionBoardDesk } from "./lib/session-board-desk";
import { caseOfSession, stationOfSession, type UpkeepDraw } from "./view";
export { default, present } from "./region";

const headOf = (props: DeskProps<UpkeepDraw>, session: string) => {
	if (props.draw === null) return null;
	const drawn = caseOfSession(props.draw, session);
	if (drawn !== null) return <ReportHead drawn={drawn} dispatch={props.dispatch} back={() => props.stage.close()} />;
	const fixing = stationOfSession(props.draw, session);
	return fixing === null ? null : <FixHead row={fixing} dispatch={props.dispatch} back={() => props.stage.close()} />;
};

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
	const head = headOf(props, session.id);
	return <SessionBoardDesk session={session} label={session.displayName} head={head} Conversation={props.Conversation} Boards={props.Boards} rememberDesk={props.rememberDesk} />;
}
