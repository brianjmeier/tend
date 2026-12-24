import {
  at,
  boardCoordinate,
  droppedSince,
  filledSince,
  isRecord,
  keptSince,
  kindFilledSince,
  list,
  nullable,
  real,
  refined,
  shapeNamed,
  struct,
  text,
  union,
  type At,
  type Shaped,
} from "./decode";
import { closest, hand, PERSON, type Hand, type Refusal } from "./answer";
import {
  letterFromWords,
  mailOrFyi,
  ownCode,
  type OwnCode,
} from "./letter-from";
import { andJoined } from "./prose";
import { questionsOf, type Call } from "./ask";
import { CallId, PageId, RegionId, TendyId, ThreadId } from "./ids";
import { fileFacts, type FileFacts } from "./files";
import type { PageBody } from "./view";

export type On =
  | { readonly kind: "page" }
  | {
      readonly kind: "element";
      readonly selector: string;
      readonly quote: string;
    }
  | {
      readonly kind: "spot";
      readonly x: number;
      readonly y: number;
      readonly words: string;
      readonly heading: string;
    };

const percent = refined(real, (value) =>
  value >= 0 && value <= 100
    ? null
    : `a spot is 0 to 100 percent of the drawing, across and down from its top left, and this one is ${value}`,
);

export const on: Shaped<On> = kindFilledSince(
  "spot",
  { words: "", heading: "" },
  union<On>({
    page: {},
    element: { selector: text, quote: text },
    spot: { x: percent, y: percent, words: text, heading: text },
  }),
);

export type Reply = {
  readonly from: Hand;
  readonly body: string;
  readonly at: At;
};

export const reply = struct<Reply>({ from: hand, body: text, at });

export type Resolved = { readonly by: Hand; readonly at: At };

export const resolved = struct<Resolved>({ by: hand, at });

export type BoardPoint = {
  readonly kind: "board";
  readonly x: number;
  readonly y: number;
};

export type CardAbout =
  | BoardPoint
  | { readonly kind: "page"; readonly page: PageId }
  | { readonly kind: "region"; readonly region: RegionId }
  | { readonly kind: "part"; readonly name: string }
  | { readonly kind: "ask"; readonly ask: CallId };

export type CommentAbout = CardAbout & { readonly on: On };

export const WHOLE: On = { kind: "page" };

const commentAbout: Shaped<CommentAbout> = shapeNamed(
  "commentAbout",
  filledSince(
    { on: WHOLE },
    union<CommentAbout>({
      board: { x: boardCoordinate, y: boardCoordinate, on },
      page: { page: PageId, on },
      region: { region: RegionId, on },
      part: { name: text, on },
      ask: { ask: CallId, on },
    }),
  ),
);

export type Pointed = { readonly tendy: TendyId; readonly about: CommentAbout };

export const pointed = struct<Pointed>({ tendy: TendyId, about: commentAbout });

export type Drawer =
  { readonly kind: "own" } | { readonly kind: "other"; readonly name: string };

export const pointedLine = (
  one: Pointed,
  naming: CardNaming,
  drawer: Drawer,
): string => {
  const line = commentWhere(one.about, cardWords(one.about, naming));
  return drawer.kind === "own" ? line : `${line}, drawn by ${drawer.name}`;
};

const cardKey = (card: CardAbout): string => {
  if (card.kind === "board") return `${card.x},${card.y}`;
  if (card.kind === "page") return card.page;
  if (card.kind === "region") return card.region;
  return card.kind === "ask" ? card.ask : card.name;
};

export const sameCard = (one: CardAbout, other: CardAbout): boolean =>
  one.kind === other.kind && cardKey(one) === cardKey(other);

export type Thread = {
  readonly id: ThreadId;
  readonly tendy: TendyId;
  readonly from: Hand;
  readonly about: CommentAbout;
  readonly body: string;
  readonly at: At;
  readonly replies: readonly Reply[];
  readonly resolved: Resolved | null;
};

