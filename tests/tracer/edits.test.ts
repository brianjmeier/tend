import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<unknown>;
  readonly waits: Waiting;
};

type Seen = {
  readonly said: Answer;
  readonly tool: TranscriptRow | undefined;
  readonly file: string;
  readonly path: string;
};

const daemonOn = async (
  under: string,
  home: string,
  program: string,
): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    {
      env: { ...DAEMON_ENV, HOME: home },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  const send = sender(socket);
  return {
    daemon,
    rpc: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
    waits: await waiting(socket, app, AbortSignal.timeout(80_000)),
  };
};

const rowsOf = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await running.rpc("tendies.transcript", {
      tendy,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const home = `${root}/home`;
  const program = `${root}/program`;
  const path = `${root}/work/shelf.txt`;
  await mkdir(home, { recursive: true });
  await mkdir(`${root}/work`, { recursive: true });
  await writeFile(path, "jam\nbread\n");
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const running = await daemonOn(under, home, program);
  try {
    const gardener = (
      (await running.rpc("tendies.list", {})) as readonly TendyLine[]
    ).find((one) => one.parent === null)!;
    await running.rpc("settings.write", {
      tendy: gardener.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const tendy = startedBy(
      (await running.rpc("tendies.start", {
        role: RoleId.spelled("builder"),
        parent: gardener.id,
        name: null,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })) as Answer,
    );
    if (tendy === null)
      throw new Error("tendies.start did not start a Builder");
    const said = (await running.rpc("tendies.say", {
      tendy,
      words: `edit ${path} replacing "bread" with "honey"`,
      id: "say-edit",
      goes: "now",
      files: [],
      pointed: [],
    })) as Answer;
    const rows = await running.waits.until(
      "the Builder's answer",
      () => rowsOf(running, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    return {
      said,
      tool: rows.find((row) => row.kind === "tool"),
      file: await readFile(path, "utf8"),
      path,
    };
  } finally {
    running.daemon.kill("SIGTERM");
    await running.daemon.exited;
  }
};

let root = "";
let seen: Seen | null = null;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-edits-`);
  seen = await ran(root);
}, 90_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the tracer: a file a Tendy edits, through one real daemon and the Claude Code stand-in", () => {
  test("the stand-in's Edit changes the file, and the transcript read back holds the tool row with its diff", () => {
    const { said, tool, file, path } = seen!;
    expect(said.kind).toBe("done");
    expect(file).toBe("jam\nhoney\n");
    expect(tool?.kind === "tool" ? [tool.outcome, tool.edits] : tool).toEqual([
      { kind: "done" },
      {
        files: [{ kind: "unnumbered", path, diff: "-bread\n+honey" }],
        cut: { kind: "whole" },
        added: 1,
        removed: 1,
      },
    ]);
  });
});
