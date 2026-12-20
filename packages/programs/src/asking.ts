import type {
  AskAnswer,
  Asked,
  AskedId,
  AskedQuestion,
  AskTaken,
  ProgramEvent,
  Reply,
  TakenBack,
} from "./index";

export type Held<S> = { readonly asked: Asked; readonly spelling: S };

export type Book<S> = {
  raise(asked: Asked, spelling: S): ProgramEvent;
  held(id: AskedId): Held<S> | null;
  answered(id: AskedId): void;
  back(id: AskedId, because: TakenBack): readonly ProgramEvent[];
  backAll(because: TakenBack): readonly ProgramEvent[];
  open(): readonly Held<S>[];
};

export const book = <S>(): Book<S> => {
  const open = new Map<AskedId, Held<S>>();
  const back = (id: AskedId, because: TakenBack): readonly ProgramEvent[] =>
    open.delete(id) ? [{ kind: "ask-taken-back", id, because }] : [];
  return {
    raise: (asked, spelling) => {
      open.set(asked.id, { asked, spelling });
      return { kind: "asked", asked };
    },
    held: (id) => open.get(id) ?? null,
    answered: (id) => {
      open.delete(id);
    },
    back,
    backAll: (because) => [...open.keys()].flatMap((id) => back(id, because)),
    open: () => [...open.values()],
  };
};

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const replyRefusal = (question: AskedQuestion, reply: Reply): string | null => {
  const named = JSON.stringify(question.words);
  if (reply.kind === "words") {
    if (question.ownWords === "none")
      return `${named} takes one of its options, not your own words`;
    return reply.words.trim() === ""
      ? `${named} takes words, and none were given`
      : null;
  }
  if (reply.labels.length === 0)
    return `${named} takes ${question.several ? "at least one" : "one"} of its options`;
  if (!question.several && reply.labels.length > 1)
    return `${named} takes one option, not ${reply.labels.length}`;
  if (new Set(reply.labels).size !== reply.labels.length)
    return `${named} was given the same option twice`;
  const stray = reply.labels.find(
    (label) => !question.options.some((option) => option.label === label),
  );
  if (stray === undefined) return null;
  return `${JSON.stringify(stray)} is not an option of ${named}: pick ${question.options.map((option) => option.label).join(", ")}`;
};

export const answerRefusal = (
  asked: Asked,
  answer: AskAnswer,
): string | null => {
  if (answer.kind === "dismissed") return null;
  const count = asked.questions.length;
  if (count === 0)
    return "this question cannot be shown, so it can only be dismissed";
  if (answer.replies.length !== count)
    return `it asks ${plural(count, "question", "questions")}, so it takes ${plural(count, "reply", "replies")}, not ${answer.replies.length}`;
  return (
    asked.questions
      .map((question, at) => replyRefusal(question, answer.replies[at]!))
      .find((why) => why !== null) ?? null
  );
};

export const notWaiting = (who: string, id: AskedId): AskTaken => ({
  kind: "not-waiting",
  why: `${who} no longer waits on the question ${id}`,
});

export type Spoken =
  | { readonly kind: "spoken"; readonly frames: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

export const answeredWith = async <S>(
  who: string,
  asks: Book<S>,
  id: AskedId,
  answer: AskAnswer,
  spell: (held: Held<S>, answer: AskAnswer) => Spoken,
  write: (frames: readonly string[]) => Promise<boolean>,
): Promise<AskTaken> => {
  const held = asks.held(id);
  if (held === null) return notWaiting(who, id);
  const wrong = answerRefusal(held.asked, answer);
  if (wrong !== null) return { kind: "refused", why: wrong };
  const spoken = spell(held, answer);
  if (spoken.kind === "refused") return { kind: "refused", why: spoken.why };
  asks.answered(id);
  if (await write(spoken.frames)) return { kind: "taken" };
  return notWaiting(who, id);
};

export const wordsOf = (reply: Reply): string =>
  reply.kind === "words" ? reply.words : reply.labels.join(", ");

export const pickedOne = (reply: Reply): string | null =>
  reply.kind === "picked" && reply.labels.length === 1
    ? reply.labels[0]!
    : null;
