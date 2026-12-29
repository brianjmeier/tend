import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FAKE_START, fakeWorld } from "./fake";
import { command, type Output } from "./index";
import { processesForAgents, realWorld } from "./real";
import { apartFromAgents, joining, type ShareFiles } from "./own-share";

const SESSION = "/user.slice/user-1000.slice/session-7.scope";
const SCOPE =
  "/user.slice/user-1000.slice/user@1000.service/tend.slice/tend-42.scope";
const LINGERS = "/var/lib/systemd/linger/fern";
const DIVIDES =
  "/sys/fs/cgroup/user.slice/user-1000.slice/user@1000.service/cgroup.controllers";
const READY = [LINGERS, DIVIDES];
const HELD = `/sys/fs/cgroup${SCOPE}`;
const SELF = { platform: "linux", pid: 42, uid: 1000, user: () => "fern" };

const output = (code: number, stderr = ""): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(stderr),
});

const machine = ({
  present = READY,
  divided = "cpu memory pids",
  moves = true,
  asked = output(0),
  refuses = null,
}: {
  readonly present?: readonly string[];
  readonly divided?: string | Error;
  readonly moves?: boolean;
  readonly asked?: Output;
  readonly refuses?: string | null;
}) => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script("busctl", { kind: "ends", output: asked });
  const did: string[] = [];
  const files: ShareFiles = {
    procSelf: "/proc/self",
    has: (path) => present.includes(path),
    read: (path) => {
      if (path !== DIVIDES)
        return `0::${moves && fake.processes.ran().length > 0 ? SCOPE : SESSION}\n`;
      if (divided instanceof Error) throw divided;
      return `${divided}\n`;
    },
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

const withGroup = async (check: (folder: string) => Promise<void>) => {
  const folder = await mkdtemp(join(tmpdir(), "tend-share-"));
  try {
    await check(folder);
  } finally {
    await realWorld().files.remove(folder);
  }
};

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
    const [asked] = on.ran();
    expect([asked?.program, asked?.args.slice(5).join(" ")]).toEqual([
      "busctl",
      "StartTransientUnit ssa(sv)a(sa(sv)) tend-42.scope fail 6 Description s Tend and its agents PIDs au 1 42 Delegate b true Slice s tend.slice CollectMode s inactive-or-failed TasksMax t 18446744073709551615 0",
    ]);
    expect(asked?.env).toContainEqual(["XDG_RUNTIME_DIR", "/run/user/1000"]);
    expect(words.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
    expect(words.slice(4)).toEqual([
      `${HELD}/agents/cgroup.procs`,
      "/proc/self",
      ...UNCHANGED,
    ]);
    expect(on.reports).toEqual([]);
  });

  test("a look at what runs shares with Tend, and every other program with the agents", async () => {
    const launch = await machine({}).launch();
    const looks = command("ps", ["-A", "-o", "pid=,args="], "/");
    expect(launch(looks)).toEqual(["ps", "-A", "-o", "pid=,args="]);
    for (const program of ["claude", "git", "gh", "node", "sh", "/work/ps"])
      expect(launch(command(program, [], "/"))).toContain(
        `${HELD}/agents/cgroup.procs`,
      );
  });

  test.each([
    ["it is not Linux", {}, { ...SELF, platform: "darwin" }],
    [
      "its person's processes end when they sign out",
      { present: [DIVIDES] },
      SELF,
    ],
    [
      "the machine ends whole groups when memory runs short",
      { present: [...READY, "/run/systemd/oom/io.system.ManagedOOM"] },
      SELF,
    ],
    [
      "a newer systemd does so",
      { present: [...READY, "/run/systemd/oom/io.systemd.ManagedOOM"] },
      SELF,
    ],
    [
      "systemd lets a person's groups divide memory only",
      { divided: "memory pids" },
      SELF,
    ],
    [
      "there are no such groups, and its user has no name",
      { present: [LINGERS] },
      {
        ...SELF,
        user: (): string => {
          throw new Error("ENOENT: uv_os_get_passwd");
        },
      },
    ],
  ])("nothing is asked or changed where %s", async (_where, at, self) => {
    const on = machine(at);
    expect((await on.launch(self))(AGENT)).toEqual(UNCHANGED);
    expect([on.ran(), on.did, on.reports]).toEqual([[], [], []]);
  });

  test.each([
    ["systemd refuses", { asked: output(1, "Access denied") }, "Access denied"],
    [
      "what the groups divide cannot be read",
      { divided: new Error("EIO: i/o error") },
      "EIO: i/o error",
    ],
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

  test("an agent raises its memory pressure score above systemd's before its program starts", () =>
    withGroup(async (folder) => {
      const agents = processesForAgents(
        joining(join(folder, "cgroup.procs"), folder),
      );
      const ran = await agents.run(
        command(
          "/bin/sh",
          ["-c", 'read score < oom_score_adj && printf "%s" "$score"'],
          folder,
        ),
        null,
      );
      expect(ran.exit).toEqual({ kind: "code", code: 0 });
      expect(Number(new TextDecoder().decode(ran.stdout))).toBeGreaterThan(100);
    }));

  test("a real shell writes its process id to the group and becomes the program, and runs it all the same where it cannot write", () =>
    withGroup(async (folder) => {
      const run = async (procs: string) => {
        const agents = processesForAgents(joining(procs, folder));
        const ran = await agents.run(
          command(
            "/bin/sh",
            ["-c", 'echo "$$|$1"; exit 7', "sh", "two words"],
            folder,
          ),
          null,
        );
        expect(ran.exit).toEqual({ kind: "code", code: 7 });
        expect(new TextDecoder().decode(ran.stderr)).toBe("");
        return new TextDecoder().decode(ran.stdout);
      };
      const procs = join(folder, "cgroup.procs");
      const said = await run(procs);
      const joined = new TextDecoder()
        .decode(await realWorld().files.read(procs))
        .trim();
      expect(said).toBe(joined + "|two words\n");
      await run(join(folder, "none", "procs"));
    }));
});
