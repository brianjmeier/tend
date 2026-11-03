import { join } from "node:path";

import { leaseBookPath, pushLogPath, reviewerPeoplePath } from "./lib/lease-paths";
import type { SafetySettings } from "./station";
import { stateRoot } from "./lib/private-state";
import { BRIAN_WORKING_HOURS } from "./lib/working-hours";

export const settingsOf = (environment: Readonly<Record<string, string | undefined>>): SafetySettings => {
	const home = environment.HOME;
	if (home === undefined || home === "") throw new Error("Safety needs HOME to find the shared rules file.");
	return {
		home,
		rulesPath: environment.SAFETY_RULES_PATH ?? join(home, ".pi", "agent", "permissions.json"),
		policyPath: environment.SAFETY_POLICY_PATH ?? join(home, ".pi", "agent", "agents", "permission-reviewer.md"),
		leaseBookPath: leaseBookPath(environment),
		pushLogPath: pushLogPath(environment),
		reviewerPeoplePath: reviewerPeoplePath(environment),
		decisionsPath: stateRoot(environment, "safety", "decisions.json"),
		outageAlertMs: 15 * 60_000,
		workingHours: BRIAN_WORKING_HOURS,
	};
};
