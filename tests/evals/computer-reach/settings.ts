import {
  done,
  doneAll,
  refused,
  type Answer,
  type Json,
  type Toolkit,
} from "tend";
import { SETTINGS_PROPOSED } from "../../../apps/daemon/src/settings/change";
import {
  findScorer,
  type Findable,
} from "../../../packages/view/src/settings-find";

type Row = { readonly findable: Findable; readonly shown: Json };
type Place = "settings" | "roles" | "toolkits";

const CARRY = "roles.carry";
const ONLY_HOME =
  "Only Home can propose an assignment in every garden. Ask Home to add this toolkit.";

/** Home's settings as far as a Gardener needs them to add a toolkit. Finding uses Tend's own scorer, and a proposal waits for the person. */
export const playedSettings = (
  toolkits: readonly Toolkit[],
  roles: readonly string[],
  carried: Json,
) => {
  const rows: readonly (readonly [Place, Row])[] = [
    [
      "settings",
      {
        findable: {
          id: CARRY,
          label: "Each role's toolkits here",
          section: "Roles",
          words: ["Role", "Toolkit"],
        },
        shown: {
          id: CARRY,
          label: "Each role's toolkits here",
          section: "Roles",
          now: carried,
          here: carried,
          takes: "a list of { role, toolkit }",
          critical:
            "it gives a role tools, listeners that run on a clock and sometimes a supervisor over its calls",
        },
      },
    ],
    ...roles.map((id): readonly [Place, Row] => [
      "roles",
      {
        findable: { id, label: id, section: "Roles", words: [] },
        shown: { id, name: id },
      },
    ]),
    ...toolkits
      .filter((one) => !one.base)
      .map(({ id, name, needs }): readonly [Place, Row] => [
        "toolkits",
        {
          findable: { id, label: name, section: "Toolkits", words: [needs] },
          shown: { id, name, needs },
        },
      ]),
  ];
  const read = (find: string | null): Answer => {
    if (find === null)
      return doneAll({
        garden: "Corner Shop",
        sections: [...new Set(rows.map(([, one]) => one.findable.section))].map(
          (section) => ({
            section,
            items: rows
              .filter(([, one]) => one.findable.section === section)
              .map(
                ([
                  ,
                  {
                    findable: { id, label },
                  },
                ]) => ({ id, label }),
              ),
          }),
        ),
      });
    const scored = findScorer(find);
    const found = rows.filter(([, one]) => scored(one.findable) !== null);
    if (found.length === 0)
      return doneAll({
        garden: "Corner Shop",
        find,
        none: `no setting of Corner Shop matches "${find}": nothing here is about it`,
      });
    return doneAll({
      garden: "Corner Shop",
      find,
      ...Object.fromEntries(
        (["settings", "roles", "toolkits"] as const).flatMap((place) => {
          const shown = found.flatMap(([at, one]) =>
            at === place ? [one.shown] : [],
          );
          return shown.length === 0 ? [] : [[place, shown]];
        }),
      ),
    });
  };
  return (call: string, input: Json): Answer | null => {
    if (call === "settings.read")
      return read((input as { find: string | null }).find);
    if (call === "settings.change") return done("proposed", SETTINGS_PROPOSED);
    if (call === "settings.carry") return refused("denied", ONLY_HOME);
    return call === "settings.withdraw" ? done("withdrawn", true) : null;
  };
};