const aboutNow = (value: unknown): unknown => {
  if (!isRecord(value) || "about" in value || !("page" in value)) return value;
  const { page, on: where, ...rest } = value;
  return { ...rest, about: { kind: "page", page, on: where } };
};

const keptBefore = <T>(codec: Shaped<T>): Shaped<T> =>
  droppedSince(
    ["mark"],
    keptSince("page and on moved into about", codec, (value, where, refuse) =>
      codec.decode(aboutNow(value), where, refuse),
    ),
  );

export const thread: Shaped<Thread> = filledSince(
  { from: PERSON },
  keptBefore(
    struct<Thread>({
      id: ThreadId,
      tendy: TendyId,
      from: hand,
      about: commentAbout,
      body: text,
      at,
      replies: list(reply),
      resolved: nullable(resolved),
    }),
  ),
);

export type ThreadAbout = {
  readonly id: ThreadId;
  readonly about: CommentAbout;
  readonly body: string;
};

const threadAbout = keptBefore(
  struct<ThreadAbout>({ id: ThreadId, about: commentAbout, body: text }),
);

export type AskEnded = {
  readonly questions: readonly string[];
  readonly told: readonly string[];
};

const askEnded = { questions: list(text), told: list(text) };

/** How every reminder begins that Tend sends a Tendy about work of its own. */
export const REMINDER_BEGINS = "Your turn ended";

export type MailAbout =
  | { readonly kind: "shared"; readonly files: readonly FileFacts[] }
  | { readonly kind: "nothing" }
  | { readonly kind: "comments"; readonly threads: readonly ThreadAbout[] }
  | {
      readonly kind: "reply";
      readonly thread: ThreadAbout;
      readonly reply: string;
    }
  | { readonly kind: "page"; readonly page: PageId; readonly region: RegionId }
  | { readonly kind: "fyi" }
  | { readonly kind: "answer" }
  | ({ readonly kind: "askCleared" } & AskEnded)
  | ({ readonly kind: "askClosed" } & AskEnded)
  | {
      readonly kind: "code";
      readonly code: OwnCode;
      readonly told: "mail" | "fyi";
    };

export const mailAbout = union<MailAbout>({
  shared: { files: list(fileFacts) },
  nothing: {},
  comments: { threads: list(threadAbout) },
  reply: { thread: threadAbout, reply: text },
  page: { page: PageId, region: RegionId },
  fyi: {},
  answer: {},
  askCleared: askEnded,
  askClosed: askEnded,
  code: { code: ownCode, told: mailOrFyi },
});

export const ABOUT_FYI: MailAbout = { kind: "fyi" };

export const ABOUT_NOTHING: MailAbout = { kind: "nothing" };

export const ABOUT_ANSWER: MailAbout = { kind: "answer" };

export const toldBy = (
  code: OwnCode | null,
  told: "mail" | "fyi",
): MailAbout => {
  if (code !== null) return { kind: "code", code, told };
  return told === "fyi" ? ABOUT_FYI : ABOUT_NOTHING;
};

export const threadAboutOf = (one: Thread): ThreadAbout => ({
  id: one.id,
  about: one.about,
  body: one.body,
});

export type NewComment = {
  readonly about: CommentAbout;
  readonly body: string;
};

const newComment = keptBefore(
  struct<NewComment>({ about: commentAbout, body: text }),
);

export type Letter = {
  readonly kind: "comments";
  readonly to: TendyId;
  readonly comments: readonly NewComment[];
};

export const letter = union<Letter>({
  comments: { to: TendyId, comments: list(newComment) },
});

export const BODY_CHARS = 4_000;

export const REPLIES_KEPT = 50;

export const THREADS_KEPT = 200;

export const SELECTOR_CHARS = 1_024;

export const QUOTE_CHARS = 300;

export const CARD_NAME_CHARS = 120;

const RECALL_CHARS = 160;

export type HeldPage = {
  readonly page: PageId;
  readonly kind: PageBody["kind"];
};

