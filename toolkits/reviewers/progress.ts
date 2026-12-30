import { list, struct, text, words, type Decoder } from "tend";

export const STEPS = [
  "Understand the change",
  "Exercise the changed behavior",
  "Mutation testing",
  "Security boundaries",
  "Independent security review",
  "Leanness review",
  "Architecture and project fit",
  "Write the review",
] as const;

const OUTCOMES = ["skipped", "stopped", "not rerun"] as const;
export const STATES = ["started", "done", ...OUTCOMES, "experiment"] as const;

type Outcome = (typeof OUTCOMES)[number];
type Name = (typeof STEPS)[number];
type Step = {
  readonly name: Name;
  readonly state: "todo" | "started" | "done" | Outcome;
  readonly line: string;
};
type Experiment = { readonly step: Name; readonly line: string };
export type Run = {
  readonly steps: readonly Step[];
  readonly experiments: readonly Experiment[];
};
export type Update = {
  readonly step: string;
  readonly state: (typeof STATES)[number];
  readonly line: string;
};

const WRITING = STEPS[7];
const LINE_CAP = 200;
const EXPERIMENTS = 40 - STEPS.length;

export const EMPTY: Run = {
  steps: STEPS.map((name) => ({ name, state: "todo", line: "" })),
  experiments: [],
};

const capped = (line: string): string => {
  const chars = [...line];
  return chars.length <= LINE_CAP
    ? line
    : `${chars
        .slice(0, LINE_CAP - 1)
        .join("")
        .trimEnd()}…`;
};

const plain = (line: string): string =>
  line.replace(/\s+/g, " ").trim().replaceAll("<", "&lt;");

const PRIVATE =
  /^changes[.!]?$|\b(?:lgtm|findings?|verdicts?|approv(?:e[ds]?|ing|al)|request(?:s|ed|ing)?[ _-]+changes|changes[ _-]+requested)\b/i;
const NEEDS_REASON = /^(?:stopped|not rerun|skipped)\s*[:,—-]?$/i;

const refusal = (line: string): string | null => {
  if (line.length === 0) return "Say what you checked or what happened.";
  if (PRIVATE.test(line))
    return "Keep findings and the verdict for review.post. Report only what you checked and how the check went.";
  if (NEEDS_REASON.test(line))
    return "Say why the check stopped or was skipped.";
  return null;
};

const saved = struct<Run>({
  steps: list(
    struct<Step>({
      name: words(STEPS),
      state: words(["todo", "started", "done", ...OUTCOMES]),
      line: text,
    }),
  ),
  experiments: list(struct<Experiment>({ step: words(STEPS), line: text })),
});

const valid = (line: string): boolean =>
  line === plain(line) &&
  [...line].length <= LINE_CAP &&
  refusal(line) === null;

const OUTCOME = /^(skipped|stopped|not rerun)\s*[:,—-]\s*(?=\S)/i;
const UNCHANGED = /^unchanged (?=since .)/i;

const settled = (step: Step): Step => {
  if (step.state === "todo" || step.state === "started") return step;
  const [prefix, named] = OUTCOME.exec(step.line) ?? [];
  if (prefix !== undefined)
    return {
      ...step,
      state:
        step.state === "done" ? (named!.toLowerCase() as Outcome) : step.state,
      line: step.line.slice(prefix.length),
    };
  return step.state === "done" && UNCHANGED.test(step.line)
    ? {
        ...step,
        state: "not rerun",
        line: capped(step.line.replace(UNCHANGED, "nothing changed ")),
      }
    : step;
};

const isEnded = ({ state }: Step): boolean =>
  state !== "todo" && state !== "started";

export const run: Decoder<Run> = {
  decode: (value, where, refuse) => {
    const kept = saved.decode(value, where, refuse);
    const read = { ...kept, steps: kept.steps.map(settled) };
    const matches = read.steps.every(
      (step, at) =>
        step.name === STEPS[at] &&
        (step.line === ""
          ? !isEnded(step)
          : step.state !== "todo" && valid(step.line)),
    );
    if (read.steps.length !== STEPS.length || !matches)
      return refuse(`${where} must hold the eight review steps in order`);
    if (
      read.experiments.length > EXPERIMENTS ||
      !read.experiments.every((one) => valid(one.line))
    )
      return refuse(`${where} holds invalid review experiments`);
    return read;
  },
};

