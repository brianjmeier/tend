import {
  actsFor,
  atRest,
  CallName,
  decodedOr,
  decodeWith,
  defineTool,
  defineToolkit,
  doneAll,
  getTendy,
  json,
  list,
  nullable,
  refused,
  shownKey,
  struct,
  tendyAbove,
  text,
  TOOL_DEADLINE_MS,
  union,
  valueOf,
  whole,
  words,
  type Answer,
  type Ending,
  type Json,
  type Tend,
  type TendyId,
  type WorkState,
} from "tend";

type Under = "caller" | "garden";

type Item = {
  readonly id: string;
  readonly words: string;
  readonly asks: string;
  readonly about: Json;
};

type Starting = {
  readonly by: string;
  readonly at: number;
  readonly once: string;
};

type Receiving = { readonly item: string; readonly at: number };

type Answered = { readonly id: string; readonly digest: string };

type Kept = {
  readonly parent: string;
  readonly then: string;
  readonly reader: string | null;
  readonly starting: Starting | null;
  readonly receiving: readonly Receiving[];
  readonly waiting: readonly Item[];
  readonly answered: readonly Answered[];
  readonly told: readonly string[];
  readonly shown: readonly string[];
};

const ADOPTIONS = ["any", "none"] as const;
export const START_ENDED = "the Reader for this start has already ended";

const UNDERS: readonly Under[] = ["caller", "garden"];

export const READER_ROLE = "reader";

export const READER_BRIEF =
  "Read the items waiting for you with `reading.waiting`, and answer them together with `reading.answer`.";

const ANSWERED_AT_MOST = 200;

const itemCodec = struct<Item>({
  id: text,
  words: text,
  asks: text,
  about: json,
});

const keptCodec = struct<Kept>({
  parent: text,
  then: text,
  reader: nullable(text),
  starting: nullable(struct<Starting>({ by: text, at: whole, once: text })),
  receiving: list(struct<Receiving>({ item: text, at: whole })),
  waiting: list(itemCodec),
  answered: list(struct<Answered>({ id: text, digest: text })),
  told: list(text),
  shown: list(text),
});

const ASSIGNED = "assigned/";

const READER = "reader/";

const assignedKey = (parent: string, key: string): string =>
  `${ASSIGNED}${parent}/${key}`;

const keyIn = (stored: string, parent: string): string =>
  stored.slice(assignedKey(parent, "").length);

const readerKey = (tendy: TendyId): string => `${READER}${tendy}`;

const keptIn = (raw: Json | null): Kept | null =>
  decodedOr(keptCodec, raw, null);

const keptAt = async (tend: Tend, stored: string): Promise<Kept | null> =>
  keptIn(await tend.store.get(stored));

const keyOf = async (tend: Tend, tendy: TendyId): Promise<string | null> =>
  decodedOr(text, await tend.store.get(readerKey(tendy)), null);

const EMPTY_KEY = "the key cannot be empty: it names the work to read";

export const ITEM_WORDS =
  "items are [{ id, words, asks, about }], each a non-empty id, the words to read, what is asked of them with the shape of the answer, and what the assigner is handed back with the answer, and no id twice";

export const thenWords = (then: string): string =>
  `then names the tool that receives each answer as toolkit.tool, and ${then} is not one`;

export const NOT_A_READER =
  "only the Reader reading.assign started reads with reading.waiting and answers with reading.answer, and you were assigned nothing to read";

const ANSWERS_WORDS =
  "answers are [{ item, answer }], at least one, each an item reading.waiting showed you and the answer in the shape its asks says, and no item twice";

const KEPT_NOTHING =
  "reading could not keep which items were answered, so nothing changed: answer them again";

const UNKEPT_START =
  "reading could not keep who reads the key, so nothing started: assign it again";

export const notShownWords = (item: string): string =>
  `${item} is not among the items reading.waiting last showed you: read what waits with reading.waiting, and answer only those`;

export const receivingWords = (item: string): string =>
  `your answer to ${item} is being received in a call still running: answer it again once that call answers`;

export const leftOutWords = (item: string): string =>
  `the tool that receives your answers kept nothing for ${item}: answer it again`;

