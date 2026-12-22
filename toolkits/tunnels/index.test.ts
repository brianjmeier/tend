import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  type Answer,
  type Json,
  type Tend,
  type Toolkit,
} from "tend";
import { garden } from "tend/testing";

import { drive } from "../github/fixtures";
import { commandJudge, refusing } from "../safety-rules/fixtures";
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

type Also = {
  readonly toolkits: readonly Toolkit[];
  readonly roles: readonly ReturnType<typeof role>[];
};

const NONE_BESIDE: Also = { toolkits: [], roles: [] };

const planted = (
  remote: { readonly host: string; readonly user: string } | null,
  also: Also = NONE_BESIDE,
) => {
  const judge = commandJudge();
  const watched: string[] = [];
  const heardWatch: Toolkit = {
    ...tunnels,
    listens: tunnels.listens.map((one) => ({
      ...one,
      then: async (tend, seen) => {
        const outcome = await one.then(tend, seen);
        watched.push(outcome.kind);
        return outcome;
      },
    })),
  };
  const g = garden({
    toolkits: [heardWatch, judge.toolkit, ...also.toolkits],
    roles: [role("builder", CALLS), role("gardener", []), ...also.roles],
  });
  if (remote !== null) {
    g.choose("tunnels.host", remote.host);
    g.choose("tunnels.user", remote.user);
  }
  const home = g.roster.roster().entries.find((one) => one.id === g.home)!;
  g.roster.put({ ...home, machine: "local" as never });
  const builder = g.wear("builder");
  return { g, builder, processes: g.world.processes, judge, watched };
};

const withRemote = (also: Also = NONE_BESIDE) =>
  planted({ host: "work.example", user: "builder" }, also);

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);

const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(stdout),
      stderr: bytes(stderr),
    },
  }) as const;

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

const comesUp = (
  g: ReturnType<typeof withRemote>["g"],
  processes: ReturnType<typeof withRemote>["processes"],
  port: number,
  pid: number,
): void => {
  processes.scriptArgs(
    "tunnel",
    [String(port)],
    ends(
      0,
      `Tunnel :${port} up (PID ${pid})
`,
      "",
    ),
  );
  responds(g, port);
};

const responds = (
  g: ReturnType<typeof withRemote>["g"],
  port: number,
): void => {
  g.world.http.respond("GET", `http://localhost:${port}/`, {
    kind: "response",
    status: 200,
    headers: [],
    body: new Uint8Array(),
  });
};

const alreadyUp = (processes: ReturnType<typeof withRemote>["processes"]) =>
  processes.scriptArgs(
    "tunnel",
    ["3000"],
    ends(0, "  :3000  already up (PID 4242)\n  :3000  up (PID 4242)\n", ""),
  );

const waitedOut = async (
  g: ReturnType<typeof withRemote>["g"],
  asked: Promise<Answer>,
): Promise<Answer> => (await drive(g, asked, 1_000, 20_000)).answer;

const tunnelsOf = (answer: Answer): Json =>
  answer.kind === "done" ? (answer.done.tunnels ?? null) : null;

