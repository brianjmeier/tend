import {
  decodedOr,
  decodeWith,
  doneAll,
  list,
  nullable,
  outcomeOf,
  refused,
  struct,
  text,
  valueOf,
  type Answer,
  type Outcome,
  type Tend,
} from "tend";

import {
  AT_ANY_HEAD,
  findingWords,
  foundOf,
  type PrFacts,
} from "../github/facts";
import { SETTLED } from "../pr/reads";
import {
  eachReceived,
  readingState,
  receiverTool,
  type ReceivedOne,
} from "../reading/index";
import { ticketsOfPull } from "../tickets/word";
import {
  allFollows,
  changed,
  failedWith,
  withSource,
  type Follow,
  type Pull,
  type Ticket,
} from "./kept";

const TICKETS_AT_MOST = 10;

const WRITTEN = "follow-ups.written";

type About = {
  readonly link: string;
  readonly source: string;
  readonly follows: string | null;
  readonly by: string;
  readonly where: string;
};

const aboutCodec = struct<About>({
  link: text,
  source: text,
  follows: nullable(text),
  by: text,
  where: text,
});

const readingKey = (garden: string): string => `follow-ups of ${garden}`;

export const WRITING = `Once a person approves a pull request, what people still left on it is a follow-up: words in the approval, a review, a comment in its conversation, or a thread on a line of its code. Tend files the tickets, links them to the pull request and asks the person whether to start them. You write the tickets' words. In a thread, its opening words are quoted line by line by "> ", and each reply is said under them as "@who replied:" with its words quoted the same way.

Ask one question of it: what work does it ask for beyond this pull request? Answer { tickets: [{ title, description }] }, at most ${TICKETS_AT_MOST} tickets.
- One ticket for each piece of work that stands on its own: a source that asks for two things is two tickets.
- An empty list when it asks for nothing more: praise, thanks, a summary, a question its replies answer, or work this pull request already does.
- The title names the work in a few words. The description says what was asked and why, for someone who has not read the pull request.`;

export type Read =
  | { readonly kind: "read"; readonly facts: PrFacts }
  | { readonly kind: "failed"; readonly outcome: Outcome };

type Waiting = { readonly follow: Follow; readonly sources: readonly string[] };

const waitingIn = (
  all: readonly Follow[],
  garden: string,
): readonly Waiting[] =>
  all
    .filter((one) => one.garden === garden)
    .map((follow) => ({
      follow,
      sources: follow.sources
        .filter((one) => one.stage.kind === "words")
        .map((one) => one.source),
    }))
    .filter((one) => one.sources.length > 0);

const UNKEPT = failedWith(
  "follow-ups could not keep what it did, so it does it again on its next look",
);

type Item = {
  readonly id: string;
  readonly words: string;
  readonly asks: string;
  readonly about: About;
};

type Built =
  | { readonly kind: "built"; readonly items: readonly Item[] }
  | { readonly kind: "failed"; readonly outcome: Outcome };

const built = async (
  tend: Tend,
  waiting: readonly Waiting[],
  read: (held: Pull) => Promise<Read>,
): Promise<Built> => {
  const items: Item[] = [];
  for (const { follow, sources } of waiting) {
    const link = follow.pull.link;
    const got = await read(follow.pull);
    if (got.kind !== "read") continue;
    const follows = ticketsOfPull(got.facts)[0] ?? null;
    for (const source of sources) {
      const found = foundOf(got.facts, AT_ANY_HEAD, source);
      if (found === null) {
        const gone = await changed(tend, link, (now) =>
          now === null
            ? "same"
            : withSource(now, source, (each) =>
                each.stage.kind === "words" ? null : each,
              ),
        );
        if (gone === "unkept") return { kind: "failed", outcome: UNKEPT };
        continue;
      }
      items.push({
        id: `${link} ${source}`,
        words: findingWords(link, found.shown, [
          `Its ticket: ${follows ?? "none named"}`,
        ]),
        asks: WRITING,
        about: {
          link,
          source,
          follows,
          by: found.shown.by,
          where: found.shown.where,
        },
      });
    }
  }
  return { kind: "built", items };
};

