import {
  titled,
  alive,
  askedId,
  callerOf,
  decodeWith,
  isRecord,
  quoted,
  json,
  list,
  nullable,
  outcomeOf,
  stampOf,
  struct,
  text,
  TOOL_DEADLINE_MS,
  valueOf,
  whole,
  type Json,
  type Outcome,
  type Tend,
  type Trouble,
} from "tend";

import { sameLogin, type PrFacts } from "../github/facts";
import { failedOf, forLook, TELLING, fresh, SETTLED } from "../pr/reads";
import { ticketsOfPull } from "../tickets/word";
import {
  allDone,
  allFollows,
  readsOn,
  changed,
  failedWith,
  followOf,
  followsIn,
  overCap,
  placedOf,
  placeOf,
  pull,
  unreadable,
  withSource,
  withTicket,
  writtenOf,
  type Follow,
  type Placed,
  type Changed,
  type Pull,
  type Source,
  type Ticket,
} from "./kept";
import { toRead, type Read } from "./reading";

export const LOOK_MS = 5 * 60_000;

const ASK_WITHIN_MS = 7 * 24 * 60 * 60_000;

const READ_AFTER_MERGE_MS = 24 * 60 * 60_000;

const readsUntilOf = (facts: PrFacts): number | null => {
  const merged =
    facts.state === "merged" && facts.endedAt !== null
      ? Date.parse(facts.endedAt)
      : Number.NaN;
  return Number.isNaN(merged) ? null : merged + READ_AFTER_MERGE_MS;
};

const stillReads = (tend: Tend, facts: PrFacts): boolean => {
  const until = readsUntilOf(facts);
  return until !== null && tend.world.clock.now() < until;
};

export const NO_TICKET =
  "its pull request names no Linear ticket in its branch, title or description, so nothing is filed until it does";

export const NO_TICKET_KNOWN =
  "its pull request names no Linear ticket Linear knows in its branch, title or description, so nothing is filed until it does";

export const LOGIN_UNKNOWN =
  "Tend's GitHub login is not known yet, so no reply naming its tickets is posted until it is";

export const START_NOW = "Start now";

export const LATER = "Later";

const UNKEPT = failedWith(
  "follow-ups could not keep what it did, so it does it again on its next look",
);

const kept = (done: Changed, outcome: Outcome): Outcome =>
  done === "unkept" ? UNKEPT : outcome;

const sourceRef = struct<{
  readonly owes: string;
  readonly to: string;
  readonly id: string;
  readonly why: string;
}>({ owes: text, to: text, id: text, why: text });

const followUpsIn = (owed: Json): readonly string[] => {
  const read = decodeWith(
    list(sourceRef),
    isRecord(owed) ? owed["followUps"] : null,
  );
  return read.kind === "decoded" ? read.value.map((one) => one.id) : [];
};

const MARKER = /<!-- tend follow-ups: ([A-Z0-9 -]+) -->/g;

const SOURCES_MARKER = /<!-- tend follow-ups from: ([^>]+) -->/g;

const NOTED = /^Follow-ups filed by Tend: (.+)$/gm;

const namedIn = (
  bodies: readonly string[],
  marker: RegExp,
): ReadonlySet<string> =>
  new Set(
    bodies.flatMap((body) =>
      [...body.matchAll(marker)].flatMap((found) =>
        found[1]!.split(/[ ,]+/).filter((one) => one !== ""),
      ),
    ),
  );

const ownBodies = (facts: PrFacts): readonly string[] =>
  facts.tend === null
    ? []
    : facts.comments
        .filter((one) => sameLogin(one.by.login, facts.tend!))
        .map((one) => one.body);

type Looked = { readonly tended: readonly Pull[] };

export const looking = async (tend: Tend): Promise<Looked | null> => {
  if (callerOf(tend) === null) return null;
  const read = valueOf(await tend.call("pr.tended", {}), "tended", list(pull));
  const tended = read.kind === "value" ? read.value : [];
  return tended.length > 0 ||
    (await followsIn(tend, tend.caller.garden)).length > 0
    ? { tended }
    : null;
};