describe("tunnels.tunnel", () => {
  test("a tunnel that comes up answers its local address, handing the script the port, host and user", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect(await builder.call("tunnels.tunnel", { port: 3000 })).toEqual(
      done("url", "http://localhost:3000"),
    );
    const ran = processes.ran();
    expect(ran.map((one) => [one.program, one.args])).toEqual([
      ["tunnel", ["3000"]],
      ["tunnel", ["ls"]],
    ]);
    expect(ran[0]?.env).toEqual([
      ["WORK_HOST", "work.example"],
      ["WORK_USER", "builder"],
    ]);
  });

  test("the script is found on the PATH programs launch on and runs in the person's home, which it keeps its tunnels under", async () => {
    const { g, builder, processes } = withRemote();
    g.world.env.set("PATH", "/home/someone/.local/bin:/usr/bin");
    g.world.env.set("HOME", "/home/someone");
    g.world.env.set("UNRELATED", "kept back");
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    await builder.call("tunnels.tunnel", { port: 3000 });
    expect(processes.ran()[0]?.env).toEqual([
      ["PATH", "/home/someone/.local/bin:/usr/bin"],
      ["HOME", "/home/someone"],
      ["WORK_HOST", "work.example"],
      ["WORK_USER", "builder"],
    ]);
  });

  test("a tunnel that does not come up is refused unreachable with what the script said", async () => {
    const { builder, processes } = withRemote();
    processes.script(
      "tunnel",
      ends(
        0,
        "",
        "ERROR: (gcloud.compute.start-iap-tunnel) Reauthentication required",
      ),
    );
    const reauth = await builder.call("tunnels.tunnel", { port: 3000 });
    expect(kindOf(reauth)).toBe("unreachable");
    expect(why(reauth)).toContain(":3000 did not come up");
    expect(why(reauth)).toContain("Reauthentication required");
    processes.script("tunnel", ends(1, "", "bind: address already in use\n"));
    expect(why(await builder.call("tunnels.tunnel", { port: 5432 }))).toContain(
      "address already in use",
    );
  });

  test("an opener whose process exited or was replaced before listing never owns the port", async () => {
    const { builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    for (const listing of ["", ":3000 PID 5678\n", ":4000 PID 4242\n"]) {
      processes.scriptArgs("tunnel", ["ls"], ends(0, listing, ""));
      expect(kindOf(await builder.call("tunnels.tunnel", { port: 3000 }))).toBe(
        "unreachable",
      );
    }
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 5678\n", ""));
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 5678, url: "http://localhost:3000", by: null },
    ]);
  });

  test("an HTTP failure does not stop a different process that took over during the check", async () => {
    const { g, builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    processes.scriptOnce("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 77\n", ""));
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(processes.ran().some((one) => one.args[0] === "stop")).toBe(false);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 77, url: "http://localhost:3000", by: null },
    ]);
  });

  test("rechecking a silent tunnel that was already up cannot stop it", async () => {
    const { g, builder, processes } = withRemote();
    alreadyUp(processes);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(g.world.http.sent().length).toBeGreaterThan(0);
    expect(processes.ran().some((one) => one.args[0] === "stop")).toBe(false);
  });

  test("a tunnel whose process is up but whose local address never answers is refused, stopped, and not kept as opened", async () => {
    const { g, builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("http://localhost:3000");
    expect(processes.ran().map((one) => one.args)).toEqual([
      ["3000"],
      ["ls"],
      ["ls"],
      ["stop", "3000"],
    ]);
    expect(g.world.http.sent().length).toBeGreaterThan(1);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 4242, url: "http://localhost:3000", by: null },
    ]);
  });

  test("a local address whose connection is dropped before any answer, as when nothing serves the remote port, is refused and stopped", async () => {
    const { g, builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    for (const _ of Array.from({ length: 40 }))
      g.world.http.respond("GET", "http://localhost:3000/", {
        kind: "broken",
        why: "ECONNRESET",
      });
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("ECONNRESET");
    expect(processes.ran().map((one) => one.args)).toEqual([
      ["3000"],
      ["ls"],
      ["ls"],
      ["stop", "3000"],
    ]);
  });

  test("a tunnel that answers only after a few tries, with any status, answers its local address", async () => {
    const { g, builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    g.world.http.respond("GET", "http://localhost:3000/", {
      kind: "unreachable",
      why: "ECONNREFUSED",
    });
    g.world.http.respond("GET", "http://localhost:3000/", {
      kind: "response",
      status: 404,
      headers: [],
      body: new Uint8Array(),
    });
    expect(
      await waitedOut(g, builder.call("tunnels.tunnel", { port: 3000 })),
    ).toEqual(done("url", "http://localhost:3000"));
    expect(g.world.http.sent()).toHaveLength(2);
  });

  test("a local address that takes the connection but never answers is refused at the deadline, not left hanging", async () => {
    const { g, builder, processes } = withRemote();
    processes.scriptArgs(
      "tunnel",
      ["3000"],
      ends(0, "Tunnel :3000 up (PID 4242)\n", ""),
    );
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    g.world.http.respondNever("GET", "http://localhost:3000/");
    const answer = await waitedOut(
      g,
      builder.call("tunnels.tunnel", { port: 3000 }),
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("did not answer in time");
    expect(g.world.http.sent()).toHaveLength(1);
  });

  test("a tunnel script that is not there is refused with the reason it did not start", async () => {
    const { builder } = withRemote();
    const answer = await builder.call("tunnels.tunnel", { port: 3000 });
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("no program at tunnel");
  });

  test("a port outside 1024 to 65535, or not a whole number, is refused before anything runs", async () => {
    const { builder, processes } = withRemote();
    processes.script("tunnel", ends(0, "up (PID 42)\n", ""));
    const ports: readonly Json[] = [80, 1023, 65536, 70000, 3000.5, "3000"];
    for (const port of ports) {
      expect(kindOf(await builder.call("tunnels.tunnel", { port }))).toBe(
        "invalid",
      );
      expect(kindOf(await builder.call("tunnels.closeTunnel", { port }))).toBe(
        "invalid",
      );
    }
    expect(processes.ran()).toEqual([]);
  });

  test("without the remote host or user set nothing runs and the refusal names the settings", async () => {
    for (const remote of [
      null,
      { host: "", user: "builder" },
      { host: "work.example", user: "" },
    ]) {
      const { builder, processes } = planted(remote);
      const answer = await builder.call("tunnels.tunnel", { port: 3000 });
      expect(kindOf(answer)).toBe("invalid");
      expect(why(answer)).toContain("tunnels.host");
      expect(why(answer)).toContain("tunnels.user");
      expect(processes.ran()).toEqual([]);
    }
  });

  test("an agent's tunnel runs the script at once and leaves no file for a later drain", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect(kindOf(await builder.call("tunnels.tunnel", { port: 3000 }))).toBe(
      "done",
    );
    expect(processes.ran().map((one) => one.program)).toEqual([
      "tunnel",
      "tunnel",
    ]);
    expect(
      await builder.world.files.list("/machines/local/toolkits/tunnels"),
    ).toEqual(["/machines/local/toolkits/tunnels/3000.lock"]);
  });
});

