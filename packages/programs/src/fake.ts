import { ModelId } from "../../protocol/src/index";
import { UNSAID } from "./models";
import type {
  Hand,
  Json,
  ProgramCommand,
  ProgramName,
  Refusal,
  TendyId,
} from "../../protocol/src/index";
import {
  FileError,
  succeeded,
  type Command,
  type MachineId,
  type World,
} from "../../world/src/index";
import type { Judge } from "./acp/hook";
import { ADAPTERS, type Adapters } from "./adapters";
import { answerRefusal, notWaiting } from "./asking";
import { FOUR_IMAGES } from "./attachments";
import type { ProgramEntry } from "./entries";
import {
  gated,
  askedId,
  itemRef,
  renderGuidance,
  resumeToken,
  type AdapterKind,
  type AskAnswer,
  type Asked,
  type AskedId,
  type Capabilities,
  type Delivered,
  type Delivery,
  type Helper,
  type Interrupt,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type Launch,
  type LaunchPlan,
  type LaunchRefusal,
  type ModelRefusal,
  type ModelsAnswer,
  type Program,
  type ProgramEvent,
  type Route,
  type Running,
  type TakenBack,
  type TendyTurnEvent,
  type ToolOutput,
  type TurnEvent,
  type TurnEvents,
} from "./index";
import { readEvent, type Traffic } from "./record";

export type Step =
  | { readonly kind: "say"; readonly text: string }
  | { readonly kind: "write"; readonly pieces: readonly string[] }
  | { readonly kind: "think"; readonly pieces: readonly string[] }
  | {
      readonly kind: "use";
      readonly tool: string;
      readonly input: Json;
      readonly output: readonly ToolOutput[];
      readonly outcome: ItemOutcome;
    }
  | { readonly kind: "pause" }
  | { readonly kind: "call"; readonly tool: string }
  | { readonly kind: "run"; readonly line: string }
  | { readonly kind: "fail"; readonly line: string; readonly why: string }
  | { readonly kind: "agent"; readonly name: string }
  | { readonly kind: "refused"; readonly refusal: ModelRefusal }
  | { readonly kind: "tell"; readonly event: ProgramEvent }
  | { readonly kind: "exit"; readonly code: number | null }
  | {
      readonly kind: "ask";
      readonly title: string;
      readonly questions: Asked["questions"];
      readonly deadlineMs: number | null;
    };

export const ASKS_THE_PERSON = /\bask the person\b/i;

export const YES_OR_NO: Step = {
  kind: "ask",
  title: "The fake program asks",
  questions: [
    {
      words: "Go on?",
      options: [
        { label: "Yes", description: "it goes on", recommended: true },
        { label: "No", description: "it stops", recommended: false },
      ],
      several: false,
      ownWords: "none",
    },
  ],
  deadlineMs: null,
};

export type Answering = { readonly id: AskedId; readonly answer: AskAnswer };

export const TOOLS_AT = "the tools named `tend__<name>`";

export const GUIDANCE_FILE = "guidance.md";

export type FakeProgram = Program & {
  play(turn: readonly Step[]): void;
  refuseDelivery(why: string): void;
  refuseWords(words: string, why: string): void;
  refuseStop(why: string): void;
  refuseAnswer(why: string): void;
  answers(): readonly Answering[];
  offer(answer: ModelsAnswer): void;
  report(agent: string): void;
  carryOn(): void;
  announce(commands: readonly ProgramCommand[]): void;
  compactions(): number;
  launches(): readonly LaunchPlan[];
  deliveries(): readonly Delivery[];
  traffic(): readonly Traffic[];
};

type Pending =
  | { readonly kind: "event"; readonly event: ProgramEvent }
  | { readonly kind: "pause"; readonly of: "turn" | "compaction" }
  | {
      readonly kind: "run";
      readonly item: ItemRef;
      readonly line: string;
      readonly ran: ItemOutcome;
    }
  | { readonly kind: "call"; readonly item: ItemRef; readonly tool: string }
  | { readonly kind: "ask"; readonly asked: Asked };

