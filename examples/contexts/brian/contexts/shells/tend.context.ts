import selection from "./profile/selection.json";

import { profileSelectionOf } from "./lib/profile-display";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { createShellsContext } from "./context";

export default createShellsContext(createWorkflowProfile(profileSelectionOf(selection)));
