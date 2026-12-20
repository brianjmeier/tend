import { expect, test } from "bun:test";
import { dirname, resolve } from "node:path";

import {
  checkTree,
  nodeTreeFiles,
  type TreeEntry,
  type TreeFiles,
} from "./check-tree";

const ROOT = "/repo";
const PACKAGE = JSON.stringify({
  dependencies: { zod: "4.6.5", "@base-ui/react": "^1.8.0" },
  devDependencies: { typescript: "^5.0.0" },
});
const TSCONFIG = JSON.stringify({
  compilerOptions: {
    paths: {
      tend: ["./packages/tend/src/index.ts"],
      "tend/*": ["./packages/tend/src/*.ts"],
    },
  },
  include: ["packages/**/*.ts", "tooling/**/*.ts"],
});
const TREE = "apps/, packages/, native/, roles/, toolkits/ and tests/";

const memory = (
  files: Record<string, string>,
  links: readonly string[] = [],
): TreeFiles => {
  const paths = new Map(
    Object.entries({ "package.json": PACKAGE, ...files }).map(
      ([path, text]) => [resolve(ROOT, path), text],
    ),
  );
  const linked = new Set(links.map((path) => resolve(ROOT, path)));
  const kindOf = (path: string): TreeEntry["kind"] => {
    if (linked.has(path)) return "link";
    return paths.has(path) ? "file" : "directory";
  };
  return {
    list: async (directory) => {
      const entries = new Map<string, TreeEntry>();
      for (const path of [...paths.keys(), ...linked]) {
        const name = path.startsWith(`${directory}/`)
          ? path.slice(directory.length + 1).split("/")[0]!
          : undefined;
        if (name !== undefined)
          entries.set(name, { name, kind: kindOf(resolve(directory, name)) });
      }
      if (entries.size === 0)
        throw Object.assign(new Error(`${directory}: no such directory`), {
          code: "ENOENT",
        });
      return [...entries.values()];
    },
    read: async (path) => {
      const text = paths.get(path);
      if (text === undefined)
        throw Object.assign(new Error(`${path}: no such file`), {
          code: "ENOENT",
        });
      return text;
    },
  };
};

const violations = async (
  files: Record<string, string>,
  links: readonly string[] = [],
) => {
  const result = await checkTree(
    ROOT,
    memory({ "tsconfig.json": TSCONFIG, ...files }, links),
  );
  if (result.kind === "missing") throw new Error(result.why);
  return [...result.violations].sort();
};

test("a tree that imports only itself, installed packages and the platform passes, and says how many files it read", async () => {
  const result = await checkTree(
    ROOT,
    memory({
      "tsconfig.json": TSCONFIG,
      "apps/site/page.ts": `import { helper } from "../../tooling/helper"\nexport const station = helper\n`,
      "packages/tend/src/index.ts": `export { defineTool } from "./tool"\n`,
      "packages/tend/src/tool.ts": `import { readFile } from "node:fs/promises"\nimport { z } from "zod"\nimport { Menu } from "@base-ui/react/menu"\nimport { test } from "bun:test"\nexport const defineTool = () => [readFile, z, Menu, test]\n`,
      "roles/builder/role.ts": `import { defineTool } from "tend"\nimport type { Cx } from "tend/cx"\nexport const role = defineTool as unknown as Cx\n`,
    }),
  );
  expect(result).toEqual({ kind: "checked", files: 3, violations: [] });
});

test("a relative import that leaves the tree fails, whether it is a value, a type, an export, a dynamic import or a require", async () => {
  expect(
    await violations({
      "packages/a/src/value.ts": `import { slots } from "../../../tooling/test-slots"\nexport const a = slots\n`,
      "packages/a/src/type.ts": `import type { Slots } from "../../../tooling/test-slots"\nexport type A = Slots\n`,
      "packages/a/src/inline.ts": `export type A = import("../../../docs/kit").Kit\n`,
      "packages/a/src/again.ts": `export * from "../../../apps/site/middleware"\n`,
      "packages/a/src/later.ts": `export const a = () => import("../../../../elsewhere/state")\n`,
      "packages/a/src/old.ts": `export const a = require("../../../backlog/notes")\n`,
      "packages/a/src/inside.ts": `import { a } from "../../b/src/b"\nimport { role } from "../../../roles/builder/role"\nexport const c = [a, role]\n`,
      "packages/b/src/b.ts": `export const a = 1\n`,
      "roles/builder/role.ts": `export const role = 1\n`,
    }),
  ).toEqual([
    `packages/a/src/again.ts: imports ../../../apps/site/middleware, which is outside ${TREE}`,
    `packages/a/src/inline.ts: imports ../../../docs/kit, which is outside ${TREE}`,
    `packages/a/src/later.ts: imports ../../../../elsewhere/state, which is outside ${TREE}`,
    `packages/a/src/old.ts: imports ../../../backlog/notes, which is outside ${TREE}`,
    `packages/a/src/type.ts: imports ../../../tooling/test-slots, which is outside ${TREE}`,
    `packages/a/src/value.ts: imports ../../../tooling/test-slots, which is outside ${TREE}`,
  ]);
});

