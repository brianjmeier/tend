import { describe, expect, test } from "bun:test";

import { defineRole, done, type Answer, type Json } from "tend";
import { garden } from "tend/testing";

import { realWorld } from "../../packages/world/src/real";
import { drive } from "../github/fixtures";
import { fakeSsh } from "./fixtures";
import tunnels from "./index";

const role = (
  id: string,
  tools: readonly string[],
  listens: Parameters<typeof defineRole>[0]["listens"] = [],
) =>
  defineRole({
    id,
    tools,
    listens,
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const CALLS = ["tunnels.tunnel", "tunnels.closeTunnel", "tunnels.list"];

const planted = (remote: { readonly host: string; readonly user: string }) => {
  const g = garden({
    toolkits: [tunnels],
    roles: [role("builder", CALLS), role("gardener", [])],
  });
  g.choose("tunnels.host", remote.host);
  g.choose("tunnels.user", remote.user);
  const { processes } = g.world;
  const ssh = fakeSsh(g.world.files);
  const run = processes.run.bind(processes);
  processes.run = async (cmd, signal) =>
    (await ssh.run(cmd)) ?? run(cmd, signal);
  const home = g.roster.roster().entries.find((one) => one.id === g.home)!;
  g.roster.put({ ...home, machine: "local" as never });
  return { g, ssh, builder: g.wear("builder") };
};

const withRemote = () => planted({ host: "work.example", user: "" });

type G = ReturnType<typeof withRemote>["g"];

type Worn = ReturnType<typeof withRemote>["builder"];

const idOf = (worn: Worn) => {
  if (worn.caller.who.kind !== "tendy") throw new Error("no Tendy was worn");
  return worn.caller.who.tendy;
};

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

const responds = (g: G, port: number, status = 200): void =>
  g.world.http.respond("GET", `http://localhost:${port}/`, {
    kind: "response",
    status,
    headers: [],
    body: new Uint8Array(),
  });

const breaks = (g: G, port: number): void =>
  g.world.http.respond("GET", `http://localhost:${port}/`, {
    kind: "broken",
    why: "ECONNRESET",
  });

// The calls to the address the person is given, not the look at what has the port before.
const probes = (g: G) =>
  g.world.http.sent().filter((one) => one.url.startsWith("http://localhost:"));

const waitedOut = async (g: G, asked: Promise<Answer>): Promise<Answer> =>
  (await drive(g, asked, 1_000, 20_000)).answer;

const tunnelsOf = (answer: Answer): Json =>
  answer.kind === "done" ? (answer.done.tunnels ?? null) : null;

const opens = async (g: G, by: Worn, port: number): Promise<Answer> => {
  responds(g, port);
  return by.call("tunnels.tunnel", { port });
};

const row = (port: number, pid: number, by: string | null) => ({
  port,
  pid,
  url: `http://localhost:${port}`,
  by,
  ...(by === null ? {} : { answering: true }),
});

describe("tunnels.tunnel", () => {
  test("forwards the port over ssh to the host chosen, listening on this computer alone, and answers its local address", async () => {
    const { g, ssh, builder } = withRemote();
    expect(await opens(g, builder, 3000)).toEqual(
      done("url", "http://localhost:3000"),
    );
    const named = planted({ host: "work.example", user: "someone" });
    await opens(named.g, named.builder, 4000);
    expect([ssh.started, ssh.forwards, named.ssh.started]).toEqual([
      ["3000 work.example"],
      ["127.0.0.1:3000:localhost:3000", "[::1]:3000:localhost:3000"],
      ["4000 someone@work.example"],
    ]);
  });

  test("ssh gets what it finds its programs, config and keys by, and nothing else of the person's shell", async () => {
    const { g, ssh, builder } = withRemote();
    g.world.env.set("PATH", "/opt/bin:/usr/bin");
    g.world.env.set("HOME", "/home/someone");
    g.world.env.set("SSH_AUTH_SOCK", "/tmp/agent");
    g.world.env.set("UNRELATED", "kept back");
    await opens(g, builder, 3000);
    expect(ssh.env).toEqual([
      ["PATH", "/opt/bin:/usr/bin"],
      ["HOME", "/home/someone"],
      ["SSH_AUTH_SOCK", "/tmp/agent"],
    ]);
  });

  test("a tunnel that does not come up is refused with what ssh or its proxy said, and the next try can come up", async () => {
    const { g, ssh, builder } = withRemote();
    ssh.fails(
      "ERROR: (gcloud.compute.start-iap-tunnel) Reauthentication required",
    );
    const answer = await builder.call("tunnels.tunnel", { port: 3000 });
    expect([kindOf(answer), why(answer)]).toEqual([
      "unreachable",
      "The tunnel on :3000 did not come up: ERROR: (gcloud.compute.start-iap-tunnel) Reauthentication required",
    ]);
    expect((await opens(g, builder, 3000)).kind).toBe("done");
  });

  test("a port another program answers on, at either address of localhost, is refused before ssh runs, because the tunnel would hide it", async () => {
    for (const address of ["127.0.0.1", "[::1]"]) {
      const { g, ssh, builder } = withRemote();
      g.world.http.respond("GET", `http://${address}:3000/`, {
        kind: "broken",
        why: "not HTTP",
      });
      const answer = await builder.call("tunnels.tunnel", { port: 3000 });
      expect([kindOf(answer), why(answer), ssh.started]).toEqual([
        "unreachable",
        "The tunnel on :3000 did not come up: another program on this computer already has port 3000",
        [],
      ]);
    }
  });

  test("a port ssh cannot listen on is refused and its ssh stopped, and a computer without IPv6 opens on its one address", async () => {
    const first = withRemote();
    first.ssh.taken("127.0.0.1");
    const answer = await first.builder.call("tunnels.tunnel", { port: 3000 });
    expect([kindOf(answer), first.ssh.stopped]).toEqual([
      "unreachable",
      [3000],
    ]);
    const second = withRemote();
    second.ssh.taken("[::1]");
    expect((await opens(second.g, second.builder, 3000)).kind).toBe("done");
  });

  test("a tunnel still opening is its opener's, and the watch does not say it stopped answering", async () => {
    const { g, builder } = withRemote();
    const root = g.roster.roster().entries.find((one) => one.id === g.home)!;
    if (builder.caller.kind !== "tendy") throw new Error("no opener");
    g.roster.put({ ...root, role: builder.caller.role });
    g.setListeners(g.home, "on");
    g.world.http.respondNever("GET", "http://localhost:3000/");
    const asked = builder.call("tunnels.tunnel", { port: 3000 });
    while (probes(g).length === 0) await Bun.sleep(0);
    breaks(g, 3000);
    const during = tunnelsOf(await g.press(g.home).call("tunnels.list", {}));
    await g.advance(60_000);
    await g.acted();
    await waitedOut(g, asked);
    expect(during).toEqual([
      expect.objectContaining({ pid: 1, by: idOf(builder) }),
    ]);
    expect(g.record().mails).toEqual([]);
  });

  test("an ssh a cut off call left with nobody kept for it is stopped, and the port opens anew for the next that asks", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    ssh.killed(3000, 9);
    const other = g.wear("builder");
    expect((await opens(g, other, 3000)).kind).toBe("done");
    responds(g, 3000);
    expect([
      ssh.stopped,
      tunnelsOf(await builder.call("tunnels.list", {})),
    ]).toEqual([[3000], [row(3000, 2, idOf(other))]]);
  });

  test("a program that takes the call on this port and says nothing is not waited on for ever", async () => {
    const { g, ssh, builder } = withRemote();
    g.world.http.respondNever("GET", "http://[::1]:3000/");
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(why(answer)).toContain("another program on this computer");
    expect(ssh.started).toEqual([]);
  });

  test("a tunnel already up is not started again, and one that is silent is left running", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    const again = await opens(g, g.wear("builder"), 3000);
    breaks(g, 3000);
    const silent = await builder.call("tunnels.tunnel", { port: 3000 });
    expect([
      again.kind,
      kindOf(silent),
      ssh.started.length,
      ssh.stopped,
    ]).toEqual(["done", "unreachable", 1, []]);
  });

  test("an ssh that was killed leaves its socket, and the port opens again over it", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    ssh.killed(3000);
    const again = await opens(g, builder, 3000);
    responds(g, 3000);
    expect([
      again.kind,
      ssh.started.length,
      tunnelsOf(await builder.call("tunnels.list", {})),
    ]).toEqual(["done", 2, [row(3000, 2, idOf(builder))]]);
  });

  test("a tunnel whose local address drops every connection, as when nothing serves the remote port, is refused, stopped and not kept", async () => {
    const { g, ssh, builder } = withRemote();
    for (const _ of Array.from({ length: 40 })) breaks(g, 3000);
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(why(answer)).toContain("(ECONNRESET), so it was stopped.");
    expect([
      kindOf(answer),
      ssh.stopped,
      tunnelsOf(await builder.call("tunnels.list", {})),
    ]).toEqual(["unreachable", [3000], []]);
  });

  test("a local address that takes the connection but never answers is refused at the deadline, not left hanging", async () => {
    const { g, builder } = withRemote();
    g.world.http.respondNever("GET", "http://localhost:3000/");
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("did not answer in time");
    expect(probes(g)).toHaveLength(1);
  });

  test("an HTTP failure does not stop another ssh that took the port during the check", async () => {
    const { g, ssh, builder } = withRemote();
    const asked = builder.call("tunnels.tunnel", { port: 3000 });
    while (probes(g).length === 0) await Bun.sleep(0);
    ssh.killed(3000, 77);
    const answer = await waitedOut(g, asked);
    expect(kindOf(answer)).toBe("unreachable");
    expect(ssh.stopped).toEqual([]);
  });

  test("a tunnel that answers only after a few tries, with any status, answers its local address", async () => {
    const { g, builder } = withRemote();
    breaks(g, 3000);
    responds(g, 3000, 404);
    expect(
      await waitedOut(g, builder.call("tunnels.tunnel", { port: 3000 })),
    ).toEqual(done("url", "http://localhost:3000"));
    expect(probes(g)).toHaveLength(2);
  });

  test("a port outside 1024 to 65535, or not a whole number, is refused before anything runs", async () => {
    const { ssh, builder } = withRemote();
    const ports: readonly Json[] = [80, 1023, 65536, 70000, 3000.5, "3000"];
    for (const port of ports)
      for (const call of ["tunnels.tunnel", "tunnels.closeTunnel"])
        expect(kindOf(await builder.call(call, { port }))).toBe("invalid");
    expect(ssh.started).toEqual([]);
  });

  test("without the remote host set nothing runs and the refusal names the setting", async () => {
    const { ssh, builder } = planted({ host: "", user: "builder" });
    const answer = await builder.call("tunnels.tunnel", { port: 3000 });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toContain("tunnels.host");
    expect(ssh.started).toEqual([]);
  });
});

