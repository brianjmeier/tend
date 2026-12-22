import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import * as sdk from "../../packages/tend/src/index";
import { fakeWorld, FAKE_START } from "../../packages/world/src/fake";
import { realWorld } from "../../packages/world/src/real";
import { loadCode, type FolderLine } from "../../apps/daemon/src/loader/index";
import { realBuild } from "../../apps/daemon/src/loader/real";
import { pointsAt } from "../../apps/daemon/src/loader/sdk";
import { DERIVED_PROVIDED } from "../../apps/daemon/src/settings/test-support/provided";

const ROOT = resolve(import.meta.dir, "../..");
const OWN = import.meta.dir;
const PAGE = "tests/own/README.md";
const SITE_PAGE = "apps/site/docs/own-toolkit.html";
const files = realWorld().files;
const scratches: string[] = [];

afterAll(async () => {
  await Promise.all(
    scratches.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

type Kind = "shipped" | "yours";

type Owner = {
  readonly folder: Kind;
  readonly what: "toolkit" | "role";
  readonly entry: string;
};

type Loaded = { readonly [K in Kind]: readonly string[] };

const loadedIds = async (): Promise<Loaded> => {
  const builds = await mkdtemp(join(tmpdir(), "tend-own-page-"));
  scratches.push(builds);
  const stop = new AbortController();
  const answer = await loadCode(
    { files, clock: fakeWorld(FAKE_START).clock },
    realBuild(builds, {
      modules: { tend: sdk },
      point: pointsAt(files, { kind: "tree", root: ROOT }),
    }),
    async () => [ROOT, OWN],
    DERIVED_PROVIDED,
    stop.signal,
  );
  stop.abort();
  if (answer.kind === "refused") throw new Error(answer.why);
  const idsOf = (kind: Kind): readonly string[] => {
    const line: FolderLine | undefined = answer.code
      .state()
      .folders.find((one) => one.folder.kind === kind);
    return line === undefined ? [] : [...line.holds.roles, ...line.toolkits];
  };
  return { shipped: idsOf("shipped"), yours: idsOf("yours") };
};

const built: { loaded: Promise<Loaded> | null } = { loaded: null };

const loaded = (): Promise<Loaded> => (built.loaded ??= loadedIds());

const pathsIn = (page: string): readonly string[] => [
  ...new Set(
    [...page.matchAll(/`([^`\s]*\/[^`\s]*)`/g)].map((match) =>
      match[1]!.replace(/\/$/, ""),
    ),
  ),
];

const kindAt = async (path: string): Promise<string> =>
  (await files.kind(join(ROOT, path))).kind;

const ownerOf = async (path: string): Promise<Owner | null> => {
  const [first, second, third, fourth] = path.split("/");
  if (
    first === "tests" &&
    second === "own" &&
    third === "toolkits" &&
    fourth !== undefined
  )
    return {
      folder: "yours",
      what: "toolkit",
      entry: `tests/own/toolkits/${fourth}/index.ts`,
    };
  if (
    first === "tests" &&
    second === "own" &&
    third === "roles" &&
    fourth !== undefined
  )
    return {
      folder: "yours",
      what: "role",
      entry: `tests/own/roles/${fourth}`,
    };
  if (first === "toolkits" && second !== undefined)
    return {
      folder: "shipped",
      what: "toolkit",
      entry: `toolkits/${second}/index.ts`,
    };
  if (first === "roles" && second !== undefined)
    return {
      folder: "shipped",
      what: "role",
      entry:
        (await kindAt(`roles/${second}`)) === "folder"
          ? `roles/${second}/index.ts`
          : `roles/${second}`,
    };
  return null;
};

const idOf = async (entry: string): Promise<string> => {
  const module: unknown = await import(join(ROOT, entry));
  const made =
    typeof module === "object" && module !== null && "default" in module
      ? module.default
      : null;
  return typeof made === "object" &&
    made !== null &&
    "id" in made &&
    typeof made.id === "string"
    ? made.id
    : `${entry} default-exports no toolkit or role`;
};

const FOLDER_WORDS: { readonly [K in Kind]: string } = {
  shipped: "the shipped folder",
  yours: "tests/own",
};

const pathFaults = async (
  path: string,
  ids: Loaded,
): Promise<readonly string[]> => {
  if ((await kindAt(path)) === "missing")
    return [`\`${path}\` is named on the page and is not in the tree`];
  const owner = await ownerOf(path);
  if (owner === null) return [];
  const id = await idOf(owner.entry);
  return ids[owner.folder].includes(id)
    ? []
    : [
        `\`${path}\` is in the ${owner.what} ${id}, which the registry built from ${FOLDER_WORDS[owner.folder]} does not hold`,
      ];
};

const examplesIn = async (): Promise<readonly string[]> => {
  const toolkits = (await files.list(join(OWN, "toolkits"))).map(
    (path) => `tests/own/toolkits/${path.split("/").at(-1)}`,
  );
  const roles = (await files.list(join(OWN, "roles")))
    .map((path) => `tests/own/roles/${path.split("/").at(-1)}`)
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"));
  return [...toolkits, ...roles].sort();
};

const named = (paths: readonly string[], example: string): boolean =>
  paths.some((path) => path === example || path.startsWith(`${example}/`));

const faultsOf = async (page: string): Promise<readonly string[]> => {
  const paths = pathsIn(page);
  const ids = await loaded();
  const found = await Promise.all(paths.map((path) => pathFaults(path, ids)));
  const unnamed = (await examplesIn())
    .filter((example) => !named(paths, example))
    .map((example) => `\`${example}\` is an example the page does not name`);
  return [...found.flat(), ...unnamed];
};

const copySteps = (page: string): readonly string[] =>
  page
    .split("\n")
    .filter((line) => /\bcopy\b/i.test(line) && /`tests\/own\b/.test(line))
    .map((line) => line.trim());

// A page of the site as the README is written: a paragraph or a step a line, and code in backticks.
const inLines = (html: string): string =>
  html
    .replace(/\s+/g, " ")
    .replace(/<\/?code>/g, "`")
    .replace(/<\/(?:p|li|h\d|td|th|pre)>/g, "\n")
    .replace(/<[^>]*>/g, "");

const textOf = async (page: string): Promise<string> =>
  new TextDecoder().decode(await files.read(join(ROOT, page)));

const pageNow = (): Promise<string> => textOf(PAGE);

const sectionsOf = (readme: string): readonly string[] =>
  [...readme.matchAll(/^## ([^:\n]+)/gm)].map((match) => match[1]!);

const moreExamplesOf = (html: string): readonly string[] => {
  const [, more = ""] = html.split('id="more"');
  return [
    ...more
      .slice(0, more.indexOf("</ul>"))
      .matchAll(/<li>\s*<b>([^<:]+):<\/b>/g),
  ].map((match) => match[1]!);
};

describe("tests/own/README.md, the page of what each example is for, stays true to the tree", () => {
  test("every path it writes as code is in the tree, each toolkit and role it names is one the loader holds, and every example in tests/own is named", async () => {
    expect(await faultsOf(await pageNow())).toEqual([]);
  }, 60_000);

  test("it never tells anyone to copy an example into their folder", async () => {
    expect(copySteps(await pageNow())).toEqual([]);
  });

  test("a step that says to copy an example is told", () => {
    expect(
      copySteps(
        "Intro.\n1. Copy `tests/own/toolkits/notes` into the `toolkits` folder of your folder.\nAn agent draws a copy of the list.\nTend never loads `tests/own` itself: copy what you want.",
      ),
    ).toEqual([
      "1. Copy `tests/own/toolkits/notes` into the `toolkits` folder of your folder.",
      "Tend never loads `tests/own` itself: copy what you want.",
    ]);
  });

  test("it names the reader, which ships, beside the examples", async () => {
    const paths = pathsIn(await pageNow());
    expect(
      ["roles/reader", "toolkits/pr"].map((folder) => named(paths, folder)),
    ).toEqual([true, true]);
  });

  test("a page that names a path not in the tree, and leaves an example out, is told both", async () => {
    const page =
      "One: `tests/own/toolkits/greeting/index.ts`, `tests/own/roles/greeter.ts`, `roles/reader` and `tests/own/toolkits/greeting/gone.ts`.";
    const faults = await faultsOf(page);
    expect([
      faults.includes(
        "`tests/own/toolkits/greeting/gone.ts` is named on the page and is not in the tree",
      ),
      faults.includes(
        "`tests/own/toolkits/pulls` is an example the page does not name",
      ),
      faults.includes(
        "`tests/own/roles/welcomer.ts` is an example the page does not name",
      ),
      faults.some(
        (fault) =>
          fault.includes("greeting/index.ts") ||
          fault.includes("greeter.ts") ||
          fault.includes("`roles/reader`"),
      ),
    ]).toEqual([true, true, true, false]);
  }, 60_000);
});

describe("the site's page on writing your own toolkit says what tests/own/README.md says", () => {
  test("it never tells anyone to copy an example into their folder", async () => {
    expect(copySteps(inLines(await textOf(SITE_PAGE)))).toEqual([]);
  });

  test("a step that says to copy an example is told, though its words are marked up and wrapped", () => {
    expect(
      copySteps(
        inLines(
          "<ol>\n<li>\n<p>\n  Copy <code>tests/own/toolkits/notes</code> into\n  your <code>toolkits</code> folder.\n</p>\n</li>\n<li><p>Point Tend at <code>tests/own</code>.</p></li>\n</ol>",
        ),
      ),
    ).toEqual(["Copy `tests/own/toolkits/notes` into your `toolkits` folder."]);
  });

  test("every example it lists under More examples is a section of the README", async () => {
    const listed = moreExamplesOf(await textOf(SITE_PAGE));
    const sections = sectionsOf(await pageNow());
    expect([
      listed.length > 0,
      listed.filter((name) => !sections.includes(name)),
    ]).toEqual([true, []]);
  });
});
