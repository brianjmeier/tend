import {
  isRecord,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import { HOME_PART } from "./index";
import { ROLES_CARRY, ROLES_CARRY_SETTING } from "./tend";

export const KEPT_TOOLKITS = partKey(["upgrades", "kept-toolkits"]);
const GARDENS = `${partKey(["settings", "gardens"])}/`;

const DROPPED = [
  {
    toolkit: "databases",
    name: "Supabase databases",
    roles: ["builder", "fixer", "reviewer", "gardener"],
  },
  {
    toolkit: "tunnels",
    name: "tunnels",
    roles: ["builder", "fixer", "gardener"],
  },
] as const;

const restore = (doc: Doc): Change => {
  const choices = doc.part(HOME_PART) ?? {};
  if (!isRecord(choices)) throw new Error("Home's settings are not a record");
  const carried = choices[ROLES_CARRY] ?? [];
  if (!Array.isArray(carried))
    throw new Error("Home's Roles carry is not a list");
  const chosen = new Set(
    doc.keys().flatMap((key) => {
      if (key !== HOME_PART && !key.startsWith(GARDENS)) return [];
      const settings = doc.part(key);
      return isRecord(settings)
        ? Object.keys(settings).map((id) => id.split(".")[0])
        : [];
    }),
  );
  const added = DROPPED.flatMap(({ toolkit, name, roles }) => {
    if (!chosen.has(toolkit)) return [];
    return roles
      .filter(
        (role) =>
          !carried.some(
            (pair) =>
              isRecord(pair) && pair.role === role && pair.toolkit === toolkit,
          ),
      )
      .map((role) => ({ name, role, toolkit }));
  });
  if (added.length === 0) return new Map([[KEPT_TOOLKITS, true]]);
  const value = [
    ...carried,
    ...added.map(({ role, toolkit }) => ({ role, toolkit })),
  ];
  const why = ROLES_CARRY_SETTING.refuses(value);
  if (why !== null) throw new Error(why);
  const names = [...new Set(added.map((one) => one.name))].join(" and ");
  const notice = `During the update, Tend added ${names} to Home's Roles carry because you had configured them. You can change these assignments in Settings.`;
  return new Map<PartKey, Json>([
    [HOME_PART, { ...choices, [ROLES_CARRY]: value }],
    [KEPT_TOOLKITS, notice],
  ]);
};

type Telling = {
  readonly writer: Writer;
  readonly root: () => TendyId | null;
  readonly tell: (home: TendyId, words: string) => Promise<void>;
};

export const toldOnce = async ({
  writer,
  root,
  tell,
  key,
}: Telling & { readonly key: PartKey }): Promise<void> => {
  const home = root();
  if (home === null) return;
  const notice = writer.doc().part(key);
  if (typeof notice !== "string") return;
  await tell(home, notice);
  await writer.commit(() => new Map([[key, true]]));
};

export const restoreDroppedToolkits = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(KEPT_TOOLKITS) === null) await writer.commit(restore);
};

export const tellKeptToolkits = (telling: Telling): Promise<void> =>
  toldOnce({ ...telling, key: KEPT_TOOLKITS });

export const keepDroppedToolkits = async (telling: Telling): Promise<void> => {
  if (telling.root() === null) return;
  await restoreDroppedToolkits(telling.writer);
  await tellKeptToolkits(telling);
};
