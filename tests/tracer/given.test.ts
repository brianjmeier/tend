import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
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
  receiptIn,
  RoleId,
  startedBy,
  type Answer,
  type GiveReceipt,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import { givenOf } from "../../apps/app/src/transcript/rows";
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

const XATTR = "/usr/bin/xattr";

const REPORT = Uint8Array.from(
  { length: 1024 * 1024 + 4096 },
  (_, n) => n % 253,
);

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<unknown>;
  readonly waits: Waiting;
};

type Landed = {
  readonly kind: string;
  readonly path: string;
  readonly name: string;
  readonly named: string;
  readonly label: string | null;
  readonly bytes: number;
};

type Seen = {
  readonly said: Answer;
  readonly reply: TranscriptRow | undefined;
  readonly receipt: GiveReceipt | null;
  readonly drawn: GiveReceipt | null;
  readonly named: string;
  readonly landed: readonly Landed[];
  readonly bytes: Uint8Array;
  readonly mark: string;
  readonly afterForget: readonly Landed[];
  readonly stillThere: boolean;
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

const markOf = async (path: string): Promise<string> => {
  if (!existsSync(XATTR)) return "no marker on this machine";
  const read = Bun.spawn([XATTR, "-p", "com.apple.quarantine", path], {
    stdout: "pipe",
    stderr: "ignore",
  });
  return (await new Response(read.stdout).text()).trim();
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const home = `${root}/home`;
  const program = `${root}/program`;
  const work = `${root}/work`;
  await mkdir(home, { recursive: true });
  await mkdir(work, { recursive: true });
  await writeFile(`${work}/report.bin`, REPORT);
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
      words: `give the person ${work}/report.bin labelled "The report"`,
      id: "say-give",
      goes: "now",
      files: [],
      pointed: [],
    })) as Answer;
    const rows = await running.waits.until(
      "the Builder's answer",
      () => rowsOf(running, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const tool = rows.find((row) => row.kind === "tool");
    const receipt = tool?.kind === "tool" ? receiptIn(tool.output) : null;
    const drawn =
      tool?.kind === "tool"
        ? givenOf(tool.tool, tool.outcome, tool.output)
        : null;
    const named = (
      (await running.rpc("tendies.list", {})) as readonly TendyLine[]
    ).find((one) => one.id === tendy)!.name;
    const landed = await running.waits.until(
      "the download",
      async () =>
        (await running.rpc("downloads.list", {})) as readonly Landed[],
      (seen) => seen.some((one) => one.kind === "done"),
    );
    const bytes = new Uint8Array(await readFile(landed[0]!.path));
    const mark = await markOf(landed[0]!.path);
    await running.rpc("tendies.end", { tendy, why: "done" });
    await running.rpc("tendies.forget", { tendy });
    const afterForget = await running.waits.until(
      "the forgotten download's records to drop",
      async () =>
        (await running.rpc("downloads.list", {})) as readonly Landed[],
      (seen) => seen.length === 0,
    );
    const stillThere = existsSync(landed[0]!.path);
    return {
      said,
      reply: rows.find((row) => row.kind === "agent"),
      receipt,
      drawn,
      named,
      landed,
      bytes,
      mark,
      afterForget,
      stillThere,
    };
  } finally {
    running.daemon.kill("SIGTERM");
    await running.daemon.exited;
  }
};

let root = "";
let seen: Seen | null = null;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-given-`);
  seen = await ran(root);
}, 90_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the tracer: a file a Tendy gives the person, through one real daemon and the Claude Code stand-in", () => {
  test("the program's files_give call answers the receipt, and its tool row holds it as the page draws a given file", () => {
    const { said, reply, receipt, drawn } = seen!;
    expect(said.kind).toBe("done");
    expect(reply).toEqual({
      kind: "agent",
      words: "I gave you report.bin.",
      ended: { kind: "whole" },
    } as never);
    expect(receipt).toEqual({
      id: expect.any(String),
      name: "report.bin",
      bytes: REPORT.byteLength,
    });
    expect(drawn).toEqual(receipt);
  });

  test("the file lands byte for byte in the scratch home's Downloads/Tend under the Tendy's name, with its label", () => {
    const { landed, named, bytes } = seen!;
    expect(
      landed.map((one) => [
        one.kind,
        one.path,
        one.name,
        one.named,
        one.label,
        one.bytes,
      ]),
    ).toEqual([
      [
        "done",
        `${root}/home/Downloads/Tend/${named}/report.bin`,
        "report.bin",
        named,
        "The report",
        REPORT.byteLength,
      ],
    ]);
    expect(Buffer.from(bytes).equals(Buffer.from(REPORT))).toBe(true);
  });

  test("on macOS the landed file carries the quarantine mark naming Tend", () => {
    const { mark } = seen!;
    expect(existsSync(XATTR) ? /^0081;[0-9a-f]+;Tend;/.test(mark) : mark).toBe(
      existsSync(XATTR) ? true : "no marker on this machine",
    );
  });

  test("forgetting the Tendy drops the download's record, and the landed file stays", () => {
    const { afterForget, stillThere } = seen!;
    expect([afterForget, stillThere]).toEqual([[], true]);
  });
});
