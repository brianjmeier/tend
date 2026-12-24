import { PERSON } from "../../../../packages/protocol/src/index";
import type { Tendies } from "../tendies/index";
import { decidedBy, type Source } from "./index";

export const namesProposed =
  (roster: Pick<Tendies, "namesProposed" | "keepName" | "dropName">): Source =>
  async (tendy) =>
    roster
      .namesProposed()
      .filter((one) => one.tendy === tendy)
      .map((one) => ({
        question: `Rename ${one.name} to “${one.proposed}”?`,
        yes: { label: "Rename", consequence: `It goes by “${one.proposed}”.` },
        no: { label: "Keep the name", consequence: `It stays ${one.name}.` },
        generation: null,
        tells: true,
        settings: null,
        decide: async (yes: boolean) =>
          decidedBy(
            yes
              ? await roster.keepName(one.tendy, PERSON)
              : await roster.dropName(one.tendy, PERSON),
          ),
      }));
