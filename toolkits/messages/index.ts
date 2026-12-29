import {
  actsFor,
  askArgument,
  TABLE_CELLS,
  askUnnamed,
  lookUnnamed,
  revisionUnnamed,
  ambiguousTendy,
  closest,
  decodeWith,
  defineToolkit,
  doneAll,
  findMailed,
  FYI_SAYS_SOMETHING,
  nullable,
  refused,
  seenBy,
  seenFrom,
  stampOf,
  struct,
  text,
  union,
  type Answer,
  type AskId,
  type Json,
  type LookAt,
  type Raising,
  type RegionId,
  type Tend,
  type TendyId,
} from "tend";

const FLOOR_MINUTES = 10;

const CEILING_MINUTES = 7 * 24 * 60;

const MINUTE_MS = 60_000;

type RaisedQuestion = Raising["questions"][number];

type CallOption = RaisedQuestion["options"][number];

type Whole = { readonly label: string; readonly consequence: string };

const wholeInput = nullable(struct<Whole>({ label: text, consequence: text }));

type OptionInput = {
  readonly label: string;
  readonly consequence: string;
  readonly lean: boolean;
  readonly whole: Json;
};

type WaitInput =
  | { readonly kind: "blocks" }
  | { readonly kind: "assumption"; readonly assumption: string };

const waitInput = union<WaitInput>({
  blocks: {},
  assumption: { assumption: text },
});

const answeredElsewhereInput = nullable(text);

const addressed = async (
  tend: Tend,
  to: string,
  reach: (tendy: TendyId) => Promise<Answer>,
): Promise<Answer> => {
  const roster = seenBy(tend.roster(), tend.caller.who);
  const found = findMailed(roster, to);
  if (found !== null) return reach(found.id);
  const ambiguous = ambiguousTendy(roster, to);
  if (ambiguous !== null) return refused("invalid", ambiguous);
  // Tend knows Tendies no roster here lists, such as those that keep Home's settings.
  const reached = await reach(to as TendyId);
  if (
    to.startsWith("t-") ||
    reached.kind !== "refused" ||
    reached.refusal.kind.kind !== "unknown"
  )
    return reached;
  return refused(
    {
      kind: "unknown",
      closest: closest(
        to,
        roster.entries.map((entry) => entry.name),
      ),
    },
    `no Tendy is called ${to}`,
  );
};

const mail = async (tend: Tend, to: string, body: string): Promise<Answer> => {
  if (body.trim() === "")
    return refused(
      "invalid",
      "a mail needs a body: say what the Tendy should hear",
    );
  return addressed(tend, to, (tendy) => tend.mail(tendy, body));
};

const fyi = async (tend: Tend, to: string, body: string): Promise<Answer> => {
  if (body.trim() === "") return refused("invalid", FYI_SAYS_SOMETHING);
  return addressed(tend, to, (tendy) => tend.fyi(tendy, body));
};

type Sent = "mail" | "fyi";

const NO_TENDIES =
  "your garden has no Tendy one level down to broadcast to: start one with garden.start, or write to one Tendy with messages.mail or messages.fyi";

const broadcast = async (
  tend: Tend,
  body: string,
  as: Sent,
): Promise<Answer> => {
  if (body.trim() === "")
    return refused(
      "invalid",
      as === "mail"
        ? "a broadcast needs a body: say what your Tendies should hear"
        : FYI_SAYS_SOMETHING,
    );
  const own = actsFor(tend.caller);
  const children = tend
    .roster()
    .entries.filter(
      (entry) => seenFrom(entry).includes(own) && entry.helping === null,
    );
  if (children.length === 0) return refused("invalid", NO_TENDIES);
  const reached: Json[] = [];
  const unreached: { readonly to: string; readonly why: string }[] = [];
  for (const child of children) {
    const answer =
      as === "mail"
        ? await tend.mail(child.id, body)
        : await tend.fyi(child.id, body);
    if (answer.kind === "done")
      reached.push(
        as === "mail" ? child.name : { to: child.name, fyi: answer.done.fyi! },
      );
    else
      unreached.push({
        to: child.name,
        why:
          answer.kind === "refused"
            ? answer.refusal.why
            : answer.condition.waitsFor,
      });
  }
  if (reached.length === 0)
    return refused(
      "unreachable",
      unreached.map((one) => `${one.to}: ${one.why}`).join("; "),
    );
  const delivered = { [as === "mail" ? "mailed" : "fyis"]: reached };
  return doneAll(
    unreached.length === 0 ? delivered : { ...delivered, unreached },
  );
};

