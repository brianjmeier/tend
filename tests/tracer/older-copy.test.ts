import { describe, expect, test } from "bun:test";
import { readState } from "../../apps/daemon/src/state/index";
import { realWorld } from "../../packages/world/src/real";
import { DAEMON_ENV } from "./daemon";
import {
  OLDER,
  REFUSED,
  undo,
  usedByNewer,
  daemonOf,
  refusals,
} from "./newer-data";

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
});
