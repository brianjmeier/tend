import {
  doneLeaving,
  movedSettingLine,
  plainShowing,
  type Answer,
  type MovedSetting,
  type Showing,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import { thrownWords } from "../../../../packages/world/src/index";

export type GoesByOthers = {
  readonly garden: TendyId;
  readonly called: string;
  readonly changes: readonly MovedSetting[];
};

/** Tells each garden that goes by other settings since one ended. The end is done by then, so what cannot be shown there is said with it. */
export const toldSince = async (
  answer: Answer,
  ended: { readonly tendy: TendyId; readonly name: string },
  moved: readonly GoesByOthers[],
  show: (garden: TendyId, look: Showing) => Promise<Answer>,
): Promise<Answer> => {
  if (answer.kind === "refused") return answer;
  const untold: string[] = [];
  for (const { garden, called, changes } of moved) {
    const title = `${called} runs under other settings since ${ended.name} ended.`;
    const lines = changes.map(movedSettingLine).join("\n");
    const shown = await show(
      garden,
      plainShowing(`settings-since-${ended.tendy}`, title, lines),
    ).catch((error: unknown) => refused("unreachable", thrownWords(error)));
    if (shown.kind === "refused") untold.push(`${title}\n${lines}`);
  }
  return doneLeaving(answer, untold.length === 0 ? null : untold.join("\n\n"));
};
