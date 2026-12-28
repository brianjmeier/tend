import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

import { agentDocument } from "../../apps/install/src/agent-document";
import {
  openBuildWriter,
  parsePartKey,
  readState,
  type PartKey,
} from "../../apps/daemon/src/state/index";
import { madeHere } from "../../apps/daemon/src/boot/folder";
import { BuildId } from "../../packages/protocol/src/index";
import { realWorld } from "../../packages/world/src/real";
import { CODE, DAEMON_ENV, MAIN } from "./daemon";

const OLDER = BuildId.spelled("0.0.23+aaaaaaaaaaaa");
const NEWER = BuildId.spelled("0.0.24+bbbbbbbbbbbb");
const REFUSED =
  "[tend] the daemon did not start: your gardens were last used with Tend 0.0.24, and this copy is the older 0.0.23. Update Tend to open them";

const undo: (() => unknown)[] = [];

afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

const usedByNewer = async (): Promise<string> => {
  const under = await mkdtemp("/tmp/tend-older-");
  undo.push(() => rm(under, { recursive: true, force: true }));
  await madeHere(realWorld(), under);
  const opened = await openBuildWriter(
    realWorld(),
    `${under}/state`,
    "the newer build",
    NEWER,
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  await opened.writer.commit(
    () => new Map([[parsePartKey("notes/by-newer") as PartKey, "kept"]]),
  );
  await opened.writer.close();
  return under;
};

const daemonOf = (under: string, build: BuildId): readonly string[] => [
  process.execPath,
  MAIN,
  "--under",
  under,
  "--code",
  CODE,
  "--build",
  build,
];

const refusals = (log: string): readonly string[] =>
  log.split("\n").filter((line) => line.includes("did not start"));

describe("an older copy's daemon on data a newer Tend wrote", () => {
  test("ends with the reason, serves nothing and leaves the data as it was", async () => {
    const under = await usedByNewer();
    const before = await readState(realWorld(), `${under}/state`);
    const daemon = Bun.spawn([...daemonOf(under, OLDER)], {
      env: DAEMON_ENV,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    undo.push(() => daemon.kill("SIGKILL"));
    const [said, log, exit] = await Promise.all([
      new Response(daemon.stdout).text(),
      new Response(daemon.stderr).text(),
      daemon.exited,
    ]);
    expect([said, refusals(log), exit]).toEqual(["", [REFUSED], 1]);
    expect(await readState(realWorld(), `${under}/state`)).toEqual(before);
  }, 30_000);

  test.skipIf(process.platform !== "darwin")(
    "unloads its own launch agent, which starts a newer copy when it is loaded again",
    async () => {
      const under = await usedByNewer();
      const log = `${under}/daemon.log`;
      const label = `dev.tend.test.older-copy-${process.pid}`;
      const plist = `${under}/${label}.plist`;
      const service = `gui/${process.getuid!()}/${label}`;
      const launchctl = (...args: readonly string[]): number | null =>
        Bun.spawnSync(["/bin/launchctl", ...args]).exitCode;
      const loaded = (): boolean => launchctl("print", service) === 0;
      const load = async (build: BuildId): Promise<void> => {
        await writeFile(
          plist,
          agentDocument(
            { label, plist, logs: under, log },
            "dev.tend.test",
            daemonOf(under, build),
            "Interactive",
          ),
        );
        expect(launchctl("bootstrap", `gui/${process.getuid!()}`, plist)).toBe(
          0,
        );
      };
      const until = async (what: () => boolean | Promise<boolean>) => {
        const end = Date.now() + 20_000;
        while (!(await what()))
          if (Date.now() > end) throw new Error(await readFile(log, "utf8"));
          else await Bun.sleep(50);
      };
      undo.push(() => launchctl("bootout", service));

      await load(OLDER);
      await until(() => !loaded());
      expect((await readFile(log, "utf8")).trimEnd().split("\n").at(-1)).toBe(
        REFUSED,
      );

      await load(NEWER);
      await until(async () =>
        (await readFile(log, "utf8")).includes("[tend] listening on"),
      );
      expect([loaded(), refusals(await readFile(log, "utf8"))]).toEqual([
        true,
        [REFUSED],
      ]);
    },
    60_000,
  );
});
