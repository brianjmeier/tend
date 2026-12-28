import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "./fake";
import { command, type Output } from "./index";
import { apartFromAgents, type ShareFiles } from "./own-share";

const SESSION = "/user.slice/user-1000.slice/session-7.scope";
const SCOPE =
  "/user.slice/user-1000.slice/user@1000.service/tend.slice/tend-42.scope";
const LINGERS = "/var/lib/systemd/linger/fern";
const HELD = `/sys/fs/cgroup${SCOPE}`;
const SELF = { platform: "linux", pid: 42, uid: 1000, user: "fern" };

const output = (code: number, stderr = ""): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(stderr),
});

const machine = ({
  present = [LINGERS],
  moves = true,
  asked = output(0),
  refuses = null,
}: {
  readonly present?: readonly string[];
  readonly moves?: boolean;
  readonly asked?: Output;
  readonly refuses?: string | null;
}) => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script("busctl", { kind: "ends", output: asked });
  const did: string[] = [];
  const files: ShareFiles = {
    has: (path) => present.includes(path),
    read: () =>
      `0::${moves && fake.processes.ran().length > 0 ? SCOPE : SESSION}\n`,
    write: (path, words) => {
      if (path === refuses) throw new Error("EACCES: permission denied");
      did.push(`${words} > ${path}`);
    },
    create: (folder) => {
      did.push(`mkdir ${folder}`);
    },
  };
  const reports: string[] = [];
  return {
    did,
    reports,
    ran: () => fake.processes.ran(),
    clock: fake.clock,
    launch: (self = SELF) =>
      apartFromAgents(fake.world, files, self, (_what, error) => {
        reports.push(error instanceof Error ? error.message : String(error));
      }),
  };
};

const AGENT = command("claude", ["-p", "two words"], "/work");
const UNCHANGED = ["claude", "-p", "two words"];

describe("Tend's own share of the processor", () => {
  test("Tend moves into a group that outweighs its agents', and each agent joins theirs before it becomes its program", async () => {
    const on = machine({});
    const words = (await on.launch())(AGENT);
    expect(on.did).toEqual([
      `mkdir ${HELD}/tend`,
      `mkdir ${HELD}/agents`,
      `42 > ${HELD}/tend/cgroup.procs`,
      `+cpu > ${HELD}/cgroup.subtree_control`,
      `1000 > ${HELD}/tend/cpu.weight`,
    ]);
    expect(words.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
    expect(words.slice(4)).toEqual([
      `${HELD}/agents/cgroup.procs`,
      ...UNCHANGED,
    ]);
    expect(on.reports).toEqual([]);
  });

  test.each([
    ["it is not Linux", {}, { ...SELF, platform: "darwin" }],
    ["its person's processes end when they sign out", { present: [] }, SELF],
    [
      "the machine ends whole groups when memory runs short",
      { present: [LINGERS, "/run/systemd/oom/io.system.ManagedOOM"] },
      SELF,
    ],
  ])("nothing is asked or changed where %s", async (_where, at, self) => {
    const on = machine(at);
    expect((await on.launch(self))(AGENT)).toEqual(UNCHANGED);
    expect([on.ran(), on.did, on.reports]).toEqual([[], [], []]);
  });

  test.each([
    ["systemd refuses", { asked: output(1, "Access denied") }, "Access denied"],
    [
      "a group cannot be changed",
      { refuses: `${HELD}/cgroup.subtree_control` },
      "EACCES: permission denied",
    ],
  ])(
    "agents start as before and it is told once when %s",
    async (_when, at, why) => {
      const on = machine(at);
      expect((await on.launch())(AGENT)).toEqual(UNCHANGED);
      expect(on.reports).toEqual([why]);
    },
  );

  test("agents start as before when systemd never moves Tend", async () => {
    const on = machine({ moves: false });
    const launching = on.launch();
    for (let beat = 0; beat < 400; beat += 1) {
      await Promise.resolve();
      on.clock.advance(20);
    }
    expect((await launching)(AGENT)).toEqual(UNCHANGED);
    expect(on.reports).toEqual([
      "systemd took the request and did not move Tend",
    ]);
  });
});
