import { prStationOf } from "./lib/pr-station/entry";
import { REVIEWERS } from "./lib/pr-station/side";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default prStationOf(REVIEWERS, EXAMPLE_WORKFLOW_SETTINGS, process.env);
