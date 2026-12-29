import { expect, test } from "bun:test";
import { command } from "./index";
import { joining, realShareFiles } from "./own-share";
import { processesForAgents } from "./real";

if (process.platform !== "linux")
  throw new Error("The process score probe requires Linux.");

test("an agent and its child both have a higher memory pressure score than the person's systemd", async () => {
  const agents = processesForAgents(
    joining("/dev/null", realShareFiles.procSelf),
  );
  const ran = await agents.run(
    command(
      "/bin/sh",
      ["-c", "cat /proc/$$/oom_score_adj; cat /proc/self/oom_score_adj; :"],
      "/",
    ),
    null,
  );
  expect(ran.exit).toEqual({ kind: "code", code: 0 });
  const scores = new TextDecoder()
    .decode(ran.stdout)
    .trim()
    .split("\n")
    .map(Number);
  expect(scores).toHaveLength(2);
  expect(Math.min(...scores)).toBeGreaterThan(100);
});
