import { expect, test } from "bun:test";
import {
  runtime,
  type RuntimeOptions,
} from "../../../apps/daemon/src/runtime/index";
import { openWriter } from "../../../apps/daemon/src/state/index";
import { fakeTurnEvents } from "../../../packages/programs/src/fake";
import {
  BuildId,
  TendyId,
  type Answer,
} from "../../../packages/protocol/src/index";
import { done } from "../../../packages/tend/src/answers";
import { holding } from "../../../packages/tend/src/holding";
import {
  fakeAdmit,
  fakeLookup,
  fakeRoster,
} from "../../../packages/tend/src/testing/fakes";
import role from "../../../packages/tend/src/testing/fixture-role";
import { fakeWorld, FAKE_START } from "../../../packages/world/src/fake";
import { FROM_UNKNOWN, localMachine } from "../../../packages/world/src/index";
import { lifetimes, local, type Event } from "./permissions";

test("every local permit at every cut of up to six owner events", () => {
  expect(lifetimes(6)).toEqual({ histories: 4138, checks: 27455, fresh: 470 });
});

const routes = ["call", "onMachine", "run", "fetch", "keptCommand"] as const;
type Route = (typeof routes)[number];
const stopped = ["stop", "apply"] as const;
const changes = [
  [["stop"], false],
  [stopped, false],
  [[...stopped, "resume"], false],
  [[...stopped, "end"], false],
  [[...stopped, "resume", "end"], true],
  [[...stopped, "end", "resume"], true],
  [["replace"], false],
  [["replace", "load"], true],
] as const;

// A gate can approve immediately. Stop may then precede the deferred span,
// the nested request, SDK folder resolution, a second gate or completion.
function path(route: Route) {
  return [
    "capture",
    "gate",
    "span",
    "parent",
    ...(route === "run" || route === "fetch" ? ["folder"] : []),
    "gate",
    ...(route === "call" ? ["span"] : []),
    "effect",
  ];
}

async function observe(
  route: Route,
  cut: number,
  events: readonly Event[],
  recapture = false,
) {
  const { capture, send } = local();
  if (cut === 0) events.forEach(send);
  const trace: string[] = [];
  const step = (name: string) => {
    trace.push(name);
    if (trace.length === cut) events.forEach(send);
  };
  const id = TendyId.spelled("t-permit");
  const machine = localMachine();
  const lookup = fakeLookup(
    fakeRoster([
      {
        id,
        name: id,
        machine,
        role: role.id,
        parent: null,
        worktree: null,
        state: { kind: "idle" },
        helping: null,
        reach: "all",
        kept: { kind: "none" },
        turns: 0,
        result: null,
        runsOn: null,
        snooze: { kind: "awake" },
        owing: "nothing",
        generation: 0,
        stall: null,
        restsOn: "nothing",
      },
    ]),
  );
  const { world } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/state", "permission model");
  if (opened.kind !== "opened") throw Error(opened.kind);
  const effect = async () => {
    step("effect");
    return done("started", true);
  };
  const registry: RuntimeOptions["registry"] = () => ({
    role: () => role,
    roles: () => [],
    toolkit: () => null,
    toolkits: () => [],
    listing: () => [],
    supervising: () => [],
    tool: (name) => ({
      says: "Probes the start of a nested action.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend): Promise<Answer> => {
        if (name === "probe.child") return effect();
        step("parent");
        if (route === "call") return tend.call("probe.child", {});
        if (route === "onMachine")
          return tend.onMachine("other", "probe.child", {});
        if (route === "run") return tend.run("probe");
        if (route === "fetch") return tend.fetch("https://example.invalid/");
        const grant = await tend.keptCommand({
          setting: "probe.command",
          line: "probe",
          cwd: "/",
        });
        return grant.kind === "done" ? effect() : grant;
      },
    }),
  });
  // Wire only the runtime ports used by these calls. Every endpoint is local
  // and records entry before returning, independent of the runtime's answer.
  const unused = () => {
    throw Error("unexpected comment");
  };
  const options: Partial<RuntimeOptions> = {
    world: {
      ...world,
      processes: {
        ...world.processes,
        run: async () => {
          step("effect");
          return {
            exit: { kind: "code", code: 0 },
            stdout: new Uint8Array(),
            stderr: new Uint8Array(),
          };
        },
      },
      http: {
        ...world.http,
        send: async () => {
          step("effect");
          return {
            kind: "response",
            status: 200,
            headers: [],
            body: new Uint8Array(),
          };
        },
      },
    },
    folders: "/fixtures",
    machine,
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    registry,
    lookup,
    admit: fakeAdmit(),
    turns: fakeTurnEvents(),
    programAdmission: () => {
      const permitted = capture();
      step("capture");
      return recapture ? () => capture()() : permitted;
    },
    safety: () => {
      step("gate");
      return "yolo";
    },
    heard: () => {},
    writer: opened.writer,
    holding: holding(registry, () => []),
    held: (_name, work) => {
      step("span");
      return work();
    },
    report: (what, error) => {
      throw Error(what, { cause: error });
    },
    folderOf: async () => {
      step("folder");
      return "/";
    },
    chosen: (garden, setting) => ({
      at: { label: "probe", why: null, garden, gardenName: garden, setting },
      way: [],
    }),
    comments: {
      deliver: unused,
      reply: unused,
      resolve: unused,
      threads: () => [],
    },
    onMachine: effect,
  };
  const calls = runtime(options as RuntimeOptions);
  try {
    const result = await calls.call(id, "probe.parent", {}, null);
    const answer =
      result.kind === "refused" ? result.refusal.kind.kind : result.kind;
    return { trace, answer };
  } finally {
    await calls.stop();
    await opened.writer.close();
  }
}

// A cut at zero changes the owner before the request. Later cuts exercise
// pending calls. Folder preparation is outside the promised effect boundary.
function expected(stages: string[], cut: number, fresh: boolean) {
  if ((cut === 0 && fresh) || cut === stages.length)
    return { trace: stages, answer: "done" } as const;
  // run and fetch resolve the working folder before their first check.
  const end = cut === 0 ? 1 : stages[cut] === "folder" ? cut + 1 : cut;
  return { trace: stages.slice(0, end), answer: "denied" } as const;
}

test("the real runtime stops at the revoked boundary but lets an entered action finish", async () => {
  let histories = 0;
  let finished = 0;
  for (const route of routes) {
    const stages = path(route);
    for (let cut = 0; cut <= stages.length; cut++) {
      for (const [events, fresh] of changes) {
        histories++;
        const actual = await observe(route, cut, events);
        const wanted = expected(stages, cut, fresh);
        if (actual.answer === "done") finished++;
        expect({ route, cut, events, ...actual }).toEqual({
          route,
          cut,
          events,
          ...wanted,
        });
      }
    }
  }
  expect({ histories, finished }).toEqual({ histories: 304, finished: 55 });
});

test("recapturing permission after Resume produces a stale nested start", async () => {
  const events = [...stopped, "end", "resume"] as const;
  const stages = path("call");
  const cut = stages.indexOf("parent") + 1;
  const faulty = await observe("call", cut, events, true);
  expect(faulty).not.toEqual(expected(stages, cut, true));
  expect(faulty).toEqual({ trace: stages, answer: "done" });
});