type Shared = {
  readonly world: World;
  readonly can: Capabilities;
  readonly turns: (readonly Step[])[];
  readonly refusedDeliveries: string[];
  readonly refusedWords: Map<string, string>;
  readonly refusedStops: string[];
  readonly refusedAnswers: string[];
  readonly answers: Answering[];
  readonly deliveries: Delivery[];
  readonly traffic: Traffic[];
  readonly reporters: ((agent: string) => void)[];
  readonly carriers: (() => void)[];
  readonly announcers: ((commands: readonly ProgramCommand[]) => void)[];
  readonly offers: ModelsAnswer[];
  compactions: number;
};

export const noJudge: Judge = async () => ({
  kind: "refuse",
  reason: "no gate was given to judge it",
});

const invalid = (why: string): LaunchRefusal => ({ kind: "invalid", why });

const isAbsolute = (path: string): boolean => path.startsWith("/");

const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`);

const checked = (
  name: ProgramName,
  can: Capabilities,
  plan: LaunchPlan,
): LaunchRefusal | null => {
  if ((plan.hook !== null) !== gated(can))
    return invalid(`${name} takes a hook exactly when it is gated`);
  if (plan.resume?.kind === "fork" && !can.fork)
    return invalid(`${name} does not fork`);
  if (!isAbsolute(plan.mcp.command))
    return invalid(
      `Tend's MCP server is named by absolute path, not ${plan.mcp.command}`,
    );
  if (plan.hook !== null && !isAbsolute(plan.hook.command))
    return invalid(
      `the hook is named by absolute path, not ${plan.hook.command}`,
    );
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder))
    return invalid("the run's folder and the working folder overlap");
  return null;
};

const helperCommand = (
  helper: Helper,
  args: readonly string[],
  cwd: string,
  stdin: Uint8Array,
): Command => ({
  program: helper.command,
  args: [...helper.args, ...args],
  cwd,
  env: Object.entries(helper.env),
  stdin,
});

const toolCall = (id: number, tool: string): Uint8Array =>
  new TextEncoder().encode(
    `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: tool, arguments: {} } })}\n`,
  );

const supports = (can: Capabilities, delivery: Delivery): boolean => {
  if (delivery.mode === "steer") return can.steer;
  if (delivery.mode === "queue") return can.queue;
  if (delivery.mode === "followUp") return can.followUp;
  return true;
};