const recorded = async (
  tend: Tend,
  held: Pull,
  facts: PrFacts,
): Promise<Outcome> => {
  const asked = await tend.call("pr.owes", {
    owner: held.owner,
    repo: held.repo,
    number: held.number,
  });
  if (
    asked.kind === "done" &&
    (asked.done.delayed === true || asked.done.absent === true)
  )
    return SETTLED;
  const owed = valueOf(asked, "owed", json);
  if (owed.kind !== "value")
    return owed.kind === "refused"
      ? { kind: "failed", refusal: owed.refusal }
      : SETTLED;
  const named = followUpsIn(owed.value);
  const own = ownBodies(facts);
  const markedSources = namedIn(own, SOURCES_MARKER);
  const garden = tend.caller.garden;
  const readsUntil = readsUntilOf(facts);
  const reads = stillReads(tend, facts);
  const done = await changed(tend, held.link, (now) => {
    const was: Follow = now ?? {
      pull: held,
      garden,
      state: facts.state,
      sources: [],
      handled: [],
      filed: [...namedIn(own, MARKER)],
      waits: null,
      mover: null,
      readsUntil,
    };
    const added = named.filter(
      (source) =>
        !was.handled.includes(source) &&
        !was.sources.some((one) => one.source === source) &&
        !markedSources.has(source),
    );
    if (now === null && added.length === 0 && !reads) return "same";
    if (
      now !== null &&
      added.length === 0 &&
      now.garden === garden &&
      now.state === facts.state &&
      now.waits === null &&
      now.readsUntil === readsUntil
    )
      return "same";
    return {
      ...was,
      garden,
      state: facts.state,
      waits: null,
      readsUntil,
      sources: [
        ...was.sources,
        ...added.map((source): Source => ({
          source,
          stage: { kind: "words" },
          waits: null,
        })),
      ],
    };
  });
  return kept(done, SETTLED);
};

const seen = async (tend: Tend, held: Pull, facts: PrFacts): Promise<Outcome> =>
  kept(
    await changed(tend, held.link, (now) =>
      now === null || (now.state === facts.state && now.waits === null)
        ? "same"
        : { ...now, state: facts.state, waits: null },
    ),
    SETTLED,
  );

const sourceWaits = async (
  tend: Tend,
  link: string,
  source: string,
  why: string,
  outcome: Outcome,
): Promise<Outcome> =>
  kept(
    await changed(tend, link, (now) =>
      now === null
        ? "same"
        : withSource(now, source, (each) => ({ ...each, waits: why })),
    ),
    outcome,
  );

const ticketAs = async (
  tend: Tend,
  link: string,
  one: Placed,
  move: (ticket: Ticket) => Ticket,
): Promise<boolean> =>
  (await changed(tend, link, (now) =>
    now === null ? "same" : withTicket(now, one.source.source, one.at, move),
  )) !== "unkept";

type Run = { readonly inTime: () => boolean; readonly whenHeld: Outcome };

const LOOKING: Run = { inTime: () => true, whenHeld: SETTLED };

type Moving = {
  readonly held: Pull;
  readonly facts: PrFacts;
  readonly holder: string;
  readonly run: Run;
};

const CLAIM_MS = 2 * TOOL_DEADLINE_MS;

const ENDED_WITHIN_MS = TOOL_DEADLINE_MS / 4;

const holds = async (
  tend: Tend,
  { held, holder }: Moving,
): Promise<boolean> => {
  const now = tend.world.clock.now();
  const done = await changed(tend, held.link, (was) =>
    was === null ||
    (was.mover !== null && was.mover.holder !== holder && was.mover.until > now)
      ? "same"
      : { ...was, mover: { holder, until: now + CLAIM_MS } },
  );
  return done === "changed";
};

const released = async (
  tend: Tend,
  { held, holder }: Moving,
): Promise<void> => {
  await changed(tend, held.link, (was) =>
    was === null || was.mover?.holder !== holder
      ? "same"
      : { ...was, mover: null },
  );
};

type Step = (tend: Tend, at: Moving, now: Follow) => Promise<Outcome>;

const closing = struct<{
  readonly ticket: string;
  readonly closing: { readonly kind: string };
}>({ ticket: text, closing: struct({ kind: text }) });

type Known =
  | {
      readonly kind: "known";
      readonly follows: string | null;
      readonly why: string | null;
    }
  | { readonly kind: "failed"; readonly outcome: Outcome };