export type ReadingState =
  | { readonly kind: "reading" }
  | { readonly kind: "starting" }
  | { readonly kind: "idle" }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly items: readonly string[];
    }
  | { readonly kind: "unstarted"; readonly why: string };

export const readingState = union<ReadingState>({
  reading: {},
  starting: {},
  idle: {},
  failed: { why: text, items: list(text) },
  unstarted: { why: text },
});

export const ENDED_WHY = "nothing waits for you to read any more";

export type ReceivedOne = {
  readonly item: string;
  readonly about: Json;
  readonly answer: Json;
};

export type Received = {
  readonly key: string;
  readonly answers: readonly ReceivedOne[];
};

export const THEN_INPUT = {
  key: "string",
  answers: {
    type: "schema",
    schema: { type: "array", items: { type: "object" } },
    description: "[{ item, about, answer }]",
  },
} as const;

export type ItemOutcome =
  | { readonly kind: "kept"; readonly item: string }
  | { readonly kind: "gone"; readonly item: string; readonly why: string }
  | { readonly kind: "refused"; readonly item: string; readonly why: string };

const itemOutcome = union<ItemOutcome>({
  kept: { item: text },
  gone: { item: text, why: text },
  refused: { item: text, why: text },
});

const QUEUED_WORDS =
  "it waits for review before it is kept: answer it again once it is decided";

export const itemOutcomeOf = (item: string, answer: Answer): ItemOutcome => {
  if (answer.kind === "done") return { kind: "kept", item };
  if (answer.kind !== "refused")
    return { kind: "refused", item, why: QUEUED_WORDS };
  return answer.refusal.kind.kind === "gone"
    ? { kind: "gone", item, why: answer.refusal.why }
    : { kind: "refused", item, why: answer.refusal.why };
};

export const receivedAll = (outcomes: readonly ItemOutcome[]): Answer =>
  doneAll({ answered: outcomes as unknown as Json });

export const readerCalling = (tend: Tend): TendyId | null =>
  tend.caller.kind === "tendy" && String(tend.caller.role) === READER_ROLE
    ? tend.caller.who.tendy
    : null;

const receivedCodec = struct<Received>({
  key: text,
  answers: list(struct<ReceivedOne>({ item: text, about: json, answer: json })),
});

type Receive = (
  tend: Tend,
  received: Received,
  reader: TendyId,
) => Promise<Answer>;

export const receiverTool = (
  says: string,
  notReader: string,
  receive: Receive,
) =>
  defineTool({
    says,
    input: THEN_INPUT,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const reader = readerCalling(tend);
      if (reader === null) return refused("denied", notReader);
      const received = decodeWith(receivedCodec, input as unknown as Json);
      return received.kind === "refused"
        ? refused(
            "invalid",
            `answers come as { key, answers: [{ item, about, answer }] }: ${received.why}`,
          )
        : receive(tend, received.value, reader);
    },
  });

export const eachReceived =
  (
    one: (tend: Tend, key: string, received: ReceivedOne) => Promise<Answer>,
  ): Receive =>
  async (tend, input) => {
    const outcomes: ItemOutcome[] = [];
    for (const received of input.answers)
      outcomes.push(
        itemOutcomeOf(received.item, await one(tend, input.key, received)),
      );
    return receivedAll(outcomes);
  };

export const moreLetter = (count: number): string =>
  `${count === 1 ? "One more item waits" : `${count} more items wait`} to be read. Read them with \`reading.waiting\`, and answer them together with \`reading.answer\`.`;

const failedWhy = (state: WorkState, turns: number): string | null => {
  if (state.kind === "held")
    return "its Reader's model refused it or reached a limit";
  if (state.kind === "stoppedByDaemon") return "its Reader was stopped";
  return atRest(state) && turns > 0
    ? "its Reader ended its turn without answering what it was shown"
    : null;
};

const alive = (tend: Tend, tendy: string | null): tendy is TendyId =>
  tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null;

const sameItem = (one: Item, other: Item): boolean =>
  one.id === other.id && one.words === other.words && one.asks === other.asks;

