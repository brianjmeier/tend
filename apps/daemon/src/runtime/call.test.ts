import { approvalTurn } from "./test-support/approval";
import { programAdmission } from "../turns/admission";
import { actsFor } from "../../../../packages/tend/src/ports";
import { describe, expect, test } from "bun:test";

import {
  CallId,
  BuildId,
  GARDENER,
  NOT_DESCRIBED,
  NO_NOTE_FACTS,
  PageId,
  pressesOf,
  RegionId,
  RoleId,
  SettingId,
  TendyId,
  text,
  ThreadId,
  type Answer,
  type Call,
  type Question,
  type At,
  type GateAnswer,
  type Raising,
  type Hand,
  type Json,
  type Maker,
  type RoleInfo,
  type View,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import { admission } from "../../../../packages/tend/src/admission";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import { drawnPresses, heldPress } from "../../../../packages/tend/src/press";
import {
  LANDED_BY_ITS_TENDY,
  landedAnswer,
  PERSON_LANDS_NOTHING,
} from "../../../../packages/tend/src/land";
import {
  defineRole,
  shownWorksIn,
  type Role,
} from "../../../../packages/tend/src/role";
import {
  defineToolkit,
  type Supervisor,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import {
  CallName,
  ListenerId,
  toolkitOf,
  ToolkitId,
} from "../../../../packages/tend/src/ids";
import { holding, toolOfCall } from "../../../../packages/tend/src/holding";
import { startersOf } from "../../../../packages/tend/src/toolkit";
import { endedKeyWords } from "../../../../packages/tend/src/once";
import type { Fate } from "../worktrees/index";
import type {
  Admit,
  ArchivedEntry,
  Gated,
  GatedCall,
  Ruling,
  RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  COMMENTS_BY_A_TENDY,
  TOOL_DEADLINE_MS,
  TOOLKIT_MOVES_OFF,
  withTend,
  type Tend,
} from "../../../../packages/tend/src/tend";
import type { Ending } from "../../../../packages/tend/src/toolkit";
import {
  fakeLookup,
  fakeRoster,
  type FakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import { garden } from "../../../../packages/tend/src/testing/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
  parseBranch,
  parseCommitId,
  parseRefName,
  type MachineId,
  type NameRefusal,
  type RefName,
} from "../../../../packages/world/src/index";
import { CHECK_WAIT_MS, STOP_AFTER, type Safety } from "../gate/index";
import type { Registry } from "../registry/index";
import { openWriter, type Writer } from "../state/index";
import { ASK_AGAIN_MS } from "../machines/waiting";
import {
  notInGardenWords,
  runtime,
  UNFINISHED,
  UNFINISHED_AT_MOST,
  type Runtime,
} from "./index";
import safetyRulesToolkit from "../../../../toolkits/safety-rules/index";
import {
  POLL_MS,
  reviewCall,
  reviewedFrom,
  STANDING_BRIEF,
  WAIT_MS,
} from "../../../../toolkits/safety-rules/review";

const HOME = TendyId.spelled("t-home");
const BUILDER = TendyId.spelled("t-builder");
const DIR = "/bench/state";
const WORKTREE = "/work/builder";
const PERSON = { kind: "person" } as const;

const makerWords = (made: Maker): string => {
  if (made.kind === "tendy") return made.tendy;
  if (made.kind === "toolkit") return made.toolkit;
  return "unknown";
};

type Control = {
  permit: () => () => boolean;
  beforeRun?: (name: string) => void;
  onApproval?: () => void;
  readonly events: string[];
  ruling: (call: GatedCall, tend: Tend) => Promise<Ruling>;
  watches: (call: GatedCall) => boolean;
  safety: Safety;
  held: Promise<void>;
  bySupervisor: (tend: Tend) => Promise<void>;
  byTool: (tend: Tend, ending: Ending) => Promise<void>;
  endedBy: (tendy: TendyId) => Hand | null;
  fate: (tendy: TendyId) => Fate;
  archived: readonly ArchivedEntry[];
  root: TendyId | null;
  drawn: View | null;
  drawnBy: Maker;
};

const control = (): Control => ({
  permit: () => () => true,
  events: [],
  ruling: async () => ({ kind: "allow", reason: "seen", words: null }),
  watches: () => true,
  safety: "reviewing",
  held: Promise.resolve(),
  bySupervisor: async () => {},
  byTool: async () => {},
  endedBy: () => null,
  fate: () => "live",
  archived: [
    {
      id: BUILDER,
      name: "Builder",
      role: RoleId.spelled("builder"),
      parent: HOME,
      endedAt: new Date(FAKE_START).toISOString(),
      endedBy: { kind: "person" },
      why: null,
      result: null,
    },
  ],
  root: HOME,
  drawn: null,
  drawnBy: { kind: "unknown" },
});

const kept = <T extends string>(found: T | NameRefusal): T => {
  if (typeof found !== "string")
    throw new Error("a fixture name did not parse");
  return found;
};

const AT_HEAD = {
  branch: kept(parseBranch("builder-1")),
  head: kept(parseCommitId("00000000000000000000000000000000000000a1")),
};

const ref = (text: string): RefName => kept(parseRefName(text));

const planted = (
  c: Control,
): {
  readonly toolkits: readonly Toolkit[];
  readonly roles: readonly Role[];
} => {
  const shelf = defineToolkit({
    id: "shelf",
    name: "Shelf",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      put: {
        says: "Puts an item on the shelf.",
        input: { item: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          c.events.push("tool shelf.put");
          let items: Json = [];
          await tend.store.update("items", (now) => {
            items = [...(Array.isArray(now) ? now : []), input.item];
            return items;
          });
          return done("items", items);
        },
      },
      jam: {
        says: "Refuses: the shelf is jammed.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async () => refused("invalid", "the shelf is jammed"),
      },
      peek: {
        says: "What is on the shelf.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) =>
          done("items", (await tend.store.get("items")) ?? []),
      },
      count: {
        says: "How many items.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => {
          const items = await tend.store.get("items");
          return done("count", Array.isArray(items) ? items.length : 0);
        },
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
    ended: async (tend, ending) => c.byTool(tend, ending),
  });
  const probe = defineToolkit({
    id: "probe",
    name: "Probe",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      hold: {
        says: "Waits, then makes a call.",
        input: { call: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend, input) => {
          await c.held;
          return tend.call(
            input.call,
            input.call === "shelf.put" ? { item: "jam" } : {},
          );
        },
      },
      act: {
        says: "Waits, then asks Safety about an SDK action.",
        input: { action: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, { action }) => {
          await c.held;
          if (action === "run") return tend.run("git status");
          if (action === "fetch") return tend.fetch("https://example.com/");
          const answer = await tend.keptCommand({
            setting: "probe.command",
            line: "git status",
            cwd: WORKTREE,
          });
          if (answer.kind === "done") c.events.push("kept command granted");
          return answer;
        },
      },
      checked: {
        says: "Whether the Tend it is handed reads what allowed it.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => done("checked", "checked" in tend),
      },
      hang: {
        says: "Never answers.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => {
          tend.signal.addEventListener("abort", () =>
            c.events.push("hang aborted"),
          );
          return new Promise<Answer>(() => {});
        },
      },
      stall: {
        says: "Starts a change and never answers.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async () => new Promise<Answer>(() => {}),
      },
      fall: {
        says: "Throws.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => {
          throw new Error("the shelf fell over");
        },
      },
      who: {
        says: "Who called, and in which garden.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) =>
          done("who", { kind: tend.caller.kind, garden: tend.caller.garden }),
      },
      relay: {
        says: "Calls probe.who.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.call("probe.who", {}),
      },
      send: {
        says: "Sends a card to Home.",
        input: {},
        onlyReads: false,
        reachesTendies: false,
        calledBy: "anyone",
        call: async (tend) => tend.sendCards(HOME, ["plan"], "Look."),
      },
      begin: {
        says: "Begins a draft on devbox.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) =>
          tend.begin(TendyId.spelled("t-far"), "Build the shelf."),
      },
      far: {
        says: "Runs probe.who on devbox.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => {
          await c.held;
          return tend.onMachine("devbox", "probe.who", { from: "far" });
        },
      },
      real: {
        says: "Calls a real tool of the server probe redefines.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => tend.proxied("run_query", { dataset: "tea" }),
      },
      start: {
        says: "Starts once.",
        input: { key: "string", role: "string", brief: "string" },
        onlyReads: false,
        reachesTendies: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.start({
            role: input.role,
            parent: actsFor(tend.caller),
            name: null,
            brief: input.brief,
            machine: null,
            route: null,
            works: { kind: "garden" },
            once: input.key,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          }),
      },
      end: {
        says: "Ends a Tendy.",
        input: { tendy: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.end(TendyId.spelled(input.tendy), "done with it"),
      },
      setting: {
        says: "Reads a setting.",
        input: { id: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend, input) => {
          const read = tend.setting(input.id, text);
          return read.kind === "value"
            ? done("setting", read.value)
            : { kind: "refused", refusal: read.refusal };
        },
      },
      mail: {
        says: "Mails a Tendy.",
        input: { to: "string", body: "string" },
        onlyReads: false,
        reachesTendies: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.mail(TendyId.spelled(input.to), input.body),
      },
      ask: {
        says: "Asks the person.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.ask(askBy(tend)),
      },
      show: {
        says: "Shows the person a look.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) =>
          tend.show({
            key: "demo",
            what: "the demo is up",
            context: "",
            at: { kind: "link", url: "https://example.com/demo" },
          }),
      },
      withdraw: {
        says: "Withdraws an ask.",
        input: { ask: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.withdraw(CallId.spelled(input.ask), "found it"),
      },
      close: {
        says: "Closes an ask.",
        input: { ask: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.close(
            CallId.spelled(input.ask),
            "answered in the thread",
            "hourly",
          ),
      },
      page: {
        says: "Pages into a region.",
        input: { region: "string", page: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.page(input.region, input.page, {
            kind: "markdown",
            markdown: "# Plan",
          }),
      },
      draw: {
        says: "Draws into a region.",
        input: { region: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.draw(input.region, { kind: "prose", markdown: "drawn" }, "own"),
      },
      propose: {
        says: "Proposes removing a region.",
        input: { region: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.propose({ kind: "remove", region: input.region }),
      },
      reply: {
        says: "Replies on a thread.",
        input: { thread: "string" },
        onlyReads: false,
        reachesTendies: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.reply(ThreadId.spelled(input.thread), "fixed"),
      },
      resolve: {
        says: "Resolves or reopens a thread.",
        input: { thread: "string", resolved: "boolean" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.resolve(ThreadId.spelled(input.thread), input.resolved),
      },
      threads: {
        says: "Reads the caller's threads.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) =>
          done(
            "threads",
            tend.threads().threads.map((one) => one.id),
          ),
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
  const git = defineToolkit({
    id: "git",
    name: "Git",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      push: {
        says: "Pushes.",
        input: { to: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.push({ to: ref(input.to), lease: null }),
      },
      squash: {
        says: "Squashes.",
        input: { base: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.squash(kept(parseBranch(input.base)), "one commit", AT_HEAD),
      },
      rebase: {
        says: "Rebases.",
        input: { base: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.rebase(kept(parseBranch(input.base)), AT_HEAD),
      },
      land: {
        says: "Lands.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.land(),
      },
      move: {
        says: "Moves a worktree.",
        input: { tendy: "string", branch: "string", leaving: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.moveWorktree(
            TendyId.spelled(input.tendy),
            input.branch === ""
              ? { kind: "own" }
              : { kind: "branch", branch: kept(parseBranch(input.branch)) },
            input.leaving === "landed" ? "landed" : "open",
          ),
      },
      where: {
        says: "Says where the worktree stands.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => {
          const here = await tend.worktree();
          return here.kind === "worktree"
            ? doneAll({ remote: here.remote, branch: here.branch })
            : refused("invalid", here.why);
        },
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
  const look: Supervisor = {
    id: ListenerId.spelled("look"),
    when: async (_tend, call) => {
      if (!c.watches(call)) return null;
      c.events.push(
        `gate ${call.gated.kind === "tool" ? call.gated.call : call.gated.kind}`,
      );
      return true;
    },
    then: async (tend, call) => {
      await c.bySupervisor(tend);
      return c.ruling(call, tend);
    },
  };
  const role = (id: string, tools: readonly string[]): Role =>
    defineRole({
      id,
      tools,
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
  const watch = defineToolkit({
    id: "watch",
    name: "Watch",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      seen: {
        says: "What the watch has seen.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => done("seen", (await tend.store.get("seen")) ?? 0),
      },
      review: {
        says: "Hands a call to the watch's reviewer.",
        input: {
          call: "string",
          reason: "string",
          helper: "string",
          needsWords: "boolean",
        },
        onlyReads: true,
        calledBy: "anyone",
        call: (tend, input) => reviewCall(tend, input, STANDING_BRIEF),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors: [look], helpers: ["fixer"] },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const builds = [
    "shelf.put",
    "shelf.peek",
    "probe.hold",
    "probe.act",
    "probe.checked",
    "probe.hang",
    "probe.stall",
    "probe.fall",
    "probe.start",
    "probe.end",
    "probe.setting",
    "probe.mail",
    "probe.ask",
    "probe.show",
    "probe.withdraw",
    "probe.close",
    "probe.page",
    "probe.draw",
    "probe.propose",
    "probe.reply",
    "probe.resolve",
    "probe.threads",
    "probe.far",
    "probe.begin",
    "probe.send",
    "probe.real",
    "git.push",
    "git.squash",
    "git.rebase",
    "git.land",
    "git.move",
    "git.where",
  ];
  return {
    toolkits: [
      shelf,
      probe,
      git,
      { ...safetyRulesToolkit, supervises: null },
      watch,
    ],
    roles: [
      role(GARDENER, []),
      role("builder", builds),
      role("fixer", [
        "shelf.count",
        "probe.hold",
        "safety-rules.verdict",
        "git.move",
      ]),
    ],
  };
};

const registryOf = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Registry => {
  const byToolkit = new Map(toolkits.map((toolkit) => [toolkit.id, toolkit]));
  const byRole = new Map(roles.map((role) => [role.id, role]));
  return {
    role: (id) => byRole.get(id) ?? null,
    roles: () =>
      roles.map((role): RoleInfo => ({
        id: role.id,
        name: role.id,
        palette: role.palette,
        offeredFirst: role.offeredFirst,
        pickable: startersOf(toolkits, role.id).length === 0,
        worksIn: shownWorksIn(role.worksIn),
      })),
    toolkit: (id) => byToolkit.get(id) ?? null,
    toolkits: () => toolkits,
    tool: (call) =>
      toolOfCall({ toolkit: (id) => byToolkit.get(id) ?? null }, call),
    listing: () => [],
    supervising: () =>
      toolkits.filter((toolkit) => toolkit.supervises !== null),
  };
};

const entry = (
  id: TendyId,
  role: string,
  parent: TendyId | null,
  worktree: string | null,
  machine: MachineId,
): RosterEntry => ({
  id,
  name: id,
  role: RoleId.spelled(role),
  parent,
  machine,
  worktree,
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
});

type Approval = Awaited<ReturnType<typeof approvalTurn>>;

type Shared = {
  readonly owner?: Approval;
  readonly c: Control;
  readonly fake: FakeWorld;
  readonly roster: FakeRoster;
  readonly acted: string[];
  readonly starts: string[];
  readonly ends: string[];
  readonly mailed: string[];
  readonly asked: string[];
};

const SHELF: readonly Question[] = [
  {
    question: "Which shelf?",
    options: [
      { label: "Top", consequence: "the top one", lean: true, whole: null },
    ],
    several: false,
    ownWords: "each option",
    settings: null,
  },
];

const askBy = (tend: Tend): Call & Raising => ({
  id: CallId.spelled("ask-named"),
  from:
    tend.caller.who.kind === "tendy"
      ? tend.caller.who.tendy
      : TendyId.spelled("t-nobody"),
  askedBy: "tendy",
  key: "the-shelf",
  holdsUp: "the shelf",
  argument: { kind: "none" },
  answerBy: "2026-01-05T10:00:00.000Z",
  version: 1,
  changes: [],
  context: "shelving",
  questions: SHELF,
  wait: { kind: "blocks" },
  wants: {
    kind: "answer",
    questions: SHELF,
    wait: { kind: "blocks" },
    holdsUp: "the shelf",
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-01-05T10:00:00.000Z",
  },
  raisedAt: "2026-01-05T09:00:00.000Z",
});

const handWords = (hand: Hand): string =>
  hand.kind === "tendy" ? hand.tendy : `the ${hand.kind}`;

const CHOSEN = SettingId.spelled("probe.colour");

type Bench = Shared & {
  readonly calls: Runtime;
  watch(): void;
  readonly writer: Writer;
  readonly reports: string[];
  readonly lines: string[];
  restart(
    order: (toolkits: readonly Toolkit[]) => readonly Toolkit[],
  ): Promise<Bench>;
};

const benchOn = async (
  shared: Shared,
  order: (toolkits: readonly Toolkit[]) => readonly Toolkit[],
  wrap: (real: Admit, c: Control) => Admit,
): Promise<Bench> => {
  const { c, fake, roster, acted, starts, ends, mailed, asked } = shared;
  const opened = await openWriter(fake.world, DIR, "the bench");
  if (opened.kind !== "opened")
    throw new Error(`the bench state did not open: ${opened.kind}`);
  const fixture = planted(c);
  const watched = registryOf(order(fixture.toolkits), fixture.roles);
  const unwatched = registryOf(
    order(fixture.toolkits.filter((toolkit) => toolkit.id !== "watch")),
    fixture.roles,
  );
  const watching = { on: false };
  const registry = (): Registry => (watching.on ? watched : unwatched);
  const reports: string[] = [];
  const lines: string[] = [];
  const calls = runtime({
    world: fake.world,
    folders: "/under/toolkits",
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    registry,
    lookup: fakeLookup(roster),
    admit: wrap(
      admission(roster.roster, () => holding(registry, () => [])),
      c,
    ),
    turns: shared.owner?.turns.events ?? fakeTurnEvents(),
    betweenTurns:
      shared.owner?.turns.whileReleased ?? ((_id, _words, change) => change()),
    programAdmission:
      shared.owner?.turns.programAdmission ?? (() => c.permit()),
    safety: () => c.safety,
    refusing: () => "unasked",
    heard: (event) => {
      if (event.kind === "ran") c.onApproval?.();
    },
    writer: opened.writer,
    fetched: async () => ({
      kind: "refused",
      why: "no repository is fetched here",
    }),
    folderOf: async (entry) => entry.worktree ?? `/under/work/${entry.id}`,
    worktree: {
      here: async (tendy) => {
        acted.push(`here ${tendy}`);
        return {
          kind: "worktree",
          remote: "git@example.com:acme/shelf.git",
          branch: kept(parseBranch("builder-1")),
        };
      },
      move: async (tendy, to, leaving, signal) => {
        acted.push(
          `move ${tendy} ${to.kind === "off" ? "off" : "onto"} ${to.kind === "own" ? "its own branch" : to.branch} leaving ${leaving} ${signal.aborted ? "cancelled" : "live"}`,
        );
        return done("on", to.kind === "own" ? tendy : to.branch);
      },
      push: async (tendy, push, signal) => {
        acted.push(
          `push ${tendy} ${push.to} lease ${push.lease} ${signal.aborted ? "cancelled" : "live"}`,
        );
        return done("pushed", push.to);
      },
      squash: async (tendy, base, message, _head, signal) => {
        acted.push(
          `squash ${tendy} onto ${base}: ${message} ${signal.aborted ? "cancelled" : "live"}`,
        );
        return refused(
          "invalid",
          "builder-1 has no commits since it left main",
        );
      },
      rebase: async (tendy, base, _head, signal) => {
        acted.push(
          `rebase ${tendy} onto ${base} ${signal.aborted ? "cancelled" : "live"}`,
        );
        return done("rebased", "00000000000000000000000000000000000000b4");
      },
      land: async (tendy, signal) => {
        acted.push(`land ${tendy} ${signal.aborted ? "cancelled" : "live"}`);
        return landedAnswer(
          kept(parseBranch("main")),
          kept(parseCommitId("0000000000000000000000000000000000000f3a")),
        );
      },
    },
    report: (what, error) => {
      reports.push(what);
      lines.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
    holding: holding(registry, () => []),
    fork: async () => refused("unreachable", "no Tendy forks in this test"),
    draft: async () =>
      refused("unreachable", "nothing is drafted in this test"),
    begin: async () => refused("unreachable", "nothing begins in this test"),
    sendCards: async () =>
      refused("unreachable", "no card is sent in this test"),
    draftCard: async () =>
      refused("unreachable", "nothing is drafted in this test"),
    homeUnheard: () => null,
    startIn: async (by, made, input) =>
      calls.startKeyed(by, made, input, (bare, claim) =>
        calls.start(by, made, claim, bare),
      ),
    start: async (
      by,
      { parent, role, brief, reach },
      helping,
      _pressed,
      claim,
    ) => {
      starts.push(
        `${handWords(by)} started ${role} under ${parent}${helping === null ? "" : `, helping ${helping}`}${reach === "limited" ? ", with limited reach" : ""}: ${brief}`,
      );
      const id = TendyId.spelled(`t-started-${starts.length}`);
      roster.put({
        ...entry(id, role, parent, null, localMachine()),
        helping,
        reach,
      });
      await opened.writer.commit(
        () => new Map(claim === null ? [] : [claim(id)]),
      );
      return done("started", id);
    },
    moveReading: async (tendy) =>
      refused("invalid", `${tendy} reads no checkout on this bench`),
    readingOf: () => ({ kind: "tip" }),
    end: async (by, tendy, why) => {
      ends.push(`${handWords(by)} ended ${tendy}: ${why}`);
      return done("ended", tendy);
    },
    takeRole: async () =>
      refused("unreachable", "no role is taken on this bench"),
    startable: () => [],
    opensRole: () => false,
    leaveResult: async () =>
      refused("unreachable", "no result is left on this bench"),
    proposeName: async () =>
      refused("unreachable", "no name is proposed on this bench"),
    stand: async () =>
      refused("unreachable", "no standing is set on this bench"),
    compactItself: async () =>
      refused("unreachable", "nothing compacts on this bench"),
    rename: async () =>
      refused("unreachable", "no Tendy is renamed on this bench"),
    repositories: async () =>
      refused("unreachable", "no repository is listed on this bench"),
    chooseRepository: async () =>
      refused("unreachable", "no repository is chosen on this bench"),
    archived: () => c.archived,
    above: async () => ({ kind: "none" }),
    endedBy: (tendy) => c.endedBy(tendy),
    fate: (tendy) => c.fate(tendy),
    waitForResult: () =>
      refused("unreachable", "no result waits on this bench"),
    resultOf: async () =>
      refused("unreachable", "no result is read on this bench"),
    chosen: (garden, setting) => {
      if (setting !== "probe.command") return null;
      const at = {
        garden,
        setting,
        label: "Command",
        gardenName: "Builder",
        why: null,
      };
      return { at, way: [at] };
    },
    setting: (garden, id) =>
      id === CHOSEN
        ? { chosen: garden === HOME ? "blue" : null, default: "grey" }
        : null,
    items: () => [],
    mail: async (from, to, body) => {
      mailed.push(`${handWords(from)} mailed ${to}: ${body}`);
      return done("mailed", to);
    },
    assign: async (from, to, body) => {
      mailed.push(`${handWords(from)} assigned ${to}: ${body}`);
      return done("mailed", to);
    },
    settled: async (_from, to) => done("settled", to),
    promised: (to) => done("promised", to),
    unpromised: () => undefined,
    fyi: async (_from, to) => done("fyi", to),
    unfyi: async (_by, _to, id) => done("unfyied", id),
    told: async (tendy) => ({
      kind: "told",
      told: {
        brief: `the brief of ${tendy}`,
        said: [
          {
            line: "shelve the jam",
            answered: null,
            at: "2026-01-05T09:00:00.000Z",
            how: { kind: "typed", from: "here" },
          },
        ],
        pressed: [],
      },
    }),
    ask: async (by, ask) => {
      asked.push(`${handWords(by)} asked ${ask.context}`);
      return done("asked", ask.context);
    },
    revise: async (by, revision) => {
      asked.push(
        `${handWords(by)} revised ${revision.key}: ${revision.change}`,
      );
      return done("revised", revision.key);
    },
    show: async (by, look) => {
      asked.push(`${handWords(by)} showed ${look.key}: ${look.what}`);
      return done("shown", look.key);
    },
    withdraw: async (by, ask, why) => {
      asked.push(`${handWords(by)} withdrew ${ask}: ${why}`);
      return done("withdrawn", ask);
    },
    askedBy: () => null,
    close: async (by, ask, why, elsewhere) => {
      asked.push(`${handWords(by)} closed ${ask}: ${why} (${elsewhere})`);
      return done("closed", ask);
    },
    draw: async (tendy, region, view, made) => {
      c.events.push(
        `draw ${tendy} ${region} ${view.kind} by ${makerWords(made)}`,
      );
      return done("drawn", region);
    },
    pressHeld: (tendy, sent, inputOf) =>
      heldPress(
        tendy,
        drawnPresses(
          c.drawn === null
            ? null
            : { presses: pressesOf(c.drawn), drawnBy: c.drawnBy },
        ),
        sent,
        inputOf,
      ),
    pageTell: async () =>
      refused("unreachable", "no page sends words in this test"),
    keepPressed: async () => undefined,
    say: async (to, words, pressed) => {
      c.events.push(`said ${to} ${words} pressed as ${pressed.label}`);
      return done("said", to);
    },
    page: async (tendy, region, page, body, made) => {
      c.events.push(
        `page ${tendy} ${region} ${page} ${body.kind} by ${makerWords(made)}`,
      );
      return done("drawn", page);
    },
    propose: async (tendy, edit) => {
      c.events.push(
        `propose ${tendy} ${edit.kind} ${edit.kind === "add" ? edit.region.id : edit.region}`,
      );
      return done("proposed", "proposal-1");
    },
    describe: async () =>
      refused("unreachable", "no garden is described in this test"),
    erase: async () => refused("unreachable", "no card is erased in this test"),
    place: async () => refused("unreachable", "no card is placed in this test"),
    exportBoard: async () =>
      refused("unreachable", "no board renderer in this test"),
    described: () => NOT_DESCRIBED,
    noteFacts: () => NO_NOTE_FACTS,
    board: () => ({ kind: "refused", why: "no board is read in this test" }),
    sources: () => [],
    code: async () => ({
      sdk: "/code",
      yours: { kind: "unnamed", from: "here" },
    }),
    comments: {
      deliver: async () =>
        refused("unreachable", "no comment is left in this test"),
      reply: async (by, thread, body) => {
        c.events.push(`reply ${handWords(by)} ${thread} ${body}`);
        return done("replied", thread);
      },
      resolve: async (by, thread, resolved) => {
        c.events.push(`resolve ${handWords(by)} ${thread} ${resolved}`);
        return done(resolved ? "resolved" : "reopened", thread);
      },
      threads: (tendy) => [
        {
          id: ThreadId.spelled(`th-of-${tendy}`),
          tendy,
          from: { kind: "person" },
          about: {
            kind: "page",
            page: PageId.spelled("notes"),
            on: { kind: "page" },
          },
          body: "Why?",
          at: "2026-01-05T09:00:00.000Z",
          replies: [],
          resolved: null,
        },
      ],
    },
    held: (name, work) => {
      c.beforeRun?.(name);
      return work();
    },
    listened: () => {},
    stored: () => {},
    listening: () => [],
    automations: () => "on",
    root: () => c.root,
    onMachine: async (machine, _within, call, input) => {
      c.events.push(`on ${machine} ${call} ${JSON.stringify(input)}`);
      return done("ranOn", machine);
    },
    proxied: async (toolkit, tool, input) => {
      c.events.push(`proxied ${toolkit} ${tool} ${JSON.stringify(input)}`);
      return done("mcpProxyResult", tool);
    },
    give: async (tendy, path, label) => {
      c.events.push(`give ${tendy} ${path} ${String(label)}`);
      return done("given", path);
    },
    raiseOn: async () =>
      refused("unreachable", "no trouble is shown in this test"),
    lastWrote: () => "",
    computer: {
      allowApp: async () => {
        throw new Error("no app is allowed here");
      },
      freeKeyboard: async () => "elsewhere",
      overlayTendy: async () => null,
    },
    troubles: () => [],
    openAsks: () => [],
    linked: () => [],
    troubleOpen: () => [],
  });
  return {
    ...shared,
    calls,
    watch: () => {
      watching.on = true;
    },
    writer: opened.writer,
    reports,
    lines,
    restart: async (reorder) => {
      await calls.stop();
      await opened.writer.close();
      return benchOn(shared, reorder, wrap);
    },
  };
};

const asIs = (real: Admit): Admit => real;

const bench = (
  wrap: (real: Admit, c: Control) => Admit,
  owner?: Approval,
): Promise<Bench> => {
  const roster = fakeRoster([
    entry(HOME, GARDENER, null, null, localMachine()),
    entry(BUILDER, "builder", HOME, WORKTREE, localMachine()),
  ]);
  return benchOn(
    {
      c: control(),
      ...(owner ? { owner } : {}),
      fake: owner?.fake ?? fakeWorld(FAKE_START),
      roster,
      acted: [],
      starts: [],
      ends: [],
      mailed: [],
      asked: [],
    },
    (toolkits) => toolkits,
    wrap,
  );
};

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

const paragraphs = (answer: GateAnswer): readonly string[] =>
  answer.kind === "refuse" ? answer.reason.split("\n\n") : [];
const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;
const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";
const call = (b: Bench, name: string, input: Json): Promise<Answer> =>
  b.calls.call(BUILDER, name, input, null);

const held = (): { readonly promise: Promise<void>; release(): void } => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, release: () => resolve() };
};

const ofTendy = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy's tend");
  return tend.caller.who.tendy;
};

const recording = (real: Admit, c: Control): Admit => ({
  admit: (asked) => {
    c.events.push(`admit ${asked.call}`);
    return real.admit(asked);
  },
});

describe("the order of a call", () => {
  test("a refused admission never reaches the gate, and a refused verdict never reaches the tool", async () => {
    const b = await bench((real, c) => ({
      admit: (asked) => {
        c.events.push(`admit ${asked.call}`);
        return asked.call === "shelf.peek"
          ? {
              kind: "refused",
              refusal: {
                kind: { kind: "denied" },
                why: "kept out at the door",
              },
            }
          : real.admit(asked);
      },
    }));
    b.watch();
    b.c.ruling = async () => ({
      kind: "refuse",
      reason: "not today",
      stands: "until the person speaks",
    });
    const peek = await call(b, "shelf.peek", {});
    const put = await call(b, "shelf.put", { item: "jam" });
    expect([kindOf(peek), kindOf(put), b.c.events]).toEqual([
      "denied",
      "denied",
      ["admit shelf.peek", "admit shelf.put", "gate shelf.put"],
    ]);
    expect(whyOf(put).startsWith("watch refused shelf.put: not today")).toBe(
      true,
    );
  });

  test("an allowed call runs its tool after admit and gate, and the tool is handed no ruling to read", async () => {
    const b = await bench(recording);
    b.watch();
    b.c.ruling = async () => ({
      kind: "allow",
      reason: "it reads",
      words: null,
    });
    const checked = await call(b, "probe.checked", {});
    const put = await call(b, "shelf.put", { item: "jam" });
    expect(checked).toEqual(done("checked", false));
    expect([kindOf(put), b.c.events]).toEqual([
      "done",
      [
        "admit probe.checked",
        "gate probe.checked",
        "admit shelf.put",
        "gate shelf.put",
        "tool shelf.put",
      ],
    ]);
  });

  test("a garden with no toolkit that supervises is judged by nobody, and its calls run", async () => {
    const b = await bench(recording);
    const put = await call(b, "shelf.put", { item: "jam" });
    expect([put, b.c.events]).toEqual([
      done("items", ["jam"]),
      ["admit shelf.put", "tool shelf.put"],
    ]);
  });
});

describe("a real tool of the MCP server a toolkit redefines", () => {
  test("is asked for in the name of the toolkit whose tool is running, not of the Tendy that called it", async () => {
    const b = await bench(recording);
    const answer = await call(b, "probe.real", {});
    expect([answer, b.c.events]).toEqual([
      done("mcpProxyResult", "run_query"),
      ["admit probe.real", 'proxied probe run_query {"dataset":"tea"}'],
    ]);
  });
});

describe("a toolkit's own tool run on a machine", () => {
  test("a toolkit's tool asks the machine it names to run one of the tool's own tools, and answers what that machine answered", async () => {
    const b = await bench(recording);
    const answer = await call(b, "probe.far", {});
    expect([answer, b.c.events]).toEqual([
      done("ranOn", "devbox"),
      ["admit probe.far", 'on devbox probe.who {"from":"far"}'],
    ]);
  });

  test("a supervisor over the Tendy whose call it runs in refuses the tool before the machine is asked", async () => {
    const b = await bench(recording);
    b.watch();
    b.c.ruling = async (asked) =>
      asked.gated.kind === "tool" && asked.gated.call === "probe.who"
        ? {
            kind: "refuse",
            reason: "not today",
            stands: "until the person speaks",
          }
        : { kind: "allow", reason: "fine", words: null };
    const answer = await call(b, "probe.far", {});
    expect([
      kindOf(answer),
      whyOf(answer).split("\n\n")[0],
      b.c.events,
    ]).toEqual([
      "denied",
      "watch refused probe.who: not today",
      ["admit probe.far", "gate probe.far", "gate probe.who"],
    ]);
  });

  test("asked to run another toolkit's tool for a toolkit, the machine refuses it in words, and nothing runs", async () => {
    const b = await bench(recording);
    const answer = await b.calls.run(
      ToolkitId.spelled("probe"),
      "shelf.put",
      { item: "jam" },
      null,
    );
    expect([kindOf(answer), whyOf(answer), b.c.events]).toEqual([
      "denied",
      "probe runs only its own tools on a machine, and shelf.put is shelf's",
      [],
    ]);
  });

  test("asked to run a tool here, the runtime runs it in the toolkit's own hand over the root's garden, with this daemon's memory for the toolkit and its settings, and nothing admits or judges it", async () => {
    const b = await bench(recording);
    b.watch();
    b.c.ruling = async () => ({
      kind: "refuse",
      reason: "not today",
      stands: "until the person speaks",
    });
    const who = await b.calls.run(
      ToolkitId.spelled("probe"),
      "probe.who",
      {},
      null,
    );
    const put = await b.calls.run(
      ToolkitId.spelled("shelf"),
      "shelf.put",
      { item: "jam" },
      null,
    );
    const colour = await b.calls.run(
      ToolkitId.spelled("probe"),
      "probe.setting",
      { id: "probe.colour" },
      null,
    );
    const events = [...b.c.events];
    b.c.ruling = async () => ({
      kind: "allow",
      reason: "it reads",
      words: null,
    });
    const peeked = await call(b, "shelf.peek", {});
    expect([who, put, colour, events]).toEqual([
      done("who", { kind: "toolkit", garden: HOME }),
      done("items", ["jam"]),
      done("setting", "blue"),
      ["tool shelf.put"],
    ]);
    expect(peeked).toEqual(done("items", ["jam"]));
  });

  test("with no root heard yet, it is refused in words saying this daemon has not heard from Home, and nothing runs", async () => {
    const b = await bench(recording);
    b.c.root = null;
    const answer = await b.calls.run(
      ToolkitId.spelled("shelf"),
      "shelf.put",
      { item: "jam" },
      null,
    );
    expect([kindOf(answer), whyOf(answer), b.c.events]).toEqual([
      "unknown",
      "shelf.put is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it",
      [],
    ]);
  });

  test("a tool no toolkit declares is refused as unknown, and one that is no call as invalid", async () => {
    const b = await bench(recording);
    const unknown = await b.calls.run(
      ToolkitId.spelled("shelf"),
      "shelf.dust",
      {},
      null,
    );
    const unspelled = await b.calls.run(
      ToolkitId.spelled("shelf"),
      "shelf",
      {},
      null,
    );
    expect([
      kindOf(unknown),
      whyOf(unknown),
      kindOf(unspelled),
      b.c.events,
    ]).toEqual(["unknown", "no tool is called shelf.dust", "invalid", []]);
  });

  test("a tool called by a renamed toolkit's old name is refused as unknown, naming the call it is now", async () => {
    const b = await bench(recording);
    const old = await b.calls.run(
      ToolkitId.spelled("review-loop"),
      "review-loop.start",
      {},
      null,
    );
    expect([kindOf(old), whyOf(old), b.c.events]).toEqual([
      "unknown",
      "no tool is called review-loop.start: review-loop is now build-and-land, so call build-and-land.start",
      [],
    ]);
  });

  test("a tool named constructor or toString is one no toolkit declares: refused as unknown, in words naming it, and nothing runs", async () => {
    const b = await bench(recording);
    const answers = [
      await b.calls.run(
        ToolkitId.spelled("shelf"),
        "shelf.constructor",
        {},
        null,
      ),
      await b.calls.run(ToolkitId.spelled("shelf"), "shelf.toString", {}, null),
    ];
    expect([
      answers.map((answer) => [kindOf(answer), whyOf(answer)]),
      b.c.events,
    ]).toEqual([
      [
        ["unknown", "no tool is called shelf.constructor"],
        ["unknown", "no tool is called shelf.toString"],
      ],
      [],
    ]);
  });
});

describe("one admission rule, on the garden and on the runtime", () => {
  test("a call made inside a tool a Builder called, which has since become a Fixer, is admitted through that tool on both, and the Fixer's own call of it is refused", async () => {
    const b = await bench(asIs);
    const gate = held();
    b.c.held = gate.promise;
    const count = call(b, "probe.hold", { call: "shelf.count" });
    const put = call(b, "probe.hold", { call: "shelf.put" });
    await flush();
    b.roster.put(entry(BUILDER, "fixer", HOME, WORKTREE, localMachine()));
    gate.release();
    const onRuntime = [
      await count,
      await put,
      await call(b, "shelf.put", { item: "jam" }),
    ];
    const c = control();
    const later = held();
    c.held = later.promise;
    const g = garden(planted(c));
    const tend = g.wear("builder");
    const gardenCount = tend.call("probe.hold", { call: "shelf.count" });
    const gardenPut = tend.call("probe.hold", { call: "shelf.put" });
    await flush();
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === ofTendy(tend))!,
      role: RoleId.spelled("fixer"),
    });
    later.release();
    const onGarden = [
      await gardenCount,
      await gardenPut,
      await tend.call("shelf.put", { item: "jam" }),
    ];
    expect(onRuntime).toEqual(onGarden);
    expect(onRuntime).toEqual([
      done("count", 0),
      done("items", ["jam"]),
      refused("denied", "fixer does not pick shelf.put"),
    ]);
  });

  test("a caller that left the roster is refused unknown on both, whether it calls anew or from a Tend it still holds", async () => {
    const b = await bench(asIs);
    const gate = held();
    b.c.held = gate.promise;
    const nested = call(b, "probe.hold", { call: "shelf.peek" });
    await flush();
    b.roster.remove(BUILDER);
    gate.release();
    const onRuntime = [await nested, await call(b, "shelf.peek", {})];
    const g = garden(planted(control()));
    const tend = g.wear("builder");
    await g.leave(ofTendy(tend), { kind: "person" });
    const onGarden = await tend.call("shelf.peek", {});
    expect([...onRuntime, onGarden].map(kindOf)).toEqual([
      "unknown",
      "unknown",
      "unknown",
    ]);
    expect(onRuntime.map(whyOf)).toEqual([
      `no Tendy ${BUILDER} is on the roster`,
      `no Tendy ${BUILDER} is on the roster`,
    ]);
    expect(whyOf(onGarden)).toBe(`no Tendy ${ofTendy(tend)} is on the roster`);
  });

  test("when a Tendy leaves the roster, a toolkit's ended runs on the daemon of the machine it ran on, and on no other", async () => {
    const b = await bench(asIs);
    const far = TendyId.spelled("t-far");
    const seen: string[] = [];
    b.c.byTool = async () => {
      seen.push("ended");
    };
    b.roster.put(entry(far, "builder", HOME, null, "devbox" as MachineId));
    b.roster.remove(far);
    await flush();
    const afterFar = [...seen];
    b.roster.remove(BUILDER);
    await flush();
    await b.calls.stop();
    expect([afterFar, seen]).toEqual([[], ["ended"]]);
  });

  test("a supervisor is admitted to its own toolkit's tools and a tool to every call, on both", async () => {
    const answered = async (
      c: Control,
      run: () => Promise<void>,
    ): Promise<string[]> => {
      const seen: string[] = [];
      c.bySupervisor = async (tend) => {
        seen.push(
          tend.caller.kind,
          kindOf(await tend.call("watch.seen", {})),
          kindOf(await tend.call("shelf.peek", {})),
        );
      };
      c.byTool = async (tend) => {
        seen.push(
          tend.caller.kind,
          kindOf(await tend.call("shelf.put", { item: "jam" })),
          kindOf(await tend.call("shelf.count", {})),
        );
      };
      await run();
      return seen;
    };
    const b = await bench(asIs);
    const onRuntime = await answered(b.c, async () => {
      b.watch();
      await call(b, "shelf.peek", {});
      b.roster.remove(BUILDER);
      for (let round = 0; round < 4; round += 1) await flush();
      await b.calls.stop();
    });
    const c = control();
    const onGarden = await answered(c, async () => {
      const g = garden(planted(c));
      const tend = g.wear("builder");
      await tend.call("shelf.peek", {});
      await g.leave(ofTendy(tend), { kind: "person" });
    });
    expect(onRuntime).toEqual(onGarden);
    expect(onRuntime).toEqual([
      "supervisor",
      "done",
      "denied",
      "supervisor",
      "done",
      "denied",
      "supervisor",
      "done",
      "denied",
      "toolkit",
      "done",
      "done",
    ]);
  });
});

describe("a supervisor's helpers", () => {
  const asSupervisor = async (
    b: Bench,
    script: (tend: Tend) => Promise<unknown>,
  ): Promise<unknown> => {
    const seen: { value: unknown } = { value: null };
    b.watch();
    b.c.bySupervisor = async (tend) => {
      seen.value = await script(tend);
    };
    await call(b, "shelf.peek", {});
    b.c.bySupervisor = async () => {};
    return seen.value;
  };

  test("a supervisor starts a helper its toolkit lists, under the Tendy it judges and in Tend's hand, helping its tool", async () => {
    const b = await bench(asIs);
    const answer = await asSupervisor(b, (tend) =>
      tend.start({
        role: "fixer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "fix what the watch sees",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    expect([kindOf(answer as Answer), b.starts]).toEqual([
      "done",
      [
        `the tend started fixer under ${BUILDER}, helping watch: fix what the watch sees`,
      ],
    ]);
  });

  test("a supervisor's end reaches the runtime's end in Tend's hand, its why naming the supervisor", async () => {
    const b = await bench(asIs);
    const answer = await asSupervisor(b, (tend) =>
      tend.end(TendyId.spelled("t-other"), "it answered 20 checks"),
    );
    expect([answer, b.ends]).toEqual([
      done("ended", "t-other"),
      ["the tend ended t-other: watch ended it: it answered 20 checks"],
    ]);
  });

  test("a supervisor's start of a role its toolkit does not list is refused naming the list, and nothing starts", async () => {
    const b = await bench(asIs);
    const answer = (await asSupervisor(b, (tend) =>
      tend.start({
        role: "builder",
        parent: actsFor(tend.caller),
        name: null,
        brief: "build",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )) as Answer;
    expect([kindOf(answer), whyOf(answer), b.starts]).toEqual([
      "denied",
      "watch starts only the helpers its supervises lists, and builder is not one: it lists fixer",
      [],
    ]);
  });

  test("a supervisor's start kept under a key starts once for the Tendy it judges and that supervising toolkit", async () => {
    const b = await bench(asIs);
    const first = await asSupervisor(b, (tend) =>
      tend.start({
        role: "fixer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "fix it",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "for-the-builder",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const again = await asSupervisor(b, (tend) =>
      tend.start({
        role: "fixer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "fix it",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "for-the-builder",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    expect([
      again,
      b.starts.length,
      [...b.writer.doc().keys()].filter((key) => key.startsWith("starts/")),
    ]).toEqual([
      first,
      1,
      [`starts/supervisor/${BUILDER}/watch/for-the-builder`],
    ]);
  });

  test("a tool's tend.ask, tend.show, tend.withdraw and tend.close reach the owner of asks in the caller's hand, and answer what it answers", async () => {
    const b = await bench(asIs);
    const answers = [
      await call(b, "probe.ask", {}),
      await call(b, "probe.show", {}),
      await call(b, "probe.withdraw", { ask: "ask-1" }),
      await call(b, "probe.close", { ask: "ask-2" }),
    ];
    expect(answers).toEqual([
      done("asked", "shelving"),
      done("shown", "demo"),
      done("withdrawn", "ask-1"),
      done("closed", "ask-2"),
    ]);
    expect(b.asked).toEqual([
      `${BUILDER} asked shelving`,
      `${BUILDER} showed demo: the demo is up`,
      `${BUILDER} withdrew ask-1: found it`,
      `${BUILDER} closed ask-2: answered in the thread (hourly)`,
    ]);
  });

  test("tend.told answers what the daemon's told says of a Tendy", async () => {
    const b = await bench(asIs);
    expect(await asSupervisor(b, (tend) => tend.told(BUILDER))).toEqual({
      kind: "told",
      told: {
        brief: `the brief of ${BUILDER}`,
        said: [
          {
            line: "shelve the jam",
            answered: null,
            at: "2026-01-05T09:00:00.000Z",
            how: { kind: "typed", from: "here" },
          },
        ],
        pressed: [],
      },
    });
  });
});

describe("the gate in the call path", () => {
  test("a check still undecided at the gate's wait answers queued on the gate, and its tool has not run", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.ruling = () => new Promise(() => {});
    const put = call(b, "shelf.put", { item: "jam" });
    await flush();
    b.fake.clock.advance(CHECK_WAIT_MS);
    const answer = await put;
    expect([
      answer.kind === "queued" ? answer.condition.on : null,
      b.c.events,
    ]).toEqual([{ kind: "gate" }, ["gate shelf.put"]]);
  });

  test("a reviewer that never answers is refused in the reviewer's words before the gate stops waiting, and the tool has not run", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.ruling = async (gated, tend) => ({
      kind: "review",
      answer: reviewedFrom(
        await tend.call("watch.review", {
          call: JSON.stringify(gated),
          reason: "no rule matched",
          helper: "fixer",
          needsWords: false,
        }),
      ),
    });
    const seen: { answer: Answer | null } = { answer: null };
    void call(b, "shelf.put", { item: "jam" }).then((answer) => {
      seen.answer = answer;
    });
    for (
      let waited = 0;
      waited <= CHECK_WAIT_MS && seen.answer === null;
      waited += POLL_MS
    ) {
      await flush();
      b.fake.clock.advance(POLL_MS);
    }
    await flush();
    const reviewer = TendyId.spelled("t-started-1");
    const answer = seen.answer ?? done("unanswered", null);
    expect([
      kindOf(answer),
      whyOf(answer).split("\n\n")[0],
      b.mailed.length,
      b.c.events,
    ]).toEqual([
      "denied",
      `watch refused shelf.put: Its reviewer ${reviewer} did not answer within ${WAIT_MS / 1000} s, so the call is refused.`,
      1,
      ["gate shelf.put"],
    ]);
  });

  test("the journal shows a refused call, and the person's allow-once lets the same call run next time", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.ruling = async () => ({
      kind: "refuse",
      reason: "not today",
      stands: "until the person speaks",
    });
    await call(b, "shelf.put", { item: "jam" });
    const [refusedCheck] = b.calls.journal();
    const once = b.calls.allowOnce(refusedCheck!.check, PERSON);
    const again = await call(b, "shelf.put", { item: "jam" });
    expect([refusedCheck!.decided.kind, kindOf(once), again]).toEqual([
      "refused",
      "done",
      done("items", ["jam"]),
    ]);
    expect(kindOf(b.calls.dismiss(refusedCheck!.check, { kind: "tend" }))).toBe(
      "denied",
    );
  });
});

describe("a program's own call, judged for its Tendy", () => {
  const command: Gated = {
    kind: "command",
    line: "touch kept-out",
    cwd: WORKTREE,
  };
  const read: Gated = {
    kind: "program",
    tool: "Read",
    input: { file_path: "/etc/hosts" },
    callKind: "read",
    subject: "/etc/hosts",
    cwd: WORKTREE,
  };

  test("goes to the same gate and supervisors as a tool call, as the Tendy, and lands in the one journal", async () => {
    const b = await bench(asIs);
    b.watch();
    const heard: GatedCall[] = [];
    b.c.ruling = async (asked) => {
      heard.push(asked);
      return asked.gated.kind === "command"
        ? {
            kind: "refuse",
            reason: "it writes",
            stands: "until the person speaks",
          }
        : { kind: "allow", reason: "it reads", words: null };
    };
    const refusedAnswer = await b.calls.judge(BUILDER, command, null);
    const allowed = await b.calls.judge(BUILDER, read, null);
    expect(refusedAnswer.kind).toBe("refuse");
    expect(
      refusedAnswer.kind === "refuse" &&
        refusedAnswer.reason.startsWith("watch refused it: it writes"),
    ).toBe(true);
    expect(allowed).toEqual({ kind: "allow" });
    expect(
      heard.map((one) => [one.caller.who, one.caller.role, one.gated]),
    ).toEqual([
      [{ kind: "tendy", tendy: BUILDER }, RoleId.spelled("builder"), command],
      [{ kind: "tendy", tendy: BUILDER }, RoleId.spelled("builder"), read],
    ]);
    expect(b.calls.journal().map((one) => one.decided.kind)).toEqual([
      "allowed",
      "refused",
    ]);
    expect(b.c.events).toEqual(["gate command", "gate program"]);
  });

  test("with no toolkit that supervises it is refused, saying nobody is there to judge it, and the refusal is in the journal and counted", async () => {
    const b = await bench(asIs);
    const answer = await b.calls.judge(BUILDER, command, null);
    expect(paragraphs(answer)).toEqual([
      "no toolkit supervises t-builder's calls, so nobody judges what its program runs by itself: add a toolkit that supervises, and it can run",
      "Note: refusal 1 since the person last spoke. Do not retry this call or variants to route around the decision; other unrelated calls are still fine.",
    ]);
    expect([
      b.c.events,
      b.calls.journal().map((one) => one.decided.kind),
    ]).toEqual([[], ["refused"]]);
  });

  test("with no toolkit that supervises it still runs for a Tendy the person set to yolo", async () => {
    const b = await bench(asIs);
    b.c.safety = "yolo";
    expect(await b.calls.judge(BUILDER, command, null)).toEqual({
      kind: "allow",
    });
  });

  test("that no supervising toolkit rules on is refused, saying nobody ruled: only a supervisor's own allow lets a program's call run", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.watches = (call) => call.gated.kind === "tool";
    const answer = await b.calls.judge(BUILDER, command, null);
    expect(paragraphs(answer)[0]).toBe(
      "watch supervises t-builder, but rules on nothing its program runs by itself, so nobody judged this",
    );
    expect(b.calls.journal().map((one) => one.decided.kind)).toEqual([
      "refused",
    ]);
    expect((await b.calls.call(BUILDER, "shelf.peek", {}, null)).kind).toBe(
      "done",
    );
  });

  test("from a Tendy not on the roster is refused, and the gate is never asked", async () => {
    const b = await bench(asIs);
    b.watch();
    const answer = await b.calls.judge(
      TendyId.spelled("t-gone"),
      command,
      null,
    );
    expect([answer.kind, b.c.events, b.calls.journal()]).toEqual([
      "refuse",
      [],
      [],
    ]);
  });

  test("still undecided at the gate's wait is refused, since the program cannot wait on a queue", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.ruling = () => new Promise(() => {});
    const judging = b.calls.judge(BUILDER, command, null);
    await flush();
    b.fake.clock.advance(CHECK_WAIT_MS);
    expect((await judging).kind).toBe("refuse");
  });

  test("whose request is dropped while the gate decides is refused at once", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.ruling = () => new Promise(() => {});
    const dropped = new AbortController();
    const judging = b.calls.judge(BUILDER, command, dropped.signal);
    await flush();
    dropped.abort(new Error("the hook went away"));
    const answer = await judging;
    expect(
      answer.kind === "refuse" && answer.reason.includes("the hook went away"),
    ).toBe(true);
  });
});

describe("what a tool or role keeps", () => {
  test("a toolkit's store is read back by a new runtime over the same state folder, with its tools in another order", async () => {
    const b = await bench(asIs);
    await call(b, "shelf.put", { item: "jam" });
    const after = await b.restart((toolkits) => [...toolkits].reverse());
    expect(await call(after, "shelf.peek", {})).toEqual(done("items", ["jam"]));
  });

  test("a call answers only after what it wrote has landed on the state document, one part per key", async () => {
    const b = await bench(asIs);
    const put = await call(b, "shelf.put", { item: "jam" });
    const doc = b.writer.doc();
    expect([
      put,
      [...doc.keys()],
      doc.part(doc.keys()[0]!),
    ] as readonly unknown[]).toEqual([
      done("items", ["jam"]),
      ["tools/shelf/items"],
      ["jam"],
    ]);
  });

  test("a supervisor's store is its toolkit's own store", async () => {
    const b = await bench(asIs);
    b.watch();
    b.c.bySupervisor = async (tend) => {
      await tend.store.put("seen", 1);
    };
    await call(b, "shelf.peek", {});
    expect([...b.writer.doc().keys()] as readonly string[]).toEqual([
      "tools/watch/seen",
    ]);
  });
});

describe("deadlines, crashes and cancels", () => {
  test("a call past its deadline is cancelled through its signal, answers a refusal naming the tool and the limit, and is reported once", async () => {
    const b = await bench(asIs);
    const hang = call(b, "probe.hang", {});
    await flush();
    b.fake.clock.advance(TOOL_DEADLINE_MS);
    const answer = await hang;
    await flush();
    expect([kindOf(answer), whyOf(answer), b.c.events, b.reports]).toEqual([
      "unreachable",
      "probe.hang did not answer within 60 s, so it was cancelled. It only reads, so calling it again changes nothing.",
      ["hang aborted"],
      ["probe.hang ran past its deadline"],
    ]);
  });

  test("a call that changes things and passes its deadline says it had started and may have made its change, so the caller looks before calling again", async () => {
    const b = await bench(asIs);
    const stall = call(b, "probe.stall", {});
    await flush();
    b.fake.clock.advance(TOOL_DEADLINE_MS);
    const answer = await stall;
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "unreachable",
      "probe.stall did not answer within 60 s, so it was cancelled. It had started and it changes things, so look whether its change was made before calling it again.",
    ]);
  });

  test("a tool that throws ends its call as unreachable with its message reported once, and the next call runs", async () => {
    const b = await bench(asIs);
    const fell = await call(b, "probe.fall", {});
    const peek = await call(b, "shelf.peek", {});
    expect([kindOf(fell), whyOf(fell), b.reports, peek]).toEqual([
      "unreachable",
      "probe.fall failed: the shelf fell over",
      ["probe.fall crashed"],
      done("items", []),
    ]);
  });

  const program = (c: Control) => {
    const state = {
      loaded: true,
      aborted: false,
      rested: false,
      gone: false,
      stopped: false,
      draining: false,
      stops: 0,
      stoppedThrough: 0,
    };
    c.permit = () => programAdmission(() => ({ ...state }));
    return state;
  };

  test("a Stop after approval prevents the deferred tool from starting", async () => {
    const b = await bench(recording);
    b.watch();
    const state = program(b.c);
    // Watched calls enter this span in the microtask after approval.
    b.c.beforeRun = (name) => {
      if (name !== "shelf.put") return;
      state.stops++;
      b.c.events.push("Stop");
    };
    const put = await call(b, "shelf.put", { item: "jam" });
    expect([kindOf(put), b.c.events]).toEqual([
      "denied",
      ["admit shelf.put", "gate shelf.put", "Stop"],
    ]);
  });

  for (const kind of ["tool", "command"] as const) {
    test(
      "a delayed " +
        kind +
        " approval cannot use an old permission after Stop and Resume",
      async () => {
        const b = await bench(recording);
        b.watch();
        const state = program(b.c);
        b.c.beforeRun = (name) => b.c.events.push("start " + name);
        const entered = held();
        const release = held();
        b.c.ruling = async () => {
          entered.release();
          await release.promise;
          return { kind: "allow", reason: "permitted", words: null };
        };
        const request = async () =>
          kind === "tool"
            ? kindOf(await call(b, "shelf.put", { item: "jam" }))
            : (
                await b.calls.judge(
                  BUILDER,
                  { kind: "command", line: "touch kept-out", cwd: WORKTREE },
                  null,
                )
              ).kind;
        const denied = kind === "tool" ? "denied" : "refuse";
        const pending = request();
        await entered.promise;
        state.stops++;
        state.stoppedThrough++;
        state.stopped = true;
        expect(await request()).toBe(denied);
        state.stopped = false;
        release.release();
        expect(await pending).toBe(denied);
        expect(b.c.events).toEqual(
          kind === "tool"
            ? ["admit shelf.put", "gate shelf.put"]
            : ["gate command"],
        );
        expect(await request()).toBe(kind === "tool" ? "done" : "allow");
        if (kind === "tool")
          expect(b.c.events.filter((e) => e === "tool shelf.put")).toHaveLength(
            1,
          );
      },
    );
  }
  test("a call cancelled while the gate decides ends at once, and the verdict that comes after never runs the tool", async () => {
    const b = await bench(asIs);
    b.watch();
    const verdict = Promise.withResolvers<Ruling>();
    b.c.ruling = () => verdict.promise;
    const caller = new AbortController();
    const put = b.calls.call(
      BUILDER,
      "shelf.put",
      { item: "jam" },
      caller.signal,
    );
    await flush();
    const listed = b.calls.live();
    caller.abort(new Error("the person pressed stop"));
    const answer = await put;
    verdict.resolve({ kind: "allow", reason: "late", words: null });
    await flush();
    expect(listed.map((one) => [one.caller.who, one.call, one.since])).toEqual([
      [
        { kind: "tendy", tendy: BUILDER },
        "shelf.put",
        new Date(FAKE_START).toISOString(),
      ],
    ]);
    expect([kindOf(answer), whyOf(answer), b.c.events, b.calls.live()]).toEqual(
      [
        "gone",
        "the call was cancelled: the person pressed stop",
        ["gate shelf.put"],
        [],
      ],
    );
  });

  test("a live call is cancelled by its check id, and only that call ends", async () => {
    const b = await bench(asIs);
    const hang = call(b, "probe.hang", {});
    await flush();
    const [first] = b.calls.live();
    const cancelled = b.calls.cancel(first!.check);
    const answer = await hang;
    const peek = await call(b, "shelf.peek", {});
    expect([
      cancelled,
      kindOf(answer),
      b.calls.cancel(first!.check),
      peek,
    ]).toEqual([true, "gone", false, done("items", [])]);
  });

  test("stopping the runtime cancels every live call, each answered unreachable so its caller calls it again, never gone", async () => {
    const b = await bench(asIs);
    const hangs = [call(b, "probe.hang", {}), call(b, "probe.hang", {})];
    await flush();
    await b.calls.stop();
    const answers = await Promise.all(hangs);
    expect(answers.map((answer) => [kindOf(answer), whyOf(answer)])).toEqual([
      ["unreachable", "the call was cancelled: the daemon is stopping"],
      ["unreachable", "the call was cancelled: the daemon is stopping"],
    ]);
  });
});

describe("where a worktree stands and moving it", () => {
  const CHILD = TendyId.spelled("t-child");

  test("a Tendy reads where its own worktree stands, and moves its own and the worktree of a Tendy one level below it, each as that Tendy, saying whether the branch it leaves landed", async () => {
    const b = await bench(asIs);
    b.roster.put(entry(CHILD, "fixer", BUILDER, "/work/child", localMachine()));
    const where = await call(b, "git.where", {});
    const own = await call(b, "git.move", {
      tendy: BUILDER,
      branch: "fix/shelf-7",
      leaving: "landed",
    });
    const child = await call(b, "git.move", {
      tendy: CHILD,
      branch: "",
      leaving: "open",
    });
    expect([where, kindOf(own), kindOf(child)]).toEqual([
      doneAll({
        remote: "git@example.com:acme/shelf.git",
        branch: "builder-1",
      }),
      "done",
      "done",
    ]);
    expect(b.acted).toEqual([
      `here ${BUILDER}`,
      `move ${BUILDER} onto fix/shelf-7 leaving landed live`,
      `move ${CHILD} onto its own branch leaving open live`,
    ]);
  });

  test("a toolkit's own code moves a Tendy's worktree off a branch it stands on, wherever that Tendy grows, and onto none", async () => {
    const b = await bench(asIs);
    const git = toolkitOf(CallName.spelled("git.move"));
    const off = await withTend(b.calls.toolkitHand(BUILDER, git), (tend) =>
      tend.moveWorktree(
        BUILDER,
        { kind: "off", branch: kept(parseBranch("fix/shelf-7")) },
        "landed",
      ),
    );
    const onto = await withTend(b.calls.toolkitHand(BUILDER, git), (tend) =>
      tend.moveWorktree(
        BUILDER,
        { kind: "branch", branch: kept(parseBranch("fix/shelf-7")) },
        "open",
      ),
    );
    const own = await withTend(b.calls.toolkitHand(BUILDER, git), (tend) =>
      tend.moveWorktree(BUILDER, { kind: "own" }, "open"),
    );
    expect([off, onto, own].map((one) => [kindOf(one), whyOf(one)])).toEqual([
      ["done", ""],
      ["invalid", TOOLKIT_MOVES_OFF],
      ["invalid", TOOLKIT_MOVES_OFF],
    ]);
    expect(b.acted).toEqual([
      `move ${BUILDER} off fix/shelf-7 leaving landed live`,
    ]);
  });

  test("a Tendy may not move the worktree of the Tendy above it, and nothing is moved", async () => {
    const b = await bench(asIs);
    b.roster.put(entry(CHILD, "fixer", BUILDER, "/work/child", localMachine()));
    const up = await b.calls.call(
      CHILD,
      "git.move",
      { tendy: BUILDER, branch: "fix/shelf-7", leaving: "open" },
      null,
    );
    expect([kindOf(up), whyOf(up)]).toEqual([
      "denied",
      `${BUILDER} is not you nor a Tendy one level below you: a worktree is moved by its own Tendy or the Tendy one level above it`,
    ]);
    expect(b.acted).toEqual([]);
  });

  test("while a garden sleeps in the Backyard, the Tendy it grew under still moves its worktree, and the Backyard's Tendy may not", async () => {
    const b = await bench(asIs);
    const yard = TendyId.spelled("t-yard");
    b.roster.put(entry(yard, "gardener", null, null, localMachine()));
    b.roster.put({
      ...entry(CHILD, "fixer", yard, "/work/child", localMachine()),
      snooze: {
        kind: "snoozed",
        until: "2026-01-06T09:00:00.000Z" as At,
        with: CHILD,
        grewIn: BUILDER,
      },
    });
    const byYard = await b.calls.call(
      yard,
      "git.move",
      { tendy: CHILD, branch: "", leaving: "open" },
      null,
    );
    const byBuilder = await call(b, "git.move", {
      tendy: CHILD,
      branch: "",
      leaving: "open",
    });
    expect([kindOf(byYard), kindOf(byBuilder)]).toEqual(["denied", "done"]);
    expect(b.acted).toEqual([
      `move ${CHILD} onto its own branch leaving open live`,
    ]);
  });
});

describe("land", () => {
  test("a Tendy's land reaches the worktree port as that Tendy, with nothing else to send, and the port's answer is the tool's answer", async () => {
    const b = await bench(asIs);
    const landed = await call(b, "git.land", {});
    expect([landed, b.acted]).toEqual([
      landedAnswer(
        kept(parseBranch("main")),
        kept(parseCommitId("0000000000000000000000000000000000000f3a")),
      ),
      [`land ${BUILDER} live`],
    ]);
  });

  test("a toolkit's own hand and a supervisor have no Tendy behind the call, so their land is refused in words and never reaches the port", async () => {
    const b = await bench(asIs);
    const git = toolkitOf(CallName.spelled("git.land"));
    const tool = await withTend(b.calls.toolkitHand(BUILDER, git), (tend) =>
      tend.land(),
    );
    const supervisor = await withTend(
      b.calls.supervisorHand(
        { toolkit: ToolkitId.spelled("watch"), owner: HOME, covers: "owner" },
        { kind: "caller" },
      ),
      (tend) => tend.land(),
    );
    expect([tool, supervisor].map((one) => [kindOf(one), whyOf(one)])).toEqual([
      ["invalid", LANDED_BY_ITS_TENDY],
      ["invalid", LANDED_BY_ITS_TENDY],
    ]);
    expect(b.acted).toEqual([]);
  });
});

describe("push, squash and rebase", () => {
  test("a Tendy's push, squash and rebase reach the worktree port as that Tendy with what the tool sent, and the port's answer is the tool's answer", async () => {
    const b = await bench(asIs);
    const pushed = await call(b, "git.push", { to: "refs/heads/builder-1" });
    const squashed = await call(b, "git.squash", { base: "main" });
    const rebased = await call(b, "git.rebase", { base: "main" });
    expect([pushed, kindOf(squashed), whyOf(squashed), rebased]).toEqual([
      done("pushed", "refs/heads/builder-1"),
      "invalid",
      "builder-1 has no commits since it left main",
      done("rebased", "00000000000000000000000000000000000000b4"),
    ]);
    expect(b.acted).toEqual([
      `push ${BUILDER} refs/heads/builder-1 lease null live`,
      `squash ${BUILDER} onto main: one commit live`,
      `rebase ${BUILDER} onto main live`,
    ]);
  });

  test("a card cannot switch a worker whose new prompt is still being delivered", async () => {
    const owner = await approvalTurn(BUILDER);
    const b = await bench(asIs, owner);
    try {
      const accept = await owner.owner.offer();
      const moving = b.calls.pickOffered(
        HOME,
        ToolkitId.spelled("git"),
        {
          tool: "git.move",
          input: { tendy: BUILDER, branch: "fix/shelf-7", leaving: "open" },
        },
        BUILDER,
        "",
      );
      await accept();
      expect(kindOf(await moving)).toBe("denied");
      expect(b.acted).toEqual([]);
      await owner.owner.finish();
    } finally {
      await b.calls.stop();
      await owner.stop();
      await b.writer.close();
    }
  });

  test("a card's press that names a Tendy in the pressed garden runs as that Tendy in its worktree; one that names a Tendy outside the garden runs nothing", async () => {
    const b = await bench(asIs);
    const git = ToolkitId.spelled("git");
    const rebase = { tool: "git.rebase", input: { base: "main" } };
    const inGarden = await b.calls.pickOffered(HOME, git, rebase, BUILDER, "");
    const above = await b.calls.pickOffered(BUILDER, git, rebase, HOME, "");
    const nobody = TendyId.spelled("t-nobody");
    const missing = await b.calls.pickOffered(HOME, git, rebase, nobody, "");
    expect([inGarden, above, missing]).toEqual([
      done("rebased", "00000000000000000000000000000000000000b4"),
      refused("gone", notInGardenWords(HOME, BUILDER)),
      refused("gone", notInGardenWords(nobody, HOME)),
    ]);
    expect(b.acted).toEqual([`rebase ${BUILDER} onto main live`]);
  });

  test("a toolkit's own hand and a supervisor hold no worktree, so their push and squash are refused naming why and never reach the port", async () => {
    const b = await bench(asIs);
    const git = toolkitOf(CallName.spelled("git.push"));
    const tool = await withTend(
      b.calls.toolkitHand(BUILDER, git),
      async (tend) => [
        await tend.push({ to: ref("refs/heads/builder-1"), lease: null }),
        await tend.squash(kept(parseBranch("main")), "one commit", AT_HEAD),
      ],
    );
    const supervisor = await withTend(
      b.calls.supervisorHand(
        { toolkit: ToolkitId.spelled("watch"), owner: HOME, covers: "owner" },
        { kind: "caller" },
      ),
      (tend) => tend.push({ to: ref("refs/heads/builder-1"), lease: null }),
    );
    expect(
      [...tool, supervisor].map((one) => [kindOf(one), whyOf(one)]),
    ).toEqual([
      [
        "invalid",
        "a toolkit has no worktree of its own; only a Tendy pushes, squashes or rebases, from its worktree",
      ],
      [
        "invalid",
        "a toolkit has no worktree of its own; only a Tendy pushes, squashes or rebases, from its worktree",
      ],
      [
        "invalid",
        "a supervisor has no worktree of its own; only a Tendy pushes, squashes or rebases, from its worktree",
      ],
    ]);
    expect(b.acted).toEqual([]);
  });
});

describe("startOnce", () => {
  test("a start repeated under its key after a restart starts nothing and answers the Tendy it started the first time", async () => {
    const b = await bench(asIs);
    const first = await call(b, "probe.start", {
      key: "review-1",
      role: "fixer",
      brief: "fix it",
    });
    const after = await b.restart((toolkits) => toolkits);
    const again = await call(after, "probe.start", {
      key: "review-1",
      role: "fixer",
      brief: "fix it",
    });
    const other = await call(after, "probe.start", {
      key: "review-1",
      role: "watch",
      brief: "fix it",
    });
    expect([first, again, b.starts]).toEqual([
      done("started", "t-started-1"),
      done("started", "t-started-1"),
      [`${BUILDER} started fixer under ${BUILDER}: fix it`],
    ]);
    expect([kindOf(other), whyOf(other)]).toEqual([
      "invalid",
      "the key review-1 already stands for another start: give this start a key of its own, or ask again with the same role, parent, name, brief, machine, route, reading and folder",
    ]);
  });

  test("a start repeated under its key once this machine no longer keeps the Tendy it started answers that the Tendy ended, and starts nothing", async () => {
    const b = await bench(asIs);
    const first = await call(b, "probe.start", {
      key: "review-1",
      role: "fixer",
      brief: "fix it",
    });
    b.c.fate = () => "unknown";
    const again = await call(b, "probe.start", {
      key: "review-1",
      role: "fixer",
      brief: "fix it",
    });
    expect([first, again, b.starts.length]).toEqual([
      done("started", "t-started-1"),
      doneAll({ started: "t-started-1", ended: endedKeyWords("review-1") }),
      1,
    ]);
  });

  test("two starts under one key at once start one Tendy", async () => {
    const b = await bench(asIs);
    const both = await Promise.all(
      [1, 2].map(() =>
        call(b, "probe.start", { key: "k", role: "fixer", brief: "b" }),
      ),
    );
    expect([both, b.starts.length]).toEqual([
      [done("started", "t-started-1"), done("started", "t-started-1")],
      1,
    ]);
  });
});

describe("a Tendy's settings and mail", () => {
  test("a setting reads what settings answer for the caller's garden, its default where nothing is chosen, and an undeclared one fails the call", async () => {
    const b = await bench(asIs);
    b.roster.put(
      entry(
        TendyId.spelled("t-deep"),
        "builder",
        BUILDER,
        null,
        localMachine(),
      ),
    );
    const own = await call(b, "probe.setting", { id: CHOSEN });
    const deep = await b.calls.call(
      TendyId.spelled("t-deep"),
      "probe.setting",
      { id: CHOSEN },
      null,
    );
    const missing = await call(b, "probe.setting", { id: "probe.nothing" });
    const renamed = await call(b, "probe.setting", {
      id: "databases.maxRunning",
    });
    expect([
      own,
      deep,
      kindOf(missing),
      whyOf(missing),
      whyOf(renamed),
    ]).toEqual([
      done("setting", "blue"),
      done("setting", "grey"),
      "unreachable",
      "probe.setting failed: nothing declares the setting probe.nothing",
      "probe.setting failed: nothing declares the setting databases.maxRunning, which is resources.databases.maxRunning now, set for each machine and not for a garden",
    ]);
  });

  test("mail goes out in the caller's hand", async () => {
    const b = await bench(asIs);
    const answer = await call(b, "probe.mail", {
      to: "t-home",
      body: "the shelf is ready",
    });
    expect([answer, b.mailed]).toEqual([
      done("mailed", "t-home"),
      [`${BUILDER} mailed t-home: the shelf is ready`],
    ]);
  });
});

describe("the person's press", () => {
  const press = (
    b: Bench,
    garden: TendyId,
    name: string,
    input: Json,
  ): Promise<Answer> => b.calls.press(garden, name, input, null);

  test("a press reaches a call no role picks as the person in the garden pressed on, and a call nested inside it is the person's too", async () => {
    const b = await bench(recording);
    expect(await press(b, BUILDER, "probe.relay", {})).toEqual(
      done("who", { kind: "person", garden: BUILDER }),
    );
    expect(kindOf(await call(b, "probe.relay", {}))).toBe("denied");
    expect(b.c.events).toEqual([
      "admit probe.relay",
      "admit probe.who",
      "admit probe.relay",
    ]);
  });

  test("a supervisor that refuses a Tendy's call is never asked about the person's same call, and the journal holds it as allowed with no supervisor heard", async () => {
    const b = await bench(recording);
    b.watch();
    b.c.ruling = async () => ({
      kind: "refuse",
      reason: "not today",
      stands: "until the person speaks",
    });
    const theirs = await call(b, "shelf.put", { item: "jam" });
    const own = await press(b, HOME, "shelf.put", { item: "jam" });
    const [latest] = b.calls.journal();
    expect([
      kindOf(theirs),
      own,
      b.c.events,
      latest?.call.caller.kind,
      latest?.decided,
    ]).toEqual([
      "denied",
      done("items", ["jam"]),
      [
        "admit shelf.put",
        "gate shelf.put",
        "admit shelf.put",
        "tool shelf.put",
      ],
      "person",
      { kind: "allowed", allowed: [] },
    ]);
  });

  test("a press that ran clears the refusals counted against the Tendy whose board it is on, and a refused one clears none", async () => {
    const b = await bench(asIs);
    const counted = async (line: string): Promise<string> => {
      const answer = await b.calls.judge(
        BUILDER,
        { kind: "command", line, cwd: "/repo" },
        null,
      );
      return answer.kind === "refuse"
        ? (/refusal (\d+) since/.exec(answer.reason)?.[1] ?? answer.reason)
        : "allowed";
    };
    const pressing = (tool: string): Promise<Answer> => {
      b.c.drawn = {
        kind: "press",
        label: "Try it",
        tool,
        input: {},
        open: [],
        glyph: null,
      };
      return b.calls.pressOn(
        { kind: "tendy", tendy: BUILDER },
        {
          region: RegionId.spelled("canvas"),
          at: 0,
          label: "Try it",
          tool,
          input: {},
        },
        null,
      );
    };
    const first = await counted("touch a");
    const jammed = await pressing("shelf.jam");
    const afterRefused = await counted("touch b");
    const peeked = await pressing("shelf.peek");
    const afterRan = await counted("touch c");
    expect([first, jammed.kind, afterRefused, peeked.kind, afterRan]).toEqual([
      "1",
      "refused",
      "2",
      "done",
      "1",
    ]);
  });

  test("a press in a garden not on the roster is refused unknown and admits nothing", async () => {
    const b = await bench(recording);
    const answer = await press(
      b,
      TendyId.spelled("t-nowhere"),
      "shelf.peek",
      {},
    );
    expect([kindOf(answer), whyOf(answer), b.c.events]).toEqual([
      "unknown",
      "no garden t-nowhere is on the roster",
      [],
    ]);
  });

  test("a live press is listed as the person's and cancelled by its check id", async () => {
    const b = await bench(asIs);
    const hang = press(b, HOME, "probe.hang", {});
    await flush();
    const [line] = b.calls.live();
    b.calls.cancel(line!.check);
    expect([line!.caller, kindOf(await hang)]).toEqual([
      { kind: "person", who: PERSON, role: null, garden: HOME },
      "gone",
    ]);
  });

  test("the person starts in the garden pressed on, and a start once under a key is theirs apart from a Tendy's under the same key", async () => {
    const b = await bench(asIs);
    const own = await press(b, BUILDER, "probe.start", {
      key: "k",
      role: "fixer",
      brief: "fix it",
    });
    const again = await press(b, BUILDER, "probe.start", {
      key: "k",
      role: "fixer",
      brief: "fix it",
    });
    const theirs = await call(b, "probe.start", {
      key: "k",
      role: "fixer",
      brief: "fix it",
    });
    expect([own, again, theirs, b.starts]).toEqual([
      done("started", "t-started-1"),
      done("started", "t-started-1"),
      done("started", "t-started-2"),
      [
        `the person started fixer under ${BUILDER}: fix it`,
        `${BUILDER} started fixer under ${BUILDER}: fix it`,
      ],
    ]);
  });

  test("an end reaches the runtime's end in the caller's hand: the Tendy's own, or the person's on a press", async () => {
    const b = await bench(asIs);
    const own = await call(b, "probe.end", { tendy: "t-other" });
    const pressed = await press(b, HOME, "probe.end", { tendy: "t-other" });
    expect([own, pressed, b.ends]).toEqual([
      done("ended", "t-other"),
      done("ended", "t-other"),
      [
        `${BUILDER} ended t-other: done with it`,
        "the person ended t-other: done with it",
      ],
    ]);
  });

  test("the person holds no worktree, so a pressed land is refused invalid as a push is, and never reaches the repository", async () => {
    const b = await bench(asIs);
    const landed = await press(b, HOME, "git.land", {});
    expect([kindOf(landed), whyOf(landed), b.acted]).toEqual([
      "invalid",
      PERSON_LANDS_NOTHING,
      [],
    ]);
  });

  test("the person holds no worktree, so a pressed push or squash is refused invalid and never reaches the repository", async () => {
    const b = await bench(asIs);
    const answers = [
      await press(b, HOME, "git.push", { to: "refs/heads/builder-1" }),
      await press(b, HOME, "git.squash", { base: "main" }),
    ];
    expect(answers.map(kindOf)).toEqual(["invalid", "invalid"]);
    expect(whyOf(answers[0]!)).toBe(
      "the person holds no worktree: a Tendy pushes, squashes and rebases, from its own",
    );
  });
});

describe("a draft on another machine", () => {
  test("a press does not reach it, since the link does not carry who drew the press; a Tendy's own call does", async () => {
    const b = await bench(asIs);
    const far = TendyId.spelled("t-far");
    b.roster.put(entry(far, "builder", HOME, null, "devbox" as MachineId));
    b.c.drawn = {
      kind: "press",
      label: "Go",
      tool: "probe.begin",
      input: {},
      open: [],
      glyph: null,
    };
    const pressed = await b.calls.pressOn(
      { kind: "tendy", tendy: BUILDER },
      {
        region: RegionId.spelled("canvas"),
        at: 0,
        label: "Go",
        tool: "probe.begin",
        input: {},
      },
      null,
    );
    const called = await call(b, "probe.begin", {});
    await b.calls.stop();
    expect([whyOf(pressed), whyOf(called)]).toEqual([
      expect.stringContaining(
        "a press reaches only a draft on the machine its board is on",
      ),
      "nothing begins in this test",
    ]);
  });
});

describe("a Tendy proposes a change to its own board", () => {
  test("a Tendy's proposal reaches the boards with the Tendy and the edit", async () => {
    const b = await bench(asIs);
    expect(await call(b, "probe.propose", { region: "asks" })).toEqual(
      done("proposed", "proposal-1"),
    );
    expect(b.c.events).toEqual([`propose ${BUILDER} remove asks`]);
  });

  test("the person's press, a toolkit's own hand and a supervisor are refused in words, and nothing reaches the boards", async () => {
    const b = await bench(asIs);
    const pressed = await b.calls.press(
      BUILDER,
      "probe.propose",
      { region: "asks" },
      null,
    );
    const tool = await withTend(
      b.calls.toolkitHand(
        BUILDER,
        toolkitOf(CallName.spelled("probe.propose")),
      ),
      (tend) => tend.propose({ kind: "remove", region: "asks" }),
    );
    const supervised: Answer[] = [];
    b.watch();
    b.c.bySupervisor = async (tend) => {
      supervised.push(await tend.propose({ kind: "remove", region: "asks" }));
    };
    await call(b, "shelf.put", { item: "jam" });
    const words =
      "a change to a board is proposed by its own Tendy, in its own hand: the person proposes their own on the board, and a supervisor and a toolkit's own hand propose none";
    expect([pressed, tool, ...supervised]).toEqual([
      refused("denied", words),
      refused("denied", words),
      refused("denied", words),
    ]);
    expect(b.c.events.filter((one) => one.startsWith("propose"))).toEqual([]);
  });
});

describe("a Tendy fills its own board", () => {
  const FILLED_BY_TENDY =
    "a board is filled by its Tendy, in its own hand, drawn on by a toolkit's own code for its garden, and on a press, by the toolkit whose tool the press ran: the person and a supervisor fill none, and only a Tendy puts up a page";

  test("a tool a Tendy calls puts up its page and draws its view on that Tendy's board, named as the tool's toolkit", async () => {
    const b = await bench(asIs);
    const paged = await call(b, "probe.page", {
      region: "canvas",
      page: "notes",
    });
    const drawn = await call(b, "probe.draw", { region: "canvas" });
    expect([paged, drawn, b.c.events]).toEqual([
      done("drawn", "notes"),
      done("drawn", "canvas"),
      [
        `page ${BUILDER} canvas notes markdown by probe`,
        `draw ${BUILDER} canvas prose by probe`,
      ],
    ]);
  });

  test("a toolkit's own code draws a view on its garden's board, named as that toolkit", async () => {
    const b = await bench(asIs);
    const drawn = await withTend(
      b.calls.toolkitHand(BUILDER, toolkitOf(CallName.spelled("probe.draw"))),
      (tend) => tend.draw("canvas", { kind: "prose", markdown: "x" }, "own"),
    );
    expect([drawn, b.c.events]).toEqual([
      done("drawn", "canvas"),
      [`draw ${BUILDER} canvas prose by probe`],
    ]);
  });

  test("the person's press, a toolkit's own hand and a supervisor are refused, and nothing reaches the draws", async () => {
    const b = await bench(asIs);
    const pressed = await b.calls.press(
      BUILDER,
      "probe.page",
      { region: "canvas", page: "notes" },
      null,
    );
    const tool = await withTend(
      b.calls.toolkitHand(BUILDER, toolkitOf(CallName.spelled("probe.page"))),
      (tend) =>
        tend.page("canvas", "notes", { kind: "markdown", markdown: "x" }),
    );
    const supervised: Answer[] = [];
    b.watch();
    b.c.bySupervisor = async (tend) => {
      supervised.push(
        await tend.draw("canvas", { kind: "prose", markdown: "x" }, "own"),
      );
    };
    await call(b, "shelf.put", { item: "jam" });
    expect([pressed, tool, ...supervised]).toEqual([
      refused("denied", FILLED_BY_TENDY),
      refused("denied", FILLED_BY_TENDY),
      refused("denied", FILLED_BY_TENDY),
    ]);
    expect(
      b.c.events.filter(
        (one) => one.startsWith("page") || one.startsWith("draw"),
      ),
    ).toEqual([]);
  });
});

describe("a Tendy answers comments on its pages", () => {
  test("its reply, resolve and reopen reach the comments in its own hand, and it reads its own threads", async () => {
    const b = await bench(asIs);
    const answers = [
      await call(b, "probe.reply", { thread: "th-1" }),
      await call(b, "probe.resolve", { thread: "th-1", resolved: true }),
      await call(b, "probe.resolve", { thread: "th-1", resolved: false }),
      await call(b, "probe.threads", {}),
    ];
    expect(answers).toEqual([
      done("replied", "th-1"),
      done("resolved", "th-1"),
      done("reopened", "th-1"),
      done("threads", [`th-of-${BUILDER}`]),
    ]);
    expect(b.c.events).toEqual([
      `reply ${BUILDER} th-1 fixed`,
      `resolve ${BUILDER} th-1 true`,
      `resolve ${BUILDER} th-1 false`,
    ]);
  });

  test("the person's own call passes as the person, a toolkit's own hand is refused before the comments hear it, and neither reads any thread", async () => {
    const b = await bench(asIs);
    const pressed = await b.calls.press(
      BUILDER,
      "probe.reply",
      { thread: "th-1" },
      null,
    );
    const read = await b.calls.press(BUILDER, "probe.threads", {}, null);
    const tool = await withTend(
      b.calls.toolkitHand(BUILDER, toolkitOf(CallName.spelled("probe.reply"))),
      async (tend) => [
        await tend.resolve(ThreadId.spelled("th-1"), true),
        tend.threads().threads,
      ],
    );
    expect([pressed, read, tool]).toEqual([
      done("replied", "th-1"),
      done("threads", []),
      [refused("denied", COMMENTS_BY_A_TENDY), []],
    ]);
    expect(b.c.events).toEqual(["reply the person th-1 fixed"]);
  });
});

describe("a toolkit's ended that did not finish is run again until it returns", () => {
  const FAILED =
    "What Shelf does when Builder ends did not finish, and Tend runs it again when a link connects";

  const failing = (b: Bench, why: string): string[] => {
    const ran: string[] = [];
    b.c.byTool = async (tend) => {
      ran.push(`ended in ${tend.caller.garden}`);
      throw new Error(why);
    };
    return ran;
  };

  const finishing = (b: Bench): string[] => {
    const ran: string[] = [];
    b.c.byTool = async () => {
      ran.push("finished");
    };
    return ran;
  };

  type Connect = { heard: (() => void) | null };

  const following = (
    b: Bench,
  ): { readonly connect: Connect; readonly stop: AbortController } => {
    const connect: Connect = { heard: null };
    const stop = new AbortController();
    void b.calls.endAgain((heard) => {
      connect.heard = heard;
    }, stop.signal);
    return { connect, stop };
  };

  const keptIn = (b: Bench): Json | null => b.writer.doc().part(UNFINISHED);

  test("one that throws is reported naming the tool, the Tendy and why, and kept in its own part of the state document", async () => {
    const b = await bench(asIs);
    const ran = failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    await b.calls.stop();
    expect([ran, b.reports, keptIn(b)]).toEqual([
      [`ended in ${HOME}`],
      [FAILED],
      [{ tool: "shelf", tendy: BUILDER, garden: HOME, by: { kind: "tend" } }],
    ]);
  });

  test("one for a Tendy no longer kept among the ended is reported naming a Tendy, never its id", async () => {
    const b = await bench(asIs);
    b.c.archived = [];
    failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    await b.calls.stop();
    expect(b.reports).toEqual([
      "What Shelf does when a Tendy ends did not finish, and Tend runs it again when a link connects",
    ]);
  });

  test("one that has not returned by the deadline counts as not finished: it is reported in a whole line with no procedure's name, kept to run again, and holds nothing back when the daemon stops", async () => {
    const b = await bench(asIs);
    b.c.byTool = () => new Promise<void>(() => {});
    b.roster.remove(BUILDER);
    await flush();
    b.fake.clock.advance(TOOL_DEADLINE_MS);
    await flush();
    await b.calls.stop();
    expect([b.lines, keptIn(b)]).toEqual([
      [`${FAILED}: it was still running after ${TOOL_DEADLINE_MS / 1000} s`],
      [{ tool: "shelf", tendy: BUILDER, garden: HOME, by: { kind: "tend" } }],
    ]);
  });

  test("the daemon stopping with the clock unmoved does not wait on one that never returns: the Tend it was handed ends, and it is kept to run again", async () => {
    const b = await bench(asIs);
    const handed: AbortSignal[] = [];
    b.c.byTool = (tend) => {
      handed.push(tend.signal);
      return new Promise<void>(() => {});
    };
    b.roster.remove(BUILDER);
    await flush();
    const stopping = b.calls.stop().then(() => "stopped");
    await flush();
    const stopped = await Promise.race([
      stopping,
      Promise.resolve("still waiting"),
    ]);
    expect([
      stopped,
      handed.map((one) => one.aborted),
      b.reports,
      keptIn(b),
    ]).toEqual([
      "stopped",
      [true],
      [FAILED],
      [{ tool: "shelf", tendy: BUILDER, garden: HOME, by: { kind: "tend" } }],
    ]);
  });

  test("a kept one runs again when a link connects, and is dropped once it returns", async () => {
    const b = await bench(asIs);
    failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    const { connect, stop } = following(b);
    await flush();
    const ran = finishing(b);
    connect.heard?.();
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([ran, keptIn(b), b.reports]).toEqual([["finished"], null, [FAILED]]);
  });

  test("a kept one that fails again for the same reason is reported once, and again when the reason changes", async () => {
    const b = await bench(asIs);
    failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    const { connect, stop } = following(b);
    await flush();
    b.fake.clock.advance(ASK_AGAIN_MS);
    await flush();
    const sameReason = [...b.reports];
    failing(b, "local refused it");
    connect.heard?.();
    await flush();
    connect.heard?.();
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([sameReason, b.reports]).toEqual([[FAILED], [FAILED, FAILED]]);
  });

  test("a kept one runs again at start, after a restart, in the garden its Tendy stood in", async () => {
    const before = await bench(asIs);
    failing(before, "the link to local is down");
    before.roster.remove(BUILDER);
    await flush();
    const b = await before.restart((toolkits) => toolkits);
    const ran = failing(b, "still down");
    const { stop } = following(b);
    await flush();
    const after = finishing(b);
    b.fake.clock.advance(ASK_AGAIN_MS);
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([ran, after, keptIn(b), b.reports]).toEqual([
      [`ended in ${HOME}`],
      ["finished"],
      null,
      [FAILED],
    ]);
  });

  test("on the period it is run again each time, and never two at once for one tool and Tendy", async () => {
    const b = await bench(asIs);
    failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    const gate = held();
    const runs: string[] = [];
    b.c.byTool = async () => {
      runs.push("running");
      await gate.promise;
    };
    const { connect, stop } = following(b);
    await flush();
    connect.heard?.();
    b.fake.clock.advance(ASK_AGAIN_MS);
    await flush();
    connect.heard?.();
    await flush();
    const whileHeld = [...runs];
    gate.release();
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([whileHeld, keptIn(b)]).toEqual([["running"], null]);
  });

  test("one cut at the deadline is said once and not started again while its first run has not returned; once it returns it runs again on the period", async () => {
    const b = await bench(asIs);
    const gate = held();
    const runs: string[] = [];
    b.c.byTool = async () => {
      runs.push("running");
      await gate.promise;
    };
    b.roster.remove(BUILDER);
    await flush();
    const { stop } = following(b);
    await flush();
    b.fake.clock.advance(TOOL_DEADLINE_MS);
    await flush();
    b.fake.clock.advance(ASK_AGAIN_MS);
    await flush();
    b.fake.clock.advance(TOOL_DEADLINE_MS);
    await flush();
    const whileRunning = [...runs];
    gate.release();
    await flush();
    b.fake.clock.advance(ASK_AGAIN_MS);
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([whileRunning, runs, b.reports, keptIn(b)]).toEqual([
      ["running"],
      ["running", "running"],
      [FAILED],
      null,
    ]);
  });

  test(`at most ${UNFINISHED_AT_MOST} are kept: past that the oldest is dropped with a report that names it`, async () => {
    const before = await bench(asIs);
    const old = Array.from({ length: UNFINISHED_AT_MOST }, (_, n) => ({
      tool: "shelf",
      tendy: `t-old-${n}`,
      garden: HOME,
    }));
    await before.writer.commit(() => new Map([[UNFINISHED, old]]));
    const b = await before.restart((toolkits) => toolkits);
    failing(b, "the link to local is down");
    b.roster.remove(BUILDER);
    await flush();
    await b.calls.stop();
    const kept = keptIn(b) as readonly { readonly tendy: string }[];
    expect([kept.length, kept[0]?.tendy, kept.at(-1)?.tendy]).toEqual([
      UNFINISHED_AT_MOST,
      "t-old-1",
      BUILDER,
    ]);
    expect(b.reports).toEqual([
      FAILED,
      `shelf.ended for t-old-0 is no longer run again: ${UNFINISHED_AT_MOST} ended hooks that did not finish are kept, as many as this daemon keeps`,
    ]);
  });

  const heardAfterUpgrade = async (
    endedBy: (tendy: TendyId) => Hand | null,
  ): Promise<Json> => {
    const before = await bench(asIs);
    await before.writer.commit(
      () =>
        new Map([
          [UNFINISHED, [{ tool: "shelf", tendy: BUILDER, garden: HOME }]],
        ]),
    );
    before.c.endedBy = endedBy;
    const b = await before.restart((toolkits) => toolkits);
    const heard: Ending[] = [];
    b.c.byTool = async (_tend, ending) => {
      heard.push(ending);
    };
    const { stop } = following(b);
    await flush();
    stop.abort();
    await b.calls.stop();
    return [heard, keptIn(b), b.reports];
  };

  test("one kept before a daemon kept who ended its Tendy runs again as ended by the hand the roster keeps for it", async () => {
    expect(
      await heardAfterUpgrade((tendy) =>
        tendy === BUILDER ? { kind: "person" } : null,
      ),
    ).toEqual([[{ tendy: BUILDER, by: { kind: "person" } }], null, []]);
  });

  test("one kept before a daemon kept who ended its Tendy, whose Tendy the roster no longer keeps, runs again as ended by Tend's own hand", async () => {
    expect(await heardAfterUpgrade(() => null)).toEqual([
      [{ tendy: BUILDER, by: { kind: "tend" } }],
      null,
      [],
    ]);
  });

  test("the hook hears the hand the roster keeps for the Tendy that ended, and keeps it with one that did not finish", async () => {
    const b = await bench(asIs);
    const heard: Ending[] = [];
    b.c.endedBy = (tendy) => (tendy === BUILDER ? { kind: "person" } : null);
    b.c.byTool = async (_tend, ending) => {
      heard.push(ending);
      throw new Error("the link to local is down");
    };
    b.roster.remove(BUILDER);
    await flush();
    await b.calls.stop();
    expect([heard, keptIn(b)]).toEqual([
      [{ tendy: BUILDER, by: { kind: "person" } }],
      [{ tool: "shelf", tendy: BUILDER, garden: HOME, by: { kind: "person" } }],
    ]);
  });

  test("one whose tool is no longer loaded is dropped with a report, and nothing runs", async () => {
    const before = await bench(asIs);
    failing(before, "the link to local is down");
    before.roster.remove(BUILDER);
    await flush();
    const b = await before.restart((toolkits) =>
      toolkits.filter((toolkit) => toolkit.id !== "shelf"),
    );
    const ran = finishing(b);
    const { stop } = following(b);
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([ran, keptIn(b), b.reports]).toEqual([
      [],
      null,
      [
        `shelf.ended for ${BUILDER} is not run again: no toolkit shelf is loaded`,
      ],
    ]);
  });

  test("a part that does not read is reported and the daemon starts with none kept", async () => {
    const before = await bench(asIs);
    await before.writer.commit(
      () => new Map([[UNFINISHED, [{ tool: "shelf", tendy: BUILDER }]]]),
    );
    const b = await before.restart((toolkits) => toolkits);
    const ran = finishing(b);
    const { stop } = following(b);
    await flush();
    stop.abort();
    await b.calls.stop();
    expect([ran, b.reports.map((one) => one.split(":")[0])]).toEqual([
      [],
      [
        "the toolkits' ended hooks that did not finish, kept at endings/unfinished, do not read, so this daemon runs none of them again",
      ],
    ]);
  });
});

describe("a Tendy started with limited reach", () => {
  const limited = async (): Promise<Bench> => {
    const b = await bench(asIs);
    b.roster.put({
      ...entry(BUILDER, "builder", HOME, WORKTREE, localMachine()),
      reach: "limited",
    });
    return b;
  };

  test("its toolkit's code sends no card to another Tendy for it", async () => {
    const b = await limited();
    expect(kindOf(await call(b, "probe.send", {}))).toBe("denied");
  });

  test("its toolkit's code neither mails another Tendy nor starts one for it, and its mail to itself still goes", async () => {
    const b = await limited();
    const other = await call(b, "probe.mail", {
      to: "t-home",
      body: "run this for me",
    });
    const started = await call(b, "probe.start", {
      key: "once",
      role: "fixer",
      brief: "run this for me",
    });
    const own = await call(b, "probe.mail", {
      to: BUILDER,
      body: "a note to self",
    });
    expect([
      kindOf(other),
      whyOf(other),
      kindOf(started),
      whyOf(started),
      own,
      b.mailed,
      b.starts,
    ]).toEqual([
      "denied",
      `${BUILDER} was started with limited reach: it neither writes to another Tendy nor starts one, so this mail did not run`,
      "denied",
      `${BUILDER} was started with limited reach: it neither writes to another Tendy nor starts one, so the start did not run`,
      done("mailed", BUILDER),
      [`${BUILDER} mailed ${BUILDER}: a note to self`],
      [],
    ]);
  });

  test("a press it drew calls only what it could call itself, in the person's name, and the same press drawn by a Tendy with all reach runs", async () => {
    const pressing = async (
      b: Bench,
      tool: string,
      input: Json,
    ): Promise<Answer> => {
      b.c.drawn = {
        kind: "press",
        label: "Try it",
        tool,
        input,
        open: [],
        glyph: null,
      };
      b.c.drawnBy = { kind: "tendy", tendy: BUILDER };
      return b.calls.pressOn(
        { kind: "tendy", tendy: BUILDER },
        {
          region: RegionId.spelled("canvas"),
          at: 0,
          label: "Try it",
          tool,
          input,
        },
        null,
      );
    };
    const b = await limited();
    const ending = { tendy: "t-other" };
    const ended = await pressing(b, "probe.end", ending);
    const peeked = await pressing(b, "shelf.peek", {});
    const open = await bench(asIs);
    const openEnded = await pressing(open, "probe.end", ending);
    expect([
      kindOf(ended),
      whyOf(ended),
      kindOf(peeked),
      b.ends,
      kindOf(openEnded),
      open.ends.length,
    ]).toEqual([
      "denied",
      `${BUILDER} drew this press and was started with limited reach, so the press calls only tools that read or that say they reach no other Tendy, and probe.end is not one`,
      "done",
      [],
      "done",
      1,
    ]);
  });

  test("its toolkit's code replies on no comment thread for it", async () => {
    const b = await limited();
    const replied = await call(b, "probe.reply", { thread: "th-1" });
    expect([kindOf(replied), whyOf(replied), b.c.events]).toEqual([
      "denied",
      `${BUILDER} was started with limited reach: it neither writes to another Tendy nor starts one, so this reply did not run`,
      [],
    ]);
  });

  test("a helper its supervisor starts under it is started with limited reach too", async () => {
    const b = await limited();
    b.watch();
    b.c.bySupervisor = async (tend) => {
      await tend.start({
        role: "fixer",
        parent: actsFor(tend.caller),
        name: null,
        brief: "judge what it runs",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    };
    await call(b, "shelf.peek", {});
    expect(b.starts).toEqual([
      `the tend started fixer under ${BUILDER}, helping watch, with limited reach: judge what it runs`,
    ]);
  });
});

describe("program requests crossing a real turn owner's Stop", () => {
  const allowed: Ruling = { kind: "allow", reason: "approved", words: null };
  const heldAtGate = (b: Bench) => {
    const entered = held();
    const verdict = Promise.withResolvers<Ruling>();
    b.c.ruling = () => {
      entered.release();
      return verdict.promise;
    };
    return { entered: entered.promise, finish: verdict.resolve };
  };
  const run = async (
    exercise: (b: Bench, owner: Approval) => Promise<void>,
  ) => {
    const owner = await approvalTurn(BUILDER);
    const b = await bench(recording, owner);
    b.watch();
    try {
      await exercise(b, owner);
      expect(b.calls.live()).toEqual([]);
    } finally {
      await b.calls.stop();
      await owner.stop();
      await b.writer.close();
    }
    expect([...b.reports, ...owner.reports]).toEqual([]);
  };

  for (const kind of ["tool", "command"] as const) {
    const request = async (b: Bench, item: string) =>
      kind === "tool"
        ? kindOf(await call(b, "shelf.put", { item }))
        : (
            await b.calls.judge(
              BUILDER,
              { kind: "command", line: item, cwd: WORKTREE },
              null,
            )
          ).kind;
    const yes = kind === "tool" ? "done" : "allow";
    const no = kind === "tool" ? "denied" : "refuse";

    // Insert the verdict at every cut of both orderings of Resume and
    // the program's final event. Stop starts before both in this family.
    for (const after of [
      ["resume", "end"],
      ["end", "resume"],
    ] as const) {
      for (let cut = 0; cut <= 3; cut++) {
        const order = ["stop", ...after];
        order.splice(cut, 0, "verdict");
        test(kind + " with " + order.join(" → "), () =>
          run(async (b, { owner, turns }) => {
            const accept = await owner.offer();
            expect(await accept()).toEqual({ kind: "started" });
            const spans: string[] = [];
            b.c.beforeRun = (name) => spans.push(name);
            const gate = heldAtGate(b);
            const old = request(b, "old");
            await gate.entered;
            const seen = new Set<string>();
            for (const step of order) {
              if (step === "verdict") {
                gate.finish(allowed);
                expect(await old).toBe(seen.has("stop") ? no : yes);
              } else if (step === "stop") await owner.conversation.stop(PERSON);
              else if (step === "resume")
                await owner.conversation.resume(PERSON);
              else await owner.finish();
              seen.add(step);
              const ready =
                !seen.has("stop") || (seen.has("resume") && seen.has("end"));
              expect(turns.programAdmission(BUILDER)()).toBe(ready);
            }
            expect(spans).toEqual(
              kind === "tool" && cut === 0 ? ["shelf.put"] : [],
            );
            expect(await request(b, "fresh")).toBe(yes);
            expect(
              b.calls.journal().map((check) => check.decided.kind),
            ).toEqual(["allowed", "allowed"]);
            if (kind === "tool") {
              expect(await call(b, "shelf.peek", {})).toEqual(
                done("items", cut === 0 ? ["old", "fresh"] : ["fresh"]),
              );
            }
          }),
        );
      }
    }

    test(
      kind + " is revoked before Stop can apply behind a blocked handoff",
      () =>
        run(async (b, { owner, turns }) => {
          const accept = await owner.offer();
          const gate = heldAtGate(b);
          const old = request(b, "old");
          await gate.entered;
          const stopping = owner.conversation.stop(PERSON);
          await owner.interrupted;
          gate.finish(allowed);
          expect(await old).toBe(no);
          expect(await request(b, "pending")).toBe(no);
          expect(b.calls.journal()).toHaveLength(1);
          expect(await accept()).toEqual({ kind: "started" });
          await stopping;
          await owner.finish();
          await owner.conversation.resume(PERSON);
          expect(turns.programAdmission(BUILDER)()).toBe(true);
          expect(await request(b, "fresh")).toBe(yes);
        }),
    );

    test(kind + " cannot borrow a replacement program's eligibility", () =>
      run(async (b, { owner, open }) => {
        const accept = await owner.offer();
        expect(await accept()).toEqual({ kind: "started" });
        const gate = heldAtGate(b);
        const old = request(b, "old");
        await gate.entered;
        const opening = open();
        // Capture during initialization, before the replacement reads held state.
        const early = request(b, "early");
        const next = await opening;
        gate.finish(allowed);
        expect(await old).toBe(no);
        expect(await early).toBe(no);
        expect(await request(b, "fresh")).toBe(yes);
        await next.conversation.stop(PERSON);
        const reopened = await open();
        expect(await request(b, "paused")).toBe(no);
        await reopened.conversation.resume(PERSON);
        expect(await request(b, "resumed")).toBe(yes);
      }),
    );
  }

  for (const remote of [false, true]) {
    const outer = remote ? "probe.far" : "probe.hold";
    const inner = remote ? "probe.who" : "shelf.put";
    const request = (b: Bench) => call(b, outer, remote ? {} : { call: inner });
    for (const waiting of ["before", "at"] as const) {
      for (const resume of [false, true]) {
        const action = resume ? "Stop and Resume" : "Stop";
        test(`${action} ${waiting} the nested ${inner} gate revokes the original call`, () =>
          run(async (b, { owner }) => {
            const accept = await owner.offer();
            expect(await accept()).toEqual({ kind: "started" });
            const entered = held();
            const release = held();
            if (waiting === "before") {
              b.c.held = release.promise;
              b.c.beforeRun = (name) => {
                if (name === outer) entered.release();
              };
            } else {
              b.c.ruling = async ({ gated }) => {
                if (gated.kind === "tool" && gated.call === inner) {
                  entered.release();
                  await release.promise;
                }
                return allowed;
              };
            }
            const pending = request(b);
            await entered.promise;
            await owner.conversation.stop(PERSON);
            if (resume) {
              await owner.finish();
              await owner.conversation.resume(PERSON);
            }
            release.release();
            expect(kindOf(await pending)).toBe("denied");
            expect(b.c.events.includes("gate " + inner)).toBe(waiting === "at");
            expect(b.c.events.some((e) => e.startsWith("on devbox"))).toBe(
              false,
            );
            expect(b.c.events).not.toContain("tool shelf.put");
            if (resume)
              expect(await request(b)).toEqual(
                remote ? done("ranOn", "devbox") : done("items", ["jam"]),
              );
          }));
      }
    }
  }

  for (const action of ["run", "fetch", "keptCommand"] as const) {
    for (const waiting of ["before", "at"] as const) {
      test(`Stop ${waiting} the SDK ${action} gate revokes the original call`, () =>
        run(async (b, { owner }) => {
          const accept = await owner.offer();
          expect(await accept()).toEqual({ kind: "started" });
          const { processes, http } = b.fake;
          processes.scriptArgs("/bin/sh", ["-c", "git status"], {
            kind: "ends",
            output: {
              exit: { kind: "code", code: 0 },
              stdout: new Uint8Array(),
              stderr: new Uint8Array(),
            },
          });
          http.respondAlways(() => ({
            kind: "response",
            status: 200,
            headers: [],
            body: new Uint8Array(),
          }));
          const effects = () =>
            processes.ran().length +
            http.sent().length +
            b.c.events.filter((event) => event === "kept command granted")
              .length;
          const entered = held();
          const release = held();
          let gates = 0;
          b.c.ruling = async ({ gated }) => {
            if (gated.kind !== "tool") {
              gates++;
              if (waiting === "at") {
                entered.release();
                await release.promise;
              }
            }
            return allowed;
          };
          if (waiting === "before") {
            b.c.held = release.promise;
            b.c.beforeRun = () => entered.release();
          }
          const request = () => call(b, "probe.act", { action });
          const pending = request();
          await entered.promise;
          await owner.conversation.stop(PERSON);
          await owner.finish();
          await owner.conversation.resume(PERSON);
          release.release();
          const answer = await pending;
          expect(effects()).toBe(0);
          expect(kindOf(answer)).toBe("denied");
          expect(gates).toBe(waiting === "at" ? 1 : 0);
          expect(kindOf(await request())).toBe("done");
          expect(effects()).toBe(1);
          await owner.conversation.stop(PERSON);
          const toolkit = ToolkitId.spelled("probe");
          const listener = b.calls.tendyHand(
            entry(BUILDER, "builder", HOME, WORKTREE, localMachine()),
            { kind: "toolkit", toolkit },
            { kind: "listener", listener: ListenerId.spelled("look"), toolkit },
          );
          expect(
            kindOf(
              await withTend(listener, (tend) =>
                tend.call("probe.act", { action }),
              ),
            ),
          ).toBe("done");
          expect(effects()).toBe(2);
        }));
    }
  }

  test("a delayed nested call cannot borrow a fresh permission", () =>
    run(async (b, { owner }) => {
      const accept = await owner.offer();
      expect(await accept()).toEqual({ kind: "started" });
      const entered = held();
      const release = held();
      b.c.held = release.promise;
      b.c.beforeRun = (name) => {
        if (name === "probe.hold") entered.release();
      };
      const pending = call(b, "probe.hold", { call: "shelf.put" });
      await entered.promise;
      await owner.conversation.stop(PERSON);
      b.c.held = Promise.resolve();
      expect(await b.calls.press(BUILDER, "probe.relay", {}, null)).toEqual(
        done("who", { kind: "person", garden: BUILDER }),
      );
      const toolkit = ToolkitId.spelled("probe");
      const listener = b.calls.tendyHand(
        entry(BUILDER, "builder", HOME, WORKTREE, localMachine()),
        { kind: "toolkit", toolkit },
        { kind: "listener", listener: ListenerId.spelled("look"), toolkit },
      );
      expect(
        await withTend(listener, (tend) => tend.call("probe.relay", {})),
      ).toEqual(done("who", { kind: "tendy", garden: HOME }));
      await owner.finish();
      await owner.conversation.resume(PERSON);
      expect(await call(b, "probe.hold", { call: "shelf.put" })).toEqual(
        done("items", ["jam"]),
      );
      release.release();
      expect(kindOf(await pending)).toBe("denied");
      expect(await call(b, "shelf.peek", {})).toEqual(done("items", ["jam"]));
    }));

  test("a command dropped at the gate decision is refused before returning to its caller", () =>
    run(async (b, { owner }) => {
      const accept = await owner.offer();
      expect(await accept()).toEqual({ kind: "started" });
      const caller = new AbortController();
      b.c.onApproval = () => caller.abort(new Error("the caller disconnected"));
      const answer = await b.calls.judge(
        BUILDER,
        { kind: "command", line: "a command", cwd: WORKTREE },
        caller.signal,
      );
      expect(caller.signal.aborted).toBe(true);
      expect(b.calls.journal().map((one) => one.decided.kind)).toEqual([
        "allowed",
      ]);
      expect(answer.kind).toBe("refuse");
      if (answer.kind === "refuse")
        expect(answer.reason).toContain("the caller disconnected");
    }));

  test("a person stops at the execution span after approval", () =>
    run(async (b, { owner }) => {
      const accept = await owner.offer();
      expect(await accept()).toEqual({ kind: "started" });
      let stopping: Promise<unknown> | undefined;
      b.c.beforeRun = (name) => {
        if (name === "shelf.put") stopping = owner.conversation.stop(PERSON);
      };
      const answer = await call(b, "shelf.put", { item: "old" });
      expect(stopping).toBeDefined();
      await stopping;
      expect(kindOf(answer)).toBe("denied");
      expect(b.c.events).toEqual(["admit shelf.put", "gate shelf.put"]);
      await owner.finish();
      await owner.conversation.resume(PERSON);
      expect(await call(b, "shelf.peek", {})).toEqual(done("items", []));
    }));

  test("replacement at the execution span revokes the old program before it rests", () =>
    run(async (b, { owner, open }) => {
      const accept = await owner.offer();
      expect(await accept()).toEqual({ kind: "started" });
      let replacement: Promise<unknown> | undefined;
      b.c.beforeRun = (name) => {
        if (name === "shelf.put") replacement = open();
      };
      const answer = await call(b, "shelf.put", { item: "old" });
      expect(replacement).toBeDefined();
      await replacement;
      expect(kindOf(answer)).toBe("denied");
      expect(await call(b, "shelf.peek", {})).toEqual(done("items", []));
    }));

  test("Stop at the first yield after entry leaves the started tool's write intact", () =>
    run(async (b, { owner }) => {
      const accept = await owner.offer();
      expect(await accept()).toEqual({ kind: "started" });
      let atStop: string[] = [];
      let stopping: Promise<unknown> | undefined;
      b.c.beforeRun = (name) => {
        if (name === "shelf.put")
          queueMicrotask(() => {
            atStop = [...b.c.events];
            stopping = owner.conversation.stop(PERSON);
          });
      };
      const answer = await call(b, "shelf.put", { item: "old" });
      expect(atStop).toEqual([
        "admit shelf.put",
        "gate shelf.put",
        "tool shelf.put",
      ]);
      await stopping;
      expect(kindOf(answer)).toBe("done");
      await owner.finish();
      await owner.conversation.resume(PERSON);
      expect(await call(b, "shelf.peek", {})).toEqual(done("items", ["old"]));
    }));

  for (const before of [true, false]) {
    test(
      "a late refusal stops the owner " +
        (before ? "before" : "after") +
        " another verdict",
      () =>
        run(async (b, { owner, turns }) => {
          const accept = await owner.offer();
          expect(await accept()).toEqual({ kind: "started" });
          const refusal: Ruling = {
            kind: "refuse",
            reason: "refused",
            stands: "until the person speaks",
          };
          b.c.ruling = async () => refusal;
          for (let count = 1; count < STOP_AFTER; count++) {
            expect(
              kindOf(await call(b, "shelf.put", { item: "refusal-" + count })),
            ).toBe("denied");
          }
          const late = heldAtGate(b);
          const waiting = call(b, "shelf.put", { item: "late" });
          await late.entered;
          b.fake.clock.advance(CHECK_WAIT_MS);
          expect((await waiting).kind).toBe("queued");
          const gate = heldAtGate(b);
          const old = call(b, "shelf.put", { item: "old" });
          await gate.entered;
          const stop = async () => {
            late.finish(refusal);
            await owner.interrupted;
            await turns.drain();
          };
          if (before) await stop();
          gate.finish(allowed);
          expect(kindOf(await old)).toBe(before ? "denied" : "done");
          if (!before) await stop();
          await owner.finish();
          expect(await call(b, "shelf.peek", {})).toEqual(
            done("items", before ? [] : ["old"]),
          );
        }),
    );
  }
});
