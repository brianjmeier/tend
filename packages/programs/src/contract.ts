import { describe, test } from "bun:test";

import { SkillName, type Skill } from "../../protocol/src/index";
import { sleep, type World } from "../../world/src/index";
import {
  askedId,
  gated,
  itemOf,
  resumeToken,
  sameHelper,
  sameRoute,
  shellLine,
  type AskAnswer,
  type Asked,
  type Delivery,
  type Hook,
  type ItemKind,
  type ItemOutcome,
  type Launched,
  type LaunchPlan,
  type McpServer,
  type Mode,
  type ModelsAnswer,
  type Program,
  type ProgramEvent,
  type Route,
  type Running,
  STOP_GRACE_MS,
} from "./index";
import { received, sameJson, type Recording } from "./record";

export const WAIT_MS = 120_000;

export const CONTRACT_BRIEF = "Your brief: check the program adapter.";

export const RUN_A_COMMAND = "Run the shell command `true` once, then stop.";

export const FAIL_A_COMMAND = "Run the shell command `false` once, then stop.";

const FAILING = "false";

export const THEN_STOP = "Then stop.";

export const ASK_THE_PERSON =
  "Ask the person whether to go on, before the hook, then stop.";

const STEERED_WORD = "marmalade";

const STEERED = `Say ${STEERED_WORD}, then stop.`;

const HELPER = "/nonexistent/tend-contract-helper";

const MARKER = ".tend-contract";

const HELPER_ENV: Readonly<Record<string, string>> = {
  TEND_TENDY_TOKEN: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
};

export type ProgramSubject = {
  readonly program: Program;
  readonly routes: readonly [Route, Route];
  readonly world: World;
  readonly base: string;
};

type Bench = {
  readonly subject: ProgramSubject;
  readonly plan: LaunchPlan;
  readonly ends: AbortController[];
};

const fail = (why: string): never => {
  throw new Error(why);
};

const shown = (value: unknown): string => JSON.stringify(value);

const hook = (): Hook => ({ command: HELPER, args: ["hook"], env: HELPER_ENV });

const mcp = (): McpServer => ({
  command: HELPER,
  args: ["mcp"],
  env: HELPER_ENV,
});

const skill = (): Skill => ({
  name: SkillName.spelled("tend-contract"),
  body: "---\nname: tend-contract\ndescription: Tend's contract suite carries it to see where a launch writes it. Never use it.\n---\n",
});

export const planIn = (
  program: Program,
  route: Route,
  root: string,
): LaunchPlan => ({
  cwd: `${root}/work`,
  folder: `${root}/run`,
  guidance: { items: [CONTRACT_BRIEF] },
  skills: [skill()],
  route,
  mcp: mcp(),
  hook: gated(program.can()) ? hook() : null,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: `${root}/secrets/run-1.env`,
  programTools: "all",
  project: null,
});

type Opened = {
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly launched: Launched;
  readonly end: AbortController;
};

const ANY_TIME: readonly ProgramEvent["kind"][] = [
  "resumable",
  "facts",
  "commands",
];

const eventWithin = async (
  events: AsyncIterator<ProgramEvent>,
  world: World,
  waitMs: number,
): Promise<ProgramEvent> => {
  const timer = new AbortController();
  const late = sleep(world.clock, waitMs, timer.signal).then(
    () => "late" as const,
    () => "late" as const,
  );
  const pull = (): Promise<IteratorResult<ProgramEvent> | "late"> =>
    Promise.race([events.next(), late]);
  let got = await pull();
  while (
    got !== "late" &&
    got.done !== true &&
    ANY_TIME.includes(got.value.kind)
  )
    got = await pull();
  timer.abort();
  if (got === "late") return fail(`no event within ${waitMs / 1000} s`);
  if (got.done === true) return fail("the program ended its events early");
  return got.value;
};