const waitOf = (written: Json): Raising["wait"] | null => {
  const read = decodeWith(waitInput, written);
  if (read.kind === "refused") return null;
  return read.value.kind === "assumption" && read.value.assumption.trim() === ""
    ? null
    : read.value;
};

type QuestionInput = {
  readonly question: string;
  readonly when?: NonNullable<RaisedQuestion["when"]>;
  readonly options: readonly OptionInput[];
};

type AskInput = {
  readonly argument: Json;
  readonly map?: string;
  readonly after?: {
    readonly ask: string;
    readonly version: number;
    readonly question: number;
    readonly option: string;
  };
  readonly subject?: string;
  readonly key: string;
  readonly holdsUp: string;
  readonly answerWithinMinutes: number;
  readonly context: string;
  readonly questions: readonly QuestionInput[];
  readonly wait: Json;
};

const NO_KEY =
  "key is a short name for this question, unique among your open asks, by which you revise it later: give one and ask again";

const NO_HOLDS_UP =
  "holdsUp says in a few words what waiting on the answer holds up now: give it and ask again";

const NO_WAIT =
  "wait is blocks with no assumption, or assumption with the assumption you work on meanwhile: give one of the two and ask again";

const TOO_SOON = `answerWithinMinutes is how many whole minutes the person has before you are past your time, at least ${FLOOR_MINUTES} minutes: give that and ask again`;

const TOO_LATE = `answerWithinMinutes is at most ${CEILING_MINUTES} minutes, seven days: give that or fewer and ask again`;
const ARGUMENT = `Use { kind: "visual", statements } to draw on the question itself. Choose read-only OpenUI parts from board.kit. For a direct comparison put each condition in its own row or column: Table("Venues", ["Room", "Seats", "Access"], [["Atrium", "48", "No stairs"], ["Studio", "60", "Two flights of stairs"]], false). ${TABLE_CELLS} For several parts use one root = Stack("stack", [a, b]) and define a and b on separate lines. Tend provides the choices; omit actions, live data and nested asks. Use { kind: "none" } for a simple preference or { kind: "page", region } for an existing board.page.`;

const NO_WHOLE =
  "whole is this option's wider form, { label, consequence }, or null when it has none: give one of the two and ask again";

type Options =
  | { readonly kind: "options"; readonly options: readonly CallOption[] }
  | { readonly kind: "refused" };

const optionsOf = (options: readonly OptionInput[]): Options => {
  const read: CallOption[] = [];
  for (const option of options) {
    const whole = decodeWith(wholeInput, option.whole);
    if (whole.kind === "refused") return { kind: "refused" };
    read.push({
      label: option.label,
      consequence: option.consequence,
      lean: option.lean,
      whole: whole.value,
    });
  }
  return { kind: "options", options: read };
};

const NO_CHANGE =
  "change says what changed in the question and why, in a sentence the person reads on its card: give it and revise again";