export type Commentable = {
  readonly pages: readonly HeldPage[];
  readonly regions: readonly RegionId[];
  readonly asks: (ask: CallId) => AskKept | null;
};

const quoted = (names: readonly string[]): string =>
  andJoined(names.map((name) => `"${name}"`));

const bodyRefusal = (what: string, body: string): string | null => {
  if (body.trim() === "") return `${what} says something: its body is blank`;
  return body.length > BODY_CHARS
    ? `${what} holds at most ${BODY_CHARS} characters, and this one holds ${body.length}`
    : null;
};

const elementRefusal = ({
  selector,
  quote,
}: Extract<On, { readonly kind: "element" }>): string | null => {
  if (selector.trim() === "" && quote.trim() === "")
    return "a comment on an element names it or quotes its words: its selector and its quote are blank";
  if (selector.length > SELECTOR_CHARS)
    return `an element's selector holds at most ${SELECTOR_CHARS} characters, and this one holds ${selector.length}`;
  return quote.length > QUOTE_CHARS
    ? `a comment quotes at most ${QUOTE_CHARS} characters, and this one quotes ${quote.length}`
    : null;
};

const onRefusal = (on: On, page: HeldPage): string | null => {
  if (on.kind === "page") return null;
  if (on.kind === "spot")
    return page.kind === "markdown"
      ? `"${page.page}" is a markdown page, whose blocks are its spots: comment on one of its blocks, or on the page as a whole`
      : spotRefusal(on);
  if (page.kind === "html")
    return `"${page.page}" is an html page, whose frame runs no script, so a comment on it is on the page as a whole`;
  return elementRefusal(on);
};

const cardOnRefusal = (on: On): string | null => {
  if (on.kind === "page") return null;
  return on.kind === "spot"
    ? "a spot is a place on an html page's drawing: on a card, comment on one of its elements or on the card as a whole"
    : elementRefusal(on);
};

const spotRefusal = (
  on: Extract<On, { readonly kind: "spot" }>,
): string | null => {
  if (on.words.length > QUOTE_CHARS)
    return `a comment quotes at most ${QUOTE_CHARS} characters, and this one quotes ${on.words.length}`;
  return on.heading.length > QUOTE_CHARS
    ? `a heading quoted holds at most ${QUOTE_CHARS} characters, and this one holds ${on.heading.length}`
    : null;
};

const pageRefusal = (
  page: PageId,
  where: On,
  held: readonly HeldPage[],
  name: string,
): string | null => {
  const shown = held.find((one) => one.page === page);
  if (shown === undefined)
    return `${name} does not show a page "${page}" now: it shows ${held.length === 0 ? "no page" : quoted(held.map((one) => one.page))}`;
  return onRefusal(where, shown);
};

const cardNameRefusal = (card: string): string | null => {
  if (card.trim() === "")
    return "a comment on a card names the card as it reads: its name is blank";
  if (/[\r\n]/.test(card))
    return "a card's name is one line, and this one holds a line break";
  return card.length > CARD_NAME_CHARS
    ? `a card's name holds at most ${CARD_NAME_CHARS} characters, and this one holds ${card.length}`
    : null;
};

const regionRefusal = (
  region: RegionId,
  regions: readonly RegionId[],
  name: string,
): string | null =>
  regions.includes(region)
    ? null
    : `"${region}" is not a region of ${name}'s board now: it has ${regions.length === 0 ? "no region" : quoted(regions)}`;

const askRefusal = (
  ask: CallId,
  asks: Commentable["asks"],
  to: TendyId,
  name: string,
): string | null =>
  asks(ask)?.from === to
    ? null
    : `no ask ${ask} of ${name}'s is kept here: a comment on an ask goes to the Tendy that asked it`;

const cardRefusal = (
  about: CommentAbout,
  shown: Commentable,
  to: TendyId,
  name: string,
): string | null => {
  if (about.kind === "region")
    return regionRefusal(about.region, shown.regions, name);
  if (about.kind === "ask") return askRefusal(about.ask, shown.asks, to, name);
  return about.kind === "part" ? cardNameRefusal(about.name) : null;
};

