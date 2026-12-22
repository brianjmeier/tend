import { afterEach, expect, test } from "bun:test";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { NONE } from "../../../packages/programs/src/index";
import {
  BuildId,
  questionsOf,
  text,
  type Call,
} from "../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { wholeSdk } from "../../pack/src/sdk-fixture";
import { PORT_NAME, PORT_WITHIN_MS } from "./porting/service";
import { fakeSecretStore } from "./settings/fake";
import {
  cleanupScratch,
  doneWith,
  homeOf,
  postedOn,
  realRolesCode,
  rowsOf,
  rpc,
  rpcAnswer,
  scratch,
  until,
  type Daemon,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const STAGED = BuildId.spelled("9.9.9+0123456789ab");

const ERROR =
  "toolkits/lantern.ts (TS2305 at 1:10: Module '\"tend\"' has no exported member 'done'.)";

const TSC = `#!/bin/sh
case "$3" in *running.tsconfig.json) exit 0 ;; esac
echo "toolkits/lantern.ts(1,10): error TS2305: Module '\\"tend\\"' has no exported member 'done'."
exit 2
`;

const program = async (path: string, text: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  await chmod(path, 0o755);
};

const git = (folder: string, args: readonly string[]): void => {
  const ran = Bun.spawnSync(
    [
      "git",
      "-c",
      "user.name=Someone",
      "-c",
      "user.email=someone@example.com",
      ...args,
    ],
    { cwd: folder, stdout: "ignore", stderr: "pipe" },
  );
  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
};

const reminders = async (daemon: Daemon): Promise<readonly Call[]> =>
  (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
    (one) => one.askedBy === "reminder",
  );

const porters = async (daemon: Daemon) =>
  (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter(
    (one) => one.name === PORT_NAME,
  );

const port = async (daemon: Daemon): Promise<string> =>
  doneWith<string>(
    await rpcAnswer(daemon, "updates.port", daemon.app, { build: STAGED }),
    "asked",
    text,
  );

const withStagedBuild = async (): Promise<Restarting> => {
  const under = await scratch();
  const folder = await scratch();
  await program(
    `${folder}/toolkits/lantern.ts`,
    'import { done } from "tend"\n',
  );
  await writeFile(
    `${folder}/tsconfig.json`,
    '{ "extends": "./.tend/sdk/tsconfig.json" }\n',
  );
  git(folder, ["init", "--quiet"]);
  git(folder, ["add", "--all"]);
  git(folder, ["commit", "--quiet", "--message", "Start"]);
  const daemon = await postedOn(
    under,
    await scratch(),
    manualClock(FAKE_START),
    NONE,
    await realRolesCode(),
    fakeSecretStore(),
  );
  const staged = `${under}/installs/staged/${STAGED}/Tend`;
  await wholeSdk(realWorld().files, `${staged}/share/tend/code`);
  await program(`${staged}/bin/tend-daemon`, TSC);
  await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
    id: "code.own",
    path: [],
    value: folder,
  });
  return daemon;
};

const waiting = (daemon: Restarting): Promise<readonly number[]> =>
  until(
    async () => daemon.clock.pending(),
    (armed) => armed.includes(PORT_WITHIN_MS),
  );

test("a port whose agent stays silent ends it, asks once on Home, stays asked across a restart and still answers Ask Home", async () => {
  let daemon = await withStagedBuild();
  try {
    const home = await homeOf(daemon);
    const answering = port(daemon);
    await waiting(daemon);
    daemon.clock.advance(PORT_WITHIN_MS);
    const said = await answering;
    expect(said).toContain("it left no result within 20 minutes");
    expect(said).toContain(ERROR);
    expect(await porters(daemon)).toEqual([]);
    const archived = await rpcAnswer(
      daemon,
      "tendies.archived",
      daemon.app,
      {},
    );
    expect(
      archived
        .filter((one) => one.name === PORT_NAME)
        .map((one) => [one.endedBy, one.why]),
    ).toEqual([
      [
        { kind: "tendy", tendy: home },
        "it left no result within 20 minutes, so Tend stopped waiting for it",
      ],
    ]);
    const [call] = (await reminders(daemon)).filter(
      (one) => one.context === said,
    );
    expect(call?.from).toBe(home);

    daemon = await daemon.restart();
    expect(await port(daemon)).toBe(said);
    expect(await porters(daemon)).toEqual([]);
    expect(
      (await reminders(daemon)).filter((one) => one.context === said),
    ).toEqual([call!]);

    const pressed = await rpc(daemon, "asks.answer", daemon.app, {
      ask: call!.id,
      version: call!.version,
      replies: [{ kind: "picked", labels: ["Ask Home"], words: "" }],
    });
    expect(pressed.status).toBe(200);
    const rows = await until(
      () => rowsOf(daemon, home),
      (seen) => seen.some((row) => row.kind === "person"),
    );
    expect(
      rows.flatMap((row) => (row.kind === "person" ? [row.words] : [])),
    ).toEqual([questionsOf(call!)[0]!.options[0]!.consequence]);
    expect(await port(daemon)).toBe(said);
    expect(
      (await reminders(daemon)).filter((one) => one.context === said),
    ).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a port a restart cut off is waited for again by itself, and compared at once when the person ends its agent", async () => {
  let daemon = await withStagedBuild();
  try {
    void port(daemon).catch(() => null);
    await waiting(daemon);
    daemon = await daemon.restart();
    await waiting(daemon);
    const [porter, ...more] = await porters(daemon);
    expect(more).toEqual([]);
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: porter!.id,
      why: "I will do it myself.",
    });
    const asked = await until(
      async () =>
        (await reminders(daemon)).filter((one) => one.context.includes(ERROR)),
      (seen) => seen.length > 0,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]!.context).toContain("it ended without a result");
  } finally {
    await daemon.stop();
  }
});
