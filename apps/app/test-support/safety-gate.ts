import {
  SettingId,
  type Json,
  type ListedSetting,
} from "../../../packages/protocol/src/index";

export const safetyGate = (
  value: Json,
  critical: string | null,
): ListedSetting => ({
  setting: {
    id: SettingId.spelled("gate.safety"),
    path: [],
    label: "Safety",
    value,
    control: {
      kind: "gate",
      options: [
        { value: "reviewing", words: "Reviews each call" },
        { value: "yolo", words: "Lets every call through" },
      ],
    },
  },
  heading: "Tend",
  job: "safety",
  chosen: true,
  from: { kind: "default" },
  above: { kind: "default" },
  critical,
  aboveValue: "reviewing",
  default: "reviewing",
  items: null,
});