const answeredOf = (item: Item): Answered => ({
  id: item.id,
  digest: shownKey(JSON.stringify([item.words, item.asks])),
});

const wasAnswered = (answered: readonly Answered[], item: Item): boolean => {
  const mark = answeredOf(item);
  return answered.some(
    (one) => one.id === mark.id && one.digest === mark.digest,
  );
};

export const READ_CLAIM_MS = 60_000;

type Asked = {
  readonly stored: string;
  readonly parent: string;
  readonly items: readonly Item[];
  readonly then: string;
};

type Claimed =
  | { readonly kind: "tell"; readonly reader: TendyId; readonly kept: Kept }
  | { readonly kind: "start"; readonly kept: Kept; readonly once: string }
  | { readonly kind: "starting"; readonly waiting: number }
  | { readonly kind: "end"; readonly reader: TendyId; readonly kept: Kept }
  | { readonly kind: "nothing"; readonly kept: Kept | null };

const fresh = (asked: Asked): Kept => ({
  parent: asked.parent,
  then: asked.then,
  reader: null,
  starting: null,
  receiving: [],
  waiting: [],
  answered: [],
  told: [],
  shown: [],
});

const claimedOf = (
  tend: Tend,
  now: Kept,
  asked: Asked,
  by: string,
  at: number,
  minted: string,
): Claimed => {
  const waiting = asked.items.filter((one) => !wasAnswered(now.answered, one));
  const shown = now.shown.filter((id) =>
    waiting.some(
      (one) => one.id === id && now.waiting.some((was) => sameItem(was, one)),
    ),
  );
  const answered = now.answered
    .filter((one) => asked.items.some((item) => item.id === one.id))
    .slice(-ANSWERED_AT_MOST);
  const updated: Kept = {
    ...now,
    then: asked.then,
    waiting,
    answered,
    shown,
    told: now.told.filter((id) => waiting.some((one) => one.id === id)),
  };
  if (alive(tend, now.reader))
    return asked.items.length === 0 && asked.parent === by
      ? { kind: "end", reader: now.reader, kept: updated }
      : { kind: "tell", reader: now.reader, kept: updated };
  if (asked.items.length === 0)
    return {
      kind: "nothing",
      kept: updated.starting === null ? null : updated,
    };
  if (waiting.length === 0) return { kind: "nothing", kept: updated };
  const held =
    now.starting !== null && at - now.starting.at < READ_CLAIM_MS
      ? now.starting
      : null;
  if (held !== null && held.by !== by)
    return { kind: "starting", waiting: waiting.length };
  const starting = held ?? { by, at, once: minted };
  return {
    kind: "start",
    once: starting.once,
    kept: {
      ...updated,
      parent: asked.parent,
      reader: null,
      told: [],
      shown: [],
      receiving: [],
      starting,
    },
  };
};

const claim = async (
  tend: Tend,
  asked: Asked,
  once: string,
): Promise<Claimed | null> => {
  const by = actsFor(tend.caller);
  const at = tend.world.clock.now();
  const seen: { claimed: Claimed | null } = { claimed: null };
  const written = await tend.store.update(asked.stored, (raw) => {
    const now = keptIn(raw);
    const claimed = claimedOf(tend, now ?? fresh(asked), asked, by, at, once);
    seen.claimed = claimed;
    if (claimed.kind === "starting") return raw;
    return JSON.stringify(claimed.kept) === JSON.stringify(now)
      ? raw
      : (claimed.kept as unknown as Json);
  });
  return written.kind === "written" ? seen.claimed : null;
};

const settled = async (
  tend: Tend,
  stored: string,
  change: (now: Kept) => Kept,
): Promise<boolean> => {
  const written = await tend.store.update(stored, (raw) => {
    const now = keptIn(raw);
    const next = now === null ? null : change(now);
    return next === null || next === now ? raw : (next as unknown as Json);
  });
  return written.kind === "written";
};

