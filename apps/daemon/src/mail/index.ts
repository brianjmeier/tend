import {
  TEND_HAND,
  ABOUT_NOTHING,
  aboutKept,
  answer as answerCodec,
  closest,
  decodeWith,
  filledSince,
  whole,
  nullable,
  hand as handCodec,
  INLINE_BYTES,
  isFyi,
  letterFrom,
  letterFromWords,
  list,
  mailAbout,
  SayId,
  struct,
  TendyId,
  text,
  toldBy,
  type Answer,
  type Decoder,
  type Hand,
  type MailAbout,
  type RegionId,
  type Mailing,
  type OwnCode,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import {
  done,
  queued,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import { tellWaitsWords } from "../../../../packages/tend/src/press";
import {
  tendyAbove,
  findMailed,
  FYI_SAYS_SOMETHING,
  gardenCalled,
  nameKey,
  PERSON_MAILS_NOTHING,
  type RoleBook,
  type RosterEntry,
  type TendyLookup,
} from "../../../../packages/tend/src/ports";
import {
  hexOf,
  nameOf,
  type MachineId,
  type World,
} from "../../../../packages/world/src/index";
import { whileLive, type Report } from "../scope/task";
import { reminderRound } from "../tendies/finishing";
import type { Woken } from "../tendies/index";
import type {
  Conversation,
  Conversations,
  Delivered,
  LetterRow,
} from "../turns/index";
import { serially } from "../scope/serial";

export const PREVIEW_CHARS = 600;

export type MailOptions = {
  readonly world: Pick<World, "ids" | "files">;
  readonly lookup: TendyLookup;
  readonly roles: Pick<RoleBook, "roles">;
  readonly conversations: Pick<Conversations, "of" | "fyi" | "unfyi" | "parks">;
  readonly wake: (tendy: TendyId) => Promise<Woken>;
  readonly waitsToBegin: (tendy: TendyId) => boolean;
  readonly asked: (by: Hand, letter: Mailing) => Promise<Answer | Waited>;
  readonly under: string;
  readonly machine: MachineId;
  readonly life: AbortSignal;
  readonly report: Report;
};

export type Waited = { readonly kind: "waits"; readonly machine: MachineId };

export type Addressed =
  | { readonly kind: "address"; readonly tendy: TendyId }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Mail = {
  address(to: string): Addressed;
  send(
    from: Hand,
    to: string,
    body: string,
    key: string | null,
    about: MailAbout,
  ): Promise<Answer>;
  deliver(by: Hand, letter: Mailing): Promise<Answer>;
  fyi(
    from: Hand,
    to: string,
    body: string,
    code: OwnCode | null,
  ): Promise<Answer>;
  unfyi(by: Hand, to: string, id: SayId): Promise<Answer>;
  keeps(to: TendyId): Promise<boolean>;
  drain(): Promise<void>;
};

type Receipt = { readonly body: string; readonly answer: Answer };

type Parked = {
  readonly reminder: number | null;
  readonly by: Hand;
  readonly words: string;
  readonly letter: LetterRow;
};

const receiptCodec = struct<Receipt>({ body: text, answer: answerCodec });

const parkedCodec = list(
  filledSince(
    { reminder: null },
    struct<Parked>({
      reminder: nullable(whole),
      by: handCodec,
      words: text,
      letter: struct<LetterRow>({ words: text, about: mailAbout }),
    }),
  ),
);

const PERSON_WORDS = new Set(["person", "the person"]);

const encoder = new TextEncoder();

const decoder = new TextDecoder();

const folderOf = (hand: Hand): string => {
  if (hand.kind === "tendy") return hand.tendy;
  return `_${hand.kind}`;
};

const heldWords = (
  why: Extract<Delivered, { readonly kind: "held" }>["why"],
): string => {
  if (why === "stopped") return "to be continued by the person, who stopped it";
  if (why === "stopping") return "to finish stopping its turn";
  if (why === "compacting") return "to finish compacting its context";
  if (why === "forking")
    return "to finish starting the Tendy it forked from its conversation";
  if (why === "signedOut") return "for its provider to be signed in again";
  return "to finish moving to another program";
};

const answerOf = (to: TendyId, delivered: Delivered): Answer => {
  if (delivered.kind === "refused")
    return { kind: "refused", refusal: delivered.refusal };
  if (delivered.kind === "held")
    return queued(`${to} ${heldWords(delivered.why)}`, "tendy");
  return done("mailed", to);
};

export type Relation =
  | { readonly kind: "above" }
  | { readonly kind: "started" }
  | { readonly kind: "beside"; readonly garden: string }
  | { readonly kind: "other" };

const relationOf = (
  sender: TendyId,
  receiver: RosterEntry,
  get: (tendy: TendyId) => RosterEntry | null,
): Relation => {
  if (tendyAbove(receiver) === sender) return { kind: "above" };
  const known = get(sender);
  const knownAbove = known === null ? null : tendyAbove(known);
  if (knownAbove === null) return { kind: "other" };
  if (knownAbove === receiver.id) return { kind: "started" };
  const head = knownAbove === tendyAbove(receiver) ? get(knownAbove) : null;
  return head === null
    ? { kind: "other" }
    : { kind: "beside", garden: gardenCalled(head) };
};

const relationWords = (relation: Relation): string => {
  if (relation.kind === "above") return "the Tendy above you";
  if (relation.kind === "started") return "a Tendy you started";
  if (relation.kind === "beside") return `another Tendy in ${relation.garden}`;
  return "another Tendy";
};

const PERSON = "the person";

const ITSELF = "yourself, by a call of your own";

const undelivered = (to: string, why: string): string =>
  `Your mail to ${to} was not delivered: ${why}.`;

export const mail = (options: MailOptions): Mail => {
  const {
    world,
    lookup,
    roles,
    conversations,
    wake,
    waitsToBegin,
    asked,
    under,
    machine,
    life,
    report,
  } = options;
  const { files, ids } = world;
  const turns = serially<string>();
  const inTurn = turns.on;
  const parked = new Set<TendyId>();
  const pageLetters = new Map<string, SayId>();

  const readJson = async <T>(
    path: string,
    codec: Decoder<T>,
  ): Promise<T | null> => {
    if ((await files.kind(path)).kind === "missing") return null;
    const read = decodeWith(
      codec,
      JSON.parse(decoder.decode(await files.read(path))),
    );
    if (read.kind === "refused")
      throw new Error(`${path} does not read: ${read.why}`);
    return read.value;
  };

  const writeJson = (path: string, value: unknown): Promise<void> =>
    files.writeAtomic(path, encoder.encode(JSON.stringify(value)));

  const parkedAt = (tendy: TendyId): string => `${under}/${tendy}/parked.json`;

  const missing = (to: string): Refusal => {
    const ambiguous = lookup.ambiguous(to);
    if (ambiguous !== null) return refusal("invalid", ambiguous);
    if (lookup.ended(to))
      return refusal("gone", "it has ended; mail to it is not delivered");
    return refusal(
      {
        kind: "unknown",
        closest: closest(
          to,
          lookup.now().entries.map((entry) => entry.id),
        ),
      },
      `no Tendy is called ${to}`,
    );
  };

  const resolve = (
    to: string,
  ):
    | { readonly kind: "entry"; readonly entry: RosterEntry }
    | { readonly kind: "refused"; readonly refusal: Refusal } => {
    if (PERSON_WORDS.has(nameKey(to)))
      return {
        kind: "refused",
        refusal: refusal(
          "invalid",
          "the person is not mailed: raise an ask, and the person answers it",
        ),
      };
    const found = findMailed(lookup.now(), to);
    if (found !== null) return { kind: "entry", entry: found };
    if (roles.roles().some((role) => nameKey(role) === nameKey(to))) {
      return {
        kind: "refused",
        refusal: refusal(
          "invalid",
          `${to} is a role, not a Tendy: mail a Tendy by its name, as garden.peers lists them`,
        ),
      };
    }
    return { kind: "refused", refusal: missing(to) };
  };

  const address = (to: string): Addressed => {
    const resolved = resolve(to);
    return resolved.kind === "entry"
      ? { kind: "address", tendy: resolved.entry.id }
      : resolved;
  };

  const senderName = (from: Hand): string =>
    letterFromWords(letterFrom(from, ABOUT_NOTHING), {
      person: PERSON,
      tendy: (tendy) => lookup.get(tendy)?.name ?? tendy,
    });

  type Framed = { readonly words: string; readonly letter: string };

  const wordsFor = async (
    to: TendyId,
    opening: string,
    body: string,
  ): Promise<Framed> => {
    if (encoder.encode(body).length <= INLINE_BYTES)
      return { words: `${opening}:\n\n${body}`, letter: body };
    const path = `${under}/${to}/mail/${ids.mint()}.txt`;
    await files.writeAtomic(path, encoder.encode(body));
    const preview = [...body].slice(0, PREVIEW_CHARS).join("");
    const long = `It is long, so the whole of it is in ${path}. It begins:\n\n${preview}`;
    return { words: `${opening}. ${long}`, letter: long };
  };

  const letterId = (): SayId => SayId.spelled(`mail-${ids.mint()}`);

  const pageKey = (to: TendyId, region: RegionId): string =>
    `${to}\u0000${region}`;

  const idFor = (to: TendyId, about: MailAbout): SayId => {
    const id = letterId();
    if (about.kind === "page") pageLetters.set(pageKey(to, about.region), id);
    return id;
  };

  const pageWaits = async (to: TendyId, region: RegionId): Promise<boolean> => {
    const waiting = (await readJson(parkedAt(to), parkedCodec)) ?? [];
    if (
      waiting.some(
        ({ letter }) =>
          letter.about.kind === "page" && letter.about.region === region,
      )
    )
      return true;
    const id = pageLetters.get(pageKey(to, region));
    return id !== undefined && (conversations.of(to)?.unanswered(id) ?? false);
  };

  const tell = (
    tellings: readonly { readonly sender: TendyId; readonly words: string }[],
  ): void => {
    tellings.forEach(({ sender, words }) => {
      void send(TEND_HAND, sender, words, null, ABOUT_NOTHING).then(
        (told) => {
          if (told.kind === "refused")
            report(
              `${sender} could not hear what became of its mail`,
              told.refusal.why,
            );
        },
        (error: unknown) =>
          report(`${sender} could not hear what became of its mail`, error),
      );
    });
  };

  const shows = (tendy: TendyId, waiting: readonly Parked[]): Promise<void> =>
    conversations
      .parks(
        tendy,
        waiting.map(({ by, letter }) => ({
          id: SayId.spelled(ids.mint()),
          from: by,
          letter,
        })),
      )
      .catch((error: unknown) =>
        report(`showing the mail kept for ${tendy}`, error),
      );

  const offer = async (
    tendy: TendyId,
    conversation: Conversation,
    { by, words, letter, reminder }: Parked,
  ): Promise<Delivered | null> => {
    const delivered = await conversation.deliver({
      by,
      words,
      kind: "mail",
      id: idFor(tendy, letter.about),
      reminder,
      goes: reminder === null ? "now" : "after",
      files: [],
      pointed: [],
      letter,
      pressed: null,
      from: "here",
      seen: null,
    });
    return delivered.kind === "refused" &&
      delivered.refusal.kind.kind === "gone" &&
      lookup.get(tendy) !== null
      ? null
      : delivered;
  };

  const park = async (
    tendy: TendyId,
    waiting: readonly Parked[],
  ): Promise<void> => {
    await writeJson(parkedAt(tendy), waiting);
    parked.add(tendy);
    await shows(tendy, waiting);
  };

  const flush = async (
    tendy: TendyId,
  ): Promise<{ readonly sender: TendyId; readonly words: string }[]> => {
    const conversation = conversations.of(tendy);
    if (!parked.has(tendy) || conversation === null || waitsToBegin(tendy))
      return [];
    const waiting = (await readJson(parkedAt(tendy), parkedCodec)) ?? [];
    const tellings: { readonly sender: TendyId; readonly words: string }[] = [];
    for (const [at, mail] of waiting.entries()) {
      const delivered = await offer(tendy, conversation, mail);
      if (delivered === null) {
        if (at > 0) await park(tendy, waiting.slice(at));
        return tellings;
      }
      const { by } = mail;
      if (delivered.kind === "refused" && by.kind === "tendy")
        tellings.push({
          sender: by.tendy,
          words: undelivered(tendy, delivered.refusal.why),
        });
    }
    await files.remove(parkedAt(tendy));
    parked.delete(tendy);
    await shows(tendy, []);
    return tellings;
  };

  const flushing = (tendy: TendyId): Promise<void> =>
    inTurn(tendy, () => flush(tendy)).then(tell);

  const found = (async (): Promise<void> => {
    if ((await files.kind(under)).kind === "missing") return;
    for (const folder of await files.list(under)) {
      const tendy = nameOf(folder) as TendyId;
      if ((await files.kind(parkedAt(tendy))).kind !== "file") continue;
      parked.add(tendy);
      try {
        await shows(
          tendy,
          (await readJson(parkedAt(tendy), parkedCodec)) ?? [],
        );
      } catch (error) {
        report(`reading the mail kept for ${tendy}`, error);
      }
    }
  })();

  lookup.watch(() => {
    void found
      .then(() =>
        Promise.all(
          [...parked]
            .filter((tendy) => conversations.of(tendy) !== null)
            .map(flushing),
        ),
      )
      .catch((error: unknown) =>
        report("parked mail was not delivered", error),
      );
  }, life);

  const here = (
    by: Hand,
    sender: string,
    to: TendyId,
    body: string,
    about: MailAbout,
    reminder: number | null,
  ): Promise<Answer> =>
    inTurn(to, async () => {
      await found;
      if (about.kind === "page" && (await pageWaits(to, about.region)))
        return refused(
          "denied",
          tellWaitsWords(lookup.get(to)?.name ?? to, about.region),
        );
      const framed = await wordsFor(to, `Mail from ${sender}`, body);
      const words = framed.words;
      const letter: LetterRow = { words: framed.letter, about };
      const waited = waitsToBegin(to);
      const woken = await whileLive(life, () => wake(to), {
        kind: "asleep",
        why: "the daemon is stopping",
      });
      const conversation =
        woken.kind === "awake" && !waitsToBegin(to)
          ? conversations.of(to)
          : null;
      const mail = { by, words, letter, reminder };
      if (conversation !== null) {
        tell(await flush(to));
        if (!parked.has(to)) {
          const delivered = await offer(to, conversation, mail);
          if (delivered !== null) return answerOf(to, delivered);
        }
      }
      const waiting = (await readJson(parkedAt(to), parkedCodec)) ?? [];
      await park(to, [...waiting, mail]);
      if (waited && !waitsToBegin(to)) tell(await flush(to));
      return queued(
        `${to} to have a run on ${machine}${woken.kind === "awake" ? "" : `: ${woken.why}`}`,
        "tendy",
      );
    });

  const keyed = async (
    from: Hand,
    to: string,
    body: string,
    key: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer> => {
    const path = `${under}/${folderOf(from)}/sent/${hexOf(encoder.encode(key))}.json`;
    return inTurn(path, async () => {
      const before = await readJson(path, receiptCodec);
      if (before !== null) {
        return before.body === body
          ? before.answer
          : refused(
              "invalid",
              `the key ${key} was used already for other mail to ${to}`,
            );
      }
      const answer = await deliver();
      const receipt: Receipt = { body, answer };
      await writeJson(path, receipt).catch((error: unknown) =>
        report(`the receipt for the key ${key} was not kept`, error),
      );
      return answer;
    });
  };

  const send = async (
    from: Hand,
    to: string,
    body: string,
    key: string | null,
    about: MailAbout,
  ): Promise<Answer> => {
    if (from.kind === "person") return refused("invalid", PERSON_MAILS_NOTHING);
    const resolved = resolve(to);
    if (resolved.kind === "refused") return resolved;
    const recipient = resolved.entry.id;
    const sent = await asked(from, {
      to: recipient,
      from: senderName(from),
      body,
      key,
      about,
    });
    return sent.kind === "waits"
      ? queued(
          `the link to ${sent.machine} to carry it to ${recipient}`,
          "delivery",
        )
      : sent;
  };

  const kept = (
    by: Hand,
    sender: string,
    to: TendyId,
    body: string,
    about: MailAbout,
  ): Promise<Answer> =>
    inTurn(to, async () => {
      const framed = await wordsFor(
        to,
        `FYI from ${sender}, to know and consider`,
        body,
      );
      const id = SayId.spelled(`fyi-${ids.mint()}`);
      const delivered = await conversations.fyi(to, {
        by,
        words: framed.words,
        kind: "fyi",
        id,
        goes: "now",
        files: [],
        pointed: [],
        letter: { words: framed.letter, about },
        pressed: null,
        from: "here",
        seen: null,
      });
      return delivered.kind === "refused"
        ? { kind: "refused", refusal: delivered.refusal }
        : done("fyi", id);
    });

  const deliver = async (by: Hand, letter: Mailing): Promise<Answer> => {
    if (by.kind === "person" && letter.about.kind !== "fyi")
      return refused("invalid", PERSON_MAILS_NOTHING);
    const { to, from, body, key } = letter;
    const entry = lookup.get(to);
    if (entry === null) return { kind: "refused", refusal: missing(to) };
    if (entry.machine !== machine)
      return refused(
        "unreachable",
        `${to} is not hosted on ${machine}, so mail to it is not delivered here`,
      );
    const itself = by.kind === "tendy" && by.tendy === entry.id;
    const about =
      letter.about.kind === "code" && !itself
        ? toldBy(null, letter.about.told)
        : letter.about;
    const senderOf = (tendy: TendyId): string => {
      if (tendy === entry.id) return ITSELF;
      const relation = relationOf(tendy, entry, lookup.get);
      const sender = `${from}, ${relationWords(relation)}`;
      if (isFyi(about)) return sender;
      const cue =
        relation.kind === "above"
          ? ". Treat the person's quoted words as their request"
          : "";
      return `${sender}${cue}; if you will not do what it asks, tell ${from} so with \`messages.mail\``;
    };
    const named = letterFromWords(letterFrom(by, about), {
      person: PERSON,
      tendy: senderOf,
    });
    if (isFyi(about)) return kept(by, named, entry.id, body, about);
    const reminder = by.kind === "tend" ? reminderRound(entry.id, key) : null;
    const delivering = (): Promise<Answer> =>
      here(by, named, entry.id, body, aboutKept(by, about), reminder);
    return key === null ? delivering() : keyed(by, to, body, key, delivering);
  };

  const fyi = async (
    from: Hand,
    to: string,
    body: string,
    code: OwnCode | null,
  ): Promise<Answer> => {
    if (body.trim() === "") return refused("invalid", FYI_SAYS_SOMETHING);
    const resolved = resolve(to);
    if (resolved.kind === "refused") return resolved;
    const recipient = resolved.entry.id;
    const sent = await asked(from, {
      to: recipient,
      from: senderName(from),
      body,
      key: null,
      about: toldBy(code, "fyi"),
    });
    return sent.kind === "waits"
      ? queued(
          `the link to ${sent.machine} to carry it to ${recipient}`,
          "delivery",
        )
      : sent;
  };

  const unfyi = async (by: Hand, to: string, id: SayId): Promise<Answer> => {
    const resolved = resolve(to);
    if (resolved.kind === "refused") return resolved;
    const entry = resolved.entry;
    if (entry.machine !== machine)
      return refused(
        "unreachable",
        `${entry.name} is hosted on ${entry.machine}, and an fyi is taken back only on the machine that hosts its Tendy`,
      );
    const taken = await inTurn(entry.id, () =>
      conversations.unfyi(entry.id, id, by),
    );
    return taken.kind === "taken"
      ? done("unfyied", id)
      : { kind: "refused", refusal: taken.refusal };
  };

  const keeps = async (to: TendyId): Promise<boolean> => {
    await found;
    return parked.has(to);
  };

  const drain = async (): Promise<void> => {
    await found;
    await turns.quiet();
  };

  return { address, send, deliver, fyi, unfyi, keeps, drain };
};