const raisingOf = (tend: Tend, input: AskInput): Raising | string => {
  if (input.key.trim() === "") return NO_KEY;
  const subject = input.subject?.trim();
  const name = input.map?.trim();
  if (input.after !== undefined && name === undefined)
    return "Give after the same map as the question you are building on, as garden.peers lists it.";
  const after =
    input.after === undefined
      ? null
      : { ...input.after, ask: input.after.ask as AskId };
  if (subject === "" || subject?.includes("\n"))
    return "Give subject the name of the work on one line, or leave it out.";
  if (input.holdsUp.trim() === "") return NO_HOLDS_UP;
  if (
    !Number.isInteger(input.answerWithinMinutes) ||
    input.answerWithinMinutes < FLOOR_MINUTES
  )
    return TOO_SOON;
  if (input.answerWithinMinutes > CEILING_MINUTES) return TOO_LATE;
  const waiting = waitOf(input.wait);
  if (waiting === null) return NO_WAIT;
  const argument = decodeWith(askArgument, input.argument);
  if (argument.kind === "refused")
    return `argument: ${argument.why}. ${ARGUMENT}`;
  const questions: RaisedQuestion[] = [];
  for (const one of input.questions) {
    const options = optionsOf(one.options);
    if (options.kind === "refused") return NO_WHOLE;
    questions.push({
      question: one.question,
      ...(one.when === undefined ? {} : { when: one.when }),
      options: options.options,
      several: false,
    });
  }
  return {
    argument: argument.value,
    key: input.key,
    ...(name === undefined
      ? {}
      : { map: { name, garden: tend.caller.garden, after } }),
    ...(subject === undefined ? {} : { subject }),
    holdsUp: input.holdsUp,
    context: input.context,
    questions,
    wait: waiting,
    answerBy: stampOf(
      tend.world.clock.now() + input.answerWithinMinutes * MINUTE_MS,
    ),
  };
};

const ownWords = (tend: Tend, unnamed: string | null): string | null =>
  tend.madeBy.kind === "caller" ? unnamed : null;

const ask = async (tend: Tend, input: AskInput): Promise<Answer> => {
  const who = tend.caller.who;
  if (who.kind !== "tendy")
    return refused("denied", "an ask is raised by a Tendy");
  const raising = raisingOf(tend, input);
  if (typeof raising === "string") return refused("invalid", raising);
  const unnamed = ownWords(tend, askUnnamed(raising));
  return unnamed === null ? tend.ask(raising) : refused("invalid", unnamed);
};

const revise = async (
  tend: Tend,
  input: AskInput & { readonly change: string },
): Promise<Answer> => {
  if (input.change.trim() === "") return refused("invalid", NO_CHANGE);
  const raising = raisingOf(tend, input);
  if (typeof raising === "string") return refused("invalid", raising);
  const revision = { ...raising, change: input.change };
  const unnamed = ownWords(tend, revisionUnnamed(revision));
  return unnamed === null ? tend.revise(revision) : refused("invalid", unnamed);
};

type AtInput =
  | { readonly kind: "page"; readonly region: string }
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "none" };

const atInput = union<AtInput>({
  page: { region: text },
  link: { url: text },
  file: { path: text },
  none: {},
});

