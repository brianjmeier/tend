import { PERSON, placeWordsOf } from "../../../../packages/protocol/src/index";
import { staysWords } from "../../../../packages/view/src/fill";
import type { Tendies } from "../tendies/index";
import { decidedBy, type Source } from "./index";

export const deletionsProposed =
  (roster: Pick<Tendies, "archived" | "forget" | "dropDeletion">): Source =>
  async (tendy) =>
    roster.archived().flatMap((line) =>
      line.deletion === null || line.deletion.by !== tendy
        ? []
        : [
            {
              question: `Delete ${line.name} for good?\n${line.deletion.why}`,
              yes: {
                label: "Delete",
                consequence: staysWords(
                  line.leaves,
                  placeWordsOf(line.machine),
                ),
              },
              no: {
                label: "Keep",
                consequence: `${line.name} stays in the archive.`,
              },
              generation: null,
              tells: true,
              settings: null,
              decide: async (yes: boolean) =>
                decidedBy(
                  yes
                    ? await roster.forget(line.id, PERSON)
                    : await roster.dropDeletion(line.id, PERSON),
                ),
            },
          ],
    );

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
