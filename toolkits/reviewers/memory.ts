import {
  decodeWith,
  list,
  struct,
  text,
  whole,
  thrownWords,
  refused,
  type Answer,
  type Json,
  type Tend,
  type Stored,
  type TendyId,
} from "tend";

export type Memory = {
  readonly about: string;
  readonly words: string;
  readonly paths: readonly string[];
};
type Request = Memory & { readonly operationId: string };
type Queue = {
  readonly stream: string;
  readonly next: number;
  readonly pending: readonly Request[];
};
const queue = struct<Queue>({
  stream: text,
  next: whole,
  pending: list(
    struct<Request>({
      operationId: text,
      about: text,
      words: text,
      paths: list(text),
    }),
  ),
});
const keyOf = (reviewer: TendyId) => JSON.stringify(["memory", 1, reviewer]);
const id = (stream: string, sequence: number) => `seq/${stream}/${sequence}`;

function read(raw: Json): Queue {
  const found = decodeWith(queue, raw);
  if (
    found.kind === "refused" ||
    !Number.isSafeInteger(found.value.next) ||
    found.value.next <= found.value.pending.length ||
    !found.value.pending.every(
      (request, i, all) =>
        request.operationId ===
        id(found.value.stream, found.value.next - all.length + i),
    )
  )
    throw Error("The reviewer's pending memories are unreadable.");
  return found.value;
}

export function queuedMemory(
  tend: Tend,
  stored: Stored,
  reviewer: TendyId,
  memory: Memory,
): readonly [string, Json] {
  const outbox = keyOf(reviewer);
  const raw = stored.get(outbox);
  const was: Queue =
    raw === null
      ? { stream: tend.world.ids.mint(), next: 1, pending: [] }
      : read(raw);
  if (was.next >= Number.MAX_SAFE_INTEGER)
    throw Error("The reviewer's memory sequence is exhausted.");
  const request = { ...memory, operationId: id(was.stream, was.next) };
  return [
    outbox,
    {
      stream: was.stream,
      next: was.next + 1,
      pending: [...was.pending, request],
    },
  ];
}

export async function recordWithMemory(
  tend: Tend,
  reviewer: TendyId,
  key: string,
  decide: (raw: Json | null, changes: Map<string, Json>) => Json | null,
  memory: Memory,
  answer: Answer,
): Promise<Answer> {
  let accepted = false;
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const decision = decide(stored.get(key), changes);
    if (decision === null) return new Map();
    accepted = true;
    return changes
      .set(key, decision)
      .set(...queuedMemory(tend, stored, reviewer, memory));
  });
  if (written.kind !== "written")
    return refused(
      "unreachable",
      "The local decision and pending memory could not be confirmed.",
    );
  return accepted
    ? answer
    : refused("gone", "This review is no longer awaiting that decision.");
}

export async function sendMemories(
  tend: Tend,
  reviewer: TendyId,
): Promise<Answer | null> {
  try {
    return await deliver(tend, reviewer);
  } catch (error) {
    return refused(
      "unreachable",
      `Could not confirm the review memory. ${thrownWords(error)}`,
    );
  }
}

async function deliver(tend: Tend, reviewer: TendyId): Promise<Answer | null> {
  const key = keyOf(reviewer);
  const raw = await tend.store.get(key);
  if (raw === null) return null;
  for (const request of read(raw).pending) {
    const result = await tend.call("memory.keep", request);
    if (
      result.kind !== "done" ||
      typeof result.done["kept"] !== "string" ||
      !result.done["kept"] ||
      (result.done["fell"] !== 0 && result.done["fell"] !== 1)
    )
      return result.kind === "refused"
        ? result
        : refused(
            "unreachable",
            "The review memory has no confirmed receipt yet.",
          );
    let removed = false;
    const written = await tend.store.update(key, (current) => {
      if (current === null) return null;
      const state = read(current);
      if (state.pending[0]?.operationId !== request.operationId) return current;
      removed = true;
      return { ...state, pending: state.pending.slice(1) };
    });
    if (written.kind !== "written")
      return refused(
        "unreachable",
        "The review memory receipt could not be acknowledged.",
      );
    if (!removed) return null;
  }
  return null;
}