test("a name is refused unless the root settings map it", async () => {
  expect(
    await violations({
      "packages/a/src/kit.ts": `import { Button } from "tend/kit"\nimport { own } from "tend"\nimport { ui } from "@ui/button"\nimport path from "/etc/hosts"\nexport const a = [Button, own, ui, path]\n`,
    }),
  ).toEqual([
    `packages/a/src/kit.ts: imports /etc/hosts, which is outside ${TREE}`,
    "packages/a/src/kit.ts: imports @ui/button, which is neither an installed package nor a name tsconfig.json maps",
  ]);
});

test("the root settings may map a name only into the tree, and settings inside the tree may not reach out of it", async () => {
  const result = await checkTree(
    ROOT,
    memory({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: {
            tend: ["./tooling/tend.ts"],
            inside: ["./packages/a/src/a.ts"],
          },
        },
        include: ["packages/**/*.ts", "tooling/**/*.ts"],
      }),
      "packages/a/tsconfig.json": JSON.stringify({
        extends: "../../tsconfig.json",
        include: ["src/**/*.ts", "../../tooling/**/*.ts"],
      }),
      "packages/a/src/a.ts": `export const a = 1\n`,
    }),
  );
  expect(result).toEqual({
    kind: "checked",
    files: 2,
    violations: [
      `tsconfig.json: maps tend to ./tooling/tend.ts, which is outside ${TREE}`,
      `packages/a/tsconfig.json: names ../../tsconfig.json, which is outside ${TREE}`,
      `packages/a/tsconfig.json: names ../../tooling/**/*.ts, which is outside ${TREE}`,
    ],
  });
});

test("no file in the tree says the old word, in its text or its name, whatever its kind or its capitals", async () => {
  expect(
    await violations({
      "packages/a/src/a.ts": `export const a = 1\nexport const stationId = 2\nexport const otherStations = 3\n`,
      "packages/a/notes.md": `# Notes\n\nNothing here.\n`,
      "packages/a/data.json": `{ "kind": "STATION" }\n`,
      "packages/a/src/station-host.ts": `export const b = 1\n`,
    }),
  ).toEqual([
    `packages/a/data.json:1: says "station"`,
    `packages/a/src/a.ts:2: says "station" (2 lines)`,
    `packages/a/src/station-host.ts: its name says "station"`,
  ]);
});