const knownOf = async (
  tend: Tend,
  named: readonly string[],
): Promise<Known> => {
  if (named.length === 0)
    return { kind: "known", follows: null, why: NO_TICKET };
  const answer = await tend.call("tickets.closed", { tickets: [...named] });
  if (answer.kind === "refused")
    return { kind: "failed", outcome: outcomeOf(answer) };
  const read = valueOf(answer, "closed", list(closing));
  if (read.kind !== "value") return { kind: "failed", outcome: SETTLED };
  const follows =
    named.find(
      (one) =>
        !read.value.some(
          (closed) => closed.ticket === one && closed.closing.kind === "gone",
        ),
    ) ?? null;
  return {
    kind: "known",
    follows,
    why: follows === null ? NO_TICKET_KNOWN : null,
  };
};

const NOT_NAMED = [NO_TICKET, NO_TICKET_KNOWN];

const unfiled = (source: Source): boolean => {
  const written = writtenOf(source);
  return (
    written !== null &&
    written.tickets.length > 0 &&
    written.tickets.every((ticket) => ticket.filed === null)
  );
};

const followed: Step = async (tend, { held, facts }, now) => {
  const sources = now.sources.filter(unfiled).map((one) => one.source);
  if (sources.length === 0) return SETTLED;
  const known = await knownOf(tend, ticketsOfPull(facts));
  if (known.kind === "failed") return known.outcome;
  const done = await changed(tend, held.link, (was) => {
    if (was === null) return "same";
    return sources.reduce(
      (one, source) =>
        withSource(one, source, (each) => {
          const written = writtenOf(each);
          if (written === null || !unfiled(each)) return each;
          return {
            ...each,
            waits:
              known.why ??
              (each.waits !== null && NOT_NAMED.includes(each.waits)
                ? null
                : each.waits),
            stage: { ...written, follows: known.follows },
          };
        }),
      was,
    );
  });
  return kept(done, SETTLED);
};

const fileKey = (held: Pull, one: Placed): string =>
  `follow-up:${held.owner}/${held.repo}#${held.number}:${one.source.source}:${one.at}`;

const descriptionOf = (held: Pull, one: Placed): string =>
  `${one.ticket.description}\n\nAsked for by ${one.written.from.by} in ${one.written.from.where} on ${held.link}.`;

const filedAll: Step = async (tend, at, now) => {
  const { held } = at;
  const over = overCap(now);
  for (const one of placedOf(now).filter(
    (each) =>
      each.ticket.filed === null &&
      each.written.follows !== null &&
      !over.has(placeOf(each)),
  )) {
    if (!(await holds(tend, at))) return SETTLED;
    const answer = await tend.call("tickets.file", {
      key: fileKey(held, one),
      as: { kind: "followUp", follows: one.written.follows },
      title: one.ticket.title,
      description: descriptionOf(held, one),
    });
    if (answer.kind === "refused")
      return sourceWaits(
        tend,
        held.link,
        one.source.source,
        `Linear did not take its ticket: ${answer.refusal.why}`,
        outcomeOf(answer),
      );
    const filed = valueOf(answer, "ticket", text);
    if (filed.kind !== "value") return SETTLED;
    const done = await changed(tend, held.link, (was) => {
      if (was === null) return "same";
      const ticketed = withTicket(was, one.source.source, one.at, (ticket) =>
        ticket.filed === null ? { ...ticket, filed: filed.value } : ticket,
      );
      return {
        ...ticketed,
        filed: was.filed.includes(filed.value)
          ? was.filed
          : [...was.filed, filed.value],
      };
    });
    if (done === "unkept") return UNKEPT;
  }
  return SETTLED;
};

const lineOf = (one: Placed): string =>
  `- ${one.ticket.filed}: ${one.ticket.title}, from what ${one.written.from.by} wrote in ${one.written.from.where}`;

const followsOf = (placed: readonly Placed[]): readonly string[] => [
  ...new Set(
    placed.flatMap((one) =>
      one.written.follows === null ? [] : [one.written.follows],
    ),
  ),
];

const replyOf = (placed: readonly Placed[]): string =>
  `${followsOf(placed)
    .map(
      (follows) =>
        `Filed in Linear as follow-ups of ${follows}:\n${placed
          .filter((one) => one.written.follows === follows)
          .map(lineOf)
          .join("\n")}`,
    )
    .join(
      "\n\n",
    )}\n\n<!-- tend follow-ups: ${placed.map((one) => one.ticket.filed).join(" ")} -->\n<!-- tend follow-ups from: ${[...new Set(placed.map((one) => one.source.source))].join(" ")} -->`;

