import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { sshPipe } from "../../../../packages/pipe/src/ssh";
import {
  RUNS_HERE,
  standInSsh,
} from "../../../../packages/pipe/src/stand-in-ssh";
import { within, type MachineId } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import {
  link,
  mintLinkCredential,
  servingNothing,
  type Link,
} from "../link/index";
import { BuildId } from "../../../../packages/protocol/src/index";
import type { Entry } from "../diagnostics/index";
import { linking, toldReach, type Linking } from "./linking";

const ENTRY = resolve(import.meta.dir, "../tend-daemon.ts");
const FAR = resolve(import.meta.dir, "far.ts");
const LINK = resolve(import.meta.dir, "../link/index.ts");
const START = resolve(import.meta.dir, "../../../helper/src/start.ts");
const devbox = "devbox" as MachineId;

const STAND_IN_DAEMON = `import { realWorld } from ${JSON.stringify(resolve(import.meta.dir, "../../../../packages/world/src/real.ts"))}
import { handedLinkCredential } from ${JSON.stringify(LINK)}
import { farServed, serveFar } from ${JSON.stringify(FAR)}
import { LISTENING } from ${JSON.stringify(START)}

const [socket, flag, machine, onInput] = process.argv.slice(2)
if (flag !== "--machine" || onInput !== "--link-credential-on-input") throw new Error("the stand-in daemon was started without its flags")
const reader = Bun.stdin.stream().getReader()
let said = ""
while (!said.includes("\\n")) {
  const chunk = await reader.read()
  if (chunk.done) break
  said += new TextDecoder().decode(chunk.value)
}
const credential = handedLinkCredential(said.split("\\n")[0] ?? "")
const served = farServed({ echo: async (by, input) => ({ kind: "answered", value: { by, input, machine } }), "daemon.build": async () => ({ kind: "answered", value: "far-build" }) }, [], async function* () {}, () => [], undefined, { machine, at: () => ({ instance: "far", revision: 0 }), caughtUp: async () => true })
const serving = await serveFar({ machine, credential, socket, served }, realWorld(), (what, error) => console.error(what, error), new AbortController().signal)
process.stdout.write(\`\${serving.kind === "serving" ? LISTENING : serving.why}\\n\`)
`;

const world = realWorld();
const credential = mintLinkCredential(world);
const life = new AbortController();
let folder = "";
let machines: Linking | null = null;
const logged: Entry[] = [];

const processes = (): {
  readonly pid: number;
  readonly pgid: number;
  readonly command: string;
}[] =>
  Bun.spawnSync([
    Bun.which("ps") ?? "/bin/ps",
    "-ax",
    "-o",
    "pid=,pgid=,command=",
  ])
    .stdout.toString()
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
      return found === null
        ? []
        : [
            {
              pid: Number(found[1]),
              pgid: Number(found[2]),
              command: found[3] ?? "",
            },
          ];
    });

const ours = (): ReturnType<typeof processes> =>
  processes().filter((one) => folder !== "" && one.command.includes(folder));

const connected = (watched: Link): Promise<boolean> =>
  within(
    world.clock,
    20_000,
    new Promise<boolean>((done) => {
      if (watched.state().kind === "connected") done(true);
      watched.watch((state) => {
        if (state.kind === "connected") done(true);
      }, life.signal);
    }),
    () => false,
  );

const reach = (socket: string) => (alias: string) =>
  sshPipe(world, {
    ssh: join(folder, "ssh"),
    host: () => alias,
    remote: [process.execPath, ENTRY, "helper", "lane", "--socket", socket],
  });

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "tend-machines-"));
  await writeFile(join(folder, "ssh"), standInSsh({ "tend-far": RUNS_HERE }));
  await chmod(join(folder, "ssh"), 0o755);
  await writeFile(join(folder, "daemon.ts"), STAND_IN_DAEMON);
  const socket = join(folder, "far", "link.sock");
  machines = linking({
    credential,
    serves: servingNothing("devbox" as MachineId),
    reach: toldReach(reach(socket), {
      helper: [process.execPath, ENTRY, "helper"],
      daemon: [process.execPath, join(folder, "daemon.ts"), socket],
      log: join(folder, "daemon.log"),
    }),
    world,
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
    life: life.signal,
    listings: { follow: () => {}, keepOnly: async () => {} },
    heard: {
      seen: () => null,
      keep: async () => {},
      keepOnly: async () => {},
      stopped: () => null,
      markStopped: async () => {},
    },
    build: BuildId.spelled("home-build"),
    log: (entry) => {
      logged.push(entry);
    },
    touched: () => {},
  });
});

afterAll(async () => {
  life.abort();
  for (const group of new Set(ours().map((one) => one.pgid))) {
    try {
      process.kill(-group, "SIGKILL");
    } catch {
      expect(ours().filter((one) => one.pgid === group)).toEqual([]);
    }
  }
  await within(
    world.clock,
    5_000,
    (async () => {
      while (ours().length > 0) await Bun.sleep(50);
    })(),
    () => undefined,
  );
  expect(ours()).toEqual([]);
  await rm(folder, { recursive: true, force: true });
});

describe("Home links a machine over the real ssh pipe and starts its daemon there", () => {
  test("the machine named in the setting is linked, its daemon started apart from ssh with the credential on no command line, and its link connects with that credential", async () => {
    if (machines === null) throw new Error("linking was not made");
    expect((await machines.follow({ devbox: "tend-far" })).kind).toBe("done");
    const near = machines.link(devbox);
    if (near === null) throw new Error("devbox is not linked");
    expect(await connected(near)).toBe(true);

    expect(
      processes().filter((one) => one.command.includes(credential.line())),
    ).toEqual([]);
    const daemons = ours().filter((one) =>
      one.command.includes(join(folder, "daemon.ts")),
    );
    expect(daemons).toHaveLength(1);
    expect(daemons[0]?.pgid).toBe(daemons[0]?.pid ?? -1);
    expect(
      ours().filter(
        (one) =>
          one.command.includes("/bin/sh -s") ||
          one.command.includes(" start --log "),
      ),
    ).toEqual([]);

    expect(
      await near.request("r-1", { kind: "person" }, "echo", "hello", null),
    ).toEqual({
      kind: "answered",
      value: { by: { kind: "person" }, input: "hello", machine: "devbox" },
    });
    expect([
      machines.links().map((one) => one.build),
      logged.map((one) => one.reason),
    ]).toEqual([["far-build"], ["start", "another build"]]);
  }, 30_000);

  test("a link holding another credential is refused by the far daemon and never connects", async () => {
    const stop = new AbortController();
    const stranger = link(
      devbox,
      reach(join(folder, "far", "link.sock"))("tend-far"),
      mintLinkCredential(world),
      world,
      (what, error) => {
        throw new Error(`${what}: ${String(error)}`);
      },
      stop.signal,
    );
    const refused = await within(
      world.clock,
      20_000,
      new Promise<string>((done) => {
        stranger.watch((state) => {
          if (state.kind !== "dialing") done(state.kind);
        }, stop.signal);
      }),
      () => "no answer",
    );
    expect(refused).toBe("down");
    expect(stranger.state().kind).toBe("down");
    stop.abort();
  }, 30_000);

  test("the machine taken out of the setting is unlinked", async () => {
    if (machines === null) throw new Error("linking was not made");
    await machines.follow({});
    expect(machines.link(devbox)).toBeNull();
    expect(machines.links()).toEqual([]);
  });
});