const EXERCISING = STEPS[1];

const UNRUN_WORDS =
  /^(?:skipped|stopped|unchanged|unable|failed to run|no (?:way|need) to run|not[ -](?:re-?)?(?:run|tested|exercised)|(?:i |we )?(?:could|can|did|was|were)(?: ?not|n['’]t) (?:be )?(?:re-?)?(?:run|start|test|exercise)|cannot)\b/i;

const UNRUN =
  'State "done" is for behavior you ran. Report it again with state "skipped", "stopped" or "not rerun", and why.';

const withStep = (before: Run, step: Step): Run => ({
  ...before,
  steps: before.steps.map((one) => (one.name === step.name ? step : one)),
});

export const update = (before: Run, input: Update): Run | string => {
  const name = STEPS.find(
    (step) => step.toLowerCase() === input.step.trim().toLowerCase(),
  );
  if (name === undefined)
    return `Choose a review step from ${STEPS.join(", ")}.`;
  const said = plain(input.line);
  const why = refusal(said);
  if (why !== null) return why;
  const state = input.state;
  if (
    state === "done" &&
    name === EXERCISING &&
    UNRUN_WORDS.test(said) &&
    !OUTCOME.test(said)
  )
    return UNRUN;
  const line = capped(said);
  if (state === "experiment") {
    const steps = before.steps.map((step): Step =>
      step.name === name && step.state === "todo"
        ? { ...step, state: "started" }
        : step,
    );
    return {
      steps,
      experiments: [...before.experiments, { step: name, line }].slice(
        -EXPERIMENTS,
      ),
    };
  }
  const step = settled({ name, state, line });
  return refusal(step.line) ?? withStep(before, step);
};

const checked = ({ name, state, line }: Step): string => {
  if (state === "stopped") return `${name} stopped: ${line}`;
  return line === "" ? name : `${name}: ${line}`;
};

const shown = (step: Step): boolean =>
  step.state !== "todo" && !(step.name === WRITING && isEnded(step));

const earlier = (step: Step): { why: string; name: string } => {
  const clean = step.line.replace(/[.\s]+$/, "");
  const note = /^(.+?)\s+\(([^()]+)\)$/.exec(clean);
  const name = step.name.charAt(0).toLowerCase() + step.name.slice(1);
  return note === null
    ? { why: clean, name }
    : { why: note[1]!, name: `${name} (${note[2]})` };
};

export const linesOf = (current: Run): string[] => {
  const groups = new Map<string, string[]>();
  const lines: string[] = [];
  for (const step of current.steps.filter(shown)) {
    if (step.state !== "skipped" && step.state !== "not rerun") {
      lines.push(
        checked(step),
        ...current.experiments
          .filter((one) => one.step === step.name)
          .map((one) => one.line),
      );
    } else {
      const { why, name } = earlier(step);
      groups.set(why, [...(groups.get(why) ?? []), name]);
    }
  }
  for (const [why, names] of groups)
    lines.push(`Not rerun, ${why}: ${names.join(", ")}.`);
  return lines.map(capped);
};

export const isExercised = ({ steps }: Run): boolean =>
  ["done", "skipped"].includes(steps[1]!.state);

export const pending = (current: Run): string[] =>
  current.steps
    .filter((step) => step.name !== WRITING && !isEnded(step))
    .map((step) => step.name);

export const tally = (
  current: Run,
): { done: number; of: number; words: string } => {
  const active =
    current.steps.find((step) => step.state === "started") ??
    current.steps.find((step) => step.state === "todo");
  return {
    done: current.steps.filter(isEnded).length,
    of: current.steps.length,
    words: active?.name ?? "Review complete",
  };
};
