import {
  SettingId,
  type Control,
  type Json,
  type ListControl,
  type ListedSetting,
  tendJobListed,
} from "../../../packages/protocol/src/index";

const NAMED: ListControl = {
  kind: "list",
  titledBy: "name",
  shows: [],
  starts: { name: "" },
  fields: [],
};

const kept = (
  id: string,
  label: string,
  control: Control,
  value: Json,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value, control },
  heading: "Tend",
  job: tendJobListed("models"),
  chosen: true,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: value,
  default: value,
  items: null,
});

export const HOME_RUNS: readonly ListedSetting[] = [
  kept("programs", "Programs", { kind: "programs", list: NAMED }, [
    {
      name: "pi",
      kind: "pi",
      machine: "local",
      executable: "/opt/pi",
      on: true,
    },
  ]),
  kept("models.defaults", "Default models", { ...NAMED, titledBy: "role" }, []),
];