test("on a computer whose proxy answers every request, a free port opens, one with a program on it is refused, and the proxy is never asked", async () => {
  const PROXY = ["HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"] as const;
  const before = PROXY.map((name) => [name, process.env[name]] as const);
  const servers: Bun.Server<undefined>[] = [];
  const serves = (port: number, answer: () => Response): number => {
    const server = Bun.serve({ port, hostname: "127.0.0.1", fetch: answer });
    servers.push(server);
    return server.port!;
  };
  let proxied = 0;
  const proxy = serves(0, () => {
    proxied += 1;
    return new Response("proxy");
  });
  const taken = serves(0, () => new Response("a program"));
  const free = serves(0, () => new Response());
  await servers.pop()!.stop(true);
  process.env.HTTP_PROXY = process.env.http_proxy = `http://127.0.0.1:${proxy}`;
  process.env.NO_PROXY = process.env.no_proxy = "example.com";
  try {
    const { g, ssh, builder } = withRemote();
    g.world.http.send = realWorld().http.send;
    const { processes } = g.world;
    const run = processes.run;
    processes.run = async (cmd, signal) => {
      const ran = await run(cmd, signal);
      if (cmd.args.includes(`127.0.0.1:${free}:localhost:${free}`))
        serves(free, () => new Response("the far server"));
      return ran;
    };
    const refused = await builder.call("tunnels.tunnel", { port: taken });
    expect(why(refused)).toContain("another program on this computer");
    expect(await builder.call("tunnels.tunnel", { port: free })).toEqual(
      done("url", `http://localhost:${free}`),
    );
    expect([ssh.started, proxied]).toEqual([[`${free} work.example`], 0]);
  } finally {
    for (const [name, value] of before)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    await Promise.all(servers.map((server) => server.stop(true)));
  }
});

