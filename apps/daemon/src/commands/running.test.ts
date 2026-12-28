import { expect, test } from "bun:test";

import { realWorld } from "../../../../packages/world/src/real";
import { beneath, runningNow } from "./running";

test("reads what a program of this machine started, with the CPU it used", async () => {
  const program = Bun.spawn(
    [
      "/bin/sh",
      "-c",
      "sh -c 'while :; do :; done; echo over' & echo $!; exec sleep 30",
    ],
    { stdout: "pipe" },
  );
  const { value } = await program.stdout.getReader().read();
  const command = Number(new TextDecoder().decode(value));
  try {
    await Bun.sleep(1_200);
    const all = await runningNow(
      realWorld(),
      "sleep 30",
      AbortSignal.timeout(5_000),
    );
    const under = beneath([program.pid], all);
    expect(under.map((one) => one.pid)).toEqual([command]);
    expect(under[0]!.used).toBeGreaterThan(0);
    expect(under[0]!.used).toBeLessThan(5);
    expect([
      under[0]!.isTends,
      all.find((one) => one.pid === program.pid)?.isTends,
    ]).toEqual([false, true]);
  } finally {
    process.kill(command, "SIGKILL");
    program.kill("SIGKILL");
  }
});