describe("tunnels.closeTunnel", () => {
  test("stops the tunnel on a port, and a port with no tunnel is already closed", async () => {
    const { builder, processes } = withRemote();
    processes.script("tunnel", ends(0, "", ""));
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(
      done("closed", 3000),
    );
    expect(processes.ran().map((one) => one.args)).toEqual([["stop", "3000"]]);
    processes.script("tunnel", ends(1, "No tunnel on :3000\n", ""));
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(
      done("closed", 3000),
    );
  });

  test("a tunnel the script could not stop is refused with what it said", async () => {
    const { builder, processes } = withRemote();
    processes.script("tunnel", ends(1, "", "kill: permission denied"));
    const answer = await builder.call("tunnels.closeTunnel", { port: 3000 });
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("permission denied");
  });
});

describe("tunnels.list", () => {
  test("names every tunnel that is up, by port", async () => {
    const { builder, processes } = withRemote();
    processes.script(
      "tunnel",
      ends(0, "  :5173 PID 9\nTunnels:\n  :3000 PID 12\n", ""),
    );
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 12, url: "http://localhost:3000", by: null },
      { port: 5173, pid: 9, url: "http://localhost:5173", by: null },
    ]);
    expect(processes.ran().map((one) => one.args)).toEqual([["ls"]]);
  });

  test("names the original opener even after another Tendy rechecks a tunnel that was already up", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    processes.scriptArgs(
      "tunnel",
      ["ls"],
      ends(0, ":3000 PID 4242\n:4000 PID 4343\n", ""),
    );
    const opener =
      builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : null;
    await builder.call("tunnels.tunnel", { port: 3000 });
    alreadyUp(processes);
    responds(g, 3000);
    expect(
      await g.wear("builder").call("tunnels.tunnel", { port: 3000 }),
    ).toEqual(done("url", "http://localhost:3000"));
    responds(g, 3000);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      {
        port: 3000,
        pid: 4242,
        url: "http://localhost:3000",
        by: opener,
        answering: true,
      },
      { port: 4000, pid: 4343, url: "http://localhost:4000", by: null },
    ]);
    await builder.call("tunnels.closeTunnel", { port: 3000 });
    const after = tunnelsOf(
      await builder.call("tunnels.list", {}),
    ) as readonly { readonly by: Json }[];
    expect(after[0]?.by).toBeNull();
  });

  test("a Builder promoted to Gardener can recheck its own tunnel through the garden's carry", async () => {
    const { g, builder, processes } = withRemote();
    const who = builder.caller.who;
    if (who.kind !== "tendy") throw new Error("no builder");
    expect(g.carry(g.home, "gardener", "tunnels").kind).toBe("done");
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect((await builder.call("tunnels.tunnel", { port: 3000 })).kind).toBe(
      "done",
    );
    expect((await builder.takeRole("gardener")).kind).toBe("done");
    responds(g, 3000);
    const listed = await g.tendOf(who.tendy).call("tunnels.list", {});
    expect(tunnelsOf(listed)).toEqual([
      {
        port: 3000,
        pid: 4242,
        url: "http://localhost:3000",
        by: who.tendy,
        answering: true,
      },
    ]);
  });

  test("a managed tunnel whose process still runs is reported as unreachable once the HTTP endpoint stops answering", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs(
      "tunnel",
      ["ls"],
      ends(0, ":3000 PID 4242\n:4000 PID 4343\n", ""),
    );
    expect((await builder.call("tunnels.tunnel", { port: 3000 })).kind).toBe(
      "done",
    );
    g.world.http.respond("GET", "http://localhost:3000/", {
      kind: "broken",
      why: "ECONNREFUSED",
    });
    const rows = tunnelsOf(await builder.call("tunnels.list", {})) as {
      port: number;
      answering?: boolean;
    }[];
    expect(rows.find((row) => row.port === 3000)?.answering).toBe(false);
    expect(g.world.http.sent().some((one) => one.url.includes(":4000/"))).toBe(
      false,
    );
    expect(processes.ran().some((one) => one.args[0] === "stop")).toBe(false);
  });

  test("Home warns the opener once when the tunnel no longer answers, without stopping a replacement on that port", async () => {
    const { g, builder, processes } = withRemote();
    const root = g.roster.roster().entries.find((one) => one.id === g.home)!;
    const owner = builder.caller.who;
    if (owner.kind !== "tendy" || builder.caller.kind !== "tendy")
      throw new Error("no opener");
    g.roster.put({ ...root, role: builder.caller.role });
    g.automate(g.home, "on");
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect((await builder.call("tunnels.tunnel", { port: 3000 })).kind).toBe(
      "done",
    );
    for (const _ of [1, 2]) {
      g.world.http.respond("GET", "http://localhost:3000/", {
        kind: "broken",
        why: "ECONNREFUSED",
      });
      await g.advance(60_000);
      await g.acted();
    }
    const messages = () =>
      g.record().mails.filter((one) => one.to === owner.tendy);
    expect(messages()).toHaveLength(1);
    expect(messages()[0]?.body).toContain("localhost:3000");
    responds(g, 3000);
    await g.advance(60_000);
    await g.acted();
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 77\n", ""));
    await g.advance(60_000);
    await g.acted();
    expect(messages()).toHaveLength(2);
    expect(processes.ran().some((one) => one.args[0] === "stop")).toBe(false);
  });

  test("without the remote host set no tunnel can be up, so it answers none and runs nothing", async () => {
    const { builder, processes } = planted(null);
    expect(await builder.call("tunnels.list", {})).toEqual(done("tunnels", []));
    expect(processes.ran()).toEqual([]);
  });

  test("a list the script cannot give is refused with what it said", async () => {
    const { builder, processes } = withRemote();
    processes.script(
      "tunnel",
      ends(2, "", "ssh: connect to host work.example: Connection refused"),
    );
    const answer = await builder.call("tunnels.list", {});
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toContain("Connection refused");
  });
});

