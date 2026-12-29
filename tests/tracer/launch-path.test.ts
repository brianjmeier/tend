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
} from "./daemon";

const BARE_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

const personShell = (personBin: string): string => `#!/bin/sh
echo "zoxide: detected a possible configuration issue."
echo "Please ensure that zoxide is initialized right at the end of your shell configuration file."
[ "$1" = "-ilc" ] || exit 9
PATH="${personBin}:/usr/bin:/bin" exec /bin/sh -c "$2"
`;

const LAUNCHER = `#!/bin/sh
exec person-tool "$@"
`;

type Seen = {
  readonly rows: readonly TranscriptRow[];
  readonly logged: readonly string[];
  readonly exit: number;
};

let root = "";
let seen: Seen | null = null;

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  const personBin = `${root}/person-bin`;
  await mkdir(personBin);
  await writeFile(`${personBin}/person-tool`, PROGRAM);
  await chmod(`${personBin}/person-tool`, 0o755);
  await writeFile(`${root}/program`, LAUNCHER);
  await chmod(`${root}/program`, 0o755);
  await writeFile(`${root}/person-shell`, personShell(personBin));
  await chmod(`${root}/person-shell`, 0o755);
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
      env: { ...DAEMON_ENV, SHELL: `${root}/person-shell`, PATH: BARE_PATH },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const logged: string[] = [];
  const logging = (async () => {
    for await (const line of lines(daemon.stderr)) logged.push(line);
  })();
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(`${root}/program`, ["local"]));
    const send = sender(socket);
    const waits = await waiting(socket, app, AbortSignal.timeout(50_000));
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
      (one) => one.parent === null,
    )!;
    await rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const answer = (await rpc("tendies.start", {
      name: null,
      role: "builder",
      parent: home.id,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })) as Answer;
    const builder = startedBy(answer);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
      );
    await rpc("tendies.say", {
      tendy: builder,
      words: "hello",
      id: "say-1",
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await waits.until(
      `${builder}'s answer`,
      async () =>
        (
          (await rpc("tendies.transcript", {
            tendy: builder,
            at: null,
          })) as TranscriptPage
        ).rows
          .map((one) => one.row)
          .filter((row) => row.kind !== "turn"),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    daemon.kill("SIGTERM");
    const exit = await daemon.exited;
    await logging;
    return { rows, logged, exit };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-launch-path-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a daemon started with a bare PATH, by a real login shell's answer", () => {
  test("a Tendy's turn runs on a program that only the person's login shell finds, and the log says how long the shell took", () => {
    const { rows, logged, exit } = seen!;
    const told = new RegExp(
      `^\\[tend\\] ${root}/person-shell told the launch PATH in \\d+ ms$`,
    );
    expect([
      rows.at(-1)?.kind,
      logged.filter((line) => told.test(line)).length,
      logged.filter((line) => line.includes("launch PATH") && !told.test(line)),
      exit,
    ]).toEqual(["agent", 1, [], 0]);
  });
});