const orphanOf = async (
  tend: Tend,
  parent: string,
): Promise<TendyId | null> => {
  const readers = tend
    .roster()
    .entries.filter(
      (one) =>
        tendyAbove(one) === parent &&
        one.helping === null &&
        String(one.role) === READER_ROLE,
    );
  for (const one of readers) {
    const stored = await keyOf(tend, one.id);
    if (stored === null || (await keptAt(tend, stored))?.reader !== one.id)
      return one.id;
  }
  return null;
};

const answerOf = (
  reader: TendyId | null,
  waiting: number,
  state: ReadingState,
): Answer => doneAll({ reader, waiting, state });

const stateOf = (tend: Tend, kept: Kept): ReadingState => {
  if (kept.starting !== null) return { kind: "starting" };
  if (!alive(tend, kept.reader)) return { kind: "idle" };
  const entry = getTendy(tend.roster(), kept.reader);
  const why = entry === null ? null : failedWhy(entry.state, entry.turns);
  return why !== null && kept.told.length > 0
    ? { kind: "failed", why, items: kept.told }
    : { kind: "reading" };
};

const readerAt = async (tend: Tend, key: string): Promise<Answer> => {
  const kept = await keptAt(tend, assignedKey(actsFor(tend.caller), key));
  if (kept === null) return doneAll({ reader: null, state: { kind: "idle" } });
  const state = stateOf(tend, kept);
  return doneAll({ reader: state.kind === "idle" ? null : kept.reader, state });
};

const told = async (
  tend: Tend,
  stored: string,
  reader: TendyId,
  kept: Kept,
): Promise<Answer> => {
  const state = stateOf(tend, kept);
  const untold = kept.waiting
    .filter((one) => !kept.told.includes(one.id))
    .map((one) => one.id);
  if (untold.length === 0) return answerOf(reader, kept.waiting.length, state);
  const mailed = await tend.mail(reader, moreLetter(untold.length));
  if (mailed.kind === "refused") return mailed;
  const marked = await settled(tend, stored, (now) => ({
    ...now,
    told: [...now.told, ...untold.filter((id) => !now.told.includes(id))],
  }));
  return marked
    ? answerOf(reader, kept.waiting.length, state)
    : refused("unreachable", UNKEPT_START);
};

const startedBy = (now: Kept, once: string): boolean =>
  now.starting !== null && now.starting.once === once;

const indexed = async (
  tend: Tend,
  stored: string,
  reader: TendyId,
  once: string,
  told: readonly string[],
): Promise<boolean> => {
  const put = await tend.store.put(readerKey(reader), stored);
  return (
    put.kind === "written" &&
    (await settled(tend, stored, (now) =>
      startedBy(now, once)
        ? { ...now, reader, starting: null, told: [...told] }
        : now,
    ))
  );
};

const startReader = (
  tend: Tend,
  stored: string,
  parent: string,
  once: string,
) =>
  tend.start({
    role: READER_ROLE,
    parent: parent as TendyId,
    name: null,
    brief: READER_BRIEF,
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: JSON.stringify([stored, once]),
    reads: { kind: "tip" },
    tells: "nobody",
  });

const start = async (
  tend: Tend,
  stored: string,
  kept: Kept,
  once: string,
  adopt: string,
): Promise<Answer> => {
  const orphan = adopt === "any" ? await orphanOf(tend, kept.parent) : null;
  if (orphan !== null)
    return (await indexed(tend, stored, orphan, once, []))
      ? told(tend, stored, orphan, {
          ...kept,
          reader: orphan,
          starting: null,
          told: [],
        })
      : refused("unreachable", UNKEPT_START);
  const started = await startReader(tend, stored, kept.parent, once);
  const reader = valueOf(started, "started", text);
  if (
    reader.kind !== "value" ||
    (started.kind === "done" && "ended" in started.done)
  ) {
    await settled(tend, stored, (now) =>
      startedBy(now, once) ? { ...now, starting: null } : now,
    );
    return answerOf(null, kept.waiting.length, {
      kind: "unstarted",
      why:
        started.kind === "refused"
          ? started.refusal.why
          : started.kind === "done" && "ended" in started.done
            ? START_ENDED
            : "the start answered no Tendy",
    });
  }
  const id = reader.value as TendyId;
  return (await indexed(
    tend,
    stored,
    id,
    once,
    kept.waiting.map((one) => one.id),
  ))
    ? answerOf(id, kept.waiting.length, { kind: "reading" })
    : refused("unreachable", UNKEPT_START);
};

