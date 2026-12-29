import type { BuildId } from "../../packages/protocol/src/index";
import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { agentDocument } from "../../apps/install/src/agent-document";
import {
  OLDER,
  NEWER,
  REFUSED,
  undo,
  usedByNewer,
  daemonOf,
  refusals,
} from "./newer-data";

if (process.platform !== "darwin") throw new Error("This probe needs launchd.");
test("unloads its own launch agent, which starts a newer copy when it is loaded again", async () => {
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
    expect(launchctl("bootstrap", `gui/${process.getuid!()}`, plist)).toBe(0);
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
}, 60_000);
