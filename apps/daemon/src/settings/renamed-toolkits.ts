import {
  isRecord,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import { toldOnce } from "./kept-toolkits";

export const RENAMED_TOOLKITS = [
  {
    from: "review-loop",
    to: "build-and-land",
    was: "Review loop",
    now: "Build and land",
  },
] as const;

type Renamed = (typeof RENAMED_TOOLKITS)[number];

export const RENAMED_NOTICE = partKey([
  "upgrades",
  "renamed-toolkits",
  RENAMED_TOOLKITS.map((one) => one.from).join(" "),
]);

const MOVED = ["tools/", "listeners/"];

const escaped = (id: string): string =>
  id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const named = (one: Renamed): RegExp =>
  new RegExp(`(?<![\\w./-])${escaped(one.from)}(?![\\w/-]|\\.git\\b)`, "g");

const called = (one: Renamed): RegExp =>
  new RegExp(`(?<![\\w-])${escaped(one.was)}(?![\\w-])`, "g");

const renamedWords = (words: string): string =>
  RENAMED_TOOLKITS.reduce(
    (now, one) => now.replace(named(one), one.to).replace(called(one), one.now),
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
            [moved, renamedJson(value)],
          ];
      }
      const renamed = renamedJson(value);
      return JSON.stringify(renamed) === JSON.stringify(value)
        ? []
        : [[key, renamed]];
    }),
  );

const noticeOf = (): string =>
  RENAMED_TOOLKITS.map(
    (one) =>
      `During the update, Tend renamed the toolkit ${one.from} to ${one.now}: its tools are now called ${one.to}.<tool>, and every place Tend keeps its old name, from roles and boards to briefs, memories and listeners, now says the new one. A call by an old name is refused with its new one.`,
  ).join("\n");

export const renameToolkits = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(RENAMED_NOTICE) !== null) return;
  await writer.commit((doc) => {
    const change = renamedParts(doc);
    return new Map([
      ...change,
      [RENAMED_NOTICE, change.size === 0 ? true : noticeOf()],
    ]);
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

const renamedCall = (name: string): string | null => {
  for (const one of RENAMED_TOOLKITS)
    for (const between of [".", "_"])
      if (name.startsWith(`${one.from}${between}`))
        return `${one.to}${name.slice(one.from.length)}`;
  return null;
};

export const unknownCallWords = (name: string, words: string): string => {
  const now = renamedCall(name);
  if (now === null) return words;
  const was = RENAMED_TOOLKITS.find((one) => now.startsWith(one.to))!;
  return `${words}: ${was.from} is now ${was.to}, so call ${now}`;
};
