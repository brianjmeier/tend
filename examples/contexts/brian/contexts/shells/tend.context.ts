import { createWorkflowProfile } from "./lib/workflow-profile";
import { createShellsContext } from "./context";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default createShellsContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS));