describe("tunnels.closeTunnel", () => {
  test("stops the tunnel on a port, and a port with no tunnel or a killed one is already closed", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    await opens(g, builder, 4000);
    ssh.killed(4000);
    const closed = [];
    for (const port of [3000, 3000, 4000])
      closed.push(await builder.call("tunnels.closeTunnel", { port }));
    expect([
      closed,
      ssh.stopped,
      tunnelsOf(await builder.call("tunnels.list", {})),
    ]).toEqual([
      [done("closed", 3000), done("closed", 3000), done("closed", 4000)],
      [3000],
      [],
    ]);
  });

  test("a tunnel ssh could not stop is refused with what it said, and stays listed", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    ssh.refusesToStop("mux_client_request_exit: failed");
    const answer = await builder.call("tunnels.closeTunnel", { port: 3000 });
    responds(g, 3000);
    expect([kindOf(answer), why(answer)]).toEqual([
      "unreachable",
      "The tunnel on :3000 could not be stopped: mux_client_request_exit: failed",
    ]);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      row(3000, 1, idOf(builder)),
    ]);
  });
});

describe("tunnels.list", () => {
  test("names every tunnel by port with the one that opened it, also after another Tendy checked it, and probes none the person opened", async () => {
    const { g, builder } = withRemote();
    const person = g.press(g.home);
    await opens(g, person as never, 4000);
    await opens(g, builder, 3000);
    await opens(g, g.wear("builder"), 3000);
    responds(g, 3000);
    const before = probes(g).length;
    expect(tunnelsOf(await person.call("tunnels.list", {}))).toEqual([
      row(3000, 2, idOf(builder)),
      row(4000, 1, null),
    ]);
    expect(probes(g)).toHaveLength(before + 1);
  });

  test("a Builder promoted to Gardener can recheck its own tunnel through the garden's carry", async () => {
    const { g, builder } = withRemote();
    expect(g.carry(g.home, "gardener", "tunnels").kind).toBe("done");
    await opens(g, builder, 3000);
    expect((await builder.takeRole("gardener")).kind).toBe("done");
    responds(g, 3000);
    expect(
      tunnelsOf(await g.tendOf(idOf(builder)).call("tunnels.list", {})),
    ).toEqual([row(3000, 1, idOf(builder))]);
  });

  test("a tunnel that runs but no longer answers is said to be silent and not stopped", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    breaks(g, 3000);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { ...row(3000, 1, idOf(builder)), answering: false },
    ]);
    expect(ssh.stopped).toEqual([]);
  });

  test("Home warns the opener once when the tunnel no longer answers, and again when its ssh is gone", async () => {
    const { g, ssh, builder } = withRemote();
    const root = g.roster.roster().entries.find((one) => one.id === g.home)!;
    if (builder.caller.kind !== "tendy") throw new Error("no opener");
    g.roster.put({ ...root, role: builder.caller.role });
    g.setListeners(g.home, "on");
    await opens(g, builder, 3000);
    const looks = async (): Promise<void> => {
      await g.advance(60_000);
      await g.acted();
    };
    for (const _ of [1, 2]) {
      breaks(g, 3000);
      await looks();
    }
    const messages = () =>
      g.record().mails.filter((one) => one.to === idOf(builder));
    expect(messages()).toHaveLength(1);
    expect(messages()[0]?.body).toContain("localhost:3000");
    responds(g, 3000);
    await looks();
    ssh.killed(3000);
    await looks();
    expect(messages()).toHaveLength(2);
    expect(ssh.stopped).toEqual([]);
  });

  test("a list while ssh cannot run is refused, not told as none up", async () => {
    const { g, builder } = withRemote();
    await opens(g, builder, 3000);
    g.world.processes.run = async () => ({
      exit: { kind: "not-started", why: "ssh was not found" },
      stdout: new Uint8Array(),
      stderr: new Uint8Array(),
    });
    const answer = await builder.call("tunnels.list", {});
    expect([kindOf(answer), why(answer)]).toEqual([
      "unreachable",
      "ssh could not say whether the tunnel on :3000 is up: ssh was not found",
    ]);
  });
});

