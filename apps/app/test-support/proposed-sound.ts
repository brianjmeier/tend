import {
  SettingId,
  type Question,
  type TendyId,
} from "../../../packages/protocol/src/index";

export const proposedSound = (
  question: Question,
  garden: TendyId,
): Question => ({
  ...question,
  options: ["Save", "Drop"].map((label) => ({
    label,
    consequence: "It stands as you leave it.",
    lean: false,
    whole: null,
  })),
  settings: {
    kind: "garden",
    garden,
    rows: [
      {
        kind: "setting",
        id: SettingId.spelled("agents.sound"),
        value: true,
        now: "Off",
        says: null,
      },
    ],
  },
});
