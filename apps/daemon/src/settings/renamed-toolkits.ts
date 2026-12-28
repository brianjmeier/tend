import {
  isRecord,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import { toldOnce } from "./kept-toolkits";
import {
  RENAMED_TOOLKITS,
  RENAMED_TOOLS,
  respelled,
  type RenamedTool,
  type RenamedToolkit,
} from "./old-calls";

type Rename = {
  readonly of: RenamedTool | RenamedToolkit;
  readonly done: PartKey;
  readonly notice: string;
  readonly keptAt: (key: PartKey) => PartKey | "left as it is";
};

const MOVED = ["tools/", "listeners/"];

const STARTS = `${partKey(["starts"])}/`;

export const toolkitRename = (one: RenamedToolkit): Rename => ({
  of: one,
  done: partKey(["upgrades", "renamed-toolkits", one.from]),
  notice: `During the update, Tend renamed the toolkit ${one.from} to ${one.now}: its tools are now called ${one.to}.<tool>, and every place Tend keeps its old name, from roles and boards to briefs, memories and listeners, now says the new one. A call by an old name is refused with its new one.`,
  keptAt: (key) =>
    MOVED.some((prefix) => key.startsWith(prefix))
      ? (key
          .split("/")
          .map((segment) => (segment === one.from ? one.to : segment))
          .join("/") as PartKey)
      : key,
});

export const toolRename = (one: RenamedTool): Rename => ({
  of: one,
  done: partKey(["upgrades", "renamed-tools", one.from]),
  notice: `During the update, Tend renamed the tool ${one.from} to ${one.to}, which takes the same input: the boards, settings, memories and listeners Tend keeps now say the new name. A call by the old name is refused with the new one.`,
  keptAt: (key) => (key.startsWith(STARTS) ? "left as it is" : key),
});

export const TOOLKIT_RENAMES = RENAMED_TOOLKITS.map(toolkitRename);

export const TOOL_RENAMES = RENAMED_TOOLS.map(toolRename);

export const RENAMES = [...TOOLKIT_RENAMES, ...TOOL_RENAMES];

const respelledJson = (of: Rename["of"], value: Json): Json => {
  if (typeof value === "string") return respelled(of, value);
  if (Array.isArray(value)) return value.map((one) => respelledJson(of, one));
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [
        respelled(of, key),
        respelledJson(of, one as Json),
      ]),
    );
  return value;
};

const carried = (doc: Doc, rename: Rename): Change =>
  new Map(
    doc.keys().flatMap((key): (readonly [PartKey, Json | null])[] => {
      const value = doc.part(key);
      const at = rename.keptAt(key);
      if (value === null || at === "left as it is") return [];
      const now = respelledJson(rename.of, value);
      if (at !== key)
        return [
          [key, null],
          [at, now],
        ];
      return JSON.stringify(now) === JSON.stringify(value) ? [] : [[key, now]];
    }),
  );

export const carryRenames = async (
  writer: Writer,
  renames: readonly Rename[],
): Promise<void> => {
  for (const rename of renames) {
    if (writer.doc().part(rename.done) !== null) continue;
    await writer.commit((doc) => {
      const change = carried(doc, rename);
      return new Map([
        ...change,
        [rename.done, change.size === 0 ? true : rename.notice],
      ]);
    });
  }
};

export const tellRenames = async (
  telling: {
    readonly writer: Writer;
    readonly root: () => TendyId | null;
    readonly tell: (home: TendyId, words: string) => Promise<void>;
  },
  renames: readonly Rename[],
): Promise<void> => {
  for (const { done } of renames) await toldOnce({ ...telling, key: done });
};