const startRunning = (
  shared: Shared,
  plan: LaunchPlan,
  launched: ProgramEvent,
  named: ProgramEvent,
  signal: AbortSignal,
): Running => {
  const { world } = shared;
  const pending: Pending[] = [
    { kind: "event", event: launched },
    { kind: "event", event: named },
  ];
  const agents: { readonly item: ItemRef; readonly name: string }[] = [];
  const reports: string[] = [];
  const asked = new Map<AskedId, Asked>();
  const waiters: (() => void)[] = [];
  let items = 0;
  let busy = false;
  let stopping = false;
  let ended = false;
  let paused = false;
  let carried = false;

  const poke = (): void => {
    for (const wake of waiters.splice(0)) wake();
  };

  const takenBack = (because: TakenBack): Pending[] => {
    const ids = [...asked.keys()];
    asked.clear();
    return ids.map((id) => ({
      kind: "event",
      event: { kind: "ask-taken-back", id, because },
    }));
  };

  const end = (): void => {
    ended = true;
    busy = false;
    pending.splice(0, pending.length, ...takenBack("exited"));
    poke();
  };

  if (signal.aborted) end();
  signal.addEventListener("abort", end, { once: true });

  shared.reporters.push((agent) => {
    if (ended) return;
    reports.push(agent);
    poke();
  });

  const turnPauseAhead = (): boolean => {
    const pause = pending.findIndex(
      (one) => one.kind === "pause" && one.of === "turn",
    );
    const end = pending.findIndex(
      (one) => one.kind === "event" && one.event.kind === "turn-ended",
    );
    return pause >= 0 && (end < 0 || pause < end);
  };

  shared.carriers.push(() => {
    if (paused) paused = false;
    else if (busy && turnPauseAhead()) carried = true;
    poke();
  });

  shared.announcers.push((commands) => {
    if (ended) return;
    pending.push(event({ kind: "commands", commands }));
    poke();
  });

  const item = (): ItemRef => {
    items += 1;
    return itemRef(`item-${items}`);
  };

  const event = (of: ProgramEvent): Pending => ({ kind: "event", event: of });
  const opened = (at: ItemRef, what: ItemKind): Pending =>
    event({ kind: "item-opened", item: at, what });
  const closed = (at: ItemRef, outcome: ItemOutcome): Pending =>
    event({ kind: "item-closed", item: at, outcome });

  const spoken = (
    kind: "message" | "thinking",
    pieces: readonly string[],
  ): Pending[] => {
    const at = item();
    return [
      opened(at, { kind }),
      ...pieces.map((text) => event({ kind: "text-delta", item: at, text })),
      closed(at, { kind: "done" }),
    ];
  };

  const played = (step: Step): Pending[] => {
    if (step.kind === "say") return spoken("message", [step.text]);
    if (step.kind === "write") return spoken("message", step.pieces);
    if (step.kind === "think") return spoken("thinking", step.pieces);
    if (step.kind === "pause") return [{ kind: "pause", of: "turn" }];
    if (step.kind === "use") {
      const at = item();
      const outputs = step.output.map((output) =>
        event({ kind: "tool-output", item: at, output }),
      );
      return [
        opened(at, { kind: "tool", tool: step.tool }),
        event({ kind: "tool-input", item: at, input: step.input }),
        ...outputs,
        closed(at, step.outcome),
      ];
    }
    if (step.kind === "call") {
      const at = item();
      return [
        opened(at, { kind: "tool", tool: step.tool }),
        { kind: "call", item: at, tool: step.tool },
      ];
    }
    if (step.kind === "run" || step.kind === "fail") {
      const at = item();
      const ran: ItemOutcome =
        step.kind === "run"
          ? { kind: "done" }
          : { kind: "failed", why: step.why };
      return [
        opened(at, {
          kind: "call",
          does: "shell",
          name: "bash",
          title: "bash",
          gist: step.line,
        }),
        event({ kind: "tool-input", item: at, input: { command: step.line } }),
        { kind: "run", item: at, line: step.line, ran },
      ];
    }
    if (step.kind === "agent")
      return [opened(item(), { kind: "agent", name: step.name })];
    if (step.kind === "refused")
      return [
        event({ kind: "model-refused", refusal: step.refusal, said: null }),
      ];
    if (step.kind === "tell") return [event(step.event)];
    if (step.kind === "ask")
      return [
        {
          kind: "ask",
          asked: {
            id: askedId(`asked-${item()}`),
            title: step.title,
            questions: step.questions,
            deadlineMs: step.deadlineMs,
          },
        },
      ];
    return [event({ kind: "exited", code: step.code })];
  };

  const play = (text: string): void => {
    const steps = ASKS_THE_PERSON.test(text)
      ? [YES_OR_NO]
      : (shared.turns.shift() ?? []);
    const exit = steps.findIndex((step) => step.kind === "exit");
    const kept = exit < 0 ? steps : steps.slice(0, exit + 1);
    const [first] = kept;
    const isOwn =
      first?.kind === "tell" && first.event.kind === "own-turn-started";
    pending.push(
      ...(isOwn ? [] : [event({ kind: "turn-started" })]),
      ...kept.flatMap(played),
    );
    if (exit < 0) pending.push(event({ kind: "turn-ended" }));
    busy = true;
    poke();
  };

  const steeredIn = (): void => {
    const end = pending
      .map((one) => one.kind === "event" && one.event.kind === "turn-ended")
      .lastIndexOf(true);
    pending.splice(
      end < 0 ? pending.length : end,
      0,
      event({ kind: "steered-in" }),
    );
    poke();
  };

  const ending = (
    at: ItemRef,
    said: string,
    outcome: ItemOutcome,
  ): readonly ProgramEvent[] => [
    { kind: "tool-output", item: at, output: { kind: "whole", text: said } },
    { kind: "item-closed", item: at, outcome },
  ];

  const gate = async (
    at: ItemRef,
    line: string,
    ran: ItemOutcome,
  ): Promise<readonly ProgramEvent[]> => {
    const said = ran.kind === "failed" ? ran.why : "";
    if (plan.hook === null) return ending(at, said, ran);
    const answer = await world.processes.run(
      helperCommand(plan.hook, [line], plan.cwd, new Uint8Array()),
      null,
    );
    if (succeeded(answer)) return ending(at, said, ran);
    const why = `the hook did not let it run: ${JSON.stringify(answer.exit)}`;
    return ending(at, why, { kind: "blocked", why });
  };

  const call = async (
    at: ItemRef,
    tool: string,
  ): Promise<readonly ProgramEvent[]> => {
    const answer = await world.processes.run(
      helperCommand(plan.mcp, [], plan.cwd, toolCall(items, tool)),
      null,
    );
    if (succeeded(answer))
      return ending(at, new TextDecoder().decode(answer.stdout), {
        kind: "done",
      });
    const why = `Tend's MCP server did not answer: ${JSON.stringify(answer.exit)}`;
    return ending(at, why, { kind: "blocked", why });
  };

  const settle = (
    front: Exclude<Pending, { readonly kind: "pause" }>,
  ): Promise<readonly ProgramEvent[]> => {
    if (front.kind === "ask") {
      asked.set(front.asked.id, front.asked);
      paused = true;
      return Promise.resolve([{ kind: "asked", asked: front.asked }]);
    }
    if (front.kind === "run") return gate(front.item, front.line, front.ran);
    if (front.kind === "call") return call(front.item, front.tool);
    return Promise.resolve([front.event]);
  };

  const next = async (): Promise<ProgramEvent | null> => {
    while (pending[0]?.kind === "pause" && !ended) {
      const pause = pending.shift();
      if (carried && pause?.kind === "pause" && pause.of === "turn")
        carried = false;
      else paused = true;
    }
    while ((pending.length === 0 || paused) && !ended) {
      const agent = reports.shift();
      if (agent === undefined) {
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
      } else {
        const done = agents.filter((open) => open.name === agent);
        agents.splice(
          0,
          agents.length,
          ...agents.filter((open) => open.name !== agent),
        );
        pending.push(
          ...done.map((open) => closed(open.item, { kind: "done" })),
        );
      }
    }
    const front = pending.shift();
    if (front === undefined || front.kind === "pause") return null;
    const [read, ...after] = await settle(front);
    if (read === undefined) return null;
    pending.unshift(...after.map(event));
    shared.traffic.push({ kind: "received", message: JSON.stringify(read) });
    if (read.kind === "item-opened" && read.what.kind === "agent")
      agents.push({ item: read.item, name: read.what.name });
    ended = ended || read.kind === "exited";
    busy = busy && !ended && read.kind !== "turn-ended";
    carried = carried && busy;
    stopping = stopping && busy;
    return read;
  };

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (ended) return { kind: "gone", beforeSend: true };
      const unheard = [...shared.refusedWords].find(([words]) =>
        delivery.text.includes(words),
      );
      if (unheard !== undefined) return { kind: "refused", why: unheard[1] };
      if (!supports(shared.can, delivery))
        return { kind: "unsupported", mode: delivery.mode };
      if (delivery.mode === "prompt" && busy) return { kind: "busy" };
      if (delivery.mode === "steer" && stopping) return { kind: "busy" };
      const refused = shared.refusedDeliveries.shift();
      if (refused !== undefined) return { kind: "refused", why: refused };
      shared.traffic.push({ kind: "sent", message: JSON.stringify(delivery) });
      shared.deliveries.push(delivery);
      if (delivery.mode === "prompt") play(delivery.text);
      if (delivery.mode === "steer" && busy) steeredIn();
      return { kind: "taken" };
    },
    events: async function* () {
      let read = await next();
      while (read !== null) {
        yield read;
        read = await next();
      }
    },
    stop: async (): Promise<Interrupt> => {
      if (!busy) return { kind: "nothing-running" };
      const refused = shared.refusedStops.shift();
      if (refused !== undefined) return { kind: "refused", why: refused };
      stopping = true;
      pending.splice(
        0,
        pending.length,
        ...takenBack("stopped"),
        event({ kind: "turn-ended" }),
      );
      paused = false;
      carried = false;
      poke();
      return { kind: "accepted" };
    },
    recheckBackground: async () => {},
    compact: async (keep): Promise<Delivered> => {
      if (ended) return { kind: "gone" };
      if (!shared.can.compact)
        return {
          kind: "refused",
          why: `${plan.route.program} cannot compact its context`,
        };
      if (busy) return { kind: "busy" };
      shared.compactions += 1;
      shared.traffic.push({
        kind: "sent",
        message: JSON.stringify({ compact: true, keep }),
      });
      pending.push(
        event({ kind: "compacting" }),
        { kind: "pause", of: "compaction" },
        event({ kind: "context-reset", summary: null }),
      );
      poke();
      return { kind: "taken" };
    },
    answer: async (id, answer) => {
      const open = asked.get(id);
      if (open === undefined || ended)
        return notWaiting("the fake program", id);
      const wrong =
        answerRefusal(open, answer) ?? shared.refusedAnswers.shift() ?? null;
      if (wrong !== null) return { kind: "refused", why: wrong };
      asked.delete(id);
      shared.answers.push({ id, answer });
      shared.traffic.push({
        kind: "sent",
        message: JSON.stringify({ id, answer }),
      });
      paused = false;
      poke();
      return { kind: "taken" };
    },
  };
};