describe("where a tunnel opens", () => {
  const DEVBOX = "devbox";
  const onDevbox = () => {
    const planting = withRemote();
    const entry = planting.g.roster
      .roster()
      .entries.find(
        (one) =>
          planting.builder.caller.who.kind === "tendy" &&
          one.id === planting.builder.caller.who.tendy,
      )!;
    planting.g.roster.put({ ...entry, machine: DEVBOX as never });
    return { ...planting, opener: entry.id };
  };

  test("each tunnel operation stays on the person's computer even when Home moves to the linked machine", async () => {
    const { g, builder, processes, opener } = onDevbox();
    const root = g.roster.roster().entries.find((one) => one.id === g.home)!;
    g.roster.put({ ...root, machine: DEVBOX as never });
    comesUp(g, processes, 3000, 4242);
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n", ""));
    expect(await builder.call("tunnels.tunnel", { port: 3000 })).toEqual(
      done("url", "http://localhost:3000"),
    );
    responds(g, 3000);
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      {
        port: 3000,
        pid: 4242,
        url: "http://localhost:3000",
        by: opener,
        answering: true,
      },
    ]);
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(
      done("closed", 3000),
    );
    expect(g.record().ranOn).toEqual([
      {
        machine: "local",
        call: "tunnels.openHere",
        input: { port: 3000, by: opener, asks: opener },
      },
      {
        machine: "local",
        call: "tunnels.listHere",
        input: { mode: "list", asks: opener },
      },
      {
        machine: "local",
        call: "tunnels.closeHere",
        input: { port: 3000, asks: opener },
      },
    ] as never);
  });

  test("with no root on the roster nothing runs anywhere, and each is refused saying the tunnels have no machine to open on", async () => {
    const { g, builder, processes } = withRemote();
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
    expect([g.record().ranOn, processes.ran()]).toEqual([[], []]);
  });

  test("the opener kept is the one the inner tool is handed: the person's own open keeps none, and a Tendy's open keeps that Tendy", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 4242);
    comesUp(g, processes, 4000, 4343);
    processes.scriptArgs(
      "tunnel",
      ["ls"],
      ends(0, ":3000 PID 4242\n:4000 PID 4343\n", ""),
    );
    const person = g.press(g.home);
    await builder.call("tunnels.tunnel", { port: 3000 });
    await person.call("tunnels.tunnel", { port: 4000 });
    responds(g, 3000);
    expect(tunnelsOf(await person.call("tunnels.list", {}))).toEqual([
      {
        port: 3000,
        answering: true,
        pid: 4242,
        url: "http://localhost:3000",
        by:
          builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : null,
      },
      { port: 4000, pid: 4343, url: "http://localhost:4000", by: null },
    ]);
  });

  test("no role picks an inner tool, and a Tendy or the person that names one is refused", async () => {
    const { g, builder, processes } = withRemote();
    const inner = [
      "tunnels.openHere",
      "tunnels.closeHere",
      "tunnels.closeOwnedHere",
      "tunnels.listHere",
    ];
    const answers = await Promise.all(
      [builder, g.press(g.home)].flatMap((caller) =>
        inner.map((call) =>
          caller.call(
            call,
            call === "tunnels.listHere"
              ? { mode: "list" }
              : { port: 3000, by: "" },
          ),
        ),
      ),
    );
    expect(answers.map(kindOf)).toEqual(
      inner.flatMap(() => ["denied", "denied"]),
    );
    expect(processes.ran()).toEqual([]);
  });
});

