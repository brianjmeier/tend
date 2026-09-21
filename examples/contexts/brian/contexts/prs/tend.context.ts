import { createWorkflowProfile } from "./lib/workflow-profile";
import { createPrsContext } from "./context";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default createPrsContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS));