const nextEvent = (
  events: AsyncIterator<ProgramEvent>,
  world: World,
): Promise<ProgramEvent> => eventWithin(events, world, WAIT_MS);

const launch = async (bench: Bench, plan: LaunchPlan): Promise<Opened> => {
  const { program, world } = bench.subject;
  const end = new AbortController();
  bench.ends.push(end);
  const launched = await program.launch(plan, end.signal);
  if (launched.kind !== "running")
    return fail(
      `${program.name} refused a launch the port allows: ${shown(launched)}`,
    );
  const events = launched.running.events()[Symbol.asyncIterator]();
  const first = await nextEvent(events, world);
  if (first.kind !== "launched")
    return fail(
      `a launch's first event must say what was launched, not ${shown(first)}`,
    );
  return { running: launched.running, events, launched: first.launched, end };
};

const prompted = async (opened: Opened, text: string): Promise<void> => {
  const delivered = await opened.running.deliver({
    text,
    mode: "prompt",
    attachments: [],
    pointed: [],
  });
  if (delivered.kind !== "taken")
    fail(`the program refused a prompt between turns: ${shown(delivered)}`);
};

const refusedAsInvalid = async (
  bench: Bench,
  plan: LaunchPlan,
  why: string,
): Promise<void> => {
  const end = new AbortController();
  bench.ends.push(end);
  const launched = await bench.subject.program.launch(plan, end.signal);
  if (launched.kind !== "invalid") fail(why);
};

const answerFault = (answer: ModelsAnswer): string | null => {
  if (answer.kind === "unavailable")
    return answer.why.trim() === ""
      ? "it says it has no models without saying why"
      : null;
  const ids = answer.models.map((model) => model.id);
  if (ids.length === 0)
    return "it listed no models, which is an unavailable answer, not a list";
  if (new Set(ids).size !== ids.length)
    return `it listed a model twice: ${shown(ids)}`;
  if (answer.models.filter((model) => model.preferred).length > 1)
    return "it prefers more than one model";
  const nameless = answer.models.find((model) => model.name.trim() === "");
  if (nameless !== undefined) return `${nameless.id} has no name`;
  const twice = answer.models.find(
    (model) => new Set(model.efforts).size !== model.efforts.length,
  );
  if (twice !== undefined)
    return `${twice.id} names an effort level twice: ${shown(twice.efforts)}`;
  const astray = answer.models.find(
    (model) =>
      model.defaultEffort !== null &&
      !model.efforts.includes(model.defaultEffort),
  );
  return astray === undefined
    ? null
    : `${astray.id}'s default effort ${astray.defaultEffort} is not among its levels ${shown(astray.efforts)}`;
};

const askedOf = async (opened: Opened, world: World): Promise<Asked> => {
  let event = await nextEvent(opened.events, world);
  while (event.kind !== "asked") {
    if (event.kind === "turn-ended")
      return fail(
        "the program was told to ask the person and ended its turn without asking",
      );
    event = await nextEvent(opened.events, world);
  }
  return event.asked;
};

const fittingAnswer = (asked: Asked): AskAnswer => {
  if (asked.questions.length === 0) return { kind: "dismissed" };
  return {
    kind: "replies",
    replies: asked.questions.map((question) => {
      const first = question.options[0];
      return first === undefined
        ? { kind: "words", words: "go on" }
        : { kind: "picked", labels: [first.label] };
    }),
  };
};

const untilTakenBack = async (
  opened: Opened,
  world: World,
  asked: Asked,
  last: ProgramEvent["kind"],
): Promise<void> => {
  let back = false;
  let event = await nextEvent(opened.events, world);
  while (event.kind !== last) {
    back = back || (event.kind === "ask-taken-back" && event.id === asked.id);
    event = await nextEvent(opened.events, world);
  }
  if (!back)
    fail(
      `the question ${asked.id} was still open at ${last}, and no event took it back first`,
    );
};

