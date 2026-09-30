import { createWorkflowProfile } from "./lib/workflow-profile";
import { createShellsStation } from "./station";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default createShellsStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS));
