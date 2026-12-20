import {
  defineToolkit,
  done,
  refused,
  shellWord,
  type Answer,
  type CodeHere,
  type Json,
  type Roster,
  type Tend,
  type YourFolder,
} from "tend";

export const EXAMPLES = "tests/own";

export const TYPESCRIPT = "node_modules/typescript/lib/tsc.js";

export const NO_FOLDER =
  "no folder of yours is named on this machine, so nothing can be saved here: ask Home's Tendy to name your folder, then call saving.where again";

export const HANDED =
  "this machine runs a copy of the person's folder that the machine they sit at hands it, and the next hand-off replaces what is written here: nothing can be saved here, so tell the person to ask a Tendy on the machine they sit at";

export const READING =
  "Tend is reading the folder now: call saving.where again in a moment";

export const typeCheckLine = (
  program: string,
  sdk: string,
  folder: string,
): string =>
  `BUN_BE_BUN=1 ${shellWord(program)} ${shellWord(`${sdk}/${TYPESCRIPT}`)} -p ${shellWord(folder)}`;

export const testLine = (program: string, folder: string): string =>
  `(cd -- ${shellWord(folder)} && BUN_BE_BUN=1 ${shellWord(program)} test)`;

type Chosen = Extract<YourFolder, { readonly folder: string }>;

const stateOf = (yours: Chosen): Json => {
  if (yours.kind === "loading") return { kind: "reading", words: READING };
  if (yours.kind === "refused")
    return { kind: "refused", why: yours.why, plugins: yours.plugins };
  return {
    kind: "loaded",
    notes: yours.notes,
    refused: yours.refused,
    toolkits: yours.toolkits,
    roles: yours.roles,
    plugins: yours.plugins,
  };
};

export type ThisGarden = {
  readonly names: readonly string[];
  readonly paths: readonly string[];
};

export type Saved = { readonly file: string; readonly text: string };

export type Naming = {
  readonly file: string;
  readonly words: readonly string[];
};

const A_PLACE = 2;

export const thisGarden = (
  roster: Roster,
  ended: readonly string[],
  sdk: string,
  folder: string,
  home: string | null,
): ThisGarden => ({
  names: [
    ...new Set([
      ...roster.entries
        .filter((entry) => entry.parent !== null)
        .map((entry) => entry.name),
      ...ended,
    ]),
  ],
  paths: [
    ...new Set([
      folder,
      sdk,
      ...(home === null ? [] : [home]),
      ...roster.entries.flatMap((entry) =>
        entry.worktree === null ? [] : [entry.worktree],
      ),
    ]),
  ].filter((path) => path.length >= A_PLACE),
});

const escaped = (word: string): string =>
  word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const wordIn = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`).test(text);

export const namings = (
  here: ThisGarden,
  saved: readonly Saved[],
): readonly Naming[] =>
  saved
    .map((one) => ({
      file: one.file,
      words: [
        ...here.paths.filter((path) => one.text.includes(path)),
        ...here.names.filter((name) => wordIn(one.text, name)),
      ],
    }))
    .filter((one) => one.words.length > 0);

const SAVED_IN = ["toolkits", "roles"];

const kept = (path: string): boolean => {
  const name = path.split("/").at(-1) ?? "";
  return !name.startsWith(".") && name !== "node_modules";
};

type Files = Tend["world"]["files"];

type Found =
  | { readonly kind: "read"; readonly saved: Saved }
  | { readonly kind: "unread"; readonly file: string };

const foundUnder = async (
  files: Files,
  folder: string,
  path: string,
): Promise<readonly Found[]> => {
  const file = path.slice(folder.length + 1);
  try {
    const found = await files.kind(path);
    if (found.kind === "file")
      return [
        {
          kind: "read",
          saved: {
            file,
            text: new TextDecoder().decode(await files.read(path)),
          },
        },
      ];
    if (found.kind !== "folder") return [];
    const inside = (await files.list(path)).filter(kept);
    return (
      await Promise.all(inside.map((one) => foundUnder(files, folder, one)))
    ).flat();
  } catch {
    return [{ kind: "unread", file }];
  }
};

export type Looked = {
  readonly saved: readonly Saved[];
  readonly unread: readonly string[];
};

export const lookedIn = async (
  files: Files,
  folder: string,
): Promise<Looked> => {
  const found = (
    await Promise.all(
      SAVED_IN.map((part) => foundUnder(files, folder, `${folder}/${part}`)),
    )
  ).flat();
  return {
    saved: found.flatMap((one) => (one.kind === "read" ? [one.saved] : [])),
    unread: found.flatMap((one) => (one.kind === "unread" ? [one.file] : [])),
  };
};

export type Named = {
  readonly namings: readonly Naming[];
  readonly unread: readonly string[];
};

export const whereOf = async (
  program: string,
  code: CodeHere,
  named: (folder: string) => Promise<Named>,
): Promise<Answer> => {
  const { sdk, yours } = code;
  if (yours.from === "handed") return refused("denied", HANDED);
  if (yours.kind === "unnamed") return refused("invalid", NO_FOLDER);
  const examples = `${sdk}/${EXAMPLES}`;
  const looked = await named(yours.folder);
  return done("here", {
    folder: yours.folder,
    state: stateOf(yours),
    namesThisGarden: looked.namings,
    unread: looked.unread,
    typeCheck: typeCheckLine(program, sdk, yours.folder),
    test: testLine(program, yours.folder),
    examples: {
      folder: examples,
      readme: `${examples}/README.md`,
      typeCheck: typeCheckLine(program, sdk, examples),
      test: testLine(program, examples),
    },
  });
};

export default defineToolkit({
  id: "saving",
  name: "Saving",
  needs: "Needs the person's folder named in this machine's settings.",
  settings: [],
  secrets: [],
  tools: {
    where: {
      says: "Answers, for this machine, where what you save goes: the person's folder; what Settings says of it now (loaded, with any notes, the toolkits and roles it holds, and each toolkit or role of it that was refused, by name, with why, or refused whole, and why) and each plugin installed in it, with its version, where it came from and whether its files are as placed or were changed by hand; each file under its toolkits and roles that still names a Tendy you can see, one that ended under you, or a path of this garden, with the words it names, and each it could not read; the exact line that type-checks it and the exact line that runs its tests, to run as given from your own shell; and the folder of examples the app carries, with its README and the same two lines for it. Call it before you write, and again after.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const code = await tend.code();
        return whereOf(tend.world.program, code, async (folder) => {
          const looked = await lookedIn(tend.world.files, folder);
          const here = thisGarden(
            tend.roster(),
            tend.archived().map((one) => one.name),
            code.sdk,
            folder,
            tend.world.env.var("HOME"),
          );
          return {
            namings: namings(here, looked.saved),
            unread: looked.unread,
          };
        });
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