const released = async (
  tend: Tend,
  stored: string,
  reader: TendyId,
): Promise<void> => {
  await tend.store.update(stored, (raw) => {
    const now = keptIn(raw);
    if (now === null || now.reader !== reader) return raw;
    const left: Kept = {
      ...now,
      reader: null,
      told: [],
      shown: [],
      receiving: [],
    };
    return left.waiting.length === 0 && left.starting === null
      ? null
      : (left as unknown as Json);
  });
  await tend.store.remove(readerKey(reader));
};

const ended = async (
  tend: Tend,
  stored: string,
  reader: TendyId,
): Promise<Answer> => {
  const end = await tend.end(reader, ENDED_WHY);
  if (end.kind === "refused") return end;
  await released(tend, stored, reader);
  return answerOf(null, 0, { kind: "idle" });
};

const itemsRefusal = (items: readonly Item[]): string | null => {
  const blank = items.some(
    (one) =>
      one.id.trim() === "" || one.words.trim() === "" || one.asks.trim() === "",
  );
  return blank || new Set(items.map((one) => one.id)).size !== items.length
    ? ITEM_WORDS
    : null;
};

const assign = async (
  tend: Tend,
  input: {
    readonly key: string;
    readonly under: string;
    readonly adopt: string;
    readonly once: string;
    readonly items: Json;
    readonly then: string;
  },
): Promise<Answer> => {
  if (input.key.trim() === "") return refused("invalid", EMPTY_KEY);
  if (input.once.trim() === "" || !ADOPTIONS.some((one) => one === input.adopt))
    return refused(
      "invalid",
      'once names the start and adopt is "any" or "none"',
    );
  const under = decodeWith(words<Under>(UNDERS), input.under);
  if (under.kind === "refused")
    return refused("invalid", `under is "caller" or "garden": ${under.why}`);
  const items = decodeWith(list(itemCodec), input.items);
  if (items.kind === "refused")
    return refused("invalid", `${ITEM_WORDS}: ${items.why}`);
  const wrong = itemsRefusal(items.value);
  if (wrong !== null) return refused("invalid", wrong);
  if (CallName.parse(input.then).kind === "refused")
    return refused("invalid", thenWords(input.then));
  const parent =
    under.value === "caller" ? actsFor(tend.caller) : tend.caller.garden;
  const stored = assignedKey(parent, input.key);
  const claimed = await claim(
    tend,
    { stored, parent, items: items.value, then: input.then },
    input.once,
  );
  if (claimed === null) return refused("unreachable", UNKEPT_START);
  if (claimed.kind === "starting")
    return answerOf(null, claimed.waiting, { kind: "starting" });
  if (claimed.kind === "nothing") {
    const pending = claimed.kept?.starting;
    if (
      items.value.length === 0 &&
      input.adopt === "none" &&
      pending?.once === input.once &&
      parent === actsFor(tend.caller)
    ) {
      const recovered = await startReader(tend, stored, parent, pending.once);
      if (recovered.kind !== "done") return recovered;
      const reader = valueOf(recovered, "started", text);
      if (!("ended" in recovered.done) && reader.kind === "value") {
        const end = await tend.end(reader.value as TendyId, ENDED_WHY);
        if (end.kind !== "done") return end;
      }
      await tend.store.update(stored, (raw) => {
        const now = keptIn(raw);
        return now !== null &&
          startedBy(now, pending.once) &&
          now.waiting.length === 0
          ? null
          : raw;
      });
    }
    return answerOf(null, 0, { kind: "idle" });
  }
  if (claimed.kind === "end") return ended(tend, stored, claimed.reader);
  if (claimed.kind === "tell")
    return told(tend, stored, claimed.reader, claimed.kept);
  return start(tend, stored, claimed.kept, claimed.once, input.adopt);
};

type Mine = {
  readonly me: TendyId;
  readonly stored: string;
  readonly kept: Kept;
};

