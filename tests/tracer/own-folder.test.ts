import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type RoleInfo,
  type TendyLine,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
} from "./daemon";

const LAMP = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "lamp",
  name: "Lamp",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lit: { says: "Says whether the lamp is lit.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("lit", true) } },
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

export default defineRole({ id: "lighter", tools: ["lamp.lit"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;

const OLDER = `import { defineRole } from "tend"
export default defineRole({ id: "older", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all" })
`;

type Seen = {
  readonly yoursBefore: unknown;
  readonly yoursAfter: unknown;
  readonly yoursRefused: unknown;
  readonly yoursCleared: unknown;
  readonly before: readonly string[];
  readonly written: Sent;
  readonly after: readonly string[];
  readonly called: Sent;
  readonly cleared: readonly string[];
};

const told = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const own = `${root}/own`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await mkdir(`${own}/toolkits`, { recursive: true });
  await mkdir(`${own}/roles`, { recursive: true });
  await writeFile(`${own}/toolkits/lamp.ts`, LAMP);
  await writeFile(`${own}/roles/lighter.ts`, LIGHTER);
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      code,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const { until } = await waiting(socket, app, AbortSignal.timeout(25_000));
    const roles = async (): Promise<readonly string[]> =>
      (
        (await send("POST", "/v1/rpc/roles.list", app, {}))
          .body as readonly RoleInfo[]
      ).map((role) => role.id);
    const rolesOnceThey = (
      hold: (ids: readonly string[]) => boolean,
    ): Promise<readonly string[]> => until("the roles", roles, hold);

    const yours = async (): Promise<unknown> =>
      (await send("POST", "/v1/rpc/code.yours", app, { machine: "local" }))
        .body;
    const yoursOnceIt = (hold: (read: unknown) => boolean): Promise<unknown> =>
      until("your folder's read", yours, hold);
    const kindOf = (read: unknown): string =>
      (read as { readonly kind: string }).kind;

    const before = await roles();
    const yoursBefore = await yours();
    const written = await send("POST", "/v1/rpc/settings.writeHere", app, {
      id: "code.own",
      path: [],
      value: own,
    });
    const after = await rolesOnceThey((ids) => ids.includes("lighter"));
    const yoursAfter = await yoursOnceIt((read) => kindOf(read) !== "loading");
    const home = (
      (await send("POST", "/v1/rpc/tendies.list", app, {}))
        .body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const answer = (
      await send("POST", "/v1/rpc/tendies.start", app, {
        role: RoleId.spelled("lighter"),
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
        `tendies.start did not start a lighter: ${JSON.stringify(answer)}`,
      );
    const tokenFile = `${under}/work/${started}/token`;
    await until(
      tokenFile,
      () =>
        stat(tokenFile).then(
          () => true,
          () => false,
        ),
      (there) => there,
    );
    const token = await readFile(tokenFile, "utf8");
    const called = await send("POST", "/v1/rpc/tools.call", token, {
      call: "lamp.lit",
      input: {},
    });
    await writeFile(`${own}/roles/older.ts`, OLDER);
    const yoursRefused = await yoursOnceIt(
      (read) =>
        kindOf(read) === "current" &&
        (read as { readonly refused: readonly unknown[] }).refused.length > 0,
    );
    await send("POST", "/v1/rpc/settings.writeHere", app, {
      id: "code.own",
      path: [],
      value: null,
    });
    const cleared = await rolesOnceThey((ids) => !ids.includes("lighter"));
    const yoursCleared = await yours();

    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      yoursBefore,
      yoursAfter,
      yoursRefused,
      yoursCleared,
      before,
      written,
      after,
      called,
      cleared,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the daemon is told where your folder is", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-own-`);
    seen = await told(root);
  }, 30_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("with code.own empty, the roles are the shipped ones alone", () => {
    expect([
      seen.before.includes("builder"),
      seen.before.includes("lighter"),
    ]).toEqual([true, false]);
  });

  test("once code.own names your folder, the running daemon lists its role, and a Tendy of it calls its toolkit's tool, with no restart", () => {
    expect(seen.written).toMatchObject({ status: 200, body: { kind: "done" } });
    expect([
      seen.after.includes("lighter"),
      seen.after.includes("builder"),
    ]).toEqual([true, true]);
    expect(seen.called).toEqual({
      status: 200,
      body: { kind: "done", done: { lit: true } },
    });
  });

  test("cleared again, your folder's role is gone and the shipped ones stay", () => {
    expect([
      seen.cleared.includes("lighter"),
      seen.cleared.includes("builder"),
    ]).toEqual([false, true]);
  });

  test("the machine answers what came from your folder: nothing named, then its role and toolkit by name, then nothing named again", () => {
    expect([seen.yoursBefore, seen.yoursAfter, seen.yoursCleared]).toEqual([
      { kind: "unnamed", from: "here" },
      {
        kind: "current",
        plugins: [],
        from: "here",
        notes: [],
        refused: [],
        folder: `${root}/own`,
        roles: ["lighter"],
        toolkits: ["Lamp"],
      },
      { kind: "unnamed", from: "here" },
    ]);
  });

  test("a role file written before a role said its colours and whether New Tendy offers it first is refused once, in one sentence naming both fields; the rest of your folder and the shipped folder still run", () => {
    const refused = seen.yoursRefused as {
      readonly kind: string;
      readonly refused: readonly {
        readonly name: string;
        readonly why: string;
      }[];
      readonly roles: readonly string[];
      readonly toolkits: readonly string[];
    };
    expect([
      refused.kind,
      refused.refused,
      refused.roles,
      refused.toolkits,
    ]).toEqual([
      "current",
      [
        {
          name: "roles/older.ts",
          why: 'role "older": palette and offeredFirst are needed: add the line palette: "role-1" for the colours its Tendies wear, with any one of "home", "role-1", "role-2", "role-3", "role-4", "role-5" or "role-6" in its quotes, and the line offeredFirst: false, or true when New Tendy offers this role first',
        },
      ],
      ["lighter"],
      ["Lamp"],
    ]);
  });
});