const AT_SCHEMA: Json = {
  oneOf: [
    {
      type: "object",
      properties: {
        kind: { const: "page" },
        region: {
          type: "string",
          description:
            "The region of your board that holds the page you put up with board.page.",
        },
      },
      required: ["kind", "region"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: { kind: { const: "link" }, url: { type: "string" } },
      required: ["kind", "url"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "file" },
        path: { type: "string", description: "Its absolute path." },
      },
      required: ["kind", "path"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: { kind: { const: "none" } },
      required: ["kind"],
      additionalProperties: false,
    },
  ],
};

type ShowInput = {
  readonly key: string;
  readonly what: string;
  readonly at: Json;
};

const NO_LOOK_KEY =
  "key is a short name for this look, unique among your open looks, by which you change it later: give one and show again";

const NO_WHAT =
  "what says in a line what the person should look at and why: give it and show again";

const NO_AT =
  "at is kind page with the region of your board that holds the page you put up with board.page, link with its url, file with its absolute path, or none with nothing beside it: give one of these and show again";

const lookAtOf = (at: Json): LookAt | null => {
  const read = decodeWith(atInput, at);
  if (read.kind !== "decoded") return null;
  const given = read.value;
  if (given.kind === "none") return given;
  const words =
    given.kind === "page"
      ? given.region
      : given.kind === "link"
        ? given.url
        : given.path;
  if (words.trim() === "") return null;
  return given.kind === "page"
    ? { kind: "page", region: given.region as RegionId }
    : given;
};

const show = async (tend: Tend, input: ShowInput): Promise<Answer> => {
  if (input.key.trim() === "") return refused("invalid", NO_LOOK_KEY);
  if (input.what.trim() === "") return refused("invalid", NO_WHAT);
  const at = lookAtOf(input.at);
  if (at === null) return refused("invalid", NO_AT);
  const look = { key: input.key, what: input.what, context: "", at };
  const unnamed = ownWords(tend, lookUnnamed(look));
  return unnamed === null ? tend.show(look) : refused("invalid", unnamed);
};

const option = {
  type: "object",
  properties: {
    label: "string",
    consequence: "string",
    lean: "boolean",
    whole: {
      type: "schema",
      schema: wholeInput.schema,
      description:
        "this option's wider form, { label, consequence }, or null when it has none",
    },
  },
} as const;

const asking = {
  argument: {
    type: "schema",
    schema: askArgument.schema,
    description: ARGUMENT,
  },
  key: "string",
  holdsUp: "string",
  answerWithinMinutes: "number",
  map: {
    type: "string",
    optional: true,
    description:
      "Shared name of the work. All open asks with this map in your garden on this machine go on one card. Omit to keep your questions separate.",
  },
  after: {
    type: "object",
    optional: true,
    properties: {
      ask: "string",
      version: "number",
      question: "number",
      option: "string",
    },
    description:
      "Open your branch only for this pick. Use an ask id and version on this map, the question number and the exact option label from garden.peers.",
  },
  subject: {
    type: "string",
    optional: true,
    description:
      "Name the work, page or change to inspect. For one question on a shared map, name what that decision changes, such as Audience. This labels its node.",
  },
  context: {
    type: "string",
    description:
      "With a visual, this is hidden under Full details. Put only sources, logs or extra background here, or leave it empty. Never put the only copy of a result or risk here.",
  },
  questions: {
    type: "array",
    items: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question in words, not its number.",
        },
        when: {
          type: "object",
          optional: true,
          properties: { question: "number", option: "string" },
          description:
            "Ask this only for this exact option label on an earlier question, numbered from 1. Leave out for an independent question.",
        },
        options: { type: "array", items: option },
      },
    },
  },
  wait: {
    type: "schema",
    schema: waitInput.schema,
    description:
      '{ kind: "blocks" } or { kind: "assumption", assumption } naming what you work on meanwhile',
  },
} as const;