const mineOf = async (tend: Tend): Promise<Mine | null> => {
  const me = tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
  const stored = me === null ? null : await keyOf(tend, me);
  const kept = stored === null ? null : await keptAt(tend, stored);
  return me === null || stored === null || kept === null || kept.reader !== me
    ? null
    : { me, stored, kept };
};

export const WAITING_AT_MOST = 48 * 1024;

const ENCODER = new TextEncoder();

const sizeOf = (item: Item): number =>
  ENCODER.encode(item.words).length + ENCODER.encode(item.asks).length;

const receivingNow = (now: Kept, item: string, at: number): boolean =>
  now.receiving.some(
    (one) => one.item === item && at - one.at < TOOL_DEADLINE_MS,
  );

type Shown = { readonly items: readonly Item[]; readonly more: number };

const shownOf = (now: Kept, at: number): Shown => {
  const open = now.waiting.filter((one) => !receivingNow(now, one.id, at));
  const items: Item[] = [];
  const size = { total: 0 };
  for (const one of open) {
    size.total += sizeOf(one);
    if (items.length > 0 && size.total > WAITING_AT_MOST) break;
    items.push(one);
  }
  return { items, more: open.length - items.length };
};

const sameIds = (one: readonly string[], other: readonly string[]): boolean =>
  one.length === other.length && one.every((id, at) => other[at] === id);

const waitingFor = async (tend: Tend): Promise<Answer> => {
  const mine = await mineOf(tend);
  if (mine === null) return refused("denied", NOT_A_READER);
  const at = tend.world.clock.now();
  const seen: { shown: Shown | null } = { shown: null };
  const written = await tend.store.update(mine.stored, (raw) => {
    const now = keptIn(raw);
    if (now === null || now.reader !== mine.me) return raw;
    const shown = shownOf(now, at);
    seen.shown = shown;
    const ids = shown.items.map((one) => one.id);
    return sameIds(ids, now.shown)
      ? raw
      : ({ ...now, shown: ids } as unknown as Json);
  });
  if (written.kind !== "written")
    return refused(
      "unreachable",
      "reading could not keep which items it showed you: read them again",
    );
  if (seen.shown === null) return refused("denied", NOT_A_READER);
  return doneAll({
    items: seen.shown.items.map((one) => ({
      item: one.id,
      words: one.words,
      asks: one.asks,
    })),
    more: seen.shown.more,
  });
};

type AnswerIn = { readonly item: string; readonly answer: Json };

const askedCodec = list(struct<AnswerIn>({ item: text, answer: json }));

type Claim =
  | { readonly kind: "denied" }
  | {
      readonly kind: "claimed";
      readonly claimed: readonly Item[];
      readonly refusals: readonly ItemOutcome[];
      readonly waiting: number;
      readonly then: string;
      readonly parent: string;
    };

const refusalOf = (now: Kept, item: string, at: number): string | null => {
  if (!now.shown.includes(item) || !now.waiting.some((one) => one.id === item))
    return notShownWords(item);
  return receivingNow(now, item, at) ? receivingWords(item) : null;
};

const claimOf = (
  now: Kept,
  me: TendyId,
  asked: readonly AnswerIn[],
  at: number,
): Claim => {
  if (now.reader !== me) return { kind: "denied" };
  const refusals = asked.flatMap((one): ItemOutcome[] => {
    const why = refusalOf(now, one.item, at);
    return why === null ? [] : [{ kind: "refused", item: one.item, why }];
  });
  const claimed = now.waiting.filter(
    (one) =>
      asked.some((each) => each.item === one.id) &&
      !refusals.some((each) => each.item === one.id),
  );
  return {
    kind: "claimed",
    claimed,
    refusals,
    waiting: now.waiting.length,
    then: now.then,
    parent: now.parent,
  };
};

const receivingWith = (
  now: Kept,
  claimed: readonly Item[],
  at: number,
): Kept => ({
  ...now,
  receiving: [
    ...now.receiving.filter(
      (one) => !claimed.some((each) => each.id === one.item),
    ),
    ...claimed.map((one) => ({ item: one.id, at })),
  ],
});

