import { prStationOf } from "./lib/pr-station/entry";
import { FIXERS } from "./lib/pr-station/side";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

export default prStationOf(FIXERS, EXAMPLE_WORKFLOW_SETTINGS, process.env);