const aboutRefusal = (
  about: CommentAbout,
  shown: Commentable,
  to: TendyId,
  name: string,
): string | null => {
  if (about.kind === "board")
    return about.on.kind === "page"
      ? null
      : "a point on the board takes no element or page spot";
  if (about.kind === "page")
    return pageRefusal(about.page, about.on, shown.pages, name);
  return cardRefusal(about, shown, to, name) ?? cardOnRefusal(about.on);
};

const commentRefusal = (
  comment: NewComment,
  shown: Commentable,
  to: TendyId,
  name: string,
): string | null =>
  aboutRefusal(comment.about, shown, to, name) ??
  bodyRefusal("a comment", comment.body);

export const EMPTY_LETTER = "a letter of comments holds at least one comment";

export const letterRefusal = (
  sent: Letter,
  shown: Commentable,
  name: string,
  holding: number,
): string | null => {
  if (sent.comments.length === 0) return EMPTY_LETTER;
  const wrong = sent.comments
    .map((comment) => commentRefusal(comment, shown, sent.to, name))
    .find((why) => why !== null);
  if (wrong !== undefined) return wrong;
  const more = sent.comments.length;
  return holding + more > THREADS_KEPT
    ? `${name} holds ${holding} comment threads, and a Tendy holds at most ${THREADS_KEPT}, so ${more} more do not fit`
    : null;
};

export const replyRefusal = (on: Thread, body: string): string | null => {
  const wrong = bodyRefusal("a reply", body);
  if (wrong !== null) return wrong;
  if (on.resolved !== null)
    return `thread ${on.id} is resolved: reopen it to reply on it`;
  return on.replies.length >= REPLIES_KEPT
    ? `thread ${on.id} holds ${REPLIES_KEPT} replies, the most a thread holds`
    : null;
};

const SPOT_WORDS = 12;

export const spotWords = (text: string): string => {
  const words = text.split(/\s+/).filter((one) => one !== "");
  return words.length > SPOT_WORDS
    ? `${words.slice(0, SPOT_WORDS).join(" ")}…`
    : words.join(" ");
};

const MARK = /^\[data-comment-element="((?:[^"\\]|\\.)*)"\]$/;

export const markSelector = (name: string): string =>
  `[data-comment-element="${name.replace(/["\\]/g, "\\$&")}"]`;

const markNameOf = (selector: string): string | null => {
  const named = MARK.exec(selector);
  return named === null ? null : named[1]!.replace(/\\(.)/g, "$1");
};

export const quotedWords = (words: string): string =>
  `“${words.replace(/“/g, "‘").replace(/”/g, "’")}”`;

const spotOnWords = (one: Extract<On, { readonly kind: "spot" }>): string => {
  if (one.words === "") return "a spot on the page";
  return one.heading === ""
    ? `the words ${quotedWords(one.words)}`
    : `the words ${quotedWords(one.words)} under ${quotedWords(one.heading)}`;
};

export const onWords = (one: On): string => {
  if (one.kind === "page") return "the page as a whole";
  if (one.kind === "spot") return spotOnWords(one);
  const mark = markNameOf(one.selector);
  if (mark !== null) return mark;
  return one.quote.trim() === ""
    ? `the element ${one.selector}`
    : `the words ${quotedWords(spotWords(one.quote))}`;
};

export const aboutOnWords = (about: CommentAbout): string => {
  if (about.kind === "board") return `the board at (${about.x}, ${about.y})`;
  return about.kind !== "page" && about.on.kind === "page"
    ? "the card as a whole"
    : onWords(about.on);
};

export const commentWhere = (about: CommentAbout, card: string): string => {
  if (about.kind === "board") return aboutOnWords(about);
  const one = about.on;
  if (one.kind === "spot" && one.words === "") return card;
  if (one.kind === "page")
    return about.kind === "page" ? `${card}, on the page as a whole` : card;
  return `${onWords(one)} in ${card}`;
};

