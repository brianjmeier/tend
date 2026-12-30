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

type Name = (typeof STEPS)[number];
type Step = {
  readonly name: Name;
  readonly state: "todo" | "started" | "done";
  readonly line: string;
};
type Experiment = { readonly step: Name; readonly line: string };
export type Run = {
  readonly steps: readonly Step[];
  readonly experiments: readonly Experiment[];
};
export type Update = {
  readonly step: string;
  readonly state: "started" | "done" | "experiment";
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
      state: words(["todo", "started", "done"]),
      line: text,
    }),
  ),
  experiments: list(struct<Experiment>({ step: words(STEPS), line: text })),
});

const valid = (line: string): boolean =>
  line === plain(line) &&
  [...line].length <= LINE_CAP &&
  refusal(line) === null;

export const run: Decoder<Run> = {
  decode: (value, where, refuse) => {
    const read = saved.decode(value, where, refuse);
    const matches = read.steps.every(
      (step, at) =>
        step.name === STEPS[at] &&
        (step.line === ""
          ? step.state !== "done"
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

export const update = (before: Run, input: Update): Run | string => {
  const name = STEPS.find(
    (step) => step.toLowerCase() === input.step.trim().toLowerCase(),
  );
  if (name === undefined)
    return `Choose a review step from ${STEPS.join(", ")}.`;
  const said = plain(input.line);
  const why = refusal(said);
  if (why !== null) return why;
  const line = capped(said);
  const state = input.state;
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
  return {
    ...before,
    steps: before.steps.map((step) =>
      step.name === name ? { name, state, line } : step,
    ),
  };
};

const NOT_RERUN = /^(?:skipped|not rerun)\s*[:,—-]\s*(.+)$/i;
const UNCHANGED = /^unchanged (since .+)$/i;
const STOPPED = /^stopped\s*[:,—-]\s*(.+)$/i;

const skipped = (step: Step): string | null => {
  if (step.state !== "done") return null;
  const unchanged = UNCHANGED.exec(step.line);
  return unchanged === null
    ? (NOT_RERUN.exec(step.line)?.[1] ?? null)
    : `nothing changed ${unchanged[1]}`;
};

const checked = (step: Step): string => {
  const stopped = step.state === "done" ? STOPPED.exec(step.line) : null;
  if (stopped !== null) return `${step.name} stopped: ${stopped[1]}`;
  return step.line === "" ? step.name : `${step.name}: ${step.line}`;
};

const shown = (step: Step): boolean =>
  step.state !== "todo" && !(step.name === WRITING && step.state === "done");

const earlier = (reason: string, step: Step): { why: string; name: string } => {
  const clean = reason.replace(/[.\s]+$/, "");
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
    const reason = skipped(step);
    if (reason === null) {
      lines.push(
        checked(step),
        ...current.experiments
          .filter((one) => one.step === step.name)
          .map((one) => one.line),
      );
    } else {
      const { why, name } = earlier(reason, step);
      groups.set(why, [...(groups.get(why) ?? []), name]);
    }
  }
  for (const [why, names] of groups)
    lines.push(`Not rerun, ${why}: ${names.join(", ")}.`);
  return lines.map(capped);
};

export const isExercised = (current: Run): boolean => {
  const { state, line } = current.steps[1]!;
  return (
    state === "done" &&
    !STOPPED.test(line) &&
    !UNCHANGED.test(line) &&
    !/^not rerun/i.test(line)
  );
};

export const pending = (current: Run): string[] =>
  current.steps
    .filter((step) => step.name !== WRITING && step.state !== "done")
    .map((step) => step.name);

export const tally = (
  current: Run,
): { done: number; of: number; words: string } => {
  const active =
    current.steps.find((step) => step.state === "started") ??
    current.steps.find((step) => step.state === "todo");
  return {
    done: current.steps.filter((step) => step.state === "done").length,
    of: current.steps.length,
    words: active?.name ?? "Review complete",
  };
};
