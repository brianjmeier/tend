import { lines } from "../../../../packages/kit/src/part";

export const SETTINGS = lines(
  'root = Stack("stack", [SettingsPage([models, safety, pullRequests, gardens, machines, look, toolkits])])',
  'models = JobSection("models")',
  'safety = JobSection("safety")',
  'pullRequests = JobSection("pullRequests")',
  'gardens = JobSection("gardens")',
  'machines = JobSection("machines")',
  'look = JobSection("look")',
  "toolkits = ToolkitJobs()",
);

export const MACHINE_SETTINGS = lines(
  'root = Stack("stack", [SettingsPage([machines])])',
  "machines = MachinesSection()",
);
