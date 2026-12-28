import {
  PERSON,
  TEND_HAND,
  decodeWith,
  dict,
  filledSince,
  hand,
  words,
  letterRefusal,
  letterWords,
  inThread,
  threadToAct,
  toldOfReply,
  withReply,
  list,
  struct,
  text,
  thread as threadCodec,
  threadAboutOf,
  ThreadId,
  pointedLine,
  titleOf,
  RegionId,
  type CallId,
  type AskKept,
  type Answer,
  type CardNaming,
  type Decoder,
  type Hand,
  type HeldPage,
  type Json,
  type Letter,
  type MailAbout,
  type PageId,
  type Pointed,
  type TendyId,
  type Thread,
  type Titled,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { wordsOf } from "../../../../packages/tend/src/tend";
import type { DrawnPage } from "../../../../packages/view/src/index";
import {
  nowAt,
  stampOf,
  type World,
} from "../../../../packages/world/src/index";
import type { Place } from "../boards/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import {
  directKeysUnder,
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

export const PART_BYTES = 256 * 1024;

export type CommentsOptions = {
  readonly world: Pick<World, "clock" | "ids">;
  readonly writer: Writer;
  readonly place: (tendy: TendyId) => Place;
  readonly pages: () => readonly DrawnPage[];
  readonly regionName: (tendy: TendyId, page: PageId) => string;
  readonly regions: (tendy: TendyId) => readonly Titled[];
  readonly asked: (ask: CallId) => AskKept | null;
  readonly mail: (
    from: Hand,
    to: TendyId,
    body: string,
    key: string,
    about: MailAbout,
  ) => Promise<Answer>;
  readonly touched: () => void;
  readonly report: Report;
  readonly seen: (tendy: TendyId, note: string) => readonly string[];
};

export type Comments = {
  deliver(by: Hand, letter: Letter, key: string): Promise<Answer>;
  reply(by: Hand, thread: ThreadId, body: string): Promise<Answer>;
  resolve(by: Hand, thread: ThreadId, resolved: boolean): Promise<Answer>;
  delete(thread: ThreadId): Promise<Answer>;
  clear(tendy: TendyId): Promise<Answer>;
  threads(tendy: TendyId): readonly Thread[];
  shown(): readonly Thread[];
  belongsTo(thread: ThreadId): TendyId | null;
  pointedLines(to: TendyId, pointed: readonly Pointed[]): readonly string[];
};

type Send = {
  readonly key: string;
  readonly threads: readonly ThreadId[];
  readonly seen: Readonly<Record<string, readonly string[]>>;
};

type Part = {
  readonly threads: readonly Thread[];
  readonly sends: readonly Send[];
};

type Held =
  { readonly kind: "kept"; readonly part: Part } | { readonly kind: "unread" };

type Found =
  | { readonly kind: "found"; readonly name: string; readonly thread: Thread }
  | { readonly kind: "refused"; readonly answer: Answer };

type How = "deleted" | "cleared";

type Put = {
  readonly thread: Thread;
  readonly by: Hand;
  readonly at: string;
  readonly how: How;
};

type PutAway = { readonly threads: readonly Put[] };

const putCodec: Decoder<PutAway> = struct<PutAway>({
  threads: list(
    struct<Put>({
      thread: threadCodec,
      by: hand,
      at: text,
      how: words<How>(["deleted", "cleared"]),
    }),
  ),
});

const NOTHING_PUT: PutAway = { threads: [] };

const partCodec: Decoder<Part> = struct<Part>({
  threads: list(threadCodec),
  sends: list(
    filledSince(
      { seen: {} },
      struct<Send>({
        key: text,
        threads: list(ThreadId),
        seen: dict(text, list(text)),
      }),
    ),
  ),
});

const EMPTY: Part = { threads: [], sends: [] };

const PREFIX = "comments";

export const commentsKey = (tendy: TendyId): PartKey =>
  partKey([PREFIX, tendy]);

export const commentsPutKey = (tendy: TendyId): PartKey =>
  partKey(["comments-put", tendy]);

const bytesOf = (part: Part): number =>
  new TextEncoder().encode(JSON.stringify(part)).length;

const unreadWords = (name: string): string =>
  `${name}'s comment threads are kept in a shape this version cannot read, so they are left as they are`;

const decodedComments = new WeakMap<object, Held>();

const heldAt = (doc: Doc, tendy: TendyId): Held => {
  const part = doc.part(commentsKey(tendy));
  if (part === null) return { kind: "kept", part: EMPTY };
  if (typeof part === "object") {
    const kept = decodedComments.get(part);
    if (kept !== undefined) return kept;
  }
  const read = decodeWith(partCodec, part);
  const held: Held =
    read.kind === "decoded"
      ? { kind: "kept", part: read.value }
      : { kind: "unread" };
  if (typeof part === "object") decodedComments.set(part, held);
  return held;
};

const COMMENTS_PREFIX = `${PREFIX}/`;
const EMPTY_THREADS: readonly Thread[] = [];

const tendiesKept = (doc: Doc): readonly TendyId[] =>
  directKeysUnder(doc, COMMENTS_PREFIX).map(
    (key) => key.slice(COMMENTS_PREFIX.length) as TendyId,
  );

const heldPages = (
  pages: readonly DrawnPage[],
  tendy: TendyId,
): readonly HeldPage[] =>
  pages
    .filter((one) => one.tendy === tendy)
    .map((one) => ({ page: one.page, kind: one.format }));

export const comments = ({
  world,
  writer,
  place,
  pages,
  regionName,
  regions,
  asked,
  mail,
  touched,
  report,
  seen,
}: CommentsOptions): Comments => {
  const reported = new Set<TendyId>();

  const namingOf = (tendy: TendyId, titled: readonly Titled[]): CardNaming => ({
    page: (page) => regionName(tendy, page),
    region: (region) => titleOf(titled, region),
    ask: asked,
  });

  const unread = (tendy: TendyId, name: string): string => {
    const words = unreadWords(name);
    if (!reported.has(tendy)) {
      reported.add(tendy);
      report(
        words,
        new Error(
          `${commentsKey(tendy)} does not read as a Tendy's comment threads`,
        ),
      );
    }
    return words;
  };

  const nameOf = (tendy: TendyId): string => {
    const placed = place(tendy);
    return placed.kind === "unknown" ? tendy : placed.name;
  };

  const keptOf = (doc: Doc, tendy: TendyId): readonly Thread[] => {
    const held = heldAt(doc, tendy);
    if (held.kind === "kept") return held.part.threads;
    unread(tendy, nameOf(tendy));
    return [];
  };

  const sizeRefusal = (name: string, part: Part): Answer | null => {
    const size = bytesOf(part);
    return size > PART_BYTES
      ? refused(
          "invalid",
          `${name}'s comment threads would keep ${size} bytes, and a Tendy keeps at most ${PART_BYTES} (256 KiB) of them: say it in fewer words`,
        )
      : null;
  };

  const write = async (
    tendy: TendyId,
    change: (doc: Doc) => Part | Answer,
  ): Promise<Part | Answer> => {
    const outcome: { made: Part | Answer; wrote: boolean } = {
      made: refused("unreachable", "the comment threads were not written"),
      wrote: false,
    };
    await writer.commit((doc) => {
      const made = change(doc);
      outcome.made = made;
      if ("kind" in made) return new Map();
      outcome.wrote = true;
      return new Map([[commentsKey(tendy), made]]);
    });
    if (outcome.wrote) touched();
    return outcome.made;
  };

  const isPart = (made: Part | Answer): made is Part => !("kind" in made);

  const putAway = async (
    tendy: TendyId,
    name: string,
    how: How,
    which: (thread: Thread) => boolean,
  ): Promise<number | Answer> => {
    const outcome: { made: number | Answer } = {
      made: refused("unreachable", "the comment threads were not written"),
    };
    await writer.commit((doc) => {
      const held = heldAt(doc, tendy);
      if (held.kind === "unread") {
        outcome.made = refused("invalid", unread(tendy, name));
        return new Map();
      }
      const read = decodeWith(
        putCodec,
        doc.part(commentsPutKey(tendy)) ?? NOTHING_PUT,
      );
      const was = read.kind === "decoded" ? read.value : NOTHING_PUT;
      const moving = held.part.threads.filter(which);
      outcome.made = moving.length;
      if (moving.length === 0) return new Map();
      const at = nowAt(world.clock);
      const put: PutAway = {
        threads: [
          ...was.threads,
          ...moving.map((thread): Put => ({ thread, by: PERSON, at, how })),
        ],
      };
      const part: Part = {
        ...held.part,
        threads: held.part.threads.filter((thread) => !which(thread)),
      };
      return new Map<PartKey, Json>([
        [commentsKey(tendy), part],
        [commentsPutKey(tendy), put],
      ]);
    });
    if (typeof outcome.made === "number" && outcome.made > 0) touched();
    return outcome.made;
  };

  const putAwayOf = (tendy: TendyId): PutAway => {
    const read = decodeWith(
      putCodec,
      writer.doc().part(commentsPutKey(tendy)) ?? NOTHING_PUT,
    );
    return read.kind === "decoded" ? read.value : NOTHING_PUT;
  };

  const remove = async (id: ThreadId): Promise<Answer> => {
    const answer = done("deleted", id);
    if (
      tendiesKept(writer.doc()).some((tendy) =>
        putAwayOf(tendy).threads.some((one) => one.thread.id === id),
      )
    )
      return answer;
    const seen = found(PERSON, id);
    if (seen.kind === "refused") return seen.answer;
    const made = await putAway(
      seen.thread.tendy,
      seen.name,
      "deleted",
      (thread) => thread.id === id,
    );
    return typeof made === "number" ? answer : made;
  };

  const clear = async (tendy: TendyId): Promise<Answer> => {
    const placed = place(tendy);
    if (placed.kind === "unknown")
      return refused(
        { kind: "unknown", closest: [] },
        `no Tendy ${tendy} is kept here, so it has no comments to clear`,
      );
    if (placed.kind === "ended")
      return refused(
        "gone",
        `${placed.name} has ended, so its comments are closed`,
      );
    const made = await putAway(
      tendy,
      placed.name,
      "cleared",
      (thread) => thread.resolved !== null,
    );
    return typeof made === "number" ? done("cleared", made) : made;
  };

  const deliver = async (
    by: Hand,
    letter: Letter,
    key: string,
  ): Promise<Answer> => {
    const to = letter.to;
    const placed = place(to);
    if (placed.kind === "unknown")
      return refused(
        { kind: "unknown", closest: [] },
        `no Tendy ${to} is kept here, so no comment reaches it`,
      );
    if (placed.kind === "ended")
      return refused(
        "gone",
        `${placed.name} has ended, so no comment reaches it`,
      );
    const name = placed.name;
    const titled = regions(to);
    const shown = {
      pages: heldPages(pages(), to),
      regions: titled.map((one) => RegionId.spelled(one.id)),
      asks: asked,
    };
    const made = await write(to, (doc) => {
      const held = heldAt(doc, to);
      if (held.kind === "unread") return refused("invalid", unread(to, name));
      const part = held.part;
      if (part.sends.some((one) => one.key === key)) return part;
      const wrong = letterRefusal(letter, shown, name, part.threads.length);
      if (wrong !== null) return refused("invalid", wrong);
      const from = Math.max(
        world.clock.now(),
        ...part.threads.map((one) => Date.parse(one.at) + 1),
      );
      const minted = letter.comments.map((one, after): Thread => ({
        id: ThreadId.spelled(`th-${world.ids.mint()}`),
        tendy: to,
        from: by,
        about: one.about,
        body: one.body,
        at: stampOf(from + after),
        replies: [],
        resolved: null,
      }));
      const next: Part = {
        threads: [...part.threads, ...minted],
        sends: [
          ...part.sends,
          {
            key,
            threads: minted.map((one) => one.id),
            seen: Object.fromEntries(
              minted.flatMap((one) =>
                one.about.kind === "part"
                  ? [[one.id, seen(to, one.about.name)]]
                  : [],
              ),
            ),
          },
        ],
      };
      return sizeRefusal(name, next) ?? next;
    });
    if (!isPart(made)) return made;
    const send = made.sends.find((one) => one.key === key)!;
    const sent = made.threads.filter((one) => send.threads.includes(one.id));
    const mailed = await mail(
      TEND_HAND,
      to,
      letterWords(
        sent,
        namingOf(to, titled),
        by,
        nameOf,
        (thread) => send.seen[thread.id] ?? [],
      ),
      `comments-${to}-${key}`,
      { kind: "comments", threads: sent.map(threadAboutOf) },
    ).catch((error: unknown): Answer => {
      report(`the comments to ${name} were kept and not handed to mail`, error);
      return refused(
        "unreachable",
        `the comments were kept, and the letter to ${name} was not handed to mail: ${wordsOf(error)}; send them again and they go once`,
      );
    });
    return mailed.kind === "refused" ? mailed : done("sent", sent.length);
  };

  const allKept = (): readonly Thread[] => {
    const doc = writer.doc();
    return tendiesKept(doc).flatMap((tendy) => keptOf(doc, tendy));
  };

  const found = (by: Hand, id: ThreadId): Found => {
    const seen = threadToAct(
      allKept(),
      id,
      by,
      nameOf,
      (tendy) => place(tendy).kind !== "here",
    );
    return seen.kind === "thread"
      ? { kind: "found", name: nameOf(seen.thread.tendy), thread: seen.thread }
      : { kind: "refused", answer: { kind: "refused", refusal: seen.refusal } };
  };

  const isThread = (made: Thread | Answer): made is Thread => "id" in made;

  const changed = async (
    seen: Extract<Found, { readonly kind: "found" }>,
    change: (thread: Thread) => Thread | Answer,
  ): Promise<Thread | Answer> => {
    const result: { thread: Thread | Answer } = { thread: seen.thread };
    const made = await write(seen.thread.tendy, (doc) => {
      const held = heldAt(doc, seen.thread.tendy);
      if (held.kind === "unread")
        return refused("invalid", unread(seen.thread.tendy, seen.name));
      const now =
        held.part.threads.find((one) => one.id === seen.thread.id) ??
        seen.thread;
      const next = change(now);
      result.thread = next;
      if (!isThread(next)) return next;
      const part: Part = {
        ...held.part,
        threads: held.part.threads.map((one) =>
          one.id === now.id ? next : one,
        ),
      };
      return sizeRefusal(seen.name, part) ?? part;
    });
    return isPart(made) ? result.thread : made;
  };

  const reply = async (
    by: Hand,
    id: ThreadId,
    body: string,
  ): Promise<Answer> => {
    const seen = found(by, id);
    if (seen.kind === "refused") return seen.answer;
    const made = await changed(seen, (thread) => {
      const next = withReply(thread, by, body, nowAt(world.clock));
      return typeof next === "string" ? refused("invalid", next) : next;
    });
    if (!isThread(made)) return made;
    const mailed = await Promise.all(
      toldOfReply(
        made,
        by,
        body,
        namingOf(seen.thread.tendy, regions(seen.thread.tendy)),
        nameOf,
      ).map(({ to: tendy, words }) =>
        mail(
          TEND_HAND,
          tendy,
          words,
          tendy === seen.thread.tendy
            ? `comment-reply-${id}-${made.replies.length}`
            : `comment-reply-${id}-${made.replies.length}-${tendy}`,
          { kind: "reply", thread: threadAboutOf(made), reply: body },
        ).catch((error: unknown): Answer => {
          report(
            `the reply on ${id} was kept and not handed to mail to ${nameOf(tendy)}`,
            error,
          );
          return refused(
            "unreachable",
            `the reply was kept on the page, and ${nameOf(tendy)} was not told of it: ${wordsOf(error)}`,
          );
        }),
      ),
    );
    return mailed.find((one) => one.kind === "refused") ?? done("replied", id);
  };

  const resolve = async (
    by: Hand,
    id: ThreadId,
    resolved: boolean,
  ): Promise<Answer> => {
    const seen = found(by, id);
    if (seen.kind === "refused") return seen.answer;
    const answer = done(resolved ? "resolved" : "reopened", id);
    if ((seen.thread.resolved !== null) === resolved) return answer;
    const made = await changed(seen, (thread) => ({
      ...thread,
      resolved: resolved ? { by, at: nowAt(world.clock) } : null,
    }));
    return isThread(made) ? answer : made;
  };

  return {
    deliver,
    reply,
    resolve,
    delete: remove,
    clear,
    threads: (tendy) =>
      allKept().filter((one) => inThread(one, { kind: "tendy", tendy })),
    belongsTo: (id) => allKept().find((one) => one.id === id)?.tendy ?? null,
    pointedLines: (to, pointed) =>
      pointed.map((one) =>
        pointedLine(
          one,
          namingOf(one.tendy, regions(one.tendy)),
          one.tendy === to
            ? { kind: "own" }
            : { kind: "other", name: nameOf(one.tendy) },
        ),
      ),
    shown: () => {
      const doc = writer.doc();
      const fast = directKeysUnderIfIndexed(doc, COMMENTS_PREFIX);
      if (fast !== null && fast.length === 0) return EMPTY_THREADS;
      return tendiesKept(doc).flatMap((tendy) =>
        place(tendy).kind === "here" ? keptOf(doc, tendy) : [],
      );
    },
  };
};