export const toRead = async (
  tend: Tend,
  garden: string,
  read: (held: Pull) => Promise<Read>,
): Promise<Outcome> => {
  const made = await built(
    tend,
    waitingIn(await allFollows(tend), garden),
    read,
  );
  if (made.kind === "failed") return made.outcome;
  const answer = await tend.call("reading.assign", {
    adopt: "any",
    once: tend.world.ids.mint(),
    key: readingKey(garden),
    under: "garden",
    items: made.items,
    then: WRITTEN,
  });
  const state = valueOf(answer, "state", readingState);
  if (state.kind !== "value") return outcomeOf(answer);
  return state.value.kind === "failed" || state.value.kind === "unstarted"
    ? failedWith(state.value.why)
    : SETTLED;
};

export const NOT_ITS_READER =
  "follow-ups takes tickets only from the Reader of its garden's follow-ups, through reading.answer";

const notAssignedWords = (item: string): string =>
  `${item} was not given to read by follow-ups, so nothing was kept: read what waits with reading.waiting`;

const noLongerWords = (item: string): string =>
  `${item} no longer waits for its tickets, so nothing was kept: read what waits with reading.waiting`;

export const NO_WORDS =
  "each ticket has a title and a description: write both, or answer an empty list when there is nothing to file";

export const TOO_MANY = `at most ${TICKETS_AT_MOST} tickets come from one source: keep the ones that stand on their own`;

const SHAPE = `the answer is { tickets: [{ title, description }] }, at most ${TICKETS_AT_MOST}`;

type Writing = {
  readonly tickets: readonly {
    readonly title: string;
    readonly description: string;
  }[];
};

const writingCodec = struct<Writing>({
  tickets: list(struct({ title: text, description: text })),
});

const writtenWrong = (input: Writing): string | null => {
  if (input.tickets.length > TICKETS_AT_MOST) return TOO_MANY;
  return input.tickets.some(
    (one) => one.title.trim() === "" || one.description.trim() === "",
  )
    ? NO_WORDS
    : null;
};

const sameTickets = (
  kept: readonly Ticket[],
  asked: readonly Ticket[],
): boolean =>
  kept.length === asked.length &&
  kept.every(
    (one, at) =>
      one.title === asked[at]!.title &&
      one.description === asked[at]!.description,
  );

const written = async (
  tend: Tend,
  key: string,
  one: ReceivedOne,
): Promise<Answer> => {
  const shown =
    key === readingKey(tend.caller.garden)
      ? decodedOr(aboutCodec, one.about, null)
      : null;
  if (shown === null) return refused("gone", notAssignedWords(one.item));
  const read = decodeWith(writingCodec, one.answer);
  if (read.kind !== "decoded")
    return refused("invalid", `${SHAPE}: ${read.why}`);
  const wrong = writtenWrong(read.value);
  if (wrong !== null) return refused("invalid", wrong);
  const tickets: readonly Ticket[] = read.value.tickets.map((one) => ({
    title: one.title.trim(),
    description: one.description.trim(),
    filed: null,
    replied: false,
    noted: false,
    answered: { kind: "unasked" },
  }));
  const again = { now: false };
  const kept = await changed(tend, shown.link, (now) => {
    again.now =
      now !== null &&
      now.sources.some(
        (each) =>
          each.source === shown.source &&
          each.stage.kind === "written" &&
          sameTickets(each.stage.tickets, tickets),
      );
    return now !== null &&
      now.garden === tend.caller.garden &&
      now.sources.some(
        (one) => one.source === shown.source && one.stage.kind === "words",
      )
      ? withSource(now, shown.source, (one) => ({
          ...one,
          stage: {
            kind: "written",
            from: { by: shown.by, where: shown.where },
            follows: shown.follows,
            tickets,
          },
        }))
      : "same";
  });
  if (kept === "unkept")
    return refused(
      "unreachable",
      "the call ended before follow-ups could keep the tickets; answer again",
    );
  return kept === "changed" || again.now
    ? doneAll({ kept: tickets.length })
    : refused("gone", noLongerWords(one.item));
};

export const writtenTool = receiverTool(
  `Receives the tickets the Reader of a garden's follow-ups wrote for one source, from reading.answer: { key, answers: [{ item, about, answer }] }, each answer { tickets: [{ title, description }] }, at most ${TICKETS_AT_MOST}. An empty list says there is nothing to file. Tend files them, links them and asks the person whether to start them.`,
  NOT_ITS_READER,
  eachReceived(written),
);