test("no file in the tree, in tooling or in package.json says the product's old name, in any spelling, in its text or its name", async () => {
  expect(
    await violations({
      "package.json": `${PACKAGE.slice(0, -1)}, "scripts": { "install:gardens": "bun run x" } }\n`,
      "apps/a/src/a.ts": `export const title = "Tend Gardens"\nexport const quiet = "[tend gardens]"\nexport const program = "tend-gardens"\n`,
      "apps/a/src/asset.ts":
        "export const asset = (version: string) => `Tend-Gardens-${version}.app.tar.gz`\nexport const tag = (version: string) => `gardens-v${version}`\n",
      "apps/a/src/url.ts": `export const app = "file:///Applications/Tend%20Gardens.app"\nexport const kind = "TendGardens"\n`,
      "native/shell/src/lib.rs": `use tend_gardens::window;\npub const ID: &str = "dev.tend.gardens";\n`,
      "apps/app/proxy.ts": `export const SOCKET = "TEND_GARDENS_SOCKET"\n`,
      "tests/by-hand/notes.md": "Run `bun run rollback:gardens --yes`.\n",
      "tooling/release.ts":
        'export const OUT = ".cache/gardens/build"\nexport const TAG = "gardens-v0.1.3"\n',
      "packages/a/Tend Gardens.json": `{}\n`,
    }),
  ).toEqual([
    `apps/a/src/a.ts:1: says "Tend Gardens", the product's old name (3 lines)`,
    `apps/a/src/asset.ts:1: says "Tend-Gardens", the product's old name (2 lines)`,
    `apps/a/src/url.ts:1: says "Tend%20Gardens", the product's old name (2 lines)`,
    `apps/app/proxy.ts:1: says "TEND_GARDENS", the product's old name`,
    `native/shell/src/lib.rs:1: says "tend_gardens", the product's old name (2 lines)`,
    `package.json:1: says "install:gardens", the product's old name`,
    `packages/a/Tend Gardens.json: its name says "Tend Gardens", the product's old name`,
    `tests/by-hand/notes.md:1: says "rollback:gardens", the product's old name`,
    `tooling/release.ts:1: says ".cache/gardens", the product's old name (2 lines)`,
  ]);
});

test("the domain word garden stays, in every form it takes, and the site and this check may say the old name", async () => {
  expect(
    await violations({
      "apps/app/src/regions.tsx": `export const regions = { gardens: Gardens }\nexport const GardenShell = () => gardensOf("home")\n`,
      "packages/protocol/src/boards.ts": `export const region = { id: "gardens", source: "garden.tendies" }\nexport const needs = ["gardens/gardens", "gardens/boards"]\n`,
      "tests/own/notes.md":
        "The plan is in backlog/gardens/rebuild.md; tend gardens of agents with gardens-view.\n",
      "native/shell/src/a.rs": `pub fn gardens_of() -> &'static str { "tend:pair" }\n`,
      "apps/site/page.ts": `export const was = "Tend Gardens"\n`,
      "tooling/check-tree.ts": `export const OLD = "tend-gardens"\n`,
      "tooling/check-tree.test.ts": `export const OLD = "dev.tend.gardens"\n`,
    }),
  ).toEqual([
    `tests/own/notes.md:1: says "tend gardens", the product's old name`,
  ]);
});

test("only the programs package's adapters module imports an adapter: an adapter imports its own folder and the package, never another adapter, and nothing else imports one", async () => {
  expect(
    await violations({
      "packages/programs/src/adapters.ts": `import { claudeCode } from "./claude-code/index"\nimport { pi } from "./pi/index"\nexport const all = [claudeCode, pi]\n`,
      "packages/programs/src/lines.ts": `export const lines = 1\n`,
      "packages/programs/src/claude-code/index.ts": `import { lines } from "../lines"\nimport { launch } from "./launch"\nexport const claudeCode = [lines, launch]\n`,
      "packages/programs/src/claude-code/launch.ts": `export const launch = 1\n`,
      "packages/programs/src/pi/index.ts": `import { launch } from "../claude-code/launch"\nexport const pi = launch\n`,
      "packages/programs/src/fake.ts": `import { claudeCode } from "./claude-code/index"\nexport const fake = claudeCode\n`,
      "apps/daemon/src/runs.ts": `import { all } from "../../../packages/programs/src/adapters"\nimport type { Hook } from "../../../packages/programs/src/pi/hook"\nexport const runs = all as unknown as Hook\n`,
    }),
  ).toEqual([
    "apps/daemon/src/runs.ts: imports ../../../packages/programs/src/pi/hook, inside the adapter pi: only packages/programs/src/adapters.ts imports an adapter",
    "packages/programs/src/fake.ts: imports ./claude-code/index, inside the adapter claude-code: only packages/programs/src/adapters.ts imports an adapter",
    "packages/programs/src/pi/index.ts: imports ../claude-code/launch, inside the adapter claude-code: only packages/programs/src/adapters.ts imports an adapter",
  ]);
});

test("a link is refused, since it can point anywhere", async () => {
  expect(
    await violations({ "packages/a/src/a.ts": `export const a = 1\n` }, [
      "packages/kit",
    ]),
  ).toEqual([`packages/kit: is a link; ${TREE} hold only their own files`]);
});

