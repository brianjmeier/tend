import { describe, expect, test } from "bun:test";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { defineRole } from "../../../../packages/tend/src/role";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import type { Ruling } from "../../../../packages/tend/src/ports";
import type { Tend } from "../../../../packages/tend/src/tend";
import type { Output } from "../../../../packages/world/src/index";
import {
  ALLOWED,
  commandJudge,
  refusing,
} from "../../../../toolkits/safety-rules/fixtures";
import tunnels from "../../../../toolkits/tunnels/index";
import { safetyDaemon } from "../runtime/test-support/bench";
import { CHECK_WAIT_MS } from "./index";

const SCRIPT = "tunnels.script";

const CALLS = [
  "tunnels.tunnel",
  "tunnels.closeTunnel",
  "tunnels.list",
  "closer.close",
];

// A toolkit that closes a tunnel with its own hand, which no Tendy is behind.
const closer = defineToolkit({
  id: "closer",
  name: "Closer",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    close: {
      says: "Closes the tunnel.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: (tend) => tend.onMachine("local", "closer.closeHere", {}),
    },
    closeHere: {
      says: "Closes the tunnel here.",
      input: {},
      onlyReads: false,
      calledBy: "toolkits",
      call: (tend) => tend.call("tunnels.closeTunnel", { port: 3000 }),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const wearing = (id: string) =>
  defineRole({
    id,
    tools: CALLS,
    listens: [],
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

const said = (stdout: string): Output => ({
  exit: { kind: "code", code: 0 },
  stdout: new TextEncoder().encode(stdout),
  stderr: new Uint8Array(),
});

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("no Tendy was worn");
  return tend.caller.who.tendy;
};

// A Builder that works in the garden of a lead, and a tunnel script chosen at Home.
const planted = async () => {
  const judge = commandJudge();
  const b = await safetyDaemon(
    [tunnels, closer, judge.toolkit],
    [wearing("gardener"), wearing("lead"), wearing("builder")],
  );
  b.choose("tunnels.host", "work.example");
  b.choose("tunnels.user", "builder");
  const uses = (script: string): void => {
    b.processes.scriptArgs(script, ["3000"], {
      kind: "ends",
      output: said("Tunnel :3000 up (PID 7)\n"),
    });
    b.processes.scriptArgs(script, ["ls"], {
      kind: "ends",
      output: said(":3000 PID 7\n"),
    });
    b.processes.scriptArgs(script, ["stop"], {
      kind: "ends",
      output: said(""),
    });
    b.choose(SCRIPT, script);
  };
  b.http.respond("GET", "http://localhost:3000/", {
    kind: "response",
    status: 200,
    headers: [],
    body: new Uint8Array(),
  });
  uses("reach.sh");
  const lead = idOf(await b.wear("lead"));
  const builder = await b.wearUnder(lead, "builder");
  const inside = [lead, idOf(builder)];
  const ranIn = async (work: () => Promise<unknown>): Promise<string[]> => {
    const before = b.processes.ran().length;
    await work();
    await b.acted();
    return b.processes
      .ran()
      .slice(before)
      .map((one) => [one.program, ...one.args].join(" "));
  };
  return {
    b,
    judge,
    uses,
    builder,
    ranIn,
    within: (garden: TendyId) => inside.includes(garden),
    opens: () => ranIn(() => builder.call("tunnels.tunnel", { port: 3000 })),
    closes: () => ranIn(() => builder.call("closer.close", {})),
    ends: () => ranIn(() => b.endByPerson(idOf(builder))),
  };
};

const OPENED = ["reach.sh 3000", "reach.sh ls"];
const CLOSED = ["reach.sh ls", "reach.sh stop 3000"];

describe("closing the tunnel of a Tendy that ended", () => {
  test("a garden that lets every call through closes it, under a script changed since too, though Home reviews each call", async () => {
    const closes = async (changed: boolean) => {
      const p = await planted();
      p.b.reviews((garden) => (p.within(garden) ? "yolo" : "reviewing"));
      const opened = await p.opens();
      if (changed) p.uses("other.sh");
      return [opened, await p.ends(), p.judge.judged];
    };
    expect([await closes(false), await closes(true)]).toEqual([
      [OPENED, CLOSED, []],
      [OPENED, ["other.sh ls", "other.sh stop 3000"], []],
    ]);
  });

  test("a garden that reviews each call closes it with the script that opened it, and not with one changed since that nobody judged, though Home lets every call through", async () => {
    const p = await planted();
    p.b.reviews((garden) => (p.within(garden) ? "reviewing" : "yolo"));
    const opened = await p.opens();
    p.uses("other.sh");
    expect([opened, await p.ends(), p.judge.judged]).toEqual([
      OPENED,
      CLOSED,
      ["reach.sh"],
    ]);
  });

  test("the script that opened it closes it once review is turned on, unless Safety refused that script since, whether or not the setting still holds it", async () => {
    const closes = async (refusedSince: boolean, changed: boolean) => {
      const p = await planted();
      p.b.reviews("yolo");
      await p.opens();
      p.b.reviews("reviewing");
      p.judge.rules.now = () =>
        refusedSince ? refusing("it sends keys away") : ALLOWED;
      if (refusedSince) await (await p.b.wear("lead")).call("tunnels.list", {});
      if (changed) p.uses("other.sh");
      return [await p.ends(), p.judge.judged];
    };
    expect([
      await closes(false, false),
      await closes(false, true),
      await closes(true, false),
      await closes(true, true),
    ]).toEqual([
      [CLOSED, []],
      [CLOSED, []],
      [[], ["reach.sh"]],
      [[], ["reach.sh"]],
    ]);
  });
});

describe("closing a tunnel opened before Tend kept which script opened it", () => {
  test("the script its setting holds closes it, when its Tendy ends or another toolkit asks, unless Safety refused that script", async () => {
    const closes = async (
      how: "ends" | "closes",
      refusedSince: boolean = false,
    ) => {
      const p = await planted();
      p.b.reviews("yolo");
      await p.opens();
      await p.b.storedAsBefore("tunnels", "opener:3000", {
        by: idOf(p.builder),
        pid: 7,
      });
      p.b.reviews("reviewing");
      p.judge.rules.now = () => refusing("it sends keys away");
      if (refusedSince) await (await p.b.wear("lead")).call("tunnels.list", {});
      return [await p[how](), p.judge.judged];
    };
    expect([
      await closes("ends"),
      await closes("closes"),
      await closes("ends", true),
    ]).toEqual([
      [CLOSED, []],
      [["reach.sh stop 3000"], []],
      [[], ["reach.sh"]],
    ]);
  });
});

describe("closing a tunnel when nobody asks in a call of their own", () => {
  test("the script that opened it closes it, judged or not, and a script changed since does so only once Safety allowed it", async () => {
    const closes = async (changed: "not" | "unjudged" | "allowed") => {
      const p = await planted();
      p.b.reviews("yolo");
      await p.opens();
      p.b.reviews("reviewing");
      if (changed !== "not") p.uses("other.sh");
      if (changed === "allowed")
        await (await p.b.wear("lead")).call("tunnels.list", {});
      return [await p.closes(), p.judge.judged];
    };
    expect([
      await closes("not"),
      await closes("unjudged"),
      await closes("allowed"),
    ]).toEqual([
      [["reach.sh stop 3000"], []],
      [["reach.sh stop 3000"], []],
      [["other.sh stop 3000"], ["other.sh"]],
    ]);
  });
});

describe("a Tendy closing a tunnel in a call of its own", () => {
  test("the script its setting holds waits for the review that call asked for, also once that ends with no verdict, and another script that opened the tunnel closes it meanwhile", async () => {
    const closes = async (
      opener: "another script" | "the same script" | "not kept",
      review: "open" | "no verdict",
    ) => {
      const p = await planted();
      p.b.reviews("yolo");
      await p.opens();
      if (opener === "not kept")
        await p.b.storedAsBefore("tunnels", "opener:3000", {
          by: idOf(p.builder),
          pid: 7,
        });
      if (opener !== "the same script") p.uses("other.sh");
      p.b.reviews("reviewing");
      const lands = Promise.withResolvers<Ruling>();
      const unjudged: Ruling = {
        kind: "review",
        answer: { kind: "unjudged", reason: "its reviewer did not answer" },
      };
      p.judge.rules.now = () => (review === "open" ? lands.promise : unjudged);
      const answers: string[] = [];
      const ran = await p.ranIn(async () => {
        const closing = p.builder.call("tunnels.closeTunnel", { port: 3000 });
        if (review === "open") await p.b.advance(CHECK_WAIT_MS + 1);
        answers.push((await closing).kind);
        lands.resolve(unjudged);
      });
      return [...answers, ran];
    };
    const by = async (opener: Parameters<typeof closes>[0]) => [
      await closes(opener, "open"),
      await closes(opener, "no verdict"),
    ];
    const waits = [
      ["queued", []],
      ["refused", []],
    ];
    const done = ["done", ["reach.sh stop 3000"]];
    expect([
      await by("not kept"),
      await by("the same script"),
      await by("another script"),
    ]).toEqual([waits, waits, [done, done]]);
  });
});

describe("Home's watch over the tunnels Tendies opened", () => {
  test("it looks with a script that a garden with a tunnel up lets run, and with no other", async () => {
    const looks = async (yolo: "the garden" | "Home") => {
      const p = await planted();
      p.b.reviews("yolo");
      await p.opens();
      p.b.reviews((garden) =>
        p.within(garden) === (yolo === "the garden") ? "yolo" : "reviewing",
      );
      const before = p.b.processes.ran().length;
      await p.b.advance(60_000);
      await p.b.acted();
      const ran = p.b.processes.ran().slice(before);
      return [
        ran.map((one) => [one.program, ...one.args].join(" ")),
        p.judge.judged,
      ];
    };
    expect([await looks("the garden"), await looks("Home")]).toEqual([
      [["reach.sh ls"], []],
      [[], []],
    ]);
  });

  test("a tunnel left up by a Tendy that ended is looked at by the rules of the garden it stood in, not by Home's", async () => {
    const p = await planted();
    p.b.reviews("yolo");
    await p.opens();
    p.b.reviews((garden) => (p.within(garden) ? "reviewing" : "yolo"));
    p.judge.rules.now = () => refusing("it sends keys away");
    await p.builder.call("tunnels.list", {});
    const ended = await p.ends();
    const before = p.b.processes.ran().length;
    await p.b.advance(60_000);
    await p.b.acted();
    expect([ended, p.b.processes.ran().slice(before), p.judge.judged]).toEqual([
      [],
      [],
      ["reach.sh"],
    ]);
  });
});