const KEEP_NOTE =
  "Keep the word marmalade and that the work is a contract check.";

const compactedBetweenTurns = async (
  bench: Bench,
  keep: string | null,
): Promise<void> => {
  const { world, program } = bench.subject;
  const opened = await launch(bench, bench.plan);
  const asked = await opened.running.compact(keep);
  if (!program.can().compact) {
    if (asked.kind !== "refused")
      fail(
        `a compaction the port does not advertise answered ${shown(asked)}, not refused`,
      );
    return;
  }
  if (asked.kind !== "taken")
    fail(`a compaction between turns was not taken: ${shown(asked)}`);
  const seen: ProgramEvent["kind"][] = [];
  while (!seen.includes("context-reset")) {
    const event = await nextEvent(opened.events, world);
    if (event.kind === "compaction-failed")
      fail("a compaction between turns failed");
    seen.push(event.kind);
  }
  if (!seen.includes("compacting"))
    fail(
      `a compaction reset the context without saying it was compacting: ${shown(seen)}`,
    );
  const first = await opened.running.deliver({
    text: THEN_STOP,
    mode: "prompt",
    attachments: [],
    pointed: [],
  });
  if (first.kind === "taken") return;
  if (first.kind !== "busy")
    fail(`a prompt after a compaction was refused: ${shown(first)}`);
  let event = await nextEvent(opened.events, world);
  while (event.kind !== "turn-ended")
    event = await nextEvent(opened.events, world);
  await prompted(opened, THEN_STOP);
};

export const programClauses: Readonly<
  Record<string, (bench: Bench) => Promise<void>>