describe("when the Tendy that opened a tunnel ends", () => {
  test("every tunnel it opened is closed on the person's computer, and the others stay up", async () => {
    const { g, builder, processes } = withRemote();
    const other = g.wear("builder");
    const opener =
      builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : null;
    comesUp(g, processes, 3000, 1);
    comesUp(g, processes, 4000, 2);
    comesUp(g, processes, 5000, 3);
    processes.scriptArgs(
      "tunnel",
      ["ls"],
      ends(0, ":3000 PID 1\n:4000 PID 2\n:5000 PID 3\n", ""),
    );
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""));
    await builder.call("tunnels.tunnel", { port: 3000 });
    await other.call("tunnels.tunnel", { port: 4000 });
    await builder.call("tunnels.tunnel", { port: 5000 });
    const before = processes.ran().length;
    await g.leave(opener!, { kind: "person" });
    expect(
      processes
        .ran()
        .slice(before)
        .map((one) => one.args),
    ).toEqual([["ls"], ["ls"], ["stop", "3000"], ["stop", "5000"]]);
    expect(
      g
        .record()
        .ranOn.slice(3)
        .map((one) => [one.machine, one.call, one.input]),
    ).toEqual([
      ["local", "tunnels.listHere", { mode: "cleanup" }],
      ["local", "tunnels.closeOwnedHere", { port: 3000, pid: 1, by: opener }],
      ["local", "tunnels.closeOwnedHere", { port: 5000, pid: 3, by: opener }],
    ]);
  });

  test("an ending whose tunnel was replaced since it was opened leaves the new tunnel alone", async () => {
    const { g, builder, processes } = withRemote();
    if (builder.caller.who.kind !== "tendy")
      throw new Error("expected a builder");
    comesUp(g, processes, 3000, 7);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 7\n", ""));
    await builder.call("tunnels.tunnel", { port: 3000 });
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 8\n", ""));
    const before = processes.ran().length;
    await g.leave(builder.caller.who.tendy, { kind: "person" });
    expect([
      g
        .record()
        .ranOn.map((one) => String(one.call))
        .slice(-2),
      processes
        .ran()
        .slice(before)
        .some((one) => one.args[0] === "stop"),
    ]).toEqual([["tunnels.listHere", "tunnels.closeOwnedHere"], false]);
  });

  test("a different process on the same port is neither claimed nor closed by the old opener", async () => {
    const { g, builder, processes } = withRemote();
    if (builder.caller.who.kind !== "tendy")
      throw new Error("expected a builder");
    comesUp(g, processes, 3000, 1);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 1\n", ""));
    await builder.call("tunnels.tunnel", { port: 3000 });
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 2\n", ""));
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 2, url: "http://localhost:3000", by: null },
    ]);
    await g.leave(builder.caller.who.tendy, { kind: "person" });
    expect(processes.ran().some((one) => one.args[0] === "stop")).toBe(false);
  });

  test("a Tendy that opened none closes nothing and runs nothing", async () => {
    const { g, builder, processes } = withRemote();
    await g.leave(
      builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : g.home,
      { kind: "person" },
    );
    expect(processes.ran()).toEqual([]);
  });

  test("a list the person's computer cannot give leaves the tunnels up and says why, naming the machine once and not the Tendy, which the line it is told in names", async () => {
    const { g, builder, processes } = withRemote();
    comesUp(g, processes, 3000, 1);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 1\n", ""));
    await builder.call("tunnels.tunnel", { port: 3000 });
    processes.scriptArgs(
      "tunnel",
      ["ls"],
      ends(2, "", "ssh: connect to host work.example: Connection refused"),
    );
    const opener =
      builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : g.home;
    const left = await g.leave(opener, { kind: "person" }).then(
      () => "left",
      (error: unknown) =>
        error instanceof Error ? error.message : String(error),
    );
    expect(left).toBe(
      `its tunnels on :3000 stay up on the machine you sit at, because tunnel ls failed: ssh: connect to host work.example: Connection refused`,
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

describe("a tunnel script someone chose", () => {
  const SCRIPT = "tunnels.script";
  const reaching = (also: Also = NONE_BESIDE) => {
    const planting = withRemote(also);
    const { g, processes } = planting;
    const up = (script: string) => {
      processes.scriptArgs(
        script,
        ["3000"],
        ends(0, "Tunnel :3000 up (PID 7)\n", ""),
      );
      processes.scriptArgs(script, ["ls"], ends(0, ":3000 PID 7\n", ""));
      processes.scriptArgs(script, ["stop"], ends(0, "", ""));
      g.choose(SCRIPT, script);
      responds(g, 3000);
    };
    const root = g.roster.roster().entries.find((one) => one.id === g.home)!;
    return { ...planting, up, root };
  };
  const opens = { port: 3000 };

  test("is judged before its first run, as the script alone, and not again for a list, a close or another Tendy", async () => {
    const { g, builder, judge, up } = reaching();
    up("reach.sh");
    const other = g.wear("builder");
    const answers = [
      await builder.call("tunnels.tunnel", opens),
      await other.call("tunnels.list", {}),
      await builder.call("tunnels.closeTunnel", opens),
    ];
    expect([answers.map(kindOf), judge.judged]).toEqual([
      ["done", "done", "done"],
      ["reach.sh"],
    ]);
  });

  test("runs nothing once refused, and the refusal names the setting", async () => {
    const { builder, judge, up, processes } = reaching();
    judge.rules.now = () => refusing("it sends keys away");
    up("reach.sh");
    const answers = [
      await builder.call("tunnels.tunnel", opens),
      await builder.call("tunnels.closeTunnel", opens),
      await builder.call("tunnels.list", {}),
    ];
    expect(answers.map(why)).toEqual(
      answers.map(() =>
        expect.stringMatching(
          /^Safety refused the command kept in The tunnel script on this Mac \(tunnels\.script, set in Home\), so Tend did not run it: it sends keys away/,
        ),
      ),
    );
    expect([processes.ran(), judge.judged]).toEqual([[], ["reach.sh"]]);
  });

  test("closing the tunnels of a Tendy that ended runs under the value that opened them, also once the setting changed to one nobody judged", async () => {
    const left = async (changed: boolean) => {
      const { g, builder, processes, judge, up } = reaching();
      up("reach.sh");
      await builder.call("tunnels.tunnel", opens);
      if (changed) up("other.sh");
      const before = processes.ran().length;
      const said = await g
        .leave(
          builder.caller.who.kind === "tendy"
            ? builder.caller.who.tendy
            : g.home,
          { kind: "person" },
        )
        .then(
          () => "closed",
          (error: unknown) => (error as Error).message,
        );
      return [
        said,
        processes
          .ran()
          .slice(before)
          .map((one) => [one.program, ...one.args].join(" ")),
        judge.judged,
      ];
    };
    const closed = [
      "closed",
      ["reach.sh ls", "reach.sh stop 3000"],
      ["reach.sh"],
    ];
    expect([await left(false), await left(true)]).toEqual([closed, closed]);
  });

  test("the watch of open tunnels runs nothing under a changed value nobody judged and wakes no reviewer, however often it looks, and looks again once a Tendy's call had it judged", async () => {
    const { g, builder, processes, judge, up, root } = reaching();
    if (builder.caller.kind !== "tendy") throw new Error("no opener");
    g.roster.put({ ...root, role: builder.caller.role });
    g.automate(g.home, "on");
    up("reach.sh");
    await builder.call("tunnels.tunnel", opens);
    up("other.sh");
    const before = processes.ran().length;
    for (const _ of [1, 2, 3]) {
      await g.advance(60_000);
      await g.acted();
    }
    const watched = [processes.ran().length - before, [...judge.judged]];
    await builder.call("tunnels.list", {});
    const listed = processes.ran().length;
    await g.advance(60_000);
    await g.acted();
    expect([watched, processes.ran().length > listed, judge.judged]).toEqual([
      [0, ["reach.sh"]],
      true,
      ["reach.sh", "other.sh"],
    ]);
  });

  test("the watch settles while nobody reviewed the script, and fails once Safety refused it", async () => {
    const looks = async (refusedSince: boolean) => {
      const { g, builder, judge, up, root, watched } = reaching();
      if (builder.caller.kind !== "tendy") throw new Error("no opener");
      g.roster.put({ ...root, role: builder.caller.role });
      g.automate(g.home, "on");
      up("reach.sh");
      await builder.call("tunnels.tunnel", opens);
      up("other.sh");
      judge.rules.now = () => refusing("it sends keys away");
      if (refusedSince) await builder.call("tunnels.list", {});
      await g.advance(60_000);
      await g.acted();
      return watched;
    };
    expect([await looks(false), await looks(true)]).toEqual([
      ["settled"],
      ["failed"],
    ]);
  });

  // Two calls nobody makes: a toolkit's own when a Tendy ends, and one a board source makes at each read.
  const beside = (answers: Answer[]): Toolkit => {
    const tries = async (tend: Tend): Promise<Json> => {
      answers.push(
        await tend.call("tunnels.list", {}),
        await tend.call("tunnels.tunnel", opens),
        await tend.call("tunnels.closeTunnel", opens),
      );
      return null;
    };
    return defineToolkit({
      id: "beside",
      name: "Beside",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {
        open: { shape: "list", every: 60_000, read: tries },
      },
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async (tend) => void (await tries(tend)),
    });
  };

  test("another toolkit's own hand and a board source, which nobody is behind, run it only once Safety allowed it, and wake no reviewer", async () => {
    const hears = async (verdict: "refused" | "unjudged" | "allowed") => {
      const answers: Answer[] = [];
      const { g, builder, judge, up, processes } = reaching({
        toolkits: [beside(answers)],
        roles: [],
      });
      if (verdict === "refused")
        judge.rules.now = () => refusing("it sends keys away");
      up("reach.sh");
      if (verdict !== "unjudged") await builder.call("tunnels.list", {});
      const before = [processes.ran().length, judge.judged.length];
      const gone = g.wear("builder").caller.who;
      if (gone.kind !== "tendy") throw new Error("no Tendy to end");
      await g.leave(gone.tendy, { kind: "person" });
      responds(g, 3000);
      await g.advance(60_000);
      await g.acted();
      return [
        answers.length,
        [...new Set(answers.map(kindOf))],
        processes.ran().length > before[0]!,
        judge.judged.length - before[1]!,
      ];
    };
    expect([
      await hears("refused"),
      await hears("unjudged"),
      await hears("allowed"),
    ]).toEqual([
      [6, ["denied"], false, 0],
      [6, ["denied"], false, 0],
      [6, ["done"], true, 0],
    ]);
  });

  test("a role's listener that opens one wakes no reviewer however often it fires, and once a Tendy's own call had the script allowed, the tunnel it opens is its Tendy's", async () => {
    const answers: Answer[] = [];
    const { g, builder, judge, up, processes } = reaching({
      toolkits: [],
      roles: [
        role("keeper", CALLS, [
          {
            id: "again",
            every: 60_000,
            when: async () => true,
            then: async (tend: Tend) => {
              answers.push(await tend.call("tunnels.tunnel", opens));
              return { kind: "settled" };
            },
          },
        ]),
      ],
    });
    up("reach.sh");
    const keeper = g.wear("keeper");
    g.automate(g.home, "on");
    for (const _ of [1, 2, 3]) {
      await g.advance(60_000);
      await g.acted();
    }
    const unjudged = [
      answers.map(kindOf),
      processes.ran().length,
      [...judge.judged],
    ];
    await builder.call("tunnels.list", {});
    await g.advance(60_000);
    await g.acted();
    const listed = tunnelsOf(await builder.call("tunnels.list", {}));
    expect([unjudged, answers.at(-1)?.kind, judge.judged, listed]).toEqual([
      [["denied", "denied", "denied"], 0, []],
      "done",
      ["reach.sh"],
      [
        expect.objectContaining({
          port: 3000,
          by: keeper.caller.who.kind === "tendy" && keeper.caller.who.tendy,
        }),
      ],
    ]);
  });

  test("the person's own press runs it unreviewed", async () => {
    const { g, judge, up } = reaching();
    up("reach.sh");
    expect(kindOf(await g.press(g.home).call("tunnels.tunnel", opens))).toBe(
      "done",
    );
    expect(judge.judged).toEqual([]);
  });

  test("the script Tend ships runs unjudged", async () => {
    const { g, builder, processes, judge } = reaching();
    comesUp(g, processes, 3000, 7);
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 7\n", ""));
    await builder.call("tunnels.tunnel", opens);
    expect([processes.ran().length, judge.judged]).toEqual([2, []]);
  });
});