export const fakeProgram = (
  kind: AdapterKind,
  name: ProgramName,
  can: Capabilities,
  world: World,
): FakeProgram => {
  const launches: LaunchPlan[] = [];
  const shared: Shared = {
    world,
    can,
    turns: [],
    refusedDeliveries: [],
    refusedWords: new Map(),
    refusedStops: [],
    refusedAnswers: [],
    answers: [],
    deliveries: [],
    traffic: [],
    reporters: [],
    carriers: [],
    announcers: [],
    offers: [],
    compactions: 0,
  };

  const written = async (plan: LaunchPlan): Promise<LaunchRefusal | null> => {
    try {
      await world.files.createDirAll(plan.folder);
      await world.files.writeAtomic(
        `${plan.folder}/${GUIDANCE_FILE}`,
        new TextEncoder().encode(renderGuidance(plan.guidance, TOOLS_AT)),
      );
      for (const skill of plan.skills) {
        await world.files.writeAtomic(
          `${plan.folder}/skills/${skill.name}/SKILL.md`,
          new TextEncoder().encode(skill.body),
        );
      }
      return null;
    } catch (error) {
      if (error instanceof FileError)
        return {
          kind: "missing",
          why: `${plan.folder} was not written: ${error.message}`,
        };
      throw error;
    }
  };

  return {
    name,
    kind,
    can: () => can,
    limits: () => FOUR_IMAGES,
    launch: async (plan, signal): Promise<Launch> => {
      const refused = checked(name, can, plan) ?? (await written(plan));
      if (refused !== null) return refused;
      launches.push(plan);
      const conversation =
        plan.resume?.kind === "continue"
          ? plan.resume.token
          : resumeToken(`conversation-${world.ids.mint()}`);
      const launched: ProgramEvent = {
        kind: "launched",
        launched: {
          guidance: renderGuidance(plan.guidance, TOOLS_AT),
          toolsAt: TOOLS_AT,
          mcp: plan.mcp,
          hook: plan.hook,
        },
      };
      return {
        kind: "running",
        running: startRunning(
          shared,
          plan,
          launched,
          { kind: "resumable", token: conversation },
          signal,
        ),
      };
    },
    translate: (message) => {
      const read = readEvent(message);
      return read === null ? [] : [read];
    },
    ownCall: () => null,
    models: async () =>
      shared.offers.shift() ?? {
        kind: "listed",
        models: [
          {
            ...UNSAID,
            id: ModelId.spelled("default"),
            name: "Default",
            preferred: true,
            efforts: [],
            defaultEffort: null,
          },
        ],
      },
    offer: (answer) => {
      shared.offers.push(answer);
    },
    play: (turn) => {
      shared.turns.push(turn);
    },
    refuseDelivery: (why) => {
      shared.refusedDeliveries.push(why);
    },
    refuseWords: (words, why) => {
      shared.refusedWords.set(words, why);
    },
    refuseStop: (why) => {
      shared.refusedStops.push(why);
    },
    refuseAnswer: (why) => {
      shared.refusedAnswers.push(why);
    },
    answers: () => [...shared.answers],
    report: (agent) => {
      for (const reporter of shared.reporters) reporter(agent);
    },
    carryOn: () => {
      for (const carrier of shared.carriers) carrier();
    },
    announce: (commands) => {
      for (const announcer of shared.announcers) announcer(commands);
    },
    compactions: () => shared.compactions,
    launches: () => [...launches],
    deliveries: () => [...shared.deliveries],
    traffic: () => [...shared.traffic],
  };
};

