import { access } from "node:fs/promises";
import { realStationIo } from "../station-io";
import { createWorkflowProfile } from "../workflow-profile";
import { settingsOf, type PrStationChoices } from "../prs-settings";
import type { WorkflowSettings } from "../workflow-settings";
import { createPrsStation } from "./station";
import type { PrSide } from "./side";

export const prStationOf = (side: PrSide, setup: WorkflowSettings & PrStationChoices, environment: Readonly<Record<string, string | undefined>>) => {
	const io = realStationIo(environment);
	const profile = createWorkflowProfile(setup, io);
	return createPrsStation(side, profile, { ...settingsOf(side.name, environment, profile.identity.login, profile.repositories.catalog, profile.models.guided, setup.firstLine), leadLadder: setup.leadLadder }, {
		now: io.clock.now,
		environment,
		sleep: io.wait,
		random: Math.random,
		checkoutExists: (path) => access(path).then(() => true, () => false),
	});
};