const claimAnswers = async (
  tend: Tend,
  stored: string,
  me: TendyId,
  asked: readonly AnswerIn[],
  at: number,
): Promise<Claim | null> => {
  const seen: { claim: Claim } = { claim: { kind: "denied" } };
  const written = await tend.store.update(stored, (raw) => {
    const now = keptIn(raw);
    if (now === null) return raw;
    const claim = claimOf(now, me, asked, at);
    seen.claim = claim;
    return claim.kind === "claimed" && claim.claimed.length > 0
      ? (receivingWith(now, claim.claimed, at) as unknown as Json)
      : raw;
  });
  return written.kind === "written" ? seen.claim : null;
};

const UNREAD_ANSWER =
  "the tool that receives your answers answered in a shape reading cannot read, so nothing was kept: answer them again";

const thenOutcomes = (
  received: Answer,
  claimed: readonly Item[],
): readonly ItemOutcome[] => {
  if (received.kind !== "done")
    return claimed.map((one) => itemOutcomeOf(one.id, received));
  const told = valueOf(received, "answered", list(itemOutcome));
  if (told.kind !== "value")
    return claimed.map((one): ItemOutcome => ({
      kind: "refused",
      item: one.id,
      why: UNREAD_ANSWER,
    }));
  return claimed.map(
    (one): ItemOutcome =>
      told.value.find((each) => each.item === one.id) ?? {
        kind: "refused",
        item: one.id,
        why: leftOutWords(one.id),
      },
  );
};

const settledAnswers = (
  now: Kept,
  claimed: readonly Item[],
  outcomes: readonly ItemOutcome[],
  at: number,
): Kept => {
  const finishedIds = new Set(
    outcomes.filter((one) => one.kind !== "refused").map((one) => one.item),
  );
  const keptIds = new Set(
    outcomes.filter((one) => one.kind === "kept").map((one) => one.item),
  );
  const finished = claimed.filter((one) => finishedIds.has(one.id));
  const kept = claimed.filter((one) => keptIds.has(one.id));
  const isFinished = (id: string): boolean => finishedIds.has(id);
  const waiting = now.waiting.filter(
    (one) => !finished.some((each) => sameItem(each, one)),
  );
  const again = claimed
    .filter(
      (one) =>
        !isFinished(one.id) &&
        !now.shown.includes(one.id) &&
        waiting.some((each) => sameItem(each, one)),
    )
    .map((one) => one.id);
  return {
    ...now,
    waiting,
    answered: [
      ...now.answered.filter((one) => !kept.some((each) => each.id === one.id)),
      ...kept.map(answeredOf),
    ].slice(-ANSWERED_AT_MOST),
    told: now.told.filter((id) => !isFinished(id)),
    shown: [...now.shown.filter((id) => !isFinished(id)), ...again],
    receiving: now.receiving.filter(
      (one) => !(one.at === at && claimed.some((each) => each.id === one.item)),
    ),
  };
};

const answer = async (
  tend: Tend,
  input: { readonly answers: Json },
): Promise<Answer> => {
  const asked = decodeWith(askedCodec, input.answers);
  if (asked.kind === "refused")
    return refused("invalid", `${ANSWERS_WORDS}: ${asked.why}`);
  const ids = asked.value.map((one) => one.item);
  if (ids.length === 0 || new Set(ids).size !== ids.length)
    return refused("invalid", ANSWERS_WORDS);
  const mine = await mineOf(tend);
  if (mine === null) return refused("denied", NOT_A_READER);
  const { me, stored } = mine;
  const at = tend.world.clock.now();
  const claim = await claimAnswers(tend, stored, me, asked.value, at);
  if (claim === null) return refused("unreachable", KEPT_NOTHING);
  if (claim.kind === "denied") return refused("denied", NOT_A_READER);
  if (claim.claimed.length === 0)
    return doneAll({
      answered: claim.refusals as unknown as Json,
      waiting: claim.waiting,
    });
  const handed: Received = {
    key: keyIn(stored, claim.parent),
    answers: claim.claimed.map((one) => ({
      item: one.id,
      about: one.about,
      answer: asked.value.find((each) => each.item === one.id)!.answer,
    })),
  };
  const outcomes = thenOutcomes(
    await tend.call(claim.then, handed as unknown as Json),
    claim.claimed,
  );
  const left: { waiting: number } = { waiting: 0 };
  const save = () =>
    settled(tend, stored, (now) => {
      const next = settledAnswers(now, claim.claimed, outcomes, at);
      left.waiting = next.waiting.length;
      return next;
    });
  if (!(await save()) && !(await save()))
    return refused("unreachable", KEPT_NOTHING);
  const answered = ids.map(
    (id) =>
      claim.refusals.find((one) => one.item === id) ??
      outcomes.find((one) => one.item === id)!,
  );
  return doneAll({
    answered: answered as unknown as Json,
    waiting: left.waiting,
  });
};

