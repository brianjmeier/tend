// regions.tsx — a PR's desk standing in the desk's own resizable row: the PR conversation's board under the PR's live strip, beside one region holding what the PR needs now — the call where one waits, else its facts and verbs — with the conversation under it; the sizes remembered beside that conversation as a Worker's desk remembers its own. Imports memory, view, strip, lib/desk-arrangement, lib/desk-standing.

import type { ReactNode } from "react";
import { type BoardFocus, cx, type DeskProps, type DeskRegion, EmptyState, RegionRow, type TendBoardSession, useNonceRequest, useScreen } from "tend/kit";

import { FIRST_DESK, openInArrangement, type DeskArrangement, type DeskCapacity } from "./lib/desk-arrangement";
import { useDeskStanding } from "./lib/desk-standing";
import { PR_BOARD } from "./memory";
import { PrStrip } from "./strip";
import type { Decision, PrReading, Row } from "./view";

/** The desk's two regions on its first open: the board at the share a Worker's board opens at, beside what the PR needs. */
const PR_FIRST: DeskArrangement = openInArrangement(FIRST_DESK, "board");
const PR_CAPACITY: DeskCapacity = { board: true, chat: true };
const PR_MIN = { board: 560, chat: 360 } as const;
const PR_MIN_BLOCK = { board: 240, chat: 320 } as const;

/** Where the PR's board stands: on its conversation, on one the PR remembers that left the board, or on none yet. */
export type BoardOwner = { kind: "conversation"; session: TendBoardSession } | { kind: "gone" } | { kind: "none" };

/** Frames a section of the board, by its shape id; null where no board is shown. */
export type SeeOnBoard = ((shape: string) => void) | null;

type PrRegionsProps = {
	readonly row: Row;
	readonly decision: Decision | null;
	readonly reading: PrReading | null;
	readonly owner: BoardOwner;
	readonly Conversation: DeskProps["Conversation"];
	readonly Boards: DeskProps["Boards"];
	readonly rememberDesk: DeskProps["rememberDesk"];
	/** What the PR needs now, its name on the region: the call, or the facts and verbs. */
	readonly name: string;
	readonly side: (seeOnBoard: SeeOnBoard) => ReactNode;
	/** What stands at the side's foot where no conversation does: the composer that starts one. */
	readonly foot: ReactNode;
};

/** A PR's desk: the board region and the side region, sized by the desk's own divider and remembered beside the PR's conversation. */
export function PrRegions(props: PrRegionsProps) {
	const session = props.owner.kind === "conversation" ? props.owner.session.id : props.owner.kind;
	return <Regions key={`${props.row.number}:${session}`} {...props} />;
}

function BoardColumn({ owner, Boards, focus }: { readonly owner: BoardOwner; readonly Boards: DeskProps["Boards"]; readonly focus: BoardFocus | null }) {
	if (Boards === undefined) return <EmptyState icon="shapes">The board cannot open here</EmptyState>;
	if (owner.kind === "gone") return <EmptyState icon="shapes">The worker's conversation is gone, and its board with it</EmptyState>;
	if (owner.kind === "none") return <EmptyState icon="shapes">No worker on this PR yet, so no board</EmptyState>;
	return <Boards address={{ session: owner.session.id }} boardId={PR_BOARD} focus={focus} />;
}

const revisionOf = (session: TendBoardSession): number => (session.conversation === undefined ? 0 : session.conversation.revision);

function Regions({ row, decision, reading, owner, Conversation, Boards, rememberDesk, name, side, foot }: PrRegionsProps) {
	const [focus, askFocus] = useNonceRequest<Omit<BoardFocus, "nonce">>();
	const screen = useScreen();
	const conversation = owner.kind === "conversation" ? owner.session : null;
	const standing = useDeskStanding({
		remembered: conversation === null ? undefined : conversation.desk,
		first: PR_FIRST,
		revision: conversation === null ? 0 : revisionOf(conversation),
		capacity: PR_CAPACITY,
		given: undefined,
		onArrangement: undefined,
		rememberDesk: conversation === null || rememberDesk === undefined ? undefined : (bytes) => rememberDesk(conversation.id, bytes),
		tablet: screen.kind === "tablet",
	});
	const seeOnBoard: SeeOnBoard = Boards === undefined || conversation === null ? null : (shape) => askFocus({ shape, element: null });
	const regions: readonly DeskRegion[] = [
		{
			key: "board",
			name: "Board",
			icon: "shapes",
			min: PR_MIN.board,
			minBlock: PR_MIN_BLOCK.board,
			node: (
				<div data-pr-board={conversation === null ? "" : conversation.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
					{reading === null ? null : <PrStrip row={row} decision={decision} reading={reading} />}
					<div className="flex min-h-0 min-w-0 flex-1 flex-col">
						<BoardColumn owner={owner} Boards={Boards} focus={focus} />
					</div>
				</div>
			),
		},
		{
			key: "chat",
			name,
			icon: "leaf",
			min: PR_MIN.chat,
			minBlock: PR_MIN_BLOCK.chat,
			...(standing.chatActivity ? { dot: "unread" as const } : {}),
			node: (
				<aside aria-label={`${name} and conversation`} className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
					<div className={cx("overflow-y-auto", conversation === null ? "min-h-0 flex-1" : "max-h-[60%] flex-none")}>{side(seeOnBoard)}</div>
					{conversation === null ? foot : (
						<div className="flex min-h-0 flex-1 flex-col border-t border-line">
							<Conversation key={conversation.id} sessionId={conversation.id} />
						</div>
					)}
				</aside>
			),
		},
	];
	return (
		<div data-pr-desk={row.number} data-held-desk={decision === null ? undefined : row.number} className="flex min-h-0 min-w-0 flex-1 flex-col">
			<RegionRow label="PR desk regions" touch={screen.touch} stacked={screen.kind === "phone"} regions={regions} layout={standing.regions} onLayout={standing.arrange} />
		</div>
	);
}