const counted = (n: number): string =>
  n === 1 ? "a comment" : `${n} comments`;

const ANSWERING =
  "Answer a comment with board.reply and close it with board.resolve, each by its thread id.";

export type Titled = { readonly id: string; readonly title: string | null };

export const regionNameOf = (
  regions: readonly Titled[],
  showing: readonly string[],
  page: PageId,
): string => {
  const title =
    regions.find((one) => showing.includes(one.id))?.title?.trim() ?? "";
  return title === "" ? page : title;
};

export const titleOf = (
  regions: readonly Titled[],
  region: RegionId,
): string => {
  const title = regions.find((one) => one.id === region)?.title?.trim() ?? "";
  return title === "" ? region : title;
};

export type AskKept = {
  readonly from: TendyId;
  readonly question: string;
  readonly waiting: boolean;
};

export const askKeptOf = (ask: Call, waiting: boolean): AskKept => ({
  from: ask.from,
  question:
    ask.wants.kind === "look"
      ? ask.wants.what
      : questionsOf(ask)
          .map((one) => one.question)
          .join(" "),
  waiting,
});

export type CardNaming = {
  readonly page: (page: PageId) => string;
  readonly region: (region: RegionId) => string;
  readonly ask: (ask: CallId) => AskKept | null;
};

const askCard = (kept: AskKept | null): string => {
  if (kept === null) return "an ask that is no longer kept";
  if (kept.waiting) return `the ask ${quotedWords(kept.question)}`;
  return `the ask ${quotedWords(kept.question)}, which no longer waits on the person`;
};

const cardWords = (about: CommentAbout, naming: CardNaming): string => {
  if (about.kind === "board") return "the board";
  if (about.kind === "page") return naming.page(about.page);
  if (about.kind === "region") return naming.region(about.region);
  return about.kind === "ask" ? askCard(naming.ask(about.ask)) : about.name;
};

export const commentPlace = (about: CommentAbout, naming: CardNaming): string =>
  `On ${commentWhere(about, cardWords(about, naming))}`;

export const commentSentence = (
  about: CommentAbout,
  naming: CardNaming,
  body: string,
): string => `${commentPlace(about, naming)}: ${body}`;

const aboutWords = (about: CommentAbout, whose: string): string => {
  if (about.kind === "board") return `${whose} board`;
  if (about.kind === "page") return `${whose} page "${about.page}"`;
  if (about.kind === "ask") return `${whose} ask ${about.ask}`;
  return about.kind === "region" ? `the region "${about.region}"` : about.name;
};

export const commentAboutWords = (about: CommentAbout): string =>
  aboutWords(about, "your");

export const othersAboutWords = (about: CommentAbout, name: string): string =>
  aboutWords(about, `${name}'s`);

export const othersThreadWords = (thread: Thread, name: string): string =>
  `thread ${thread.id} is on ${othersAboutWords(thread.about, name)}: only the person and ${name} answer or close it`;

export const inThread = (thread: Thread, by: Hand): boolean =>
  by.kind === "person" ||
  (by.kind === "tendy" &&
    (thread.tendy === by.tendy ||
      (thread.from.kind === "tendy" && thread.from.tendy === by.tendy)));

export const threadActRefusal = (
  thread: Thread,
  by: Hand,
  name: string,
  ended: boolean,
): Refusal | null => {
  if (!inThread(thread, by))
    return { kind: { kind: "denied" }, why: othersThreadWords(thread, name) };
  return ended
    ? {
        kind: { kind: "gone" },
        why: `${name} has ended, so its threads are closed to replies and resolves`,
      }
    : null;
};

