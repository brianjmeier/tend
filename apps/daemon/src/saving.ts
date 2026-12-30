import {
  MAX_SAVE_BYTES,
  readProposal,
  type LockReview,
  type LockedListener,
  saveKey,
  savePaths,
  SAVE_REVIEW,
  type Answer,
  type Call,
  type SaveAsked,
  type SaveEdit,
  type SaveDraft,
  type SaveReview,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { staticNote } from "../../../packages/kit/src/index";
import { mediaIn } from "../../../packages/kit/src/media";
import { done, refused } from "../../../packages/tend/src/answers";
import type { Store } from "../../../packages/tend/src/tend";
import {
  hexOf,
  thrownWords,
  type World,
} from "../../../packages/world/src/index";
import { placeDraft, type Serving } from "./plugins/index";
import { serially } from "./scope/serial";

type Origin = SaveAsked & { readonly tendy: TendyId };
type Ports = {
  readonly world: Pick<World, "files" | "ids" | "crypto">;
  readonly folder: () => string | null;
  readonly asks: () => readonly Call[];
  readonly machine: (tendy: TendyId) => string | null;
  readonly fetch: (origin: Origin, signal: AbortSignal) => Promise<Answer>;
  readonly lock: (
    listener: LockedListener,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly served: (folder: string) => Promise<Serving>;
  readonly close: (origin: Origin, words: string) => Promise<void>;
};

const pending = (asks: readonly Call[], input: SaveAsked) =>
  asks.find(
    (one) =>
      one.id === input.ask &&
      one.version === input.version &&
      one.wants.kind === "look" &&
      one.key === SAVE_REVIEW &&
      one.askedBy === "tendy",
  );

const GONE =
  "This draft is no longer on the board. Ask the Builder for a fresh proposal.";

const explained = (statements: string): ReturnType<typeof staticNote> => {
  const media = mediaIn(statements);
  return media.kind === "read" && media.sources.length === 0
    ? staticNote(statements)
    : {
        kind: "refused",
        why: "A proposal to save shows no images or videos. Put them in a note with board.note.",
      };
};

export const checkExplanation = async (
  store: Store,
  id: TendyId,
  revision: string,
): Promise<Answer | null> => {
  const read = readProposal(await store.get(saveKey(id)));
  if (read.kind === "refused" || read.value.revision !== revision)
    return refused("gone", GONE);
  const visual = explained(read.value.explanation.statements);
  return visual.kind === "refused" ? refused("invalid", visual.why) : null;
};

export const readDraft = async (
  store: Store,
  asks: readonly Call[],
  input: Origin,
  verified: (listener: LockedListener) => number | null,
): Promise<Answer> => {
  const ask = pending(asks, input);
  if (!ask || ask.from !== input.tendy) return refused("gone", GONE);
  const read = readProposal(await store.get(saveKey(input.tendy)));
  if (read.kind === "refused" || read.value.revision !== ask.context)
    return refused("gone", GONE);
  if ("listener" in read.value) {
    const sdk = verified(read.value.listener);
    if (sdk === null)
      return refused(
        "invalid",
        "This listener has changed, stopped or failed since it was proposed. Check it and propose it again.",
      );
    return done("draft", {
      ...read.value,
      listener: { ...read.value.listener, sdk },
    });
  }
  return done("draft", read.value);
};

const encoder = new TextEncoder();
const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const savingOn = (ports: Ports) => {
  const serial = serially();
  const { world } = ports;
  const hash = async (bytes: Uint8Array) =>
    hexOf(await world.crypto.digest(bytes));
  const current = async (folder: string, edit: SaveEdit): Promise<SaveEdit> => {
    const { files } = world;
    let at = folder;
    for (const segment of edit.path.split("/")) {
      const kind = (await files.kind(at)).kind;
      if (kind === "missing") break;
      if (kind !== "folder")
        throw new Error(edit.path + " passes through a link or a non-folder.");
      at += "/" + segment;
    }
    const path = folder + "/" + edit.path;
    const kind = (await files.kind(path)).kind;
    if (kind === "missing" && edit.before === null) return edit;
    if (
      kind === "file" &&
      edit.before !== null &&
      ((await files.size(path)) ?? 0) <= MAX_SAVE_BYTES
    ) {
      const bytes = await files.read(path);
      if ((await hash(bytes)) === edit.before) {
        const before = decoded.decode(bytes);
        if (!before.includes("\0")) return { ...edit, before };
      }
    }
    throw new Error(
      edit.path +
        " changed on this computer or is not a regular text file. Ask for a fresh draft.",
    );
  };

  const checkedFiles = async (draft: SaveDraft) => {
    if (draft.folder !== ports.folder())
      throw new Error("Your Tend folder changed. Start a fresh draft.");
    if (!savePaths(draft.edits.map((edit) => edit.path)))
      throw new Error("Choose different files under toolkits/ or roles/.");
    const edits: SaveEdit[] = [];
    let size = 0,
      oldSize = 0;
    for (const edit of draft.edits) {
      const bytes = encoder.encode(edit.after);
      size += bytes.length;
      if (
        size > MAX_SAVE_BYTES ||
        edit.after.includes("\0") ||
        decoded.decode(bytes) !== edit.after
      )
        throw new Error("The draft must be at most 256 KiB of UTF-8 text.");
      const seen = await current(draft.folder, edit);
      oldSize += encoder.encode(seen.before ?? "").length;
      if (oldSize > MAX_SAVE_BYTES)
        throw new Error(
          "The previous files are too large. Review fewer files at once.",
        );
      edits.push(seen);
    }
    return edits;
  };
  const review = async (
    input: SaveAsked,
    signal: AbortSignal,
  ): Promise<SaveReview | LockReview> => {
    const ask = pending(ports.asks(), input);
    if (!ask) throw new Error(GONE);
    const machine = ports.machine(ask.from);
    if (machine === null) throw new Error(GONE);
    const answer = await ports.fetch(
      { ask: input.ask, version: input.version, tendy: ask.from },
      signal,
    );
    if (answer.kind !== "done")
      throw new Error(
        answer.kind === "refused"
          ? answer.refusal.why
          : answer.condition.waitsFor,
      );
    const read = readProposal(answer.done.draft);
    if (read.kind === "refused") throw new Error(read.why);
    const draft = read.value;
    if (
      draft.revision !== ask.context ||
      ask.wants.kind !== "look" ||
      draft.explanation.title !== ask.wants.what ||
      !pending(ports.asks(), input)
    )
      throw new Error(GONE);
    const visual = explained(draft.explanation.statements);
    if (visual.kind === "refused") throw new Error(visual.why);
    const explanation = { ...draft.explanation, statements: visual.text };
    const shown =
      "listener" in draft
        ? { ...draft, machine, explanation }
        : { ...draft, machine, explanation, edits: await checkedFiles(draft) };
    const approval = await hash(
      encoder.encode(JSON.stringify([ask.id, ask.version, ask.from, shown])),
    );
    return { ...shown, approval };
  };
  return {
    review: async (input: SaveAsked, signal: AbortSignal): Promise<Answer> => {
      try {
        return done("review", await review(input, signal));
      } catch (error) {
        return refused("invalid", thrownWords(error));
      }
    },
    decide: (
      input: SaveAsked & { readonly approval: string | null },
      signal: AbortSignal,
    ): Promise<Answer> =>
      serial(async () => {
        const ask = pending(ports.asks(), input);
        if (!ask) return refused("gone", GONE);
        let words =
          "The person dropped your proposal. Nothing was saved. Leave any local listener running.";
        try {
          if (input.approval !== null) {
            const seen = await review(input, signal);
            if (seen.approval !== input.approval)
              return refused(
                "invalid",
                "The proposal changed. Check the new explanation and files before saving.",
              );
            if (signal.aborted || !pending(ports.asks(), input))
              return refused("gone", GONE);
            if ("listener" in seen) {
              const added = await ports.lock(seen.listener, signal);
              if (added.kind !== "done") return added;
              words =
                "Locked " +
                seen.listener.id +
                " for all Builders in every garden. Tend replaces the trial automatically. No further setup is needed.";
            } else {
              await placeDraft(
                { files: world.files, ids: world.ids, served: ports.served },
                seen.folder,
                seen.edits,
                () =>
                  !signal.aborted &&
                  ports.folder() === seen.folder &&
                  !!pending(ports.asks(), input),
              );
              words =
                "Saved and reloaded in the person's Tend folder: " +
                seen.edits.map((e) => e.path).join(", ") +
                ". Role settings are unchanged. Ask Home for any requested assignment. Check saving.where again after sync to verify your active toolkits and listeners. Finish any requested follow-up test.";
            }
          }
        } catch (error) {
          return refused("invalid", thrownWords(error));
        }
        try {
          await ports.close(
            { ask: ask.id, version: ask.version, tendy: ask.from },
            words,
          );
        } catch (error) {
          words +=
            " Could not confirm the decision with the Builder. " +
            thrownWords(error);
        }
        return done(input.approval === null ? "dropped" : "saved", words);
      }),
  };
};
