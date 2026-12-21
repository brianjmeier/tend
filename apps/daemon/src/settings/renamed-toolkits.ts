import {
  isRecord,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import { toldOnce } from "./kept-toolkits";

export const RENAMED_TOOLKITS = [
  { from: "review-loop", to: "build-and-land", now: "Build and land" },
] as const;

type Renamed = (typeof RENAMED_TOOLKITS)[number];

export const RENAMED_NOTICE = partKey(["upgrades", "renamed-toolkits"]);

const NAMING = ["settings/", "boards/", "asks/", "listeners/written/"];

const MOVED = ["tools/", "listeners/"];

const escaped = (id: string): string =>
  id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const calls = (one: Renamed): RegExp =>
  new RegExp(`(?<![\\w-])${escaped(one.from)}\\.(?=[A-Za-z])`, "g");

const renamedWords = (words: string): string =>
  RENAMED_TOOLKITS.reduce(
    (now, one) =>
      now === one.from ? one.to : now.replace(calls(one), `${one.to}.`),
    words,
  );

const renamedJson = (value: Json): Json => {
  if (typeof value === "string") return renamedWords(value);
  if (Array.isArray(value)) return value.map(renamedJson);
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [
        renamedWords(key),
        renamedJson(one as Json),
      ]),
    );
  return value;
};

const movedKey = (key: PartKey): PartKey =>
  key
    .split("/")
    .map(
      (segment) =>
        RENAMED_TOOLKITS.find((one) => one.from === segment)?.to ?? segment,
    )
    .join("/") as PartKey;

export const renamedParts = (doc: Doc): Change =>
  new Map(
    doc.keys().flatMap((key): (readonly [PartKey, Json | null])[] => {
      const value = doc.part(key);
      if (value === null) return [];
      if (MOVED.some((prefix) => key.startsWith(prefix))) {
        const moved = movedKey(key);
        if (moved !== key)
          return [
            [key, null],
            [moved, value],
          ];
      }
      if (!NAMING.some((prefix) => key.startsWith(prefix))) return [];
      const named = renamedJson(value);
      return JSON.stringify(named) === JSON.stringify(value)
        ? []
        : [[key, named]];
    }),
  );

const noticeOf = (): string =>
  RENAMED_TOOLKITS.map(
    (one) =>
      `During the update, Tend renamed the toolkit ${one.from} to ${one.now}: its tools are now called ${one.to}.<tool>, and the roles, boards and asks that used it were moved over. Briefs and memories that still name ${one.from}.<tool> are as they were written.`,
  ).join("\n");

export const renameToolkits = async (writer: Writer): Promise<void> => {
  if (renamedParts(writer.doc()).size === 0) return;
  await writer.commit((doc) => {
    const change = renamedParts(doc);
    return change.size === 0
      ? change
      : new Map([...change, [RENAMED_NOTICE, noticeOf()]]);
  });
};

export const tellRenamedToolkits = ({
  writer,
  root,
  tell,
}: {
  readonly writer: Writer;
  readonly root: () => TendyId | null;
  readonly tell: (home: TendyId, words: string) => Promise<void>;
}): Promise<void> => toldOnce({ writer, root, tell, key: RENAMED_NOTICE });
