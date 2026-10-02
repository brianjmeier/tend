import { createWorkflowProfile } from "./lib/workflow-profile";
import { settingsOf } from "./lib/prs-settings";
import { createPrsStation } from "./station";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS);

export default createPrsStation(profile, settingsOf(process.env, profile.identity.login, profile.repositories.catalog), {
	now: Date.now,
	environment: process.env,
	sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
	random: Math.random,
});
