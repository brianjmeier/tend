import { EmptyState, Press, sessionOfKey, useStationView, type DeskProps } from "tend/kit";
import { SessionBoardDesk } from "./lib/session-board-desk";
import { Desk as PrsDesk } from "./lib/pr-station/region";
export { default, present } from "./lib/pr-station/region";

function SessionDesk({ id, Conversation, Boards, rememberDesk, stage }: { readonly id: string; readonly Conversation: DeskProps["Conversation"]; readonly Boards: DeskProps["Boards"]; readonly rememberDesk: DeskProps["rememberDesk"]; readonly stage: DeskProps["stage"] }) {
	const board = useStationView();
	const session = board.sessions.find((candidate) => candidate.id === id);
	if (session === undefined) {
		return (
			<EmptyState icon="users" verb={<Press kind="quiet" size="sm" onClick={() => stage.close()}>Back to the board</Press>}>
				This worker is no longer on the board
			</EmptyState>
		);
	}
	return <SessionBoardDesk session={session} label={session.displayName} head={null} Conversation={Conversation} Boards={Boards} rememberDesk={rememberDesk} />;
}

export function Desk(props: Parameters<typeof PrsDesk>[0]) {
	const staged = sessionOfKey(props.staged);
	if (staged !== null) return <SessionDesk id={staged} Conversation={props.Conversation} Boards={props.Boards} rememberDesk={props.rememberDesk} stage={props.stage} />;
	return <PrsDesk {...props} />;
}
