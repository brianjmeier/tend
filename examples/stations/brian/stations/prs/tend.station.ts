import { createWorkflowProfile } from "./lib/workflow-profile";
import { createPrsStation } from "./station";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default createPrsStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS));
