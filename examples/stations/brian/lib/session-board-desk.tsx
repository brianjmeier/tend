import type { ReactNode } from "react";
import { Desk, type DeskProps, EmptyState } from "tend/kit";

type DeskSession = DeskProps["sessions"][number];

export function SessionBoardDesk({ session, label, head, Conversation, Boards, rememberDesk }: {
	readonly session: DeskSession;
	readonly label: string;
	readonly head: ReactNode;
	readonly Conversation: DeskProps["Conversation"];
	readonly Boards: DeskProps["Boards"];
	readonly rememberDesk: DeskProps["rememberDesk"];
}) {
	return <Desk
		label={label}
		sessionId={session.id}
		remembered={session.desk}
		revision={session.conversation?.revision}
		onRemember={bytes => rememberDesk?.(session.id, bytes)}
		board={<div data-session-board={session.id} className="flex min-h-0 min-w-0 flex-1 flex-col">{Boards === undefined ? <EmptyState icon="shapes">The board cannot open here</EmptyState> : <Boards address={{ session: session.id }} focus={null} />}</div>}
		chat={<aside aria-label={`${label} conversation`} className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface"><Conversation key={session.id} sessionId={session.id} head={head} /></aside>}
	/>;
}
