import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  daemonCompile,
  headOf,
  hostTarget,
  sdkDigest,
  sdkFilesIn,
  TSC,
} from "../../apps/pack/src/index";
import { POINTER_TEXT } from "../../apps/daemon/src/loader/sdk";
import { lines } from "../../packages/programs/src/lines";
import { installUnder, VERSION_PIN } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { CODE, DAEMON_ENV, sender, waiting } from "./daemon";

const REPO = resolve(import.meta.dir, "../..");

const LAMP = (
  onlyReads: string,
): string => `import { basename } from "node:path"

import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "lamp",
  name: basename("/toolkits/Lamp"),
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lit: { says: "Says whether the lamp is lit.", input: {}, onlyReads: ${onlyReads}, calledBy: "anyone", call: async () => done("lit", true) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

const LIGHTER = `import { defineRole } from "tend"

export default defineRole({ id: "lighter", tools: ["lamp.lit"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], programTools: "all", palette: "role-1", offeredFirst: false, worksIn: { kind: "folder" } })
`;

const LAMP_TEST = (
  lit: string,
): string => `import { expect, test } from "bun:test"

import { done } from "tend"
import { garden } from "tend/testing"

import lighter from "../../roles/lighter"
import lamp from "./index"

test("a lighter in a fake garden is told the lamp is lit", async () => {
  const g = garden({ toolkits: [lamp], roles: [lighter] })
  expect(await g.wear("lighter").call("lamp.lit", {})).toEqual(done("lit", ${lit}))
})
`;

const RUN_MS = 90_000;

type Ran = { readonly code: number; readonly said: string };

type Seen = {
  readonly code: string;
  readonly own: string;
  readonly listed: readonly string[];
  readonly pointer: string;
  readonly link: string;
  readonly git: string;
  readonly yours: unknown;
  readonly typed: Ran;
  readonly ran: Ran;
  readonly mistyped: Ran;
  readonly expectedWrong: Ran;
  readonly swapped: unknown;
  readonly unlinked: string;
  readonly swappedRun: Ran;
};

const ran = async (
  cmd: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<Ran> => {
  const child = Bun.spawn([...cmd], {
    cwd,
    env,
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

const kindOf = (read: unknown): string =>
  (read as { readonly kind: string }).kind;

const refusedIn = (read: unknown): readonly unknown[] =>
  (read as { readonly refused: readonly unknown[] }).refused;

const told = async (root: string): Promise<Seen> => {
  const files = realWorld().files;
  const app = `${root}/app`;
  const code = `${app}/code`;
  const own = `${root}/own`;
  const under = `${root}/u`;
  const target = hostTarget(process.platform, process.arch)!.target;
  const env: readonly (readonly [string, string])[] = [
    ["PATH", process.env.PATH ?? ""],
    ["HOME", root],
  ];
  const [carried, digested, head] = await Promise.all([
    sdkFilesIn(files, REPO),
    sdkDigest(files, REPO),
    headOf(realWorld().processes, env, REPO),
  ]);
  if (carried.kind === "refused" || digested.kind === "refused")
    throw new Error("the tree's SDK is not whole");
  if (head.kind === "refused") throw new Error(head.why);
  const [compiled] = await Promise.all([
    realWorld().processes.run(
      daemonCompile(
        REPO,
        process.execPath,
        env,
        `${VERSION_PIN}+sdkproof`,
        digested.digest,
        head.value,
        target,
        `${app}/tend-daemon`,
      ),
      null,
    ),
    cp(CODE, code, { recursive: true }).then(() =>
      Promise.all(
        carried.paths.map(async (path) =>
          files.writeAtomic(
            `${code}/${path}`,
            await files.read(`${REPO}/${path}`),
          ),
        ),
      ),
    ),
    mkdir(`${own}/toolkits/lamp`, { recursive: true })
      .then(() => writeFile(`${own}/toolkits/lamp/index.ts`, LAMP("true")))
      .then(() =>
        writeFile(`${own}/toolkits/lamp/index.test.ts`, LAMP_TEST("true")),
      ),
    mkdir(`${own}/roles`, { recursive: true }).then(() =>
      writeFile(`${own}/roles/lighter.ts`, LIGHTER),
    ),
  ]);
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
    const yours = async (): Promise<unknown> =>
      (
        await send("POST", "/v1/rpc/code.yours", credential, {
          machine: "local",
        })
      ).body;
    const { until } = await waiting(
      socket,
      credential,
      AbortSignal.timeout(RUN_MS),
    );
    const yoursOnceIt = (hold: (read: unknown) => boolean): Promise<unknown> =>
      until("your folder's read", yours, hold);
    await send("POST", "/v1/rpc/settings.writeHere", credential, {
      id: "code.own",
      path: [],
      value: own,
    });
    const current = await yoursOnceIt((read) => kindOf(read) === "current");
    const listed = (await readdir(own, { recursive: true }))
      .filter((path) => !path.startsWith(".tend/sdk/"))
      .sort();
    const pointer = await readFile(`${own}/tsconfig.json`, "utf8");
    const link = await readlink(`${own}/.tend/sdk`);
    const gitEnv = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: root,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    };
    await ran(["git", "init", "-q"], own, gitEnv);
    const git = (
      await ran(["git", "status", "--porcelain", "--ignored"], own, gitEnv)
    ).said;
    await rm(`${own}/.git`, { recursive: true, force: true });

    const person = { PATH: "/usr/bin:/bin", HOME: root, BUN_BE_BUN: "1" };
    const typeCheck = (): Promise<Ran> =>
      ran([`${app}/tend-daemon`, `.tend/sdk/${TSC}`, "-p", "."], own, person);
    const testRun = (): Promise<Ran> =>
      ran([`${app}/tend-daemon`, "test"], own, person);
    const [typed, tested] = await Promise.all([typeCheck(), testRun()]);
    await writeFile(`${own}/toolkits/lamp/index.ts`, LAMP('"yes"'));
    const mistyped = await typeCheck();
    await writeFile(`${own}/toolkits/lamp/index.ts`, LAMP("true"));
    await writeFile(`${own}/toolkits/lamp/index.test.ts`, LAMP_TEST("false"));
    const expectedWrong = await testRun();
    await writeFile(`${own}/toolkits/lamp/index.test.ts`, LAMP_TEST("true"));
    await yoursOnceIt(
      (read) => kindOf(read) === "current" && refusedIn(read).length === 0,
    );

    await appendFile(`${code}/packages/tend/src/answers.ts`, "\n");
    await writeFile(`${own}/roles/lighter.ts`, `${LIGHTER}\n`);
    const swapped = await yoursOnceIt(
      (read) =>
        kindOf(read) === "current" &&
        JSON.stringify(read).includes("the SDK carried in"),
    );
    const unlinked = await readlink(`${own}/.tend/sdk`).then(
      () => "linked",
      () => "unlinked",
    );
    const swappedRun = await testRun();

    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      code,
      own,
      listed,
      pointer,
      link,
      git,
      yours: current,
      typed,
      ran: tested,
      mistyped,
      expectedWrong,
      swapped,
      unlinked,
      swappedRun,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a toolkit in a folder outside the tree type-checks and runs its test against what the app carries", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-sdk-`);
    seen = await told(root);
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("named in code.own, your folder is loaded, and the daemon has put a tsconfig.json that names no machine beside .tend, whose link names the SDK carried in its own code folder", () => {
    expect(seen.yours).toMatchObject({
      kind: "current",
      folder: seen.own,
      roles: ["lighter"],
      toolkits: ["Lamp"],
    });
    expect(seen.listed).toEqual([
      ".tend",
      ".tend/.gitignore",
      ".tend/sdk",
      "roles",
      "roles/lighter.ts",
      "toolkits",
      "toolkits/lamp",
      "toolkits/lamp/index.test.ts",
      "toolkits/lamp/index.ts",
      "tsconfig.json",
    ]);
    expect([seen.pointer, seen.link]).toEqual([POINTER_TEXT, seen.code]);
  });

  test("in a git checkout of your folder, .tend is ignored whole, and what is yours shows as yours", () => {
    expect(
      seen.git
        .split("\n")
        .filter((line) => line !== "")
        .sort(),
    ).toEqual(["!! .tend/", "?? roles/", "?? toolkits/", "?? tsconfig.json"]);
  });

  test("the folder type-checks with the TypeScript the app carries, run by the daemon itself as bun, against the SDK's own types, Bun's and Node's, all from the code folder, with no node_modules of its own and no bun or node on the PATH", () => {
    expect(seen.typed).toEqual({ code: 0, said: "" });
  });

  test("its test runs against tend/testing with the daemon itself as bun, and no bun on the PATH", () => {
    expect([seen.ran.code, seen.ran.said]).toEqual([
      0,
      expect.stringContaining(" 1 pass"),
    ]);
  });

  test("a type error in the toolkit turns the type-check red, naming the file", () => {
    expect([seen.mistyped.code, seen.mistyped.said]).toEqual([
      2,
      expect.stringContaining("toolkits/lamp/index.ts(12,"),
    ]);
  });

  test("a wrong expectation turns the test red", () => {
    expect([seen.expectedWrong.code, seen.expectedWrong.said]).toEqual([
      1,
      expect.stringContaining(" 1 fail"),
    ]);
  });

  test("an SDK in the code folder that is not the one the daemon was compiled with does not decide the load: your folder stays loaded with the words beside it, .tend/sdk is removed, and the test cannot reach the SDK at all", () => {
    expect(seen.swapped).toMatchObject({
      kind: "current",
      roles: ["lighter"],
      notes: [
        `the SDK carried in ${seen.code} is not the one this daemon was built with, so .tend/sdk is not set and a test in your folder cannot run: install Tend again`,
      ],
    });
    expect([seen.unlinked, seen.swappedRun.code, seen.swappedRun.said]).toEqual(
      ["unlinked", 1, expect.stringContaining("Cannot find package 'tend'")],
    );
  });
});