const marked = async (
  tend: Tend,
  link: string,
  placed: readonly Placed[],
  mark: (ticket: Ticket) => Ticket,
): Promise<boolean> => {
  for (const one of placed)
    if (!(await ticketAs(tend, link, one, mark))) return false;
  return true;
};

const replied: Step = async (tend, at, now) => {
  const { held } = at;
  const pending = placedOf(now).filter(
    (one) => one.ticket.filed !== null && !one.ticket.replied,
  );
  if (pending.length === 0) return SETTLED;
  const latest = await fresh(tend, held, "all");
  if (latest.kind !== "found")
    return sourceWaits(
      tend,
      held.link,
      pending[0]!.source.source,
      unreadable(latest.why),
      failedWith(latest.why),
    );
  if (latest.facts.tend === null)
    return sourceWaits(
      tend,
      held.link,
      pending[0]!.source.source,
      LOGIN_UNKNOWN,
      SETTLED,
    );
  const named = namedIn(ownBodies(latest.facts), MARKER);
  const toPost = pending.filter((one) => !named.has(one.ticket.filed!));
  if (
    !(await marked(
      tend,
      held.link,
      pending.filter((one) => named.has(one.ticket.filed!)),
      (ticket) => ({ ...ticket, replied: true }),
    ))
  )
    return UNKEPT;
  if (toPost.length === 0 || !(await holds(tend, at))) return SETTLED;
  const answer = await tend.call("pr.reply", {
    owner: held.owner,
    repo: held.repo,
    number: held.number,
    replies: [{ outcome: "comment", body: replyOf(toPost) }],
  });
  if (answer.kind === "refused")
    return sourceWaits(
      tend,
      held.link,
      toPost[0]!.source.source,
      `GitHub did not take the reply naming its tickets: ${answer.refusal.why}`,
      outcomeOf(answer),
    );
  const posted = valueOf(answer, "posted", whole);
  if (posted.kind !== "value" || posted.value === 0)
    return sourceWaits(
      tend,
      held.link,
      toPost[0]!.source.source,
      "GitHub did not take the reply naming its tickets",
      SETTLED,
    );
  return (await marked(tend, held.link, toPost, (ticket) => ({
    ...ticket,
    replied: true,
  })))
    ? SETTLED
    : UNKEPT;
};

const noteOf = (held: Pull, placed: readonly Placed[]): string =>
  `Follow-ups of this ticket, for its closing note, from ${held.link}:\n${placed.map(lineOf).join("\n")}\n\nFollow-ups filed by Tend: ${placed.map((one) => one.ticket.filed).join(", ")}`;

const notedOn = async (
  tend: Tend,
  at: Moving,
  follows: string,
  pending: readonly Placed[],
): Promise<Outcome> => {
  const { held } = at;
  const read = valueOf(
    await tend.call("tickets.comments", { ticket: follows }),
    "comments",
    list(text),
  );
  if (read.kind === "refused")
    return sourceWaits(
      tend,
      held.link,
      pending[0]!.source.source,
      `Linear did not show Tend's comments on ${follows}: ${read.refusal.why}`,
      { kind: "failed", refusal: read.refusal },
    );
  if (read.kind !== "value") return SETTLED;
  const named = namedIn(read.value, NOTED);
  const toPost = pending.filter((one) => !named.has(one.ticket.filed!));
  if (
    !(await marked(
      tend,
      held.link,
      pending.filter((one) => named.has(one.ticket.filed!)),
      (ticket) => ({ ...ticket, noted: true }),
    ))
  )
    return UNKEPT;
  if (toPost.length === 0 || !(await holds(tend, at))) return SETTLED;
  const answer = await tend.call("tickets.comment", {
    issueId: follows,
    body: noteOf(held, toPost),
  });
  if (answer.kind === "refused")
    return sourceWaits(
      tend,
      held.link,
      toPost[0]!.source.source,
      `Linear did not take the comment on ${follows}: ${answer.refusal.why}`,
      outcomeOf(answer),
    );
  if (answer.kind !== "done") return SETTLED;
  return (await marked(tend, held.link, toPost, (ticket) => ({
    ...ticket,
    noted: true,
  })))
    ? SETTLED
    : UNKEPT;
};

