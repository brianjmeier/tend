import {
  ALLOWED_APPS,
  allowedApp,
  allowedApps,
  answeredByThePerson,
  appsFor,
  decodeWith,
  defineTool,
  done,
  gardenAskedFor,
  gardensOver,
  gardenStanding,
  getTendy,
  isRecord,
  list,
  nowAt,
  refused,
  stampOf,
  struct,
  text,
  type AllowedApp,
  type Answer,
  type Decoder,
  type Json,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";
import {
  AFTER_NOT_NOW,
  plain,
  quoted,
  tryAgain,
  WHILE_IT_WAITS,
} from "./words";

/** What Tend gives to computer use and to no other toolkit. */
export const onlyOurs = (tend: Tend): NonNullable<Tend["computer"]> => {
  if (tend.computer === null)
    throw new Error("Tend does not take this for its own computer use.");
  return tend.computer;
};

/** An app as the Mac reads it from the program that runs, or the bundle that would. */
export type AppHere = {
  readonly bundle: string;
  /** Who signed it, or "" when nobody did that macOS can check. */
  readonly team: string;
  readonly developer: string;
  /** Whether Apple signed it for the App Store, which names the developer's team alone. */
  readonly store: boolean;
  /** Whether its file changed or went away while it ran, so that nobody can tell any more who signed what runs. */
  readonly replaced: boolean;
  readonly name: string;
  readonly tend: boolean;
  readonly left: boolean;
  readonly service: boolean;
};

export const appIn = (value: unknown): AppHere | null =>
  isRecord(value) &&
  ["bundle", "team", "developer", "name"].every(
    (key) => typeof value[key] === "string",
  ) &&
  ["store", "replaced", "tend", "left", "service"].every(
    (key) => typeof value[key] === "boolean",
  )
    ? (value as AppHere)
    : null;

export const listUnread = (list: "allows" | "leaves out"): string =>
  `Tend could not read which apps the person ${list}, so nothing was seen or done. Ask them to look at that list in Settings.`;

const unsignedWords = (name: string): string =>
  `${name} has no developer's signature that this computer can check, so it cannot be told from a copy, and the person cannot allow it. Nothing was seen or done. Tell them so, and do not look for another way.`;

const replacedWords = (name: string): string =>
  `${name} changed on disk while it was running, as an app does that updates itself, so Tend cannot tell whose the running program is. Nothing was seen or done. Ask the person to quit it and start it again, and try again when they have. If it says the same after it was started again, install the app again. Do not look for another way.`;

const waitingWords = (name: string): string =>
  `The person has not allowed ${name} yet, so nothing of it was seen or done. A card asks them now, and you get a message when they answer. ${WHILE_IT_WAITS} Do what else you can without it, tell them what waits, and do not try ${name} again before they answer.`;

const notNowWords = (name: string): string =>
  `The person answered Not now about ${name}, closed the card that asked or left it for a day, so it stays closed to you. Tell them what you could not see or do. That card is gone, and no new one asks them until they next write to you or your garden, which is all they need do. ${AFTER_NOT_NOW}`;

const oneAtATimeWords = (name: string): string =>
  `The person has not allowed ${name} yet, so nothing of it was seen or done. A card already asks them about another app for your garden, and they are asked for one at a time. You get a message when they answer it. Then try ${name} again. ${WHILE_IT_WAITS}`;

// So that a linked machine cannot bury the person in cards.
const CARDS_PER_MACHINE = 3;
const enoughCardsWords = (name: string, machine: string): string =>
  `The person has not allowed ${name} yet, so nothing of it was seen or done. They have three cards from ${machine} to answer already, so this one was not raised. Do what you can without it, tell them what waits, and try again later.`;

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

const keyOf = (
  garden: TendyId,
  { team, bundle }: Pick<AppHere, "team" | "bundle">,
): string => `allow ${garden} ${team} ${bundle}`;
const notNowAt = (key: string): string => `not-now ${key}`;
const waitingAt = (key: string): string => `waiting ${key}`;

/** A card not answered yet: the Tendy that hears the answer with it, and who else is told. */
type Waiting = {
  readonly by: string;
  readonly others: readonly string[];
};
const waiting: Decoder<Waiting> = struct<Waiting>({
  by: text,
  others: list(text),
});
const waitingIn = (value: Json | null): Waiting | null => {
  if (value === null) return null;
  const read = decodeWith(waiting, value);
  return read.kind === "decoded" ? read.value : null;
};

const waits = async (
  tend: Tend,
  key: string,
  tendy: TendyId,
): Promise<void> => {
  await tend.store.update(waitingAt(key), (now) => {
    const kept = waitingIn(now);
    return kept === null || kept.by === tendy
      ? now
      : { ...kept, others: [...new Set([...kept.others, tendy])] };
  });
};

// The driver handles one launch at a time. A nearer garden can answer
// Not now after we read its entry and before the driver gets the request.
const refusedDuringLaunch = new WeakMap<Tend["world"], Set<string>>();

export const duringLaunch = async <T>(
  tend: Tend,
  launch: () => Promise<T>,
): Promise<T> => {
  refusedDuringLaunch.set(tend.world, new Set());
  try {
    return await launch();
  } finally {
    refusedDuringLaunch.delete(tend.world);
  }
};

type Said =
  | {
      readonly answer: "allowed";
      readonly again: null;
      readonly still: () => boolean;
    }
  | {
      readonly answer: "notNow" | "unasked";
      /** The garden to ask for again, in place of the one it stands in: they wrote after its Not now, and a yes further out does not open the app there by itself. */
      readonly again: TendyId | null;
    };

const choicesFor = (tend: Tend, tendy: TendyId, app: AppHere) => {
  const roster = tend.roster();
  const read = tend.setting(ALLOWED_APPS, allowedApps);
  if (app.team === "" || read.kind === "refused") return null;
  const yes = appsFor(roster, read.value, tendy).filter(
    (one) => one.bundle === app.bundle && one.team === app.team,
  );
  return { over: gardensOver(roster, tendy), yes };
};

/** What the person said about an app for this Tendy, read afresh: the answer for the nearest garden it stands in. Nothing is allowed while their list cannot be read. */
export const saidOf = async (
  tend: Tend,
  tendy: TendyId,
  app: AppHere,
): Promise<Said> => {
  const choices = choicesFor(tend, tendy, app);
  if (choices === null) return { answer: "unasked", again: null };
  const { over, yes } = choices;
  let wrote = "";
  let lapsed: TendyId | null = null;
  for (const [index, garden] of over.entries()) {
    if (yes.some((one) => one.garden === garden)) {
      if (lapsed !== null) return { answer: "unasked", again: lapsed };
      // The permission and the path through the gardens we checked must
      // still hold when the driver is called, after the last await.
      const still = () => {
        const now = choicesFor(tend, tendy, app);
        const refused = refusedDuringLaunch.get(tend.world);
        return (
          now !== null &&
          now.yes.some((one) => one.garden === garden) &&
          over.slice(0, index + 1).every((one, at) => now.over[at] === one) &&
          !over.slice(0, index).some((one) => refused?.has(keyOf(one, app)))
        );
      };
      return { answer: "allowed", again: null, still };
    }
    const at = tend.lastWrote(garden);
    if (at > wrote) wrote = at;
    const said = await tend.store.get(notNowAt(keyOf(garden, app)));
    if (typeof said !== "string") continue;
    if (said >= wrote) return { answer: "notNow", again: null };
    lapsed ??= garden;
  }
  // A yes for the garden around its own would leave its own to be asked for next.
  return { answer: "unasked", again: lapsed === tendy ? tendy : null };
};

export const answerFor = async (
  tend: Tend,
  tendy: TendyId,
  app: AppHere,
): Promise<Said["answer"]> => (await saidOf(tend, tendy, app)).answer;

/** What a call that may raise no card answers when one is needed. The Tendy's machine then asks with one that may. A machine from before 0.1.0 knows it by these exact words. */
export const CARD_NEEDED =
  "The person has not allowed that app yet, and has not been asked. Nothing was seen or done.";

/** The card that asks for an app, in names nobody can pass off as words of Tend's. */
const cardOf = ({
  app,
  garden,
  here,
  key,
  asker,
  answerBy,
}: {
  readonly app: AppHere;
  readonly garden: RosterEntry;
  readonly here: Tend["machine"];
  readonly key: string;
  readonly asker: TendyId;
  readonly answerBy: string;
}) => {
  const name = quoted(plain(app.name, 40));
  const developer = plain(app.developer, 60);
  const isHome = garden.parent === null;
  const named = isHome ? "Home" : plain(garden.name, 40);
  const shown = isHome ? named : quoted(named);
  const where = garden.machine === here ? "" : ` on ${garden.machine}`;
  const one: AllowedApp = {
    app: plain(app.name, 40),
    developer: app.store ? `App Store, ${developer}` : developer,
    in: `${named}${where}`,
    garden: garden.id,
    ...gardenStanding(garden),
    bundle: app.bundle,
    team: app.team,
  };
  const input = { app: one as unknown as Json };
  const whose = `${isHome ? "Home's Tendy" : `Tendies in ${shown}`}${where}`;
  return {
    key,
    holdsUp: null,
    context: app.store
      ? `${name} is from the App Store. Its developer there is ${developer}.`
      : `${name} is made by ${developer}.`,
    questions: [
      {
        question: `Let ${whose} see and use ${name}?`,
        options: [
          {
            label: "Allow",
            consequence: `They see its windows${isHome ? ", also while watching is on," : ""} and act in it as you, with everything it is signed in to. It covers ${isHome ? "Home's own Tendy alone" : `${shown} and the gardens inside it`}, until you remove it in Settings.`,
            lean: false,
            whole: null,
            call: { tool: "computer.allow", input },
          },
          {
            label: "Not now",
            consequence: `Nothing of ${name} is seen or used, and no card asks again until you next write to them. Closing this card, or leaving it for a day, means the same.`,
            lean: false,
            whole: null,
            call: { tool: "computer.notNow", input },
            whenLeft: true,
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "nothing" },
    answerBy,
    whenGone: {
      tendies: [asker, garden.id],
      call: { tool: "computer.cardGone", input: { key, app: name } },
    },
  } as const;
};

/** Asks the person for an app, once for each garden, and says what the Tendy hears meanwhile. */
export const askFor = async (
  tend: Tend,
  who: { readonly tendy: TendyId },
  app: AppHere,
  mayRaise: boolean,
): Promise<Answer> => {
  const name = quoted(plain(app.name, 40));
  if (app.team === "")
    return refused(
      "denied",
      app.replaced ? replacedWords(name) : unsignedWords(name),
    );
  if (tend.setting(ALLOWED_APPS, allowedApps).kind === "refused")
    return refused("unreachable", listUnread("allows"));
  const said = await saidOf(tend, who.tendy, app);
  const garden =
    said.again === null
      ? gardenAskedFor(tend.roster(), who.tendy)
      : getTendy(tend.roster(), said.again);
  if (garden === null)
    return refused(
      "unreachable",
      tryAgain("Tend could not tell which garden you are in"),
    );
  const open = tend.asksOpen();
  if (open.kind === "refused") return refused("unreachable", open.why);
  const keys = open.asks.map((card) => card.key);
  if (said.answer === "notNow") return refused("denied", notNowWords(name));
  const key = keyOf(garden.id, app);
  const asked = keys.find((one) => one.startsWith(`allow ${garden.id} `));
  if (asked !== undefined) {
    await waits(tend, asked, who.tendy);
    return refused(
      "denied",
      asked === key ? waitingWords(name) : oneAtATimeWords(name),
    );
  }
  const fromThere = keys.filter((one) => {
    const asker = getTendy(tend.roster(), one.split(" ")[1] as TendyId);
    return one.startsWith("allow ") && asker?.machine === garden.machine;
  });
  if (garden.machine !== tend.machine && fromThere.length >= CARDS_PER_MACHINE)
    return refused("denied", enoughCardsWords(name, garden.machine));
  if (!mayRaise) return refused("denied", CARD_NEEDED);
  const card = cardOf({
    app,
    garden,
    here: tend.machine,
    key,
    asker: who.tendy,
    answerBy: stampOf(tend.world.clock.now() + ANSWER_WITHIN_MS),
  });
  const isItsOwn = tend.caller.kind === "tendy";
  const hearsItself =
    isItsOwn || (tend.sender === tend.machine && garden.id === who.tendy);
  // The Tendy whose card it is hears the answer with it.
  await tend.store.put(waitingAt(key), {
    by: hearsItself ? who.tendy : "",
    others: hearsItself ? [] : [who.tendy],
  });
  const raised = await (isItsOwn
    ? tend.trouble(card)
    : tend.gardenTrouble(card));
  if (raised.kind === "refused") {
    await tend.store.remove(waitingAt(key));
    return raised;
  }
  return refused("denied", waitingWords(name));
};

/** The card for an app Home wants to see through the overlay. It is the same one, and the same yes. */
export const askApp = defineTool({
  says: "Asks the person for an app that Home wants to see over their other windows.",
  input: {
    tendy: "string",
    app: { type: "schema", schema: { type: "object" } },
  },
  onlyReads: false,
  calledBy: "toolkits",
  call: async (tend, { tendy, app }) => {
    const read = appIn(app);
    if (tend.sender !== tend.machine || read === null)
      return refused("denied", "Only this machine asks for its own apps.");
    return askFor(tend, { tendy: tendy as TendyId }, read, true);
  },
});

const cardGoneWords = (name: string): string =>
  `The card that asked about ${name} is gone, since a Tendy it was for has ended or moved. Nothing was allowed. If you still need ${name}, look again, and a new card asks them.`;

export const cardGone = defineTool({
  says: "Tells those who waited for an app that the card that asked is gone.",
  input: { key: "string", app: "string" },
  onlyReads: false,
  calledBy: "toolkits",
  call: async (tend, { key, app }) => {
    if (tend.sender !== tend.machine)
      return refused("denied", "Only this machine closes its own cards.");
    const kept = waitingIn(await tend.store.get(waitingAt(key)));
    await tend.store.remove(waitingAt(key));
    await tellAll(
      tend,
      [kept?.by ?? "", ...(kept?.others ?? [])],
      cardGoneWords(app),
    );
    return done("told", key);
  },
});

/** Tells each of them who has not ended. */
const tellAll = async (
  tend: Tend,
  tendies: readonly string[],
  words: string,
): Promise<void> => {
  for (const tendy of tendies)
    if (getTendy(tend.roster(), tendy as TendyId) !== null)
      await tend.mail(tendy as TendyId, words);
};

const theirWords = ({ madeBy }: Tend): string =>
  madeBy.kind === "offered" && madeBy.words.trim() !== ""
    ? `\nIn their words: ${madeBy.words.trim()}`
    : "";

const BY_THE_PERSON =
  "Only the person answers whether an app is allowed, on the card that asks them.";

const answers = (
  says: string,
  then: (tend: Tend, one: AllowedApp, key: string) => Promise<Answer>,
  told: (name: string) => string,
) =>
  defineTool({
    says,
    input: { app: { type: "schema", schema: { type: "object" } } },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      if (!answeredByThePerson(tend, "computer"))
        return refused("denied", BY_THE_PERSON);
      const read = decodeWith(allowedApp, input.app as Json);
      if (read.kind === "refused") return refused("invalid", read.why);
      const one = read.value;
      const key = keyOf(one.garden, one);
      const answer = await then(tend, one, key);
      if (answer.kind === "refused") return answer;
      const kept = waitingIn(await tend.store.get(waitingAt(key)));
      await tend.store.remove(waitingAt(key));
      await tellAll(
        tend,
        kept?.others ?? [],
        `${told(quoted(one.app))}${theirWords(tend)}`,
      );
      return answer;
    },
  });

export const allow = answers(
  "The person's own Allow on the card that asks for an app. It is theirs alone.",
  async (tend, one, key) => {
    // The garden may have moved within its machine since the card came up. The answer is given now.
    const garden = getTendy(tend.roster(), one.garden);
    const kept = await onlyOurs(tend).allowApp(
      garden !== null && garden.machine === one.machine
        ? { ...one, ...gardenStanding(garden) }
        : one,
    );
    if (kept.kind === "refused") return kept;
    await tend.store.remove(notNowAt(key));
    return done("allowed", one.app);
  },
  (name) =>
    `The person allowed ${name} for your garden. Go on with what needed it.`,
);

export const notNow = answers(
  "The person's own Not now on the card that asks for an app. It is theirs alone.",
  async (tend, one, key) => {
    const at = nowAt(tend.world.clock);
    await tend.store.update(notNowAt(key), () => {
      refusedDuringLaunch.get(tend.world)?.add(key);
      return at;
    });
    return done("notNow", one.app);
  },
  notNowWords,
);