describe("a tunnel an earlier Tend opened, which has no socket", () => {
  const earlier = async (name = "ssh") => {
    const planted = withRemote();
    const { g, ssh, builder } = planted;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...tunnels,
        tools: {
          ...tunnels.tools,
          listHere: {
            ...tunnels.tools.listHere,
            call: async (tend) => {
              const kept = { by: idOf(builder), pid: 62, script: "tunnel" };
              await tend.store.put("opener:3000", kept);
              return done("url", "http://localhost:3000");
            },
          },
        },
      },
    });
    await builder.call("tunnels.list", {});
    g.swap({ kind: "toolkit", toolkit: tunnels });
    ssh.listens(3000, 62, name);
    return planted;
  };

  test("is listed as its opener's, and asking for its port again answers its address", async () => {
    const { g, ssh, builder } = await earlier();
    responds(g, 3000);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      row(3000, 62, idOf(builder)),
    ]);
    expect(await opens(g, builder, 3000)).toEqual(
      done("url", "http://localhost:3000"),
    );
    expect([ssh.started, ssh.ended]).toEqual([[], []]);
  });

  test("is ended by closeTunnel, and the port then opens anew", async () => {
    const { g, ssh, builder } = await earlier();
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(
      done("closed", 3000),
    );
    expect(ssh.ended).toEqual([62]);
    expect((await opens(g, builder, 3000)).kind).toBe("done");
    expect(ssh.started).toEqual(["3000 work.example"]);
  });

  test("is ended with the Tendy that opened it", async () => {
    const { g, ssh, builder } = await earlier();
    await g.leave(idOf(builder), { kind: "person" });
    expect(ssh.ended).toEqual([62]);
  });

  test("that does not end is refused as still running, and stays listed", async () => {
    const { g, ssh, builder } = await earlier();
    ssh.refusesToStop("");
    const answer = await waitedOut(
      g,
      builder.call("tunnels.closeTunnel", { port: 3000 }),
    );
    expect([kindOf(answer), why(answer)]).toEqual([
      "unreachable",
      "The tunnel on :3000 was asked to stop and still runs (process 62). Try again in a moment.",
    ]);
    responds(g, 3000);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      row(3000, 62, idOf(builder)),
    ]);
  });

  test("a program that is not that ssh is never ended, and the refusal names it", async () => {
    const reused = await earlier("node");
    const other = await earlier();
    other.ssh.listens(3000, 63, "ssh");
    for (const [{ g, ssh, builder }, holder] of [
      [reused, "node (process 62)"],
      [other, "ssh (process 63)"],
    ] as const) {
      g.world.http.respond("GET", "http://127.0.0.1:3000/", {
        kind: "broken",
        why: "not HTTP",
      });
      const answer = await builder.call("tunnels.tunnel", { port: 3000 });
      expect(why(answer)).toBe(
        `The tunnel on :3000 did not come up: another program on this computer already has port 3000: ${holder}`,
      );
      await builder.call("tunnels.closeTunnel", { port: 3000 });
      expect([ssh.started, ssh.ended]).toEqual([[], []]);
    }
  });
});

