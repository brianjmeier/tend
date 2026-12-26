import {
  questionsOf,
  type AskVersion,
  type Call,
  type Question,
  type SharedMap,
} from "./ask";
import type { CallId } from "./ids";

export const onMap = (one: Call, map: SharedMap): boolean =>
  one.askedBy === "tendy" &&
  one.wants.kind === "answer" &&
  one.map?.garden === map.garden &&
  one.map.name === map.name;

export const MAP_CHANGED =
  "This question map changed. Review the current questions before answering.";

export const mapRefusal = (
  map: SharedMap,
  open: readonly Call[],
  own?: CallId,
): string | null => {
  if (map.name.trim() === "" || map.name.includes("\n"))
    return "Give the map a shared name on one line.";
  const after = map.after;
  if (after === null) return null;
  const parent = open.find((one) => one.id === after.ask && onMap(one, map));
  if (parent === undefined || parent.version !== after.version)
    return "Use an open ask and its current version on this map from garden.peers.";
  const question = questionsOf(parent)[after.question - 1];
  if (
    !Number.isSafeInteger(after.question) ||
    question === undefined ||
    after.option.trim() === "" ||
    question.options.filter((one) => one.label === after.option).length !== 1
  )
    return "Give after the question number counting from 1 and one exact option label from garden.peers.";
  const visited = new Set<CallId>();
  let next: Call | undefined = parent;
  while (next !== undefined) {
    if (next.id === own || visited.has(next.id))
      return "A question cannot depend on itself, even through another Tendy.";
    visited.add(next.id);
    const id: CallId | undefined = next.map?.after?.ask;
    next = id === undefined ? undefined : open.find((one) => one.id === id);
  }
  return null;
};

export type MappedAsk = {
  readonly call: Call;
  readonly offset: number;
  readonly count: number;
  /** Indexes in the combined map, from the first decision to the immediate parent. */
  readonly dependencies: readonly number[];
};

export type SharedQuestions = {
  readonly members: readonly MappedAsk[];
  readonly together: readonly AskVersion[];
  readonly questions: readonly Question[];
};

// Each Tendy numbers its own questions. On the card the questions follow
// their parents, in the same order for every viewer and the daemon.
export const sharedQuestions = (
  map: SharedMap,
  open: readonly Call[],
): SharedQuestions | null => {
  const pending = open
    .filter((one) => onMap(one, map))
    .sort((a, b) =>
      a.raisedAt === b.raisedAt
        ? a.id < b.id
          ? -1
          : 1
        : a.raisedAt < b.raisedAt
          ? -1
          : 1,
    );
  const offsets = new Map<CallId, number>();
  const questions: Question[] = [];
  const members: MappedAsk[] = [];
  while (pending.length > 0) {
    const at = pending.findIndex(
      (one) => one.map!.after === null || offsets.has(one.map!.after!.ask),
    );
    if (at === -1) return null;
    const call = pending.splice(at, 1)[0]!;
    const after = call.map!.after;
    const offset = questions.length;
    const parent =
      after === null ? null : offsets.get(after.ask)! + after.question - 1;
    const dependencies: number[] = [];
    // Follow the actual question edges, including conditions within a peer's
    // ask. Other questions in that same ask need not affect this branch.
    let previous = offset;
    let step = parent;
    while (step !== null) {
      if (step >= previous || questions[step] === undefined) return null;
      dependencies.push(step);
      previous = step;
      const earlier = questions[step]!.when;
      step = earlier === undefined ? null : earlier.question - 1;
    }
    offsets.set(call.id, offset);
    const local = questionsOf(call);
    members.push({
      call,
      offset,
      count: local.length,
      dependencies: dependencies.reverse(),
    });
    for (const one of local) {
      const when =
        one.when !== undefined
          ? { ...one.when, question: offset + one.when.question }
          : after === null
            ? undefined
            : {
                question: offsets.get(after.ask)! + after.question,
                option: after.option,
              };
      questions.push(when === undefined ? one : { ...one, when });
    }
  }
  return {
    questions,
    members,
    together: members.map(({ call }) => ({
      ask: call.id,
      version: call.version,
    })),
  };
};