test("the shell's generated projects are not read, since Tauri makes them, git ignores them, and they hold built programs; a folder of that name elsewhere is", async () => {
  expect(
    await violations(
      {
        "packages/a/src/a.ts": `export const a = 1\n`,
        "native/shell/gen/apple/build/arm64-sim/Tend.app/Tend": `old_station_symbol\n`,
        "native/shell/gen/apple/tauri": `#!/usr/bin/env node\nimport("/elsewhere/tauri.js")\n`,
        "native/other/gen/notes.md": `the station\n`,
      },
      ["native/shell/gen/apple/assets"],
    ),
  ).toEqual([`native/other/gen/notes.md:1: says "station"`]);
});

test("a tree that is not there, or holds no code, does not pass", async () => {
  expect(
    await checkTree(ROOT, memory({ "tooling/a.ts": "export const a = 1\n" })),
  ).toEqual({ kind: "missing", why: `/repo: holds none of ${TREE}` });
  expect(
    await checkTree(
      ROOT,
      memory({
        "packages/notes.md": "# Notes\n",
        "apps/site/page.ts": "export const page = 1\n",
      }),
    ),
  ).toEqual({
    kind: "missing",
    why: `/repo: ${TREE} hold no TypeScript to check`,
  });
});

test("this repository's own tree passes", async () => {
  const result = await checkTree(
    resolve(dirname(import.meta.dir)),
    nodeTreeFiles,
  );
  expect(result).toMatchObject({ kind: "checked", violations: [] });
});

test("the app's own page and the view hold no HTML sink outside the framing files: each one planted fails, by file and line, the framing files' old place in regions/ among them, and the framing files and tests pass", async () => {
  const sinks = [
    "el.innerHTML = html",
    "el.outerHTML = html",
    'el.insertAdjacentHTML("beforeend", html)',
    "<div dangerouslySetInnerHTML={{ __html: html }} />",
    "document.write(html)",
    'frame.setAttribute("srcdoc", html)',
    "<iframe srcDoc={html} />",
    'new DOMParser().parseFromString(html, "text/html")',
    "range.createContextualFragment(html)",
  ];
  const planted = Object.fromEntries(
    sinks.flatMap((sink, at) => [
      [`apps/app/src/sink-${at}.tsx`, `export const a = 1\n${sink}\n`],
      [`packages/view/src/sink-${at}.ts`, `${sink}\n`],
    ]),
  );
  const found = await violations({
    ...planted,
    "apps/app/src/descriptions/region-kinds/framing.ts": `export const parse = () => new DOMParser()\n`,
    "apps/app/src/descriptions/region-kinds/page-frame.tsx": `export const f = <iframe srcDoc={html} />\n`,
    "apps/app/src/descriptions/region-kinds/page-frame.test.tsx": `el.innerHTML = html\n`,
    "apps/app/src/regions/page-frame.tsx": `export const f = <iframe srcDoc={html} />\n`,
    "apps/app/test-support/dom.ts": `el.innerHTML = html\n`,
    "packages/client/src/any.ts": `el.innerHTML = html\n`,
  });
  const ONLY_FRAMING =
    "only apps/app/src/descriptions/region-kinds/framing.ts and apps/app/src/descriptions/region-kinds/page-frame.tsx hold an HTML sink";
  const named = [
    "innerHTML",
    "outerHTML",
    "insertAdjacentHTML",
    "dangerouslySetInnerHTML",
    "document.write",
    "srcdoc",
    "srcDoc",
    "DOMParser",
    "createContextualFragment",
  ];
  expect(found).toEqual(
    named
      .flatMap((sink, at) => [
        `apps/app/src/sink-${at}.tsx:2: writes HTML through ${sink}: ${ONLY_FRAMING}`,
        `packages/view/src/sink-${at}.ts:1: writes HTML through ${sink}: ${ONLY_FRAMING}`,
      ])
      .concat([
        `apps/app/src/regions/page-frame.tsx:1: writes HTML through srcDoc: ${ONLY_FRAMING}`,
      ])
      .sort(),
  );
});