test("a tunnel whose socket was lost while its ssh runs is found again by its process", async () => {
  const { g, ssh, builder } = withRemote();
  await opens(g, builder, 3000);
  ssh.killed(3000);
  ssh.listens(3000, 1, "ssh");
  expect((await opens(g, builder, 3000)).kind).toBe("done");
  expect(ssh.started).toHaveLength(1);
});

describe("where a tunnel opens", () => {
  const DEVBOX = "devbox";

  test("each tunnel operation stays on the person's computer even when Home moves to the linked machine", async () => {
    const { g, builder } = withRemote();
    const opener = idOf(builder);
    for (const id of [opener, g.home]) {
      const entry = g.roster.roster().entries.find((one) => one.id === id)!;
      g.roster.put({ ...entry, machine: DEVBOX as never });
    }
    await opens(g, builder, 3000);
    responds(g, 3000);
    await builder.call("tunnels.list", {});
    await builder.call("tunnels.closeTunnel", { port: 3000 });
    expect(g.record().ranOn).toEqual([
      {
        machine: "local",
        call: "tunnels.openHere",
        input: { port: 3000, by: opener },
      },
      { machine: "local", call: "tunnels.listHere", input: { mode: "list" } },
      { machine: "local", call: "tunnels.closeHere", input: { port: 3000 } },
    ] as never);
  });

  test("with no root on the roster nothing runs anywhere, and each is refused saying the tunnels have no machine to open on", async () => {
    const { g, ssh, builder } = withRemote();
    g.roster.remove(g.home);
    const answers = [
      await builder.call("tunnels.tunnel", { port: 3000 }),
      await builder.call("tunnels.closeTunnel", { port: 3000 }),
      await builder.call("tunnels.list", {}),
    ];
    expect(answers.map((one) => [kindOf(one), why(one)])).toEqual(
      answers.map(() => [
        "unknown",
        "no Tendy is the root yet, so a tunnel has no machine to open on: tunnels open on the person's computer",
      ]),
    );
    expect([g.record().ranOn, ssh.started]).toEqual([[], []]);
  });

  test("no role picks an inner tool, and a Tendy or the person that names one is refused", async () => {
    const { g, ssh, builder } = withRemote();
    const inner = ["openHere", "closeHere", "closeOwnedHere", "listHere"];
    const answers = await Promise.all(
      [builder, g.press(g.home)].flatMap((caller) =>
        inner.map((call) =>
          caller.call(
            `tunnels.${call}`,
            call === "listHere" ? { mode: "list" } : { port: 3000, by: "" },
          ),
        ),
      ),
    );
    expect(answers.map(kindOf)).toEqual(
      inner.flatMap(() => ["denied", "denied"]),
    );
    expect(ssh.started).toEqual([]);
  });
});

