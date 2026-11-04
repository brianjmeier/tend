import { access } from "node:fs/promises";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { settingsOf } from "./lib/prs-settings";
import { createPrsStation } from "./lib/pr-station/station";
import { REVIEWERS } from "./lib/pr-station/side";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);

export default createPrsStation(REVIEWERS, profile, { ...settingsOf(REVIEWERS.name, process.env, profile.identity.login, profile.repositories.catalog, profile.models.guided, EXAMPLE_WORKFLOW_SETTINGS.firstLine), leadLadder: EXAMPLE_WORKFLOW_SETTINGS.leadLadder, firstLine: EXAMPLE_WORKFLOW_SETTINGS.firstLine }, {
	now: io.clock.now,
	environment: process.env,
	sleep: io.wait,
	random: Math.random,
	checkoutExists: (path) => access(path).then(() => true, () => false),
});