const readerEnded = async (tend: Tend, ending: Ending): Promise<void> => {
  const stored = await keyOf(tend, ending.tendy);
  if (stored !== null) await released(tend, stored, ending.tendy);
  const assigned = (await tend.store.keys()).filter((one) =>
    one.startsWith(assignedKey(ending.tendy, "")),
  );
  for (const one of assigned) await tend.store.remove(one);
};

export default defineToolkit({
  id: "reading",
  name: "Reading",
  jobs: [],
  needs:
    "Carried by the Tendy that assigns words to read; a Reader starts in the reader role and answers each item to the tool its assigner named.",
  settings: [],
  secrets: [],
  tools: {
    assign: {
      says: 'Gives items to one Reader under a key. adopt is "any" to take up an unassigned Reader or "none" to start its own. Reuse once to allow just one start. items is the whole list that waits under the key now, [{ id, words, asks, about }]: words to read, a stranger\'s, what is asked of them with the shape of the answer, and about, anything you are handed back with its answer and the Reader never sees; it replaces what waited, and items already answered with the same words are left out. Each key is yours: the first assign starts one Reader, telling nobody, under you when under is "caller", or under your garden when under is "garden"; a later one mails that Reader once with how many more wait, and one with no items ends the Reader that stands under you. then names the tool that receives the answers together as { key, answers: [{ item, about, answer }] }, and answers each { kind, item, why }: kept, gone or refused. Its answer is { reader, waiting, state }: state is reading, starting while another call starts the Reader, idle when nothing waits and none reads, failed with why the Reader failed to answer what it was shown and items, the ids it was told, or unstarted with why no Reader could start.',
      input: {
        key: "string",
        adopt: { type: "string", enum: ADOPTIONS },
        once: "string",
        under: { type: "string", enum: UNDERS },
        items: {
          type: "schema",
          schema: { type: "array" },
          description: "[{ id, words, asks, about }]",
        },
        then: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: assign,
    },
    reader: {
      says: "Reads { reader, state } for a key under the caller without assigning or mailing.",
      input: { key: "string" },
      onlyReads: true,
      calledBy: "any-toolkit",
      call: (tend, input) => readerAt(tend, input.key),
    },
    waiting: {
      says: `Everything waiting for you to read: { items, more }, each item { item, words, asks }, its id, the words to read, and what is asked of them with the shape of the answer. Items come in order up to ${WAITING_AT_MOST / 1024} KiB of words, always at least one while any waits; more counts those left for the next call. Items whose answer is still being received are left out. items is empty when nothing waits.`,
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => waitingFor(tend),
    },
    answer: {
      says: "Answers items reading.waiting showed you, together: answers [{ item, answer }], each in the shape its asks says. They go to the tool that assigned them, and each is answered on its own: kept; gone, dropped because that tool no longer wants it, with why; or refused with why, and it stays yours to answer again. An item not shown, or still being received, is refused on its own. Its answer is { answered: [{ item, kind, why }], waiting }.",
      input: {
        answers: {
          type: "schema",
          schema: { type: "array", items: { type: "object" } },
          description: "[{ item, answer }]",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => answer(tend, input as { readonly answers: Json }),
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: (tend, ending) => readerEnded(tend, ending),
});
