import { repositoriesOf } from "./lib/managed-repositories";
import { EXAMPLE_WORKFLOW_SETTINGS, type WorkflowSettings } from "./lib/workflow-settings";

/** The Work bundle's intake choices. */
export function workerIntakeProfile(settings: WorkflowSettings = EXAMPLE_WORKFLOW_SETTINGS) {
	const names = Object.keys(repositoriesOf(settings.repositories));
	return { machine: settings.machine, repository: names[0], repositories: names };
}
