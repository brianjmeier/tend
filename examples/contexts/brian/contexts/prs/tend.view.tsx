import { EmptyState, Press, sessionOfKey, useContextView, type ContextPresenter, type DeskProps, type RegionProps } from "tend/kit";

import selection from "./profile/selection.json";
import { profileConfigurationKey, profileSelectionOf } from "./lib/profile-display";

import type { PrsBoard } from "./controller";
import type { WorkerCard } from "./lib/worker-delegation";
import SoloPrsView, { Desk as SoloPrsDesk, isSoloPrsDraw, presentSoloPrs } from "./solo/view";
import TeamPrsView, { Desk as TeamPrsDesk, present as presentTeamPrs } from "./team.view";

type TeamProps = RegionProps<PrsBoard, WorkerCard>;
type SoloProps = Parameters<typeof SoloPrsView>[0];

const isSoloProps = (props: TeamProps | SoloProps): props is SoloProps => isSoloPrsDraw(props.draw);

export default function PrsView(props: TeamProps | SoloProps) {
	return isSoloProps(props) ? <SoloPrsView {...props} /> : <TeamPrsView {...props} />;
}

/**
 * A lane's worker on the desk (DK-09): every way into a session lands on
 * its own context's desk, and this context's desks are keyed by PR number,
 * so a key naming a session gets that worker's conversation rather than a
 * staged PR that does not exist.
 */
function WorkerDesk({ id, Conversation, stage }: { readonly id: string; readonly Conversation: DeskProps["Conversation"]; readonly stage: DeskProps["stage"] }) {
	const board = useContextView();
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

export function Desk(props: Parameters<typeof TeamPrsDesk>[0] | Parameters<typeof SoloPrsDesk>[0]) {
	const staged = "staged" in props ? sessionOfKey(props.staged) : null;
	if (staged !== null && "Conversation" in props) return <WorkerDesk id={staged} Conversation={props.Conversation} stage={props.stage} />;
	return isSoloPrsDraw(props.draw) ? <SoloPrsDesk {...props as Parameters<typeof SoloPrsDesk>[0]} /> : <TeamPrsDesk {...props as Parameters<typeof TeamPrsDesk>[0]} />;
}

const configurationKey = profileConfigurationKey(profileSelectionOf(selection));

export const present: ContextPresenter = (props) => ({
	...(isSoloPrsDraw(props.draw) ? presentSoloPrs(props) : presentTeamPrs(props)),
	configurationKey,
});
