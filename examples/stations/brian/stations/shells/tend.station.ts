import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { createShellsStation } from "./station";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);

export default createShellsStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io));
