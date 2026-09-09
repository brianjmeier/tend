import selection from "./profile/selection.json";

import { profileSelectionOf } from "./lib/profile-display";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { createWorkersContext } from "./context";

export default createWorkersContext(createWorkflowProfile(profileSelectionOf(selection)));
