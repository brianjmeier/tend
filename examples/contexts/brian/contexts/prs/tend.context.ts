import selection from "./profile/selection.json";

import { profileSelectionOf } from "./lib/profile-display";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { createSoloPrsContext } from "./solo/context";
import { createTeamPrsContext } from "./team.context";

const contextFactories = {
	team: createTeamPrsContext,
	solo: createSoloPrsContext,
} as const;

const profile = createWorkflowProfile(profileSelectionOf(selection));

export default contextFactories[profile.prs.kind](profile);
