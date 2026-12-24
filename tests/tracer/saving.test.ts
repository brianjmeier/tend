import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  daemonCompile,
  headOf,
  hostTarget,
  RUNTIME,
  sdkDigest,
  sdkFilesIn,
  shippedFilesIn,
} from "../../apps/pack/src/index";
import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
  type TendyId,
  type TranscriptPage,
} from "../../packages/protocol/src/index";
import type { CodeHere } from "../../packages/tend/src/index";
import { installUnder, VERSION_PIN } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { testLine } from "../../toolkits/saving/index";
import {
  DAEMON_ENV,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";

const REPO = resolve(import.meta.dir, "../..");

const SAVER = `import { defineRole } from "tend"

export default defineRole({ id: "saver", tools: ["saving.where", "board.component"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;

const LAMP = (
  owner: string,
  lit: string,
): string => `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "lamp",
  name: "Lamp",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lit: { says: "Says whether the lamp of the named owner is lit.", input: { owner: "string" }, onlyReads: true, calledBy: "anyone", call: async (_tend, input) => done("lit", { owner: input.owner, lit: ${lit} }) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
${owner}`;

const LAMP_TEST = `import { expect, test } from "bun:test"

import { defineRole, done } from "tend"
import { garden } from "tend/testing"

import lamp from "./index"

const lighter = defineRole({ id: "lighter", tools: ["lamp.lit"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

test("the lamp of an owner the fake garden makes up is lit", async () => {
  const g = garden({ toolkits: [lamp], roles: [lighter] })
  expect(await g.wear("lighter").call("lamp.lit", { owner: "owner-1" })).toEqual(done("lit", { owner: "owner-1", lit: true }))
})
`;

const KEPT = (desk: string): string => `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "kept",
  name: "Kept",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {
    desk: ${desk.replaceAll("\n", "\n    ")},
  },
  results: [],
  ended: async () => {},
})
`;

const KEEPER = `import { defineRole } from "tend"

export default defineRole({ id: "keeper", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "kept.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;

const NOTES = {
  id: "notes",
  title: "Kept notes",
  component: "drawn",
  source: { name: "garden.drawing", params: { drawing: "notes" } },
};

const DRAWING = (component: string): string =>
  component.replace('component: "drawn"', 'component: "drawing"');

type Ran = { readonly code: number; readonly said: string };

type State =
  | {
      readonly kind: "loaded";
      readonly notes: readonly string[];
      readonly refused: readonly {
        readonly name: string;
        readonly why: string;
      }[];
      readonly toolkits: readonly string[];
      readonly roles: readonly string[];
      readonly plugins: readonly unknown[];
    }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly plugins: readonly unknown[];
    }
  | { readonly kind: "reading"; readonly words: string };

const loadedWith = (state: State, toolkit: string): boolean =>
  state.kind === "loaded" && state.toolkits.includes(toolkit);

const loadedRole = (state: State, role: string): boolean =>
  state.kind === "loaded" && state.roles.includes(role);

type Where = {
  readonly active: NonNullable<CodeHere["active"]>;
  readonly folder: string;
  readonly state: State;
  readonly namesThisGarden: readonly {
    readonly file: string;
    readonly words: readonly string[];
  }[];
  readonly unread: readonly string[];
  readonly typeCheck: string;
  readonly test: string;
  readonly examples: {
    readonly folder: string;
    readonly readme: string;
    readonly typeCheck: string;
    readonly test: string;
  };
};

type Seen = {
  readonly code: string;
  readonly own: string;
  readonly home: TendyId;
  readonly saverName: string;
  readonly first: Where;
  readonly leaked: Where;
  readonly typed: Ran;
  readonly tested: Ran;
  readonly mistyped: Ran;
  readonly expectedWrong: Ran;
  readonly onBun: Ran;
  readonly saved: Where;
  readonly examplesTyped: Ran;
  readonly examplesTested: Ran;
  readonly locked: unknown;
  readonly component: string;
  readonly keptTyped: Ran;
  readonly keptLoaded: Where;
  readonly keeperBoard: string;
  readonly mangledTyped: Ran;
  readonly mangled: Where;
  readonly exampleBroken: Ran;
  readonly exampleDropped: Ran;
};

const shell = async (line: string, home: string): Promise<Ran> => {
  const child = Bun.spawn(["/bin/sh", "-c", line], {
    cwd: home,
    env: { PATH: "/usr/bin:/bin", HOME: home },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, said: `${out}${err}` };
};

const TOLD = "Tend answered: ";

const answerIn = (words: string): Answer => {
  if (!words.startsWith(TOLD))
    throw new Error(`the stand-in did not say what Tend answered: ${words}`);
  return JSON.parse(words.slice(TOLD.length)) as Answer;
};

const doneWith = <T>(answer: Answer, name: string): T => {
  if (answer.kind !== "done")
    throw new Error(`Tend refused: ${JSON.stringify(answer)}`);
  return (answer.done as Record<string, unknown>)[name] as T;
};

const writeFiles = async (
  code: string,
  paths: readonly string[],
): Promise<void> => {
  const files = realWorld().files;
  await Promise.all(
    paths.map(async (path) =>
      files.writeAtomic(`${code}/${path}`, await files.read(`${REPO}/${path}`)),
    ),
  );
};

type Said = { readonly n: number; readonly words: string };

const told = async (root: string): Promise<Seen> => {
  const files = realWorld().files;
  const app = `${root}/app`;
  const code = `${app}/code`;
  const own = `${root}/own`;
  const under = `${root}/u`;
  const program = `${root}/program`;
  const target = hostTarget(process.platform, process.arch)!.target;
  const env: readonly (readonly [string, string])[] = [
    ["PATH", process.env.PATH ?? ""],
    ["HOME", root],
  ];
  const [carried, shipped, head] = await Promise.all([
    sdkFilesIn(files, REPO),
    shippedFilesIn(files, REPO),
    headOf(realWorld().processes, env, REPO),
  ]);
  if (carried.kind === "refused")
    throw new Error("the tree's SDK is not whole");
  if (head.kind === "refused") throw new Error(head.why);
  const digested = await sdkDigest(files, REPO);
  if (digested.kind === "refused")
    throw new Error("the tree's SDK is not whole");
  const compile = (platform: typeof target | "native", name: string) =>
    realWorld().processes.run(
      daemonCompile(
        REPO,
        process.execPath,
        env,
        `${VERSION_PIN}+savingproof`,
        digested.digest,
        head.value,
        platform,
        `${app}/${name}`,
      ),
      null,
    );
  const [native, portable] = await Promise.all([
    compile("native", "tend-daemon"),
    compile(target, RUNTIME),
    writeFiles(code, [...shipped, ...carried.paths]).then(() =>
      writeFile(`${code}/roles/saver.ts`, SAVER),
    ),
    mkdir(own, { recursive: true }),
    writeFile(program, PROGRAM).then(() => chmod(program, 0o755)),
  ]);
  for (const compiled of [native, portable])
    if (compiled.exit.kind !== "code" || compiled.exit.code !== 0)
      throw new Error(
        `the daemon did not compile: ${new TextDecoder().decode(compiled.stderr)}`,
      );

  const daemon = Bun.spawn(
    [`${app}/tend-daemon`, "--under", under, "--code", code],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const socket = installUnder(under).socket;
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const credential = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, credential, standingIn(program, ["local"]));
    const home = (
      (await send("POST", "/v1/rpc/tendies.list", credential, {}))
        .body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    await send("POST", "/v1/rpc/settings.write", credential, {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const { until } = await waiting(
      socket,
      credential,
      AbortSignal.timeout(150_000),
    );
    const yours = async (): Promise<unknown> =>
      (
        await send("POST", "/v1/rpc/code.yours", credential, {
          machine: "local",
        })
      ).body;
    const stateOf = (read: unknown): string =>
      (read as { readonly kind: string }).kind;
    await send("POST", "/v1/rpc/settings.writeHere", credential, {
      id: "code.own",
      path: [],
      value: own,
    });
    await until(
      "your folder's read",
      yours,
      (read) => stateOf(read) !== "loading",
    );

    const startOf = async (role: string): Promise<string> => {
      const answer = (
        await send("POST", "/v1/rpc/tendies.start", credential, {
          role: RoleId.spelled(role),
          parent: home.id,
          name: null,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer;
      const started = startedBy(answer);
      if (started === null)
        throw new Error(
          `tendies.start did not start a ${role}: ${JSON.stringify(answer)}`,
        );
      return started;
    };
    const nameOf = async (tendy: string): Promise<string> =>
      (
        (await send("POST", "/v1/rpc/tendies.list", credential, {}))
          .body as readonly TendyLine[]
      ).find((one) => one.id === tendy)!.name;
    const saver = await startOf("saver");
    const saverName = await nameOf(saver);
    const lastSaid = async (): Promise<Said> => {
      const rows = (
        (
          await send("POST", "/v1/rpc/tendies.transcript", credential, {
            tendy: saver,
            at: null,
          })
        ).body as TranscriptPage
      ).rows;
      return rows.reduce<Said>(
        (last, one) =>
          one.row.kind === "agent" && one.n > last.n
            ? { n: one.n, words: one.row.words }
            : last,
        { n: -1, words: "" },
      );
    };
    let turns = 0;
    const asked = async (call: string, input: unknown): Promise<Answer> => {
      const before = (await lastSaid()).n;
      turns += 1;
      await send("POST", "/v1/rpc/tendies.say", credential, {
        tendy: saver,
        words: `call the Tend tool ${call} with ${JSON.stringify(input)}`,
        id: `say-${turns}`,
        goes: "now",
        files: [],
        pointed: [],
      });
      return answerIn(
        (
          await until(
            `the saver did not answer ${call}`,
            lastSaid,
            (now) => now.n > before,
          )
        ).words,
      );
    };
    const where = async (): Promise<Where> =>
      doneWith<Where>(await asked("saving.where", {}), "here");
    const whereOnce = (holds: (seen: Where) => boolean): Promise<Where> =>
      until("saving.where", where, holds);

    const here = await where();
    const lamp = `${here.folder}/toolkits/lamp`;
    await mkdir(lamp, { recursive: true });
    await writeFile(
      `${lamp}/index.ts`,
      LAMP(`// kept for ${saverName}\n`, "true"),
    );
    await writeFile(`${lamp}/index.test.ts`, LAMP_TEST);
    const leaked = await whereOnce((seen) => seen.namesThisGarden.length > 0);
    await writeFile(`${lamp}/index.ts`, LAMP("", "true"));
    const [typed, examplesTyped, tested, onBun, examplesTested] =
      await Promise.all([
        shell(here.typeCheck, root),
        shell(here.examples.typeCheck, root),
        shell(here.test, root),
        shell(testLine("bun", here.folder), root),
        shell(here.examples.test, root),
      ]);
    await writeFile(`${lamp}/index.ts`, LAMP("", "undeclaredLight"));
    const mistyped = await shell(here.typeCheck, root);
    await writeFile(`${lamp}/index.ts`, LAMP("", "false"));
    const expectedWrong = await shell(here.test, root);
    await writeFile(`${lamp}/index.ts`, LAMP("", "true"));
    const saved = await whereOnce(
      (seen) =>
        loadedWith(seen.state, "Lamp") && seen.namesThisGarden.length === 0,
    );

    const proposed = (
      await send("POST", "/v1/rpc/boards.propose", credential, {
        board: { kind: "tendy", tendy: saver },
        edit: { kind: "add", region: NOTES },
      })
    ).body;
    if ((proposed as { readonly kind: string }).kind !== "proposed")
      throw new Error(
        `the region was not proposed: ${JSON.stringify(proposed)}`,
      );
    const locked = (
      await send("POST", "/v1/rpc/boards.lock", credential, {
        board: { kind: "tendy", tendy: saver },
      })
    ).body;
    const component = doneWith<string>(
      await asked("board.component", { tendy: saverName }),
      "component",
    );
    await mkdir(`${here.folder}/toolkits/kept`, { recursive: true });
    await mkdir(`${here.folder}/roles`, { recursive: true });
    await writeFile(`${here.folder}/toolkits/kept/index.ts`, KEPT(component));
    await writeFile(`${here.folder}/roles/keeper.ts`, KEEPER);
    const [keptTyped, keptLoaded] = await Promise.all([
      shell(here.typeCheck, root),
      whereOnce((seen) => loadedRole(seen.state, "keeper")),
    ]);
    const keeper = await startOf("keeper");
    const keeperBoard = doneWith<string>(
      await asked("board.component", { tendy: await nameOf(keeper) }),
      "component",
    );
    await writeFile(
      `${here.folder}/toolkits/kept/index.ts`,
      KEPT(DRAWING(component)),
    );
    const [mangledTyped, mangled] = await Promise.all([
      shell(here.typeCheck, root),
      whereOnce(
        (seen) => seen.state.kind === "loaded" && seen.state.refused.length > 0,
      ),
    ]);

    const words = `${here.examples.folder}/toolkits/greeting/words.ts`;
    await appendFile(words, '\nexport const broken: number = "one"\n');
    const exampleBroken = await shell(here.examples.typeCheck, root);
    await rm(words);
    const exampleDropped = await shell(here.examples.typeCheck, root);

    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      code,
      own,
      home: home.id,
      saverName,
      first: here,
      leaked,
      typed,
      tested,
      mistyped,
      expectedWrong,
      onBun,
      saved,
      examplesTyped,
      examplesTested,
      locked,
      component,
      keptTyped,
      keptLoaded,
      keeperBoard,
      mangledTyped,
      mangled,
      exampleBroken,
      exampleDropped,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a Tendy saves a toolkit into the person's folder with nothing but saving.where, board.component and a shell with only /usr/bin and /bin", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-saving-`);
    seen = await told(root);
  }, 200_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("on a folder that holds nothing yet, saving.where answers the folder, Settings' words that it holds neither toolkits/ nor roles/, the two lines with the bundled runtime and the SDK it carries, and the examples carried in its code folder", () => {
    const program = seen.first.typeCheck.split("'")[1]!;
    expect([
      program.endsWith(`${root.split("/").at(-1)}/app/tend-runtime`),
      seen.first,
    ]).toEqual([
      true,
      {
        folder: seen.own,
        active: {
          garden: seen.home,
          role: RoleId.spelled("saver"),
          safety: "yolo",
          automations: "on",
          toolkits: expect.arrayContaining([
            { toolkit: "saving", name: "Saving", from: [{ kind: "role" }] },
            { toolkit: "board", name: "Board", from: [{ kind: "role" }] },
          ]),
          listeners: [],
        },
        state: {
          kind: "refused",
          why: `${seen.own} holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it`,
          plugins: [],
        },
        namesThisGarden: [],
        unread: [],
        typeCheck: `BUN_BE_BUN=1 '${program}' '${seen.code}/node_modules/typescript/lib/tsc.js' -p '${seen.own}'`,
        test: `(cd -- '${seen.own}' && BUN_BE_BUN=1 '${program}' test)`,
        examples: {
          folder: `${seen.code}/tests/own`,
          readme: `${seen.code}/tests/own/README.md`,
          typeCheck: `BUN_BE_BUN=1 '${program}' '${seen.code}/node_modules/typescript/lib/tsc.js' -p '${seen.code}/tests/own'`,
          test: `(cd -- '${seen.code}/tests/own' && BUN_BE_BUN=1 '${program}' test)`,
        },
      },
    ]);
  });

  test("a saved file that still names the Tendy that wrote it is answered by name, and once it is generalised the folder is loaded with nothing named", () => {
    expect(seen.leaked.namesThisGarden).toEqual([
      { file: "toolkits/lamp/index.ts", words: [seen.saverName] },
    ]);
    expect([seen.saved.state, seen.saved.namesThisGarden]).toEqual([
      {
        kind: "loaded",
        notes: [],
        refused: [],
        toolkits: ["Lamp"],
        roles: [],
        plugins: [],
      },
      [],
    ]);
  });

  test("run as given, the type-check line passes and the test line passes the toolkit's test in a fake garden", () => {
    expect(seen.typed).toEqual({ code: 0, said: "" });
    expect([seen.tested.code, seen.tested.said]).toEqual([
      0,
      expect.stringContaining(" 1 pass"),
    ]);
  });

  test("a type error turns the type-check line red naming the file, a wrong expectation turns the test line red, and the same line with bun in place of the daemon's program finds no bun", () => {
    expect([seen.mistyped.code, seen.mistyped.said]).toEqual([
      2,
      expect.stringContaining("toolkits/lamp/index.ts("),
    ]);
    expect([seen.expectedWrong.code, seen.expectedWrong.said]).toEqual([
      1,
      expect.stringContaining(" 1 fail"),
    ]);
    expect([seen.onBun.code, seen.onBun.said]).toEqual([
      127,
      expect.stringContaining("bun"),
    ]);
  });

  test("the examples type-check and pass their own tests from where the app carries them", () => {
    expect(seen.examplesTyped).toEqual({ code: 0, said: "" });
    expect([seen.examplesTested.code, seen.examplesTested.said]).toEqual([
      0,
      expect.stringMatching(/ \d+ pass\n 0 fail/),
    ]);
  });

  test("board.component answers the locked board as text that, written into a toolkit as a component, type-checks, loads, and gives a Tendy started from it the same board", () => {
    expect(seen.locked).toEqual({ kind: "changed" });
    expect(seen.component).toContain(
      '{ id: "notes", title: "Kept notes", component: "drawn", source: { name: "garden.drawing", params: {"drawing":"notes"} } },',
    );
    expect(seen.keptTyped).toEqual({ code: 0, said: "" });
    expect(seen.keptLoaded.state).toEqual({
      kind: "loaded",
      notes: [],
      refused: [],
      toolkits: ["Kept", "Lamp"],
      roles: ["keeper"],
      plugins: [],
    });
    expect(seen.keeperBoard).toBe(seen.component);
  });

  test("the same text with a component Tend does not draw still type-checks, and turns that toolkit refused in words that name the region and the components there are, while its last good version runs on", () => {
    expect(seen.mangledTyped).toEqual({ code: 0, said: "" });
    expect(seen.mangled.state).toEqual({
      kind: "loaded",
      notes: [],
      refused: [
        {
          name: "toolkits/kept",
          why: 'the component kept.desk is no board: Region "notes": "drawing" is not a component. The components are: always-running, bound-columns, bound-graph, bound-list, canvas, conversation, drawn, gardens, holds, needs-you, resources, tendies, tendies-started, tendy-header; the last version that loaded runs until this one does',
        },
      ],
      toolkits: ["Kept", "Lamp"],
      roles: ["keeper"],
      plugins: [],
    });
  });

  test("an example broken in the code folder, and one dropped from it, turn the examples' type-check red", () => {
    expect([seen.exampleBroken.code, seen.exampleBroken.said]).toEqual([
      2,
      expect.stringContaining("toolkits/greeting/words.ts("),
    ]);
    expect([seen.exampleDropped.code, seen.exampleDropped.said]).toEqual([
      2,
      expect.stringContaining("'./words'"),
    ]);
  });
});