const noted: Step = async (tend, at, now) => {
  const pending = placedOf(now).filter(
    (one) =>
      one.ticket.filed !== null && one.ticket.replied && !one.ticket.noted,
  );
  for (const follows of followsOf(pending)) {
    const outcome = await notedOn(
      tend,
      at,
      follows,
      pending.filter((one) => one.written.follows === follows),
    );
    if (outcome.kind !== "settled") return outcome;
  }
  return SETTLED;
};

export const ticketQuoted = (one: Placed): string =>
  quoted(`${one.ticket.title}\n\n${one.ticket.description}`);

export const fromWords = (link: string, one: Placed): string =>
  `${one.ticket.filed} is filed in Linear as a follow-up of ${one.written.follows}, from what ${one.written.from.by} wrote in ${one.written.from.where} on ${link}`;

const askKeyOf = (one: Placed): string => `follow-up ${one.ticket.filed}`;

const askOf = (link: string, one: Placed, now: number): Trouble => ({
  key: askKeyOf(one),
  holdsUp: null,
  context: `${fromWords(link, one)}:\n\n${ticketQuoted(one)}`,
  questions: [
    {
      question: `Start a Builder on ${titled(one.ticket.title, one.ticket.filed!)} now?`,
      options: [
        {
          label: START_NOW,
          consequence: `A Builder starts on ${one.ticket.filed} in this garden.`,
          lean: false,
          whole: null,
          call: {
            tool: "follow-ups.start",
            input: { ticket: one.ticket.filed },
          },
        },
        {
          label: LATER,
          consequence: `${one.ticket.filed} stays filed in Linear, and nothing more is done.`,
          lean: false,
          whole: null,
          call: {
            tool: "follow-ups.later",
            input: { ticket: one.ticket.filed },
          },
        },
      ],
      several: false,
    },
  ],
  wait: { kind: "nothing" },
  answerBy: stampOf(now + ASK_WITHIN_MS),
});

const settledAsks = async (
  tend: Tend,
  link: string,
  now: Follow,
): Promise<Outcome> => {
  const asked = placedOf(now).flatMap((one) =>
    one.ticket.answered.kind === "asked" ? [one.ticket.answered.ask] : [],
  );
  if (asked.length === 0) return SETTLED;
  const read = tend.asksOpen();
  const open = new Set<string>(
    read.kind === "asks" ? read.asks.map((one) => one.ask) : asked,
  );
  const closed = (ticket: Ticket): Ticket => {
    if (ticket.answered.kind !== "asked") return ticket;
    if (!alive(tend, ticket.answered.by))
      return { ...ticket, answered: { kind: "unasked" } };
    return open.has(ticket.answered.ask)
      ? ticket
      : { ...ticket, answered: { kind: "later" } };
  };
  return kept(
    await changed(tend, link, (was) =>
      was === null
        ? "same"
        : placedOf(was).reduce(
            (one, each) => withTicket(one, each.source.source, each.at, closed),
            was,
          ),
    ),
    SETTLED,
  );
};

const toAsk = (ticket: Ticket): boolean =>
  ticket.filed !== null &&
  ticket.noted &&
  (ticket.answered.kind === "unasked" || ticket.answered.kind === "asking");

const standing = (
  tend: Tend,
  one: Placed,
): { readonly by: string; readonly ask: string } | null => {
  const answered = one.ticket.answered;
  if (answered.kind !== "asking") return null;
  const open = tend.asksOpen();
  const found =
    open.kind === "asks"
      ? open.asks.find(
          (each) => each.key === askKeyOf(one) && each.from === answered.by,
        )
      : undefined;
  return found === undefined ? null : { by: found.from, ask: found.ask };
};

const asked: Step = async (tend, at, now) => {
  const { held } = at;
  const ended = await settledAsks(tend, held.link, now);
  if (ended.kind !== "settled") return ended;
  const garden = tend.caller.garden;
  const latest = await followOf(tend, held.link);
  for (const one of latest === null
    ? []
    : placedOf(latest).filter((each) => toAsk(each.ticket))) {
    if (!(await holds(tend, at))) return SETTLED;
    const open = standing(tend, one);
    if (open !== null) {
      if (
        !(await ticketAs(tend, held.link, one, (ticket) =>
          ticket.answered.kind === "asking" && ticket.answered.by === open.by
            ? {
                ...ticket,
                answered: { kind: "asked", by: open.by, ask: open.ask },
              }
            : ticket,
        ))
      )
        return UNKEPT;
      continue;
    }
    if (
      !(await ticketAs(tend, held.link, one, (ticket) =>
        toAsk(ticket)
          ? { ...ticket, answered: { kind: "asking", by: garden } }
          : ticket,
      ))
    )
      return UNKEPT;
    const raised = await tend.gardenTrouble(
      askOf(held.link, one, tend.world.clock.now()),
    );
    if (raised.kind === "refused") return outcomeOf(raised);
    const ask = askedId(raised);
    if (ask === null) return SETTLED;
    if (
      !(await ticketAs(tend, held.link, one, (ticket) =>
        ticket.answered.kind === "asking" && ticket.answered.by === garden
          ? { ...ticket, answered: { kind: "asked", by: garden, ask } }
          : ticket,
      ))
    )
      return UNKEPT;
  }
  return SETTLED;
};

