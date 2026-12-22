import {
  actsFor,
  defineToolkit,
  doneAll,
  getTendy,
  own,
  stampOf,
  type Answer,
  type Ending,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { eachReceived, receiverTool } from "../reading/index";
import { firefliesOver, KEY, LISTED_AT_MOST } from "./fireflies";
import {
  forgotten,
  lookOf,
  meetingsIn,
  placedIn,
  UNCHECKED,
  type Look,
  type Meeting,
  type Placed,
} from "./kept";
import { LOOK_MS, looking, lookedNow, lookThen, type Reach } from "./look";
import {
  MEETINGS,
  NOT_ITS_READER,
  route,
  routeSays,
  sorted,
  sortedSays,
} from "./sorting";

const SHOWN_EVERY_MS = 60_000;

const FIREFLIES_GROUP = "Fireflies";

const WAITS_GROUP = "Waits on you";

const MEETINGS_GROUP = "Meetings";

const CHECK = "Check my meetings";

export const CUT = `Fireflies listed more than ${LISTED_AT_MOST} meetings in the last 7 days, so a look reads only the ${LISTED_AT_MOST} it lists first`;

export const unownedWords = (count: number): string =>
  `Fireflies listed ${count === 1 ? "1 meeting" : `${count} meetings`} without saying whom it recorded ${count === 1 ? "it" : "them"} for, so ${count === 1 ? "it is" : "they are"} not read: a look reads only the meetings recorded for the owner of the key in ${KEY}`;

const GROUPS: readonly Json[] = [
  { name: WAITS_GROUP, waits: true },
  { name: MEETINGS_GROUP, waits: false },
  { name: FIREFLIES_GROUP, waits: false },
];

const nameIn = (tend: Tend, id: string): string =>
  getTendy(tend.roster(), id as TendyId)?.name ?? id;

const placedWords = (tend: Tend, one: Placed): string => {
  const n = `Section ${one.verdict.section}`;
  const route = one.route;
  if (route.kind === "send")
    return `${n} is being sent to ${nameIn(tend, route.garden)}`;
  if (route.kind === "sent")
    return `${n} sent to ${nameIn(tend, route.garden)}`;
  if (route.kind === "ask" || route.kind === "asked")
    return `${n} waits on you`;
  if (route.kind === "started")
    return `${n} started ${nameIn(tend, route.tendy)}`;
  return route.kind === "dropped" ? `${n} dropped` : `${n} noted`;
};

const stageWords = (tend: Tend, one: Meeting): string => {
  if (!one.owned) return UNCHECKED;
  if (one.stage.kind === "unready") return one.stage.why;
  if (one.stage.kind === "reading") return "being read";
  const placed = one.stage.placed;
  const rest = one.stage.sections - placed.length;
  const words = [
    ...placed.map((each) => placedWords(tend, each)),
    ...(rest > 0
      ? [`${rest === one.stage.sections ? "every section" : "the rest"} noted`]
      : []),
  ];
  return words.join("; ");
};

const waits = (one: Meeting): boolean =>
  placedIn(one).some(
    (each) => each.route.kind === "ask" || each.route.kind === "asked",
  );

const meetingRow = (tend: Tend, one: Meeting): Json => {
  const waiting = waits(one);
  return {
    id: one.id,
    title: one.title,
    end: stampOf(one.date),
    word: stageWords(tend, one),
    tone:
      !one.owned || one.stage.kind === "unready"
        ? "warn"
        : waiting
          ? "waits"
          : "plain",
    address: one.link,
    opens: null,
    asks: null,
    press: null,
    also: null,
    group: waiting ? WAITS_GROUP : MEETINGS_GROUP,
    tags: [],
    progress: null,
  };
};

const lookWords = (look: Look): string | null => {
  if (look.why !== null) return look.why;
  if (look.unowned > 0) return unownedWords(look.unowned);
  return look.cut ? CUT : null;
};

const fireflyRow = (look: Look): Json => {
  const word = lookWords(look);
  return {
    id: "fireflies",
    title: FIREFLIES_GROUP,
    end:
      look.mark === null ? "not looked yet" : `looked at ${stampOf(look.mark)}`,
    word,
    tone: word === null ? "plain" : "warn",
    address: null,
    opens: null,
    asks: null,
    press: {
      label: CHECK,
      tool: "meetings.look",
      input: {},
      open: [],
      glyph: "play",
    },
    also: null,
    group: FIREFLIES_GROUP,
    tags: [],
    progress: null,
  };
};

const shown = async (tend: Tend): Promise<Json> => {
  const garden = actsFor(tend.caller);
  const look = await lookOf(tend, garden);
  const rows = (await meetingsIn(tend, garden)).map((one) =>
    meetingRow(tend, one),
  );
  return {
    from: "Meetings",
    groups: GROUPS,
    items: [fireflyRow(look), ...rows],
  };
};

const lookTool = async (reach: Reach, tend: Tend): Promise<Answer> => {
  const outcome = await lookedNow(reach, tend);
  if (outcome.kind === "failed")
    return { kind: "refused", refusal: outcome.refusal };
  return doneAll({
    meetings: (await meetingsIn(tend, actsFor(tend.caller))).length,
  });
};

export const meetingsWith = (reach: Reach) =>
  defineToolkit({
    id: MEETINGS,
    name: "Meetings",
    jobs: [],
    needs:
      "Carried by the head of a garden of its own, beside reading; needs the Fireflies API key.",
    settings: [],
    secrets: [{ id: KEY, label: "Fireflies API key" }],
    tools: {
      look: {
        says: "Looks now for meetings Fireflies recorded for the owner of its API key, as the look every 10 minutes does: keeps each new one, gives it to the Reader to sort, and sends, asks the person about or notes what the Reader sorted. Answers { meetings }, how many are kept.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: (tend) => lookTool(reach, tend),
      },
      sorted: receiverTool(sortedSays, NOT_ITS_READER, eachReceived(sorted)),
      route: {
        says: routeSays,
        input: {
          meeting: "string",
          section: "number",
          choice: { type: "schema", schema: { type: "object" } },
        },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) =>
          route(
            tend,
            input as {
              readonly meeting: string;
              readonly section: number;
              readonly choice: Json;
            },
          ),
      },
    },
    listens: [
      {
        id: "look",
        every: LOOK_MS,
        when: looking(reach),
        then: lookThen(reach),
      },
    ],
    words: {},
    publishes: {
      shown: { shape: "list", every: SHOWN_EVERY_MS, params: [], read: shown },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {
      board: [
        {
          id: MEETINGS,
          title: "Meetings",
          component: "bound-list",
          source: own("meetings.shown"),
        },
      ],
    },
    results: [],
    ended: (tend: Tend, { tendy }: Ending) => forgotten(tend, tendy),
  });

export default meetingsWith(firefliesOver);