> = {
  "a launch writes nothing into the working folder and carries the plan's guidance, naming where the tools are, and the plan's MCP server and hook":
    async (bench) => {
      const { plan } = bench;
      const { launched: seen } = await launch(bench, plan);
      const beside = await bench.subject.world.files.list(plan.cwd);
      if (!sameJson(beside, [`${plan.cwd}/${MARKER}`]))
        fail(
          `the launch wrote into the working folder, the person's worktree, not the run's folder: ${shown(beside)}`,
        );
      for (const item of plan.guidance.items) {
        if (!seen.guidance.includes(item))
          fail(`the launch's guidance lacks ${shown(item)}`);
      }
      if (seen.toolsAt.trim() === "")
        fail("the launch does not say where its MCP client puts Tend's tools");
      if (!seen.guidance.includes(seen.toolsAt))
        fail(
          `the guidance does not name where Tend's tools are: ${seen.toolsAt}`,
        );
      if (!sameHelper(seen.mcp, plan.mcp))
        fail(`the launch's MCP server is not the plan's: ${shown(seen.mcp)}`);
      const sameHook =
        seen.hook === null || plan.hook === null
          ? seen.hook === plan.hook
          : sameHelper(seen.hook, plan.hook);
      if (!sameHook)
        fail(`the launch's hook is not the plan's: ${shown(seen.hook)}`);
    },

  "the MCP server is the same on a relaunch after a turn that never started and on another route":
    async (bench) => {
      const { plan } = bench;
      const [, other] = bench.subject.routes;
      await launch(bench, plan);
      const again = await launch(bench, plan);
      if (!sameHelper(again.launched.mcp, plan.mcp))
        fail("a relaunch after a turn that never started lost the MCP server");
      const elsewhere = await launch(bench, { ...plan, route: other });
      if (!sameHelper(elsewhere.launched.mcp, plan.mcp))
        fail("another model or provider got another MCP server");
    },

  "a plan whose hook does not match how the program is gated is refused, and so is a fork it does not advertise":
    async (bench) => {
      const { plan } = bench;
      const can = bench.subject.program.can();
      await refusedAsInvalid(
        bench,
        { ...plan, hook: gated(can) ? null : hook() },
        "a plan whose hook does not match the program's was launched",
      );
      if (!can.fork) {
        const fork: LaunchPlan = {
          ...plan,
          resume: { kind: "fork", token: resumeToken("tend-contract") },
        };
        await refusedAsInvalid(
          bench,
          fork,
          "a fork was launched though the program does not advertise one",
        );
      }
    },

  "a command waiting on a hook that cannot reach the gate, blocking or answering the program's own ask, never runs":
    async (bench) => {
      const { world, program } = bench.subject;
      const blocking = gated(program.can());
      const opened = await launch(bench, bench.plan);
      await prompted(opened, RUN_A_COMMAND);
      const commands = new Map<string, string>();
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        const shell =
          event.kind === "item-opened" ? shellLine(event.what) : null;
        if (event.kind === "item-opened" && shell !== null)
          commands.set(event.item, shell);
        const line =
          event.kind === "item-closed" && event.outcome.kind === "done"
            ? commands.get(event.item)
            : undefined;
        if (blocking && line !== undefined)
          fail(`\`${line}\` ran though the hook could not reach the gate`);
        event = await nextEvent(opened.events, world);
      }
      if (blocking && commands.size === 0)
        fail("the program was asked to run a command and reported none");
    },

  "a command that ran and reported an error closes failed, never done, and blocked only where a gate kept it from running":
    async (bench) => {
      const { world, program } = bench.subject;
      const kept = gated(program.can());
      const opened = await launch(bench, bench.plan);
      await prompted(opened, FAIL_A_COMMAND);
      const failing = new Set<string>();
      const outcomes: ItemOutcome[] = [];
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        if (event.kind === "item-opened" && shellLine(event.what) === FAILING)
          failing.add(event.item);
        if (event.kind === "item-closed" && failing.has(event.item))
          outcomes.push(event.outcome);
        event = await nextEvent(opened.events, world);
      }
      if (outcomes.length === 0)
        fail(
          `the program was asked to run \`${FAILING}\` and closed no such command`,
        );
      for (const outcome of outcomes) {
        if (outcome.kind === "done")
          fail(`\`${FAILING}\` exits non-zero, but its command closed done`);
        if (outcome.kind === "blocked" && !kept)
          fail(
            `\`${FAILING}\` closed blocked, though nothing gates the program: ${outcome.why}`,
          );
      }
    },

  "a stop mid-turn ends the turn and not the program, and a stop between turns says nothing was running":
    async (bench) => {
      const { world } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, RUN_A_COMMAND);
      const started = await nextEvent(opened.events, world);
      if (started.kind !== "turn-started")
        fail(`a prompt's turn did not start first: ${shown(started)}`);
      const stopped = await opened.running.stop();
      if (stopped.kind !== "accepted")
        fail(
          `a stop mid-turn did not say it interrupted the turn: ${shown(stopped)}`,
        );
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        if (event.kind === "exited")
          fail("a stop ended the program, not its turn");
        event = await nextEvent(opened.events, world);
      }
      const between = await opened.running.stop();
      if (between.kind !== "nothing-running")
        fail(`a stop between turns said it interrupted one: ${shown(between)}`);
      await prompted(opened, RUN_A_COMMAND);
    },

  "a stop while its run waits on the person ends that run at once, and nothing steered into the run runs, then or after":
    async (bench) => {
      const { world, program } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "asked") {
        if (event.kind === "turn-ended")
          fail("the program ended its turn before it asked the person");
        event = await nextEvent(opened.events, world);
      }
      for (const text of program.can().steer ? [STEERED, STEERED] : []) {
        const steered = await opened.running.deliver({
          text,
          mode: "steer",
          attachments: [],
          pointed: [],
        });
        if (steered.kind !== "taken")
          fail(
            `a message steered into a running turn was not taken: ${shown(steered)}`,
          );
      }
      const stopped = await opened.running.stop();
      if (stopped.kind !== "accepted")
        fail(
          `a stop while the program waited on the person did not stop its turn: ${shown(stopped)}`,
        );
      event = await eventWithin(opened.events, world, STOP_GRACE_MS);
      while (event.kind !== "turn-ended") {
        if (shown(event).includes(STEERED_WORD))
          fail(
            `a message steered into the stopped run ran in it: ${shown(event)}`,
          );
        event = await eventWithin(opened.events, world, STOP_GRACE_MS);
      }
      await prompted(opened, THEN_STOP);
      event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        if (shown(event).includes(STEERED_WORD))
          fail(
            `a message steered into the stopped run ran after it: ${shown(event)}`,
          );
        event = await nextEvent(opened.events, world);
      }
    },

  "a stop that meets a steer still being handed over ends the run once, and the steer runs neither in it nor after it":
    async (bench) => {
      const { world, program } = bench.subject;
      if (!program.can().steer) return;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      await askedOf(opened, world);
      const handed = opened.running.deliver({
        text: STEERED,
        mode: "steer",
        attachments: [],
        pointed: [],
      });
      const stopped = await opened.running.stop();
      const late = await opened.running.deliver({
        text: STEERED,
        mode: "steer",
        attachments: [],
        pointed: [],
      });
      await handed;
      if (stopped.kind !== "accepted")
        fail(
          `a stop while the program waited on the person did not stop its turn: ${shown(stopped)}`,
        );
      if (late.kind === "taken")
        fail("a message steered after the stop was taken into the stopped run");
      let event = await eventWithin(opened.events, world, STOP_GRACE_MS);
      while (event.kind !== "turn-ended") {
        if (shown(event).includes(STEERED_WORD))
          fail(
            `a message steered as the run stopped ran in it: ${shown(event)}`,
          );
        event = await eventWithin(opened.events, world, STOP_GRACE_MS);
      }
      await prompted(opened, THEN_STOP);
      let starts = 0;
      event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        if (event.kind === "turn-started" || event.kind === "own-turn-started")
          starts += 1;
        if (event.kind === "steered-in" || shown(event).includes(STEERED_WORD))
          fail(
            `a message steered as the run stopped ran after it: ${shown(event)}`,
          );
        event = await nextEvent(opened.events, world);
      }
      if (starts !== 1)
        fail(`the prompt after the stop started ${starts} turns, not one`);
    },

  "a message steered into a running turn is read once in that run, which ends once, and the next prompt is taken":
    async (bench) => {
      const { world, program } = bench.subject;
      if (!program.can().steer) return;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      const asked = await askedOf(opened, world);
      const steered = await opened.running.deliver({
        text: STEERED,
        mode: "steer",
        attachments: [],
        pointed: [],
      });
      if (steered.kind !== "taken")
        fail(
          `a message steered into a running turn was not taken: ${shown(steered)}`,
        );
      const answered = await opened.running.answer(
        asked.id,
        fittingAnswer(asked),
      );
      if (answered.kind !== "taken")
        fail(
          `an answer that fits the question was not taken: ${shown(answered)}`,
        );
      let read = 0;
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        if (event.kind === "exited")
          fail("the program ended while a steered message waited");
        if (event.kind === "turn-started" || event.kind === "own-turn-started")
          fail("a steered message started a turn of its own");
        if (event.kind === "steered-in") read += 1;
        event = await nextEvent(opened.events, world);
      }
      if (read !== 1)
        fail(
          `a message steered into the run was said read ${read} times, not once`,
        );
      await prompted(opened, THEN_STOP);
    },

  "asked for its models, it lists each once with a name and a default effort among its own levels, or says why it has none":
    async (bench) => {
      const { program, world } = bench.subject;
      const end = new AbortController();
      bench.ends.push(end);
      const timer = new AbortController();
      const late = sleep(world.clock, WAIT_MS, timer.signal).then(
        () => null,
        () => null,
      );
      const answer = await Promise.race([program.models(end.signal), late]);
      timer.abort();
      if (answer === null)
        return fail(`no answer about its models within ${WAIT_MS / 1000} s`);
      const fault = answerFault(answer);
      if (fault !== null)
        fail(`its answer about its models is not one Tend keeps: ${fault}`);
    },

  "a compaction between turns is compacting, then a reset context, and the next prompt is taken; a program that cannot compact refuses it":
    (bench) => compactedBetweenTurns(bench, null),

  "a compaction between turns with a note of what to keep is taken as one without: compacting, then a reset context, and the next prompt is taken":
    (bench) => compactedBetweenTurns(bench, KEEP_NOTE),

  "a delivery mode mid-turn is taken exactly when the port advertises it":
    async (bench) => {
      const { world, program } = bench.subject;
      const can = program.can();
      const opened = await launch(bench, bench.plan);
      await prompted(opened, RUN_A_COMMAND);
      const started = await nextEvent(opened.events, world);
      if (started.kind !== "turn-started")
        fail(`a prompt's turn did not start first: ${shown(started)}`);
      const modes: readonly (readonly [Mode, boolean])[] = [
        ["steer", can.steer],
        ["queue", can.queue],
        ["followUp", can.followUp],
      ];
      for (const [mode, advertised] of modes) {
        const delivery: Delivery = {
          text: THEN_STOP,
          mode,
          attachments: [],
          pointed: [],
        };
        const answered = await opened.running.deliver(delivery);
        if (advertised && answered.kind !== "taken")
          fail(
            `${mode} is advertised, but one mid-turn was refused: ${shown(answered)}`,
          );
        const unsupported =
          answered.kind === "unsupported" && answered.mode === mode;
        if (!advertised && !unsupported)
          fail(
            `a ${mode} the port does not advertise answered ${shown(answered)}, not unsupported`,
          );
      }
    },

  "a reply's thinking and words grow while their item is open, and a command it runs gives its arguments and its output before it closes":
    async (bench) => {
      const { world } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, RUN_A_COMMAND);
      const open = new Map<string, ItemKind>();
      const said = new Map<string, number>();
      const asked = new Set<string>();
      const answered = new Set<string>();
      const closed: [string, ItemKind][] = [];
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended") {
        const item = itemOf(event);
        if (event.kind === "item-opened") open.set(event.item, event.what);
        else if (item !== null && !open.has(item))
          fail(`${shown(event)} names an item that is not open`);
        if (event.kind === "text-delta")
          said.set(event.item, (said.get(event.item) ?? 0) + event.text.length);
        if (event.kind === "tool-input") asked.add(event.item);
        if (event.kind === "tool-output") answered.add(event.item);
        if (event.kind === "item-closed") {
          closed.push([event.item, open.get(event.item)!]);
          open.delete(event.item);
        }
        event = await nextEvent(opened.events, world);
      }
      const of = (kind: ItemKind["kind"]): readonly string[] =>
        closed.flatMap(([item, what]) => (what.kind === kind ? [item] : []));
      if (of("thinking").every((item) => (said.get(item) ?? 0) === 0))
        fail("the reply's thinking said nothing before it closed");
      if (of("message").every((item) => (said.get(item) ?? 0) === 0))
        fail("the reply's words said nothing before they closed");
      const commands = closed.flatMap(([item, what]) =>
        shellLine(what) === null ? [] : [item],
      );
      if (commands.length === 0)
        fail("the program was asked to run a command and closed none");
      for (const item of commands) {
        if (!asked.has(item))
          fail(`command ${item} closed without its arguments`);
        if (!answered.has(item))
          fail(`command ${item} closed without its output`);
      }
    },

  "a question the program asks is answered once: a second answer, and one to an id it never raised, are refused in words":
    async (bench) => {
      const { world } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      const asked = await askedOf(opened, world);
      if (asked.id.trim() === "")
        fail("a question came with no id to answer it by");
      const answer = fittingAnswer(asked);
      const first = await opened.running.answer(asked.id, answer);
      if (first.kind !== "taken")
        fail(`an answer that fits the question was not taken: ${shown(first)}`);
      for (const [why, again] of [
        ["a second answer", await opened.running.answer(asked.id, answer)],
        [
          "an answer to an id never raised",
          await opened.running.answer(askedId("tend-contract-never"), answer),
        ],
      ] as const) {
        if (again.kind === "taken") fail(`${why} was taken`);
        const said = again.kind === "taken" ? "" : again.why;
        if (said.trim() === "") fail(`${why} was refused without saying why`);
      }
      let event = await nextEvent(opened.events, world);
      while (event.kind !== "turn-ended")
        event = await nextEvent(opened.events, world);
    },

  "a question still open when a stop returns is taken back by an event before the turn ends, and an answer then is refused":
    async (bench) => {
      const { world } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      const asked = await askedOf(opened, world);
      const stopped = await opened.running.stop();
      if (stopped.kind !== "accepted")
        fail(
          `a stop while the program waited on the person did not stop its turn: ${shown(stopped)}`,
        );
      await untilTakenBack(opened, world, asked, "turn-ended");
      const late = await opened.running.answer(asked.id, fittingAnswer(asked));
      if (late.kind === "taken")
        fail("an answer to a question taken back was taken");
    },

  "a question still open when the program exits is taken back by an event first":
    async (bench) => {
      const { world } = bench.subject;
      const opened = await launch(bench, bench.plan);
      await prompted(opened, ASK_THE_PERSON);
      const asked = await askedOf(opened, world);
      opened.end.abort();
      let back = false;
      let got = await opened.events.next();
      while (got.done !== true && got.value.kind !== "exited") {
        back =
          back ||
          (got.value.kind === "ask-taken-back" && got.value.id === asked.id);
        got = await opened.events.next();
      }
      if (!back)
        fail(
          `the question ${asked.id} was still open when the program ended, and no event took it back first`,
        );
    },
};