export const fakeEntry = (
  program: Pick<Program, "name" | "kind">,
  machine: MachineId,
): ProgramEntry => {
  const listed = {
    name: program.name,
    machine,
    executable: `/programs/${program.name}`,
    on: true,
  };
  return { kind: program.kind, ...listed };
};

export const fakeAdapters = (
  made: (entry: ProgramEntry) => Program,
): Adapters => ({
  "claude-code": {
    ...ADAPTERS["claude-code"],
    make: (_made, entry) => made(entry),
  },
  pi: { ...ADAPTERS.pi, make: (_made, entry) => made(entry) },
  opencode: { ...ADAPTERS.opencode, make: (_made, entry) => made(entry) },
  antigravity: { ...ADAPTERS.antigravity, make: (_made, entry) => made(entry) },
});

type Held = { readonly route: Route; readonly landed: () => void };

export type FakeTurnEvents = TurnEvents & {
  send(tendy: TendyId, event: TurnEvent): void;
  switches(): readonly { readonly tendy: TendyId; readonly route: Route }[];
};

export const fakeTurnEvents = (): FakeTurnEvents => {
  const listeners = new Set<(heard: TendyTurnEvent) => void>();
  const switches: { readonly tendy: TendyId; readonly route: Route }[] = [];
  const turns = new Map<TendyId, Held[]>();

  const tell = (tendy: TendyId, event: TurnEvent): void => {
    for (const listener of listeners) listener({ tendy, event });
  };

  const send = (tendy: TendyId, event: TurnEvent): void => {
    if (event.kind === "started" && !turns.has(tendy)) turns.set(tendy, []);
    const held = event.kind === "ended" ? (turns.get(tendy) ?? []) : [];
    if (event.kind === "ended") turns.delete(tendy);
    tell(tendy, event);
    for (const { route, landed } of held) {
      tell(tendy, { kind: "switched", route });
      landed();
    }
  };

  return {
    send,
    switches: () => [...switches],
    subscribe: (signal) => {
      const queue: TendyTurnEvent[] = [];
      const wakes: (() => void)[] = [];
      const wake = (): void => {
        for (const woken of wakes.splice(0)) woken();
      };
      const listener = (heard: TendyTurnEvent): void => {
        queue.push(heard);
        wake();
      };
      const close = (): void => {
        listeners.delete(listener);
        wake();
      };
      if (!signal.aborted) listeners.add(listener);
      signal.addEventListener("abort", close, { once: true });
      return (async function* () {
        while (!signal.aborted) {
          const heard = queue.shift();
          if (heard === undefined)
            await new Promise<void>((resolve) => {
              wakes.push(resolve);
            });
          else yield heard;
        }
      })();
    },
    switch: (tendy, route): Promise<Refusal | null> => {
      switches.push({ tendy, route });
      const held = turns.get(tendy);
      if (held === undefined) {
        send(tendy, { kind: "switched", route });
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        held.push({ route, landed: () => resolve(null) });
      });
    },
    stop: (tendy, by: Hand): Promise<Refusal | null> => {
      send(tendy, { kind: "stopped", by });
      return Promise.resolve(null);
    },
  };
};
