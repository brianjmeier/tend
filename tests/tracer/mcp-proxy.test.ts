import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  fakeOAuthMcpServer,
  type FakeOAuthMcpServer,
} from "../../apps/daemon/src/mcp-proxy/fake-server";
import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder, isRunValues } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";

const PROBER = `import { defineRole } from "tend"

export default defineRole({
  id: "prober",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`;

type Seen = {
  readonly signedIn: unknown;
  readonly replies: readonly string[];
  readonly rows: readonly TranscriptRow[];
  readonly holding: readonly string[];
  readonly secretModes: readonly number[];
  readonly signInsAfter: readonly string[];
  readonly holdingAfter: readonly string[];
  readonly secretsAtTheEnd: readonly string[];
  readonly calls: number;
};

const filesIn = async (folder: string): Promise<readonly string[]> => {
  const names = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return names
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name));
};

const stillThere = async (path: string): Promise<Buffer> => {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return Buffer.alloc(0);
    throw error;
  }
};

const mcpProxyRun = async (root: string): Promise<Seen> => {
  let fake: FakeOAuthMcpServer | null = null;
  const remote = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) =>
      fake === null
        ? new Response("not ready", { status: 503 })
        : fake.serve(request),
  });
  const served = fakeOAuthMcpServer({
    origin: `http://127.0.0.1:${String(remote.port)}`,
    tools: [
      {
        name: "run_query",
        description: "Run a query over a dataset.",
        inputSchema: {
          type: "object",
          properties: { dataset: { type: "string" } },
          required: ["dataset"],
        },
        answer: (args) => ({
          content: [{ type: "text", text: `rows of ${String(args.dataset)}` }],
          isError: false,
        }),
      },
    ],
    paging: { kind: "one page" },
    clients: { kind: "registered" },
  });
  fake = served;
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await writeFile(`${code}/roles/prober.ts`, PROBER);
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
    const home = (
      (await send("POST", "/v1/rpc/tendies.list", app, {}))
        .body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    await send("POST", "/v1/rpc/settings.write", app, {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const written = (
      await send("POST", "/v1/rpc/settings.writeHere", app, {
        id: "mcpProxy.servers",
        path: [],
        value: [{ name: "notes", url: served.mcpUrl, pinned: [] }],
      })
    ).body as Answer;
    if (written.kind !== "done")
      throw new Error(
        `mcpProxy.servers was not written: ${JSON.stringify(written)}`,
      );
    const begun = (
      await send("POST", "/v1/rpc/mcpProxy.signIn.begin", app, {
        machine: "local",
        server: "notes",
        start: "join",
      })
    ).body as { readonly key: string; readonly url: string };
    const signedIn = (
      await send("POST", "/v1/rpc/mcpProxy.signIn.complete", app, {
        machine: "local",
        key: begun.key,
        landing: served.approve(begun.url),
      })
    ).body;
    const answer = (
      await send("POST", "/v1/rpc/tendies.start", app, {
        role: RoleId.spelled("prober"),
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
    const prober = startedBy(answer);
    if (prober === null)
      throw new Error(
        `tendies.start did not start a prober: ${JSON.stringify(answer)}`,
      );
    const rows = async (): Promise<readonly TranscriptRow[]> =>
      (
        (
          await send("POST", "/v1/rpc/tendies.transcript", app, {
            tendy: prober,
            at: null,
          })
        ).body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (): Promise<readonly string[]> =>
      (await rows()).flatMap((row) =>
        row.kind === "agent" ? [row.words] : [],
      );
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    const turn = async (words: string, id: string): Promise<void> => {
      const before = (await agentRows()).length;
      await send("POST", "/v1/rpc/tendies.say", app, {
        tendy: prober,
        words,
        id,
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        `the prober did not answer "${words}"`,
        agentRows,
        (now) => now.length > before,
      );
    };
    await turn('search the MCP tools for "query"', "say-search");
    await turn(
      'call the MCP tool notes.run_query with {"dataset":"prod"}',
      "say-call",
    );
    const secrets = await filesIn(`${under}/secrets`);
    const held =
      (await Promise.all(secrets.map((path) => readFile(path, "utf8")))).find(
        (text) => text.includes("access_token"),
      ) ?? "{}";
    const access = (
      JSON.parse(held) as { readonly tokens: { readonly access_token: string } }
    ).tokens.access_token;
    const everything = [
      ...(await filesIn(under)),
      ...(await filesIn(code)),
      ...(await filesIn(root)).filter(
        (path) => !path.startsWith(`${under}/`) && !path.startsWith(`${code}/`),
      ),
    ];
    const holding = (
      await Promise.all(
        everything.map(async (path) =>
          (await stillThere(path)).includes(access)
            ? [path.slice(root.length + 1)]
            : [],
        ),
      )
    ).flat();
    const secretModes = await Promise.all(
      secrets.map(async (path) => (await stat(path)).mode & 0o777),
    );
    await send("POST", "/v1/rpc/mcpProxy.signOut", app, {
      machine: "local",
      server: "notes",
    });
    const secretsAfter = await filesIn(`${under}/secrets`);
    const signInsAfter = secretsAfter.filter((path) => !isRunValues(path));
    const holdingAfter = (
      await Promise.all(
        secretsAfter.map(async (path) =>
          (await stillThere(path)).includes(access) ? [path] : [],
        ),
      )
    ).flat();
    await turn(
      'call the MCP tool notes.run_query with {"dataset":"prod"}',
      "say-after",
    );
    const replies = await agentRows();
    const said = await rows();
    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      signedIn,
      replies,
      rows: said,
      holding,
      secretModes,
      signInsAfter,
      holdingAfter,
      secretsAtTheEnd: await filesIn(`${under}/secrets`),
      calls: served.counts.calls,
    };
  } finally {
    daemon.kill("SIGKILL");
    await remote.stop(true);
  }
};

describe("the tracer: an MCP server signed in through a pasted address, searched and called by a Tendy", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-mcpProxy-`);
    seen = await mcpProxyRun(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the sign-in completes from the address the sign-in page landed on", () => {
    expect(seen.signedIn).toEqual({
      kind: "done",
      done: { signedIn: "notes" },
    });
  });

  test("the Tendy finds the server's tool by search and its call answers the server's result", () => {
    expect(seen.replies.slice(0, 2)).toEqual([
      "I found notes.run_query.",
      "The MCP tool answered: rows of prod",
    ]);
  });

  test("the token is kept only in the daemon's secret store, readable by its owner alone", () => {
    expect([
      seen.holding.length,
      seen.holding.every(
        (path) => path.startsWith("u/secrets/") && !isRunValues(path),
      ),
      [...new Set(seen.secretModes)],
    ]).toEqual([1, true, [0o600]]);
  });

  test("after Sign out the sign-in is forgotten and the Tendy's call is refused, saying where to sign in", () => {
    expect([
      seen.signInsAfter,
      seen.holdingAfter,
      seen.secretsAtTheEnd,
    ]).toEqual([[], [], []]);
    expect(seen.replies[2]).toBe(
      'The MCP call was refused: The MCP server "notes" is signed out on local: sign in under MCP servers in local\'s settings.',
    );
    expect(seen.calls).toBe(1);
  });
});
