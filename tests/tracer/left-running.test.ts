import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, readFile, writeFile } from "node:fs/promises";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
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
  STAND_IN,
  standingIn,
  waiting,
} from "./daemon";
import { runningFrom, scratch, type Scratch } from "./scratch";

type Seen = {
  readonly inTurn: readonly number[];
  readonly whileDown: readonly number[];
  readonly afterRestart: readonly number[];
};

/** The programs in a conversation, not one only asked for its version or its models. */
const programsFrom = (root: string): readonly number[] =>
  runningFrom(root)
    .filter(
      ({ command }) =>
        command.includes(STAND_IN) &&
        command.includes("--replay-user-messages"),
    )
    .map((one) => one.pid);

const daemonOn = async (under: string, program: string) => {
  const { socket } = installUnder(under);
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
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(`the daemon did not listen: ${first.value ?? "it ended"}`);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  const send = sender(socket);
  return {
    daemon,
    rpc: async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
    waits: await waiting(socket, app, AbortSignal.timeout(20_000)),
  };
};

const killedInATurn = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const first = await daemonOn(under, program);
  const home = (
    (await first.rpc("tendies.list", {})) as readonly TendyLine[]
  ).find((one) => one.parent === null)!;
  const builder = startedBy(
    (await first.rpc("tendies.start", {
      role: "builder",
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
    })) as Answer,
  );
  if (builder === null) throw new Error("the Builder did not start");
  await first.rpc("tendies.say", {
    tendy: builder,
    words: "work 2000 rounds, a word every 10 ms",
    id: "say-work",
    goes: "now",
    files: [],
    pointed: [],
  });
  await first.waits.until(
    "the turn",
    () => first.rpc("tendies.transcript", { tendy: builder, at: null }),
    (page) => JSON.stringify(page).includes('"kind":"thinking"'),
  );
  const inTurn = programsFrom(root);
  first.daemon.kill("SIGKILL");
  await first.daemon.exited;
  await Bun.sleep(200);
  const whileDown = programsFrom(root);
  const second = await daemonOn(under, program);
  const afterRestart = await second.waits.until(
    "the revived program",
    async () => programsFrom(root),
    (pids) => pids.some((pid) => !inTurn.includes(pid)),
  );
  return { inTurn, whileDown, afterRestart };
};

let folder: Scratch;
let seen: Seen;

beforeAll(async () => {
  folder = await scratch("/tmp/tend-left-");
  seen = await killedInATurn(folder.root);
}, 40_000);

afterAll(() => folder.end());

test("a Tendy whose daemon was killed in its turn is revived with one program, not beside the one that went on alone", () => {
  expect(seen.inTurn).toHaveLength(1);
  expect(seen.whileDown).toEqual(seen.inTurn);
  expect(seen.afterRestart).toHaveLength(1);
});
