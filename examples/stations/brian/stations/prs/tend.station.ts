import { access } from "node:fs/promises";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { settingsOf } from "./lib/prs-settings";
import { createPrsStation } from "./lib/pr-station/station";
import { UNSPLIT } from "./lib/pr-station/testing/side";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);

export default createPrsStation(UNSPLIT, profile, settingsOf(UNSPLIT.name, process.env, profile.identity.login, profile.repositories.catalog, profile.models.guided), {
	now: io.clock.now,
	environment: process.env,
	sleep: io.wait,
	random: Math.random,
	checkoutExists: (path) => access(path).then(() => true, () => false),
});