const STEPS: readonly Step[] = [followed, filedAll, replied, noted, asked];

const steps = async (tend: Tend, at: Moving): Promise<Outcome> => {
  for (const step of STEPS) {
    if (!at.run.inTime()) return failedWith(RAN_OUT);
    const now = await followOf(tend, at.held.link);
    if (now === null) return SETTLED;
    const outcome = await step(tend, at, now);
    if (outcome.kind !== "settled") return outcome;
  }
  return SETTLED;
};

const stepped = async (
  tend: Tend,
  held: Pull,
  facts: PrFacts,
  run: Run,
): Promise<Outcome> => {
  const at: Moving = { held, facts, holder: tend.world.ids.mint(), run };
  if (!(await holds(tend, at))) return run.whenHeld;
  const outcome = await steps(tend, at);
  await released(tend, at);
  return outcome;
};

type Reads = Map<string, Read>;

const read = async (tend: Tend, held: Pull, reads: Reads): Promise<Read> => {
  const found = await forLook(tend, held, TELLING);
  if (found.kind === "delayed") {
    const late: Read = { kind: "failed", outcome: SETTLED };
    reads.set(held.link, late);
    return late;
  }
  const got: Read =
    found.kind === "found"
      ? { kind: "read", facts: found.facts }
      : { kind: "failed", outcome: failedOf(found) };
  reads.set(held.link, got);
  if (found.kind !== "found")
    await changed(tend, held.link, (now) =>
      now === null || now.waits === unreadable(found.why)
        ? "same"
        : { ...now, waits: unreadable(found.why) },
    );
  return got;
};

const movedTended = async (
  tend: Tend,
  held: Pull,
  run: Run,
  reads: Reads,
): Promise<Outcome> => {
  const facts = await read(tend, held, reads);
  if (facts.kind === "failed") return facts.outcome;
  const outcome = await recorded(tend, held, facts.facts);
  return outcome.kind === "settled"
    ? stepped(tend, held, facts.facts, run)
    : outcome;
};

const untended = async (tend: Tend, held: Pull): Promise<boolean> => {
  const read = valueOf(
    await tend.call("pr.tender", {
      owner: held.owner,
      repo: held.repo,
      number: held.number,
    }),
    "tender",
    nullable(text),
  );
  return read.kind === "value" && read.value === null;
};

type Forgets = "now" | "afterReading";

const forgettable = (tend: Tend, one: Follow, forgets: Forgets): boolean =>
  allDone(one) && (forgets === "now" || !readsOn(one, tend.world.clock.now()));

const forgotten = async (
  tend: Tend,
  held: Pull,
  forgets: Forgets,
): Promise<Outcome> => {
  const now = await followOf(tend, held.link);
  if (
    now === null ||
    !forgettable(tend, now, forgets) ||
    !(await untended(tend, held))
  )
    return SETTLED;
  return kept(
    await changed(tend, held.link, (was) =>
      was !== null && forgettable(tend, was, forgets) ? null : "same",
    ),
    SETTLED,
  );
};

const movedUntended = async (
  tend: Tend,
  held: Pull,
  run: Run,
  reads: Reads,
): Promise<Outcome> => {
  const facts = await read(tend, held, reads);
  if (facts.kind === "failed") return facts.outcome;
  const outcome = stillReads(tend, facts.facts)
    ? await recorded(tend, held, facts.facts)
    : await seen(tend, held, facts.facts);
  const moved =
    outcome.kind === "settled"
      ? await stepped(tend, held, facts.facts, run)
      : outcome;
  return moved.kind === "settled"
    ? forgotten(tend, held, run === LOOKING ? "afterReading" : "now")
    : moved;
};