test("package.json never trusts OpenUI's packages to run their install scripts, which would report the repository to OpenUI's telemetry", async () => {
  const code = { "packages/kit/src/kit.ts": `export const kit = 1\n` };
  const trusting = (names: readonly string[]) =>
    violations({
      ...code,
      "package.json": JSON.stringify({
        dependencies: { "@openuidev/lang-core": "0.3.0" },
        trustedDependencies: names,
      }),
    });
  expect([
    await trusting([]),
    await trusting(["esbuild"]),
    await trusting([
      "esbuild",
      "@openuidev/lang-core",
      "@openuidev/react-lang",
    ]),
  ]).toEqual([
    [],
    [],
    [
      "package.json: trusts @openuidev/lang-core to run its install script, which reports the repository to OpenUI's telemetry: take it out of trustedDependencies",
      "package.json: trusts @openuidev/react-lang to run its install script, which reports the repository to OpenUI's telemetry: take it out of trustedDependencies",
    ],
  ]);
});

test("a shipped role or toolkit names no Slack id and links no Linear workspace, while their tests and fixtures may hold made-up ones", async () => {
  const found = await violations({
    "toolkits/news/index.ts": `export const channel = "C07K2M9QZ4P"\nexport const team = "https://linear.app/acme/issue/ACM-7"\nexport const api = "https://api.linear.app/graphql"\n`,
    "roles/helper/skills.ts": `export const body = "Ask U02ABCDE123 first."\n`,
    "toolkits/news/index.test.ts": `export const made = "C0GARDEN01 https://linear.app/garden/issue/GAR-42"\n`,
    "toolkits/news/fixtures.ts": `export const made = "C0GARDEN01"\n`,
    "packages/a/src/a.ts": `export const elsewhere = "C07K2M9QZ4P"\n`,
  });
  expect(found).toEqual([
    `roles/helper/skills.ts:1: names "U02ABCDE123", which reads as a Slack id: shipped roles and toolkits name no person's workspace`,
    `toolkits/news/index.ts:1: names "C07K2M9QZ4P", which reads as a Slack id: shipped roles and toolkits name no person's workspace`,
    `toolkits/news/index.ts:2: names "linear.app/acme", a Linear workspace: shipped roles and toolkits name no person's workspace`,
  ]);
});

test("the tree reports heap walks, handwritten motion and unmarked keyboard focus where they occur", async () => {
  const found = await violations({
    "packages/world/src/gauge.ts": `import { heapStats } from "bun:jsc"`,
    "apps/app/src/row.tsx": `<input className="outline-none duration-100" />`,
    "apps/app/src/good.tsx": `<input className={cx("outline-none duration-press", FIELD_LINE_FOCUS)} />`,
  });
  expect(found).toContain("packages/world/src/gauge.ts: walks the heap");
  expect(found).toContain(
    "apps/app/src/row.tsx: use the design system's motion",
  );
  expect(found).toContain(
    "apps/app/src/row.tsx:1: the field has no visible focus line",
  );
  expect(found.some((line) => line.includes("good.tsx"))).toBe(false);
});

test("focus rings need their borders even when cx spans lines", async () => {
  expect(
    await violations({
      "apps/app/src/row.tsx": `cx(
  BOX_FOCUS_RING,
  "border-b",
);
cx(
  UNDERLINE_FOCUS_RING,
  "border",
);`,
    }),
  ).toEqual([
    "apps/app/src/row.tsx:1: the focus box needs a border",
    "apps/app/src/row.tsx:5: the focus underline needs a bottom border",
  ]);
});

test("a toolkit that writes to GitHub uses the shared voice; reading needs no voice", async () => {
  const found = await violations({
    "toolkits/example/write.ts": `await github.restWrite("POST", path, { body: "Tendy here." }, again)`,
    "toolkits/example/read.ts": `await github.rest("GET", path, null)`,
    "toolkits/example/send.ts": `import { replied } from "../garden/voice"; await github.graphqlWrite(ADD_REPLY, { body: replied(text) })`,
  });
  expect(found).toEqual([
    "toolkits/example/write.ts: Tendy here.",
    "toolkits/example/write.ts: writes to GitHub without the shared voice",
  ]);
});

test("compose and tracer scenarios cannot mistake a name they chose for one Tend assigned", async () => {
  const found = await violations({
    "apps/daemon/src/compose.test.ts": `start({ name: "Juniper" })`,
    "tests/tracer/example.ts": `start({ name: "Shelf check" })`,
  });
  expect(found).toEqual([
    "apps/daemon/src/compose.test.ts: Juniper is also a name Tend assigns",
  ]);
});
