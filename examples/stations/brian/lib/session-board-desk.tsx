import type { ReactNode } from "react";
import { type DeskProps, type DeskRegion, EmptyState, RegionRow, useScreen } from "tend/kit";

import { FIRST_DESK, openInArrangement } from "./desk-arrangement";
import { useDeskStanding } from "./desk-standing";

const SESSION_FIRST = openInArrangement(FIRST_DESK, "board");
const SESSION_CAPACITY = { board: true, chat: true } as const;
const SESSION_MIN = { board: 560, chat: 360 } as const;
const SESSION_MIN_BLOCK = { board: 240, chat: 320 } as const;

type DeskSession = DeskProps["sessions"][number];

export function SessionBoardDesk({ session, label, head, Conversation, Boards, rememberDesk }: {
	readonly session: DeskSession;
	readonly label: string;
	readonly head: ReactNode;
	readonly Conversation: DeskProps["Conversation"];
	readonly Boards: DeskProps["Boards"];
	readonly rememberDesk: DeskProps["rememberDesk"];
}) {
	const screen = useScreen();
	const standing = useDeskStanding({
		remembered: session.desk,
		first: SESSION_FIRST,
		revision: session.conversation?.revision ?? 0,
		capacity: SESSION_CAPACITY,
		given: undefined,
		onArrangement: undefined,
		rememberDesk: rememberDesk === undefined ? undefined : (bytes) => rememberDesk(session.id, bytes),
		tablet: screen.kind === "tablet",
	});
	const regions: readonly DeskRegion[] = [
		{
			key: "board",
			name: "Board",
			icon: "shapes",
			min: SESSION_MIN.board,
			minBlock: SESSION_MIN_BLOCK.board,
			node: (
				<div data-session-board={session.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
					{Boards === undefined ? <EmptyState icon="shapes">The board cannot open here</EmptyState> : <Boards address={{ session: session.id }} focus={null} />}
				</div>
			),
		},
		{
			key: "chat",
			name: label,
			icon: "leaf",
			min: SESSION_MIN.chat,
			minBlock: SESSION_MIN_BLOCK.chat,
			...(standing.chatActivity ? { dot: "unread" as const } : {}),
			node: (
				<aside aria-label={`${label} conversation`} className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
					<Conversation key={session.id} sessionId={session.id} head={head} />
				</aside>
			),
		},
	];
	return (
		<div data-session-desk={session.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
			<RegionRow label={`${label} regions`} touch={screen.touch} stacked={screen.kind === "phone"} regions={regions} layout={standing.regions} onLayout={standing.arrange} />
		</div>
	);
}
