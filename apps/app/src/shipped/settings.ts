import { lines } from "../../../../packages/kit/src/part";

export const SETTINGS = lines(
  'root = Stack("stack", [SettingsPage([signins, secrets, safety, gardens, machines, phone, look, updates])])',
  "signins = SignInsSection()",
  "secrets = SecretsSection()",
  "safety = SafetySection()",
  "gardens = GardensSection()",
  "machines = MachinesSection()",
  "phone = PhoneSection()",
  "look = LookSection()",
  "updates = UpdatesSection()",
);

export const MACHINE_SETTINGS = lines(
  'root = Stack("stack", [SettingsPage([machines])])',
  "machines = MachinesSection()",
);