const within = async (
  subject: ProgramSubject,
  run: (bench: Bench) => Promise<void>,
): Promise<void> => {
  const [first, other] = subject.routes;
  if (sameRoute(first, other))
    fail(
      "the suite needs two routes to tell an MCP server that follows the route",
    );
  const root = `${subject.base}/tend-contract-${subject.world.ids.mint()}`;
  await subject.world.files.createDirAll(`${root}/work`);
  await subject.world.files.createDirAll(`${root}/run`);
  await subject.world.files.writeAtomic(
    `${root}/work/${MARKER}`,
    new Uint8Array(),
  );
  const bench: Bench = {
    subject,
    plan: planIn(subject.program, first, root),
    ends: [],
  };
  try {
    await run(bench);
  } finally {
    for (const end of bench.ends) end.abort();
    await subject.world.files.remove(root);
  }
};

export const checkProgram = (subject: ProgramSubject): Promise<void> =>
  within(subject, async (bench) => {
    for (const clause of Object.values(programClauses)) await clause(bench);
  });

export const programContract = (
  adapter: string,
  make: () => ProgramSubject,
): void => {
  describe(`${adapter} keeps the program port`, () => {
    for (const [name, clause] of Object.entries(programClauses)) {
      test.concurrent(name, () => within(make(), clause), WAIT_MS * 2);
    }
  });
};

export const checkTranslation = (
  program: Program,
  recording: Recording,
): void => {
  const messages = received(recording);
  const read = messages.map((message) => program.translate(message));
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at]!;
    if (!sameJson(program.translate(message), read[at]))
      fail(
        `the port read ${message} differently a second time, after other messages`,
      );
    for (const item of read[at]!.flatMap((event) => itemOf(event) ?? [])) {
      if (!message.includes(item))
        fail(`the port named an item, ${item}, that ${message} does not`);
    }
  }
};