describe("when the Tendy that opened a tunnel ends", () => {
  test("every tunnel it opened is closed on the person's computer, and the others stay up", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    await opens(g, g.wear("builder"), 4000);
    await opens(g, builder, 5000);
    await g.leave(idOf(builder), { kind: "person" });
    expect(ssh.stopped).toEqual([3000, 5000]);
    expect(
      g
        .record()
        .ranOn.slice(3)
        .map((one) => one.machine),
    ).toEqual(["local", "local", "local"]);
  });

  test("another ssh on the same port is neither claimed nor closed by the old opener", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    ssh.killed(3000, 8);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      row(3000, 8, null),
    ]);
    await g.leave(idOf(builder), { kind: "person" });
    expect(ssh.stopped).toEqual([]);
  });

  test("a tunnel ssh cannot stop stays up, and the reason names the machine once and not the Tendy, which the line it is told in names", async () => {
    const { g, ssh, builder } = withRemote();
    await opens(g, builder, 3000);
    ssh.refusesToStop("mux_client_request_exit: failed");
    const left = await g.leave(idOf(builder), { kind: "person" }).then(
      () => "left",
      (error: unknown) =>
        error instanceof Error ? error.message : String(error),
    );
    expect(left).toBe(
      "its tunnels on :3000 stay up on the machine you sit at, because The tunnel on :3000 could not be stopped: mux_client_request_exit: failed",
    );
  });
});

describe("its words", () => {
  test("tunnel says when to open one and which address to give, and no tool names a brand of computer", () => {
    expect(tunnels.tools.tunnel.says).toBe(
      "When the person should open a server you run on the remote machine, forward its port: it answers the http://localhost:<port> that works on the person's computer once that address answers there. Give them that address, never the machine's own. Call it again before you hand the address out later: it checks the tunnel still answers.",
    );
    expect(
      Object.values(tunnels.tools).filter((tool) => tool.says.includes("Mac")),
    ).toEqual([]);
  });
});
