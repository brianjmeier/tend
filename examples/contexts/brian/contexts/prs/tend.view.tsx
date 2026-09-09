import type { ContextPresenter, RegionProps } from "tend/kit";

import selection from "./profile/selection.json";
import { profileConfigurationKey, profileSelectionOf } from "./lib/profile-display";

import type { PrsBoard } from "./controller";
import type { WorkerCard } from "./lib/worker-delegation";
import SoloPrsView, { isSoloPrsDraw, presentSoloPrs } from "./solo/view";
import TeamPrsView, { Desk as TeamPrsDesk, present as presentTeamPrs } from "./team.view";

type TeamProps = RegionProps<PrsBoard, WorkerCard>;
type SoloProps = Parameters<typeof SoloPrsView>[0];

const isSoloProps = (props: TeamProps | SoloProps): props is SoloProps => isSoloPrsDraw(props.draw);

export default function PrsView(props: TeamProps | SoloProps) {
	return isSoloProps(props) ? <SoloPrsView {...props} /> : <TeamPrsView {...props} />;
}

export function Desk(props: Parameters<typeof TeamPrsDesk>[0] | SoloProps) {
	return isSoloProps(props) ? <SoloPrsView {...props} /> : <TeamPrsDesk {...props} />;
}

const configurationKey = profileConfigurationKey(profileSelectionOf(selection));

export const present: ContextPresenter = (props) => ({
	...(isSoloPrsDraw(props.draw) ? presentSoloPrs(props) : presentTeamPrs(props)),
	configurationKey,
});