export default defineToolkit({
  id: "messages",
  name: "Messages",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    mail: {
      says: 'Wakes another Tendy with your words, shown to it as "Mail from" and your name. When the words are the person\'s, begin with them in quotation marks, before anything of yours. to is its name or id: `garden.peers` lists those beside and below you, and a Tendy above you goes by its name. Write to the Tendy that needs the words, never through its Gardener. Nothing comes back unless it mails you.',
      input: { to: "string", body: "string" },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => mail(tend, input.to, input.body),
    },
    fyi: {
      says: "Tells another Tendy something to know and consider, without waking it: your words wait until it next wakes for any other reason and are read at the head of that turn, once, in the order they were told; a Tendy whose turn runs reads them in that turn. Nothing comes back, and a Tendy that never wakes never reads them. to is its name or id, as for messages.mail. Answers the fyi's id, by which messages.unfyi takes it back before it is read. Use messages.mail when the Tendy must act now.",
      input: { to: "string", body: "string" },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => fyi(tend, input.to, input.body),
    },
    broadcast: {
      says: "Sends the same words to every Tendy one level down in your garden, never deeper, each as messages.mail or messages.fyi would: as mail wakes each one, as fyi waits until each next wakes. Answers who got it by name, and as fyi each one's fyi id, by which messages.unfyi takes back that one. A Tendy it could not reach is named in unreached with why.",
      input: { body: "string", as: { type: "string", enum: ["mail", "fyi"] } },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => broadcast(tend, input.body, input.as),
    },
    unfyi: {
      says: "Takes back an fyi you told a Tendy, by the id messages.fyi answered, before that Tendy reads it. One already read, or told by another, is refused.",
      input: { to: "string", fyi: "string" },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        addressed(tend, input.to, (tendy) => tend.unfyi(tendy, input.fyi)),
    },
    ask: {
      says: "Ask when only the person can answer, in one or two sentences. A choice you made that the person may want otherwise is an ask too, waiting on the assumption you act on; a step they do outside Tend is an ask with one option. If the choice depends on evidence, risk or trade-offs, use argument kind visual. The person should be able to choose without opening anything. Show how the options differ, what you observed under each condition, and what remains uncertain. Offer only options you or a tool of yours can act on once picked: a pick reaches you as words, and nothing else is done with it. An open ask is not repeated in chat. Name the work once by the ticket’s short title or goal. Only if there is no ticket, use the change’s title. Leave the number out or link the title. Only use an Ask in board.note instead when the question points to existing board parts. Give subject a short title and group related questions below it. When a choice changes what to ask next, map each follow-up with when, e.g. { question: 1, option: “Publish” } for the first question’s Publish option. Only that pick opens it. Other branches do not apply and grant no permission. Keep unrelated asks separate. For work shared with other Tendies, check garden.peers for maps. Give map the same name to add your questions or a new name to start one. Peers see the questions and options on a shared map. Use after to depend on a peer’s pick, with its ask, version, question number and option. You receive your answers and the earlier decisions your branch depends on, even if they rule it out. Check what those choices change in your work. Notes under a choice go only to its asker. Give the ask a key, say what waiting holds up and whether it blocks you or you work on an assumption. The person may write words under the option they pick, which reach you with it. Past answerWithinMinutes the person is told once that it waits; you are not woken. For a separate page, name your board.page region with kind page: a board with a Conversation offers Show, with Markdown or HTML above the questions. When the question changes, revise it by its key instead of asking again.",
      input: asking,
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => ask(tend, input),
    },
    revise: {
      says: "Changes your open ask with this key in place: the person's card shows the new question, what it holds up now, and your change line saying what changed and why. An answer to the old version is refused.",
      input: { ...asking, change: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => revise(tend, input),
    },
    show: {
      says: "Shows the person something to look at, with no question: when you finish something the person should see, such as a demo, a pull request to check or a page of your board, show it with this, never only in chat. what says in a line what to look at and why. Name the work once by the ticket’s short title or goal. Only if there is no ticket, use the change’s title. Leave the number out or link the title. at points at it: page with the region of your board that holds the page you put up with board.page, link with its url, file with its absolute path, or none. Shown again under the same key, it changes the look in place. It waits for the person until they mark it seen or write to you, you withdraw it with messages.withdraw by the id this answers, or you end; nothing comes back to you. A question is never a look: ask it with messages.ask.",
      input: {
        key: "string",
        what: "string",
        at: { type: "schema", schema: AT_SCHEMA },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => show(tend, input),
    },
    withdraw: {
      says: "Closes an ask or a look, saying why: your own, or another Tendy's that went stale or was answered elsewhere. answeredElsewhere is the answer another Tendy's asker then hears, in your words, or null for your own ask, a stale one, or a look, whose Tendy hears nothing. Not for an ask the person answered on its card: that answer has already gone to its asker.",
      input: {
        ask: "string",
        why: "string",
        answeredElsewhere: {
          type: "schema",
          schema: answeredElsewhereInput.schema,
          description:
            "the answer another Tendy's asker hears in your words, or null for your own ask, a look, or one that went stale",
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const read = decodeWith(
          answeredElsewhereInput,
          input.answeredElsewhere,
        );
        return read.kind === "refused"
          ? refused(
              "invalid",
              `answeredElsewhere is the answer the asker hears, or null: ${read.why}`,
            )
          : tend.close(input.ask as AskId, input.why, read.value);
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