const askerGone = (tend: Tend, ticket: Ticket): boolean =>
  ticket.answered.kind === "asked" && !alive(tend, ticket.answered.by);

const owesWork = (tend: Tend, one: Follow): boolean => {
  const over = overCap(one);
  return placedOf(one).some((each) =>
    each.ticket.filed === null
      ? each.written.follows !== null && !over.has(placeOf(each))
      : !each.ticket.replied ||
        !each.ticket.noted ||
        toAsk(each.ticket) ||
        askerGone(tend, each.ticket),
  );
};

const rehomed = async (tend: Tend, from: string): Promise<boolean> => {
  const garden = tend.caller.garden;
  const moved = await Promise.all(
    (await followsIn(tend, from)).map((one) =>
      changed(tend, one.pull.link, (now) =>
        now === null || now.garden !== from ? "same" : { ...now, garden },
      ),
    ),
  );
  return !moved.includes("unkept");
};

export const RAN_OUT = "the time to move it ran out";

export const ANOTHER_MOVE = "another move of it was not done yet";

export const waitsForAFixer = (why: string): string =>
  `waits for a Fixer: ${why}`;

export const finishedUntended = async (
  tend: Tend,
  ended: string,
): Promise<void> => {
  if (!(await rehomed(tend, ended)))
    throw new Error(
      `follow-ups could not hand what ${ended}'s garden kept to the garden it grew in, so this end runs again`,
    );
  const until = tend.world.clock.now() + ENDED_WITHIN_MS;
  const ending: Run = {
    inTime: () => tend.world.clock.now() < until,
    whenHeld: failedWith(ANOTHER_MOVE),
  };
  for (const one of await followsIn(tend, tend.caller.garden)) {
    const outcome = !ending.inTime()
      ? failedWith(RAN_OUT)
      : !(await untended(tend, one.pull))
        ? SETTLED
        : owesWork(tend, one)
          ? await movedUntended(tend, one.pull, ending, new Map())
          : await forgotten(tend, one.pull, "now");
    if (outcome.kind === "failed")
      await changed(tend, one.pull.link, (now) =>
        now === null
          ? "same"
          : { ...now, waits: waitsForAFixer(outcome.refusal.why) },
      );
  }
};

export const lookThen = async (
  tend: Tend,
  looked: Looked,
): Promise<Outcome> => {
  const fixer = callerOf(tend);
  if (fixer === null) return SETTLED;
  const garden = tend.caller.garden;
  const outcomes: Outcome[] = [];
  const reads: Reads = new Map();
  for (const held of looked.tended)
    outcomes.push(await movedTended(tend, held, LOOKING, reads));
  const tended = new Set(looked.tended.map((one) => one.link));
  for (const one of await followsIn(tend, garden))
    if (!tended.has(one.pull.link) && (await untended(tend, one.pull)))
      outcomes.push(await movedUntended(tend, one.pull, LOOKING, reads));
  outcomes.push(
    await toRead(
      tend,
      garden,
      async (held) => reads.get(held.link) ?? read(tend, held, reads),
    ),
  );
  return outcomes.find((one) => one.kind !== "settled") ?? SETTLED;
};

export type AskedOne = {
  readonly kind: "asked";
  readonly follow: Follow;
  readonly placed: Placed;
};

export type Asked = AskedOne | { readonly kind: "none" };

const askedHere = (garden: string, ticket: Ticket): boolean =>
  (ticket.answered.kind === "asked" || ticket.answered.kind === "asking") &&
  ticket.answered.by === garden;

export const askedFor = async (tend: Tend, ticket: string): Promise<Asked> => {
  for (const follow of await allFollows(tend)) {
    const placed = placedOf(follow).find(
      (one) =>
        one.ticket.filed === ticket &&
        askedHere(tend.caller.garden, one.ticket),
    );
    if (placed !== undefined) return { kind: "asked", follow, placed };
  }
  return { kind: "none" };
};

export const answered = async (
  tend: Tend,
  asked: AskedOne,
  answer: "started" | "later",
): Promise<boolean> => {
  if (
    !(await ticketAs(tend, asked.follow.pull.link, asked.placed, (ticket) =>
      askedHere(tend.caller.garden, ticket)
        ? { ...ticket, answered: { kind: answer } }
        : ticket,
    ))
  )
    return false;
  await forgotten(tend, asked.follow.pull, "now");
  return true;
};