export type ThreadToAct =
  | { readonly kind: "thread"; readonly thread: Thread }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const threadToAct = (
  threads: readonly Thread[],
  id: ThreadId,
  by: Hand,
  nameOf: (tendy: TendyId) => string,
  ended: (tendy: TendyId) => boolean,
): ThreadToAct => {
  const thread = threads.find((one) => one.id === id);
  if (thread === undefined)
    return {
      kind: "refused",
      refusal: {
        kind: {
          kind: "unknown",
          closest: closest(
            id,
            threads.map((one) => one.id),
          ),
        },
        why: `no comment thread ${id} is kept`,
      },
    };
  const refusing = threadActRefusal(
    thread,
    by,
    nameOf(thread.tendy),
    ended(thread.tendy),
  );
  return refusing === null
    ? { kind: "thread", thread }
    : { kind: "refused", refusal: refusing };
};

export const withReply = (
  thread: Thread,
  by: Hand,
  body: string,
  at: At,
): Thread | string => {
  const last = thread.replies.at(-1);
  if (
    by.kind === "person" &&
    last !== undefined &&
    last.from.kind === "person" &&
    last.body === body
  )
    return thread;
  return (
    replyRefusal(thread, body) ?? {
      ...thread,
      replies: [...thread.replies, { from: by, body, at }],
    }
  );
};

export type ReplyLetter = { readonly to: TendyId; readonly words: string };

export const toldOfReply = (
  thread: Thread,
  by: Hand,
  body: string,
  naming: CardNaming,
  nameOf: (tendy: TendyId) => string,
): readonly ReplyLetter[] =>
  [thread.tendy, ...(thread.from.kind === "tendy" ? [thread.from.tendy] : [])]
    .filter((tendy) => by.kind !== "tendy" || by.tendy !== tendy)
    .map((to) => ({
      to,
      words: replyWords(
        thread,
        body,
        naming,
        letterFromWords(by, { person: "The person", tendy: nameOf }),
        to === thread.tendy ? "your" : `${nameOf(thread.tendy)}'s`,
      ),
    }));

export type SeenOn = (thread: Thread) => readonly string[];

const seenWords = (seen: readonly string[]): readonly string[] =>
  seen.length === 0
    ? []
    : [
        "When Tend took the comment, the note showed:",
        ...seen.map((line) => `- ${line}`),
        "Tend keeps these current with no turn of yours: board.description reads what they show now.",
      ];

export const letterWords = (
  threads: readonly Thread[],
  naming: CardNaming,
  from: Hand,
  nameOf: (tendy: TendyId) => string,
  seenOn: SeenOn,
): string => {
  const by = letterFromWords(from, { person: "The person", tendy: nameOf });
  const places = [
    ...new Set(threads.map((one) => commentAboutWords(one.about))),
  ];
  const head =
    places.length > 1
      ? `${by} left ${threads.length} comments: ${andJoined(places.map((place) => `${threads.filter((one) => commentAboutWords(one.about) === place).length} on ${place}`))}.`
      : `${by} left ${counted(threads.length)} on ${places[0]}.`;
  const entries = threads.map((one) =>
    [
      `Thread ${one.id}, on ${commentAboutWords(one.about)}:`,
      commentSentence(one.about, naming, one.body),
      ...seenWords(seenOn(one)),
    ].join("\n"),
  );
  return [head, ...entries, ANSWERING].join("\n\n");
};

const recall = (body: string): string =>
  body.length > RECALL_CHARS ? `${body.slice(0, RECALL_CHARS)}…` : body;

const noLongerWaits = (
  about: CommentAbout,
  naming: CardNaming,
  whose: string,
): readonly string[] => {
  if (about.kind !== "ask" || naming.ask(about.ask)?.waiting === true)
    return [];
  return [
    `${whose === "your" ? "Your" : whose} ask ${about.ask} no longer waits on the person.`,
  ];
};

export const replyWords = (
  on: Thread,
  body: string,
  naming: CardNaming,
  by: string,
  whose: string,
): string =>
  [
    `${by} replied on thread ${on.id} of ${aboutWords(on.about, whose)}, which began: "${recall(on.body)}"`,
    ...noLongerWaits(on.about, naming, whose),
    body,
    "Answer with board.reply, or close it with board.resolve, by its thread id.",
  ].join("\n\n");
