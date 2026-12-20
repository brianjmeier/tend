import type { RecentModel } from "../../../packages/protocol/src/index";
import type { AskAgain, PickerHost, Recents } from "../src/kit/route-picker";

export const TEST_VIEWER = { timeZone: "UTC", locale: "en-US" } as const;

export const heldRecents = (
  recent: readonly RecentModel[],
  noted: RecentModel[],
): Recents => ({
  read: async () => recent,
  note: (model) => {
    noted.push(model);
  },
});

export const NEVER_ASKED: AskAgain = () => {
  throw new Error("this test never asks a program for its models again");
};

export const pickerHost = (
  recents: Recents,
  askAgain: AskAgain,
): PickerHost => ({ recents, askAgain });

export const UNSAID = {
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
} as const;
