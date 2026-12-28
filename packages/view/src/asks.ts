import { snoozeOf } from "./snooze";
import {
  cardWays,
  andJoined,
  SAVE_REVIEW,
  canKeepChoices,
  answersOf,
  isKept,
  leftOptionOf,
  questionsOf,
  questionStates,
  sharedQuestions,
  type SharedMap,
  type SharedQuestions,
  waitOf,
  asidesOf,
  gardenProposal,
  keptReplyOf,
  raisedInName,
  sameJson,
  shownRegions,
  type AnsweredCall,
  type RaisedInName,
  type Call,
  type KeptCall,
  type CallArgument,
  type CallClosed,
  type CallReply,
  type Json,
  type KeptReply,
  type ProposedRow,
  type GardenProposal,
  type LookAt,
  type Question,
  type QuestionState,
  type SettingEdit,
  type TendyId,
  type Wait,
} from "../../protocol/src/index";
import {
  HOME_NAME,
  homeOf,
  roleWordsIn,
  isHelper,
  shownNameOf,
  type Act,
  type AskOptionView,
  type AskQuestionView,
  type AskView,
  type WordsDrawn,
  type CallWants,
  type AskWho,
  type LookShows,
  type PickForAll,
  type BoxAnswer,
  type ClearAll,
  type ClearOne,
  type Data,
  type ShownPage,
  type Tendy,
  type CallOf,
} from "./index";
import { partsIn } from "../../kit/src/presses";
import { ageOf, whenWords } from "./age";
import { isAboutKept, isWaiting } from "./waiting";

// M comments on the card, S skips it, and W is for My own answer.
const LETTERS = "ABCDEFGHIJKLNOPQRTUVXYZ1234567890";

export const letterOf = (index: number): string =>
  LETTERS[index] ?? String(index + 1);

const placeOf = (data: Data, tendy: Tendy): string => {
  const home = homeOf(data);
  if (tendy.parent === null || tendy.parent === home?.id) return HOME_NAME;
  return (
    data.tendies.find((one) => one.id === tendy.parent)?.name ?? tendy.parent
  );
};

export const askWhoOf = (data: Data, tendy: Tendy): AskWho => {
  const role = roleWordsIn(data, tendy);
  return {
    id: tendy.id,
    name: shownNameOf(data, tendy),
    role: isHelper(tendy) ? null : role.name,
    palette: role.palette,
    garden: placeOf(data, tendy),
  };
};

const questionsView = (
  ask: Call,
  questions = questionsOf(ask),
): readonly AskQuestionView[] => {
  const follows = new Map<number, Map<string, number[]>>();
  questions.forEach(({ when }, index) => {
    if (when === undefined) return;
    const options = follows.get(when.question) ?? new Map<string, number[]>();
    const opens = options.get(when.option) ?? [];
    opens.push(index + 1);
    options.set(when.option, opens);
    follows.set(when.question, options);
  });
  return questions.map((question, index) =>
    questionView(ask, question, index, follows.get(index + 1)),
  );
};

const questionView = (
  ask: Call,
  question: Question,
  index: number,
  follows: ReadonlyMap<string, readonly number[]> | undefined,
): AskQuestionView => ({
  key: `${ask.id}-${index}`,
  words: question.question,
  ...(question.when === undefined ? {} : { when: question.when }),
  options:
    ask.wants.kind === "answer"
      ? question.options.map(
          ({ label, consequence, lean }, at): AskOptionView => {
            const opens = follows?.get(label);
            return {
              key: letterOf(at),
              label,
              consequence,
              lean,
              ...(opens === undefined
                ? {}
                : {
                    opens: `Opens question${opens.length === 1 ? "" : "s"} ${opens.join(", ")}`,
                  }),
            };
          },
        )
      : [],
  several: question.several,
  ownWords: question.ownWords,
  asides: asidesOf(ask.askedBy, question),
  settings: question.settings,
});

const forAllOf = (ask: Call): readonly PickForAll[] => {
  const [first, ...rest] = questionsOf(ask);
  if (raisedInName(ask.askedBy) === null || first === undefined) return [];
  return first.options.flatMap(({ label, whole }) =>
    whole !== null &&
    rest.length > 0 &&
    rest.every((question) =>
      question.options.some(
        (option) =>
          option.label === label && option.whole?.label === whole.label,
      ),
    )
      ? [{ label, word: whole.label, says: whole.consequence }]
      : [],
  );
};

const sendsOnPick = (ask: Call): boolean => {
  const [only] = questionsOf(ask);
  return (
    questionsOf(ask).length === 1 &&
    only !== undefined &&
    !only.several &&
    (only.ownWords === "none" || only.ownWords === "each option") &&
    only.options.length > 0
  );
};

const wentAheadOn = (waited: Wait): string | null =>
  waited.kind === "assumption" ? waited.assumption : null;

const CALLED: { readonly [K in CallWants["kind"]]: string } = {
  answer: "asks",
  secret: "asks",
  look: "shows",
};

export const askerWords = (name: string, kind: CallWants["kind"]): string =>
  `${name} ${CALLED[kind]}`;

const titleOf = (ask: Call): string => {
  if (ask.wants.kind === "look") return firstLine(ask.wants.what);
  if (ask.subject !== undefined) return ask.subject;
  if (ask.map !== undefined) return ask.map.name;
  const [first, ...rest] = questionsOf(ask);
  if (first === undefined) return ask.context;
  if (ask.wants.kind === "secret" && ask.context.trim() !== "")
    return firstLine(ask.context);
  return rest.length === 0
    ? firstLine(first.question)
    : `${capitalised(countedWord(questionsOf(ask).length))} questions`;
};

const toldOf = (ask: Call): string =>
  ask.askedBy === "program" && questionsOf(ask).length > 0 ? "" : ask.context;

const whyOf = (ask: Call): string | null => {
  const told = toldOf(ask);
  return told === titleOf(ask) || told.trim() === "" ? null : told;
};

const firstLine = (words: string): string => words.split("\n")[0] ?? "";

const COUNTED = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];

const countedWord = (count: number): string =>
  COUNTED[count - 1] ?? String(count);

export const capitalised = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const moreWords = (more: number): string =>
  `And ${countedWord(more)} more ${more === 1 ? "question" : "questions"}.`;

export const turnOpen = (data: Data, tendy: TendyId): boolean => {
  const state = data.tendies.find((one) => one.id === tendy)?.state;
  if (state?.kind === "working") return true;
  return (
    state?.kind === "waitingOnYou" &&
    data.asks.some((ask) => ask.id === state.ask && ask.askedBy === "program")
  );
};

export const askLineOf = (ask: Call): string => {
  if (ask.wants.kind === "look") return firstLine(ask.wants.what);
  if (ask.subject !== undefined) return ask.subject;
  if (ask.map !== undefined) return ask.map.name;
  const [first, ...rest] = questionsOf(ask);
  if (first === undefined) return firstLine(ask.context);
  return rest.length === 0
    ? firstLine(first.question)
    : `${firstLine(first.question)} ${moreWords(rest.length)}`;
};

const waitsFor = (data: Data, ask: Call): string | null =>
  data.waiting.find(
    (call) =>
      isWaiting(call) &&
      (call.procedure === "asks.answer" || call.procedure === "asks.dismiss") &&
      isAboutKept(call, "ask", ask.id),
  )?.machine ?? null;

const changedOf = (ask: Call, now: number): string | null => {
  const last = ask.changes.at(-1);
  return last === undefined
    ? null
    : `Changed ${ageOf(last.at, now)} ago: ${last.why}`;
};

const drawsCanvas = (data: Data, tendy: Tendy): boolean => {
  const described = data.descriptions.find((one) => one.tendy === tendy.id);
  return (
    described === undefined ||
    partsIn(described.text).some((one) => one.part === "Conversation")
  );
};

const shownPageOf = (
  data: Data,
  tendy: Tendy,
  argument: CallArgument,
): ShownPage | null => {
  if (argument.kind !== "page" || !drawsCanvas(data, tendy)) return null;
  const { region } = argument;
  const shown = shownRegions(tendy.board).find((one) => one.id === region);
  const drawn = data.drawn.find(
    (one) => one.by === tendy.id && one.region === region,
  );
  if (shown === undefined || drawn === undefined || drawn.view.kind !== "page")
    return null;
  const { page, tendy: by } = drawn.view;
  const held = data.pages.find((one) => one.tendy === by && one.page === page);
  const on = { board: { kind: "tendy" as const, tendy: tendy.id }, region };
  return {
    show: { kind: "show", tendy: tendy.id, region },
    title: shown.title,
    page: { tendy: by, page },
    ...(held === undefined || held.format === "scripted"
      ? {}
      : {
          preview: { ...held, kind: "page" as const, on },
        }),
  };
};

const clearing = (ask: Call): Act => ({ kind: "dismiss", ask: ask.id });

const lookShows = (data: Data, tendy: Tendy, at: LookAt): LookShows => {
  if (at.kind !== "page") return at;
  const page = shownPageOf(data, tendy, at);
  return page === null ? { kind: "none" } : { kind: "page", page };
};

const wantsOf = (data: Data, tendy: Tendy, ask: KeptCall): CallWants => {
  const { wants } = ask;
  if (wants.kind === "look")
    return {
      kind: "look",
      shows:
        ask.key === SAVE_REVIEW && ask.askedBy === "tendy"
          ? { kind: "save" }
          : lookShows(data, tendy, wants.at),
    };
  return { kind: wants.kind };
};

const IN_NAME: {
  readonly [K in RaisedInName]: {
    readonly count: (count: number) => string;
    readonly after: (name: string) => string;
    readonly alone: (name: string) => string;
  };
} = {
  safety: {
    count: (count) => `${count} Safety asks`,
    after: (name) =>
      `They close without an answer, ${name} is not told, and the calls Safety refused stay refused.`,
    alone: (name) =>
      `Clear without answering: the call stays refused and ${name} is not told`,
  },
  reminder: {
    count: (count) => `${count} reminders`,
    after: (name) => `They close without an answer, and ${name} is not told.`,
    alone: (name) => `Clear without answering: ${name} is not told`,
  },
  proposal: {
    count: (count) => `${count} proposals`,
    after: (name) =>
      `Each proposal is dropped, nothing of it is done, and ${name} is told.`,
    alone: (name) =>
      `Clear without answering: each proposal is dropped and ${name} is told`,
  },
};

const clearAllOf = (data: Data, tendy: Tendy, ask: Call): ClearAll | null => {
  const kind = raisedInName(ask.askedBy);
  if (kind === null) return null;
  const together = data.asks.filter(
    (one) =>
      one.from === ask.from &&
      one.askedBy === kind &&
      cardWays(one).clearsWithOthers,
  );
  if (together.length < 2 || together[0]?.id !== ask.id) return null;
  const what = IN_NAME[kind].count(together.length);
  return {
    press: `Clear the ${what}`,
    named: `Clear ${tendy.name}'s ${what}`,
    title: `Clear these ${what}?`,
    body: IN_NAME[kind].after(tendy.name),
    acts: together.map(clearing),
  };
};

const seenWords = (name: string): string =>
  `Seen: it clears, and ${name} is not told`;

export type LookView = CallOf<"look">;

export const isLook = (view: AskView): view is LookView =>
  view.wants.kind === "look";

export type Group<T> = readonly [T, ...T[]];

export const grouped = <T>(
  all: readonly T[],
  keyOf: (one: T) => string,
): readonly Group<T>[] => {
  const groups = new Map<string, Group<T>>();
  for (const one of all) {
    const key = keyOf(one);
    const before = groups.get(key);
    groups.set(key, before === undefined ? [one] : [...before, one]);
  }
  return [...groups.values()];
};

export const lookCardsOf = (
  looks: readonly LookView[],
  parentOf: (id: string) => string | null,
) => {
  const links = looks.flatMap((look) => {
    const { shows } = look.wants;
    return shows.kind === "link" ? [{ look, url: shows.url }] : [];
  });
  const shared = new Map<LookView, string>();
  for (const entries of grouped(links, (entry) => entry.url)) {
    const senders = new Set(entries.map(({ look }) => look.who.id));
    if (senders.size < 2) continue;
    const families = grouped(entries, ({ look }) => {
      let root = look.who.id;
      for (
        let id = parentOf(root);
        id !== null && senders.has(id);
        id = parentOf(id)
      )
        root = id;
      return root;
    });
    for (const family of families) {
      const [first] = family;
      if (family.every(({ look }) => look.who.id === first.look.who.id))
        continue;
      for (const { look } of family) shared.set(look, `link ${first.look.key}`);
    }
  }
  const keyOf = (look: LookView) =>
    look.wants.shows.kind === "save"
      ? `look ${look.key}`
      : (shared.get(look) ?? `tendy ${look.who.id}`);
  return grouped(looks, keyOf).map((group) => ({
    key: keyOf(group[0]),
    looks: group,
    sharedLink: shared.has(group[0]),
  }));
};

export const seenAllOf = (looks: Group<LookView>) => ({
  word: `Seen all ${looks.length}`,
  says: `Seen: all ${looks.length} clear, and nobody is told`,
  acts: looks
    .filter((look) => look.waitsFor === null)
    .map((look) => look.clear.act),
});

const clearOne = (tendy: Tendy, ask: Call): ClearOne => {
  const { clearing: told } = cardWays(ask);
  if (told !== null)
    return {
      act: clearing(ask),
      word: "Clear",
      says: told.says,
      asks: { title: told.title, body: told.body },
    };
  if (ask.wants.kind === "look")
    return {
      act: clearing(ask),
      word: "Seen",
      says: seenWords(tendy.name),
      asks: null,
    };
  const kind = raisedInName(ask.askedBy);
  if (kind !== null)
    return {
      act: clearing(ask),
      word: "Clear",
      says: IN_NAME[kind].alone(tendy.name),
      asks: null,
    };
  const left = leftOptionOf(ask);
  if (left !== null)
    return {
      act: clearing(ask),
      word: "Clear",
      says: `Clear: this answers ${left.label}, and ${tendy.name} is told`,
      asks: {
        title: "Clear this card?",
        body: `That answers ${left.label}, and ${tendy.name} is told.`,
      },
    };
  return {
    act: clearing(ask),
    word: "Clear",
    says: `Clear without answering: ${tendy.name} is told you cleared it`,
    asks: {
      title: `Clear ${tendy.name}'s question?`,
      body: `It closes for good, and ${tendy.name} is told you will not answer it.`,
    },
  };
};

export const clearAllsOf = (asks: readonly AskView[]): readonly ClearAll[] =>
  asks.flatMap((ask) => (ask.clearAll === null ? [] : [ask.clearAll]));

const oneAskView = (
  data: Data,
  tendy: Tendy,
  ask: KeptCall,
  now: number,
): AskView => {
  const answers = answersOf(ask.wants);
  return {
    key: ask.id,
    ask: ask.id,
    who: askWhoOf(data, tendy),
    at: ageOf(ask.raisedAt, now),
    version: ask.version,
    holdsUp: answers?.holdsUp ?? null,
    changed: changedOf(ask, now),
    overdue:
      answers?.overdue === true
        ? `Past its time by ${ageOf(answers.answerBy, now)}, and still waiting`
        : null,
    title: titleOf(ask),
    ...(ask.subject === undefined ? {} : { titleIsSubject: true }),
    line: askLineOf(ask),
    why: whyOf(ask),
    wordsDrawn: cardWays(ask).words,
    wants: wantsOf(data, tendy, ask),
    questions: questionsView(ask),
    forAll: forAllOf(ask),
    sendsOnPick: sendsOnPick(ask),
    ...(canKeepChoices(ask) ? { keepsPicks: true } : {}),
    raisedBy: raisedInName(ask.askedBy) === null ? "itself" : "tend",
    clear: clearOne(tendy, ask),
    clearAll: clearAllOf(data, tendy, ask),
    open: { kind: "ask", tendy: tendy.id, ask: ask.id },
    argument:
      answers === null ? null : shownPageOf(data, tendy, answers.argument),
    ...(answers?.argument.kind === "visual"
      ? { visual: answers.argument.statements }
      : {}),
    waitsFor: waitsFor(data, ask),
    wentAheadOn: wentAheadOn(waitOf(ask)),
  };
};

export const answeredAsks = (
  data: Data,
  answer: Extract<Act, { kind: "answer" }>,
): readonly Call[] => {
  const ids = answer.together;
  if (ids === undefined)
    return data.asks.filter((one) => one.id === answer.ask);
  const members = data.asks.filter((one) =>
    ids.some((ref) => ref.ask === one.id && ref.version === one.version),
  );
  const map = members[0]?.map;
  if (map === undefined) return [];
  const group = sharedQuestions(map, members);
  if (group === null || !sameJson(group.together, ids)) return [];
  const states = questionStates(group.questions, answer.replies);
  return group.members.flatMap(({ call, offset }) =>
    states[offset] === "open" ? [call] : [],
  );
};

export const mapKeyOf = (view: AskView): string => view.shared?.key ?? view.key;

/** Keep each separate ask addressable on its author's board. A list
 * containing several of those addresses only needs the first card. */
export const distinctMaps = <T>(
  all: readonly T[],
  key: (one: T) => string,
): readonly T[] => grouped(all, key).map(([first]) => first);

type MapContent = Pick<
  AskView,
  "shared" | "questions" | "waitsFor" | "keepsPicks"
>;
type MapGroup = {
  readonly key: string;
  readonly calls: KeptCall[];
  readonly owners: Map<TendyId, Tendy>;
  paused: boolean;
  joined?: SharedQuestions | null;
  drawn?: { readonly now: number; readonly content: MapContent };
};

// Every member has its own address. Build their common diagram only once
// per snapshot and clock tick, without carrying it across roster changes.
const maps = new WeakMap<Data, Map<string, MapGroup>>();
const groupFor = (data: Data, ask: Call): MapGroup | undefined => {
  if (!ask.map) return undefined;
  let index = maps.get(data);
  if (!index) {
    index = new Map();
    const owners = new Map(data.tendies.map((one) => [one.id, one]));
    const byName = new Map<string, MapGroup>();
    for (const one of data.asks) {
      if (
        !one.map ||
        !isKept(one) ||
        one.askedBy !== "tendy" ||
        one.wants.kind !== "answer"
      )
        continue;
      const owner = owners.get(one.from);
      if (!owner) continue;
      const key = JSON.stringify([owner.machine, one.map.garden, one.map.name]);
      let shared = byName.get(key);
      if (!shared) {
        shared = { key, owners, calls: [], paused: false };
        byName.set(key, shared);
      }
      shared.calls.push(one);
      if (snoozeOf(data, one.from) !== null) shared.paused = true;
      index.set(one.id, shared);
    }
    maps.set(data, index);
  }
  return index.get(ask.id);
};

export const mapPaused = (data: Data, ask: Call): boolean =>
  groupFor(data, ask)?.paused === true;

const joinedOn = (map: SharedMap, entry: MapGroup): SharedQuestions | null => {
  if (entry.joined === undefined) {
    const group = sharedQuestions(map, entry.calls);
    entry.joined = group === null || group.members.length === 0 ? null : group;
  }
  return entry.joined;
};

/** The card the person answers an ask on: its own, or the one of the map it shares. */
export const cardOfAsk = (data: Data, ask: Call): string => {
  const entry = groupFor(data, ask);
  return entry === undefined || entry.paused || !joinedOn(ask.map!, entry)
    ? ask.id
    : entry.key;
};

export const askViewOf = (
  data: Data,
  tendy: Tendy,
  ask: KeptCall,
  now: number,
): AskView => {
  const view = oneAskView(data, tendy, ask, now);
  if (ask.map === undefined || ask.wants.kind !== "answer") return view;
  const entry = groupFor(data, ask);
  if (!entry || entry.paused) return view;
  const content =
    entry.drawn?.now === now
      ? entry.drawn.content
      : mapContent(data, ask, entry, now);
  if (!content) return view;
  const name = ask.map.name;
  return {
    ...view,
    ...content,
    title: name,
    titleIsSubject: true,
    line: name,
    why: null,
    sendsOnPick: false,
    clear: {
      ...view.clear,
      says: `Clear ${view.who.name}'s ask on this map without answering`,
      asks: {
        title: `Clear ${view.who.name}'s ask?`,
        body: "This closes that ask and any branches that depend on it. The other questions stay open.",
      },
    },
  };
};

const mapContent = (
  data: Data,
  ask: KeptCall,
  entry: MapGroup,
  now: number,
): MapContent | null => {
  const group = joinedOn(ask.map!, entry);
  if (group === null) return null;
  const sources = group.members.flatMap(({ call }) =>
    isKept(call)
      ? [oneAskView(data, entry.owners.get(call.from)!, call, now)]
      : [],
  );
  const questions = questionsView(ask, group.questions);
  const readers = questions.map(() => new Map<string, string>());
  for (const [index, member] of group.members.entries()) {
    const { who } = sources[index]!;
    for (const earlier of member.dependencies)
      readers[earlier]!.set(who.id, who.name);
  }
  const sharing = (at: number, source: AskView) => {
    const others = readers[at]!;
    others.delete(source.who.id);
    if (others.size === 0) return {};
    return {
      readers: [...others].map(([id, name]) => ({ id, name })),
      sharing: `${andJoined([...others.values()])} also ${others.size === 1 ? "sees" : "see"} your answer. Notes stay with ${source.who.name}.`,
    };
  };
  const { name } = ask.map!;
  const content: MapContent = {
    shared: { key: entry.key, together: group.together, sources },
    ...(canKeepChoices(ask, group.questions) ? { keepsPicks: true } : {}),
    waitsFor: sources.find((one) => one.waitsFor !== null)?.waitsFor ?? null,
    questions: group.members.flatMap(({ call, offset, count }, source) =>
      questions.slice(offset, offset + count).map((one, index) => ({
        ...one,
        key: `${call.id}:${call.version}:${index}`,
        author: sources[source]!.who.name,
        topic: count === 1 && call.subject !== name ? call.subject : undefined,
        ...sharing(offset + index, sources[source]!),
      })),
    ),
  };
  entry.drawn = { now, content };
  return content;
};

export const tendyAsks = (
  data: Data,
  tendy: TendyId,
  now: number,
): readonly AskView[] => {
  const found = data.tendies.find((one) => one.id === tendy);
  if (found === undefined) return [];
  return distinctMaps(
    data.asks
      .filter(isKept)
      .filter((ask) => ask.from === tendy && !mapPaused(data, ask))
      .map((ask) => askViewOf(data, found, ask, now)),
    mapKeyOf,
  );
};

export type Aside = "none" | "out" | "own";

export type Chosen = {
  /** Per answer, since edits elsewhere must never approve a new recipient. */
  readonly review?: {
    readonly readers: readonly string[];
    readonly restored: boolean;
  };
  readonly picked: readonly string[];
  readonly aside: Aside;
  readonly words: string;
  readonly underOptions: Readonly<Record<string, string>>;
  readonly edits: readonly SettingEdit[];
};

export const NOTHING_CHOSEN: Chosen = {
  picked: [],
  aside: "none",
  words: "",
  underOptions: {},
  edits: [],
};

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>;

const isProposed = (row: ProposedRow, value: Json): boolean =>
  row.kind === "secret" ? value !== null : sameJson(value, row.value);

export const heldTo = (
  chosen: Chosen,
  row: ProposedRow,
  value: Json,
): Chosen => {
  const rest = chosen.edits.filter((edit) => edit.id !== row.id);
  return {
    ...chosen,
    edits: isProposed(row, value) ? rest : [...rest, { id: row.id, value }],
  };
};

export const isLeftOut = (
  chosen: Chosen,
  row: Extract<ProposedRow, { readonly kind: "secret" }>,
): boolean => chosen.edits.some((edit) => edit.id === row.id);

export const heldWords = (question: AskQuestionView): string =>
  gardenProposal(question.settings) === null
    ? question.words
    : firstLine(question.words);

export const heldOf = (chosen: Chosen, row: SettingRow): Json => {
  const edit = chosen.edits.find((one) => one.id === row.id);
  return edit === undefined ? row.value : edit.value;
};

const proposedIn = (
  settings: GardenProposal | null,
  edit: SettingEdit,
): ProposedRow | undefined => settings?.rows.find((row) => row.id === edit.id);

const sameProposal = (row: ProposedRow, proposed: ProposedRow): boolean =>
  row.kind === "setting" && proposed.kind === "setting"
    ? sameJson(row.value, proposed.value)
    : row.kind === proposed.kind;

export const editsKept = (
  was: readonly Chosen[],
  before: readonly AskQuestionView[],
  now: AskQuestionView,
): readonly SettingEdit[] => {
  const settings = gardenProposal(now.settings);
  if (settings === null) return [];
  const at = before.findIndex(
    (one) => gardenProposal(one.settings)?.garden === settings.garden,
  );
  const then = gardenProposal(before[at]?.settings ?? null);
  return (was[at]?.edits ?? []).filter((edit) => {
    const row = proposedIn(settings, edit);
    const proposed = proposedIn(then, edit);
    return (
      row !== undefined && proposed !== undefined && sameProposal(row, proposed)
    );
  });
};

const pickOf = (
  labels: readonly string[],
  words: string,
  edits: readonly SettingEdit[],
): CallReply =>
  edits.length === 0
    ? { kind: "picked", labels, words }
    : { kind: "edited", labels, words, edits };

export const wordsUnder = (chosen: Chosen, label: string): string =>
  chosen.underOptions[label] ?? "";

export const replyOf = (
  question: AskQuestionView,
  chosen: Chosen,
): CallReply | null => {
  if (chosen.aside === "out") return { kind: "skipped", words: "" };
  if (chosen.aside === "own")
    return chosen.words.trim() === ""
      ? null
      : { kind: "words", words: chosen.words };
  const [label] = chosen.picked;
  if (question.ownWords === "each option") {
    if (label === undefined) return null;
    const words = chosen.picked
      .map((choice) => wordsUnder(chosen, choice))
      .filter((note) => note !== "")
      .join("\n");
    return pickOf(chosen.picked, words, chosen.edits);
  }
  if (question.ownWords !== "none" && chosen.words.trim() !== "")
    return { kind: "words", words: chosen.words };
  if (chosen.picked.length > 0) return pickOf(chosen.picked, "", chosen.edits);
  return null;
};

export type QuestionBranch = {
  readonly question: AskQuestionView;
  readonly at: number;
  readonly state: QuestionState;
  readonly answer: string | null;
  readonly consequence: string | null;
  readonly children: readonly QuestionBranch[];
};

const draftsOf = (view: AskView, chosen: readonly Chosen[]) =>
  view.questions.map((question, index) =>
    replyOf(question, chosen[index] ?? NOTHING_CHOSEN),
  );

// Keep the audience the person saw when they answered. Leaving a branch
// keeps the draft but clears permission to send it if it reopens.
export const mapDraft = (
  view: AskView,
  chosen: readonly Chosen[],
): readonly Chosen[] => {
  if (!view.shared && !view.questions.some((question) => question.when))
    return chosen;
  const drafts = draftsOf(view, chosen);
  const states = questionStates(view.questions, drafts);
  return chosen.map((one, at) => {
    if (drafts[at] === null) return one;
    const restored = states[at] !== "open";
    if (one.review && (!restored || one.review.restored)) return one;
    const readers =
      one.review?.readers ??
      view.questions[at]!.readers?.map((reader) => reader.id) ??
      [];
    return { ...one, review: { readers, restored } };
  });
};

const reviewOf = (question: AskQuestionView, chosen: Chosen, at: number) => {
  const seen = chosen.review;
  if (!seen) return null;
  const added =
    question.readers?.filter((reader) => !seen.readers.includes(reader.id)) ??
    [];
  if (!seen.restored && added.length === 0) return null;
  return {
    at,
    restored: seen.restored,
    added: andJoined(added.map((reader) => reader.name)),
  };
};

const nodeAnswer = (question: AskQuestionView, reply: CallReply | null) => {
  if (reply === null) return { answer: null, consequence: null };
  if (reply.kind === "skipped")
    return { answer: "Left out", consequence: null };
  if (reply.kind === "words")
    return {
      answer: question.ownWords === "masked" ? HIDDEN_WORDS : reply.words,
      consequence: null,
    };
  return {
    answer: reply.labels.join(", "),
    consequence:
      question.options
        .filter((option) => reply.labels.includes(option.label))
        .map((option) => option.consequence)
        .filter(Boolean)
        .join(" ") || null,
  };
};

const questionMapOf = (
  questions: readonly AskQuestionView[],
  states: readonly QuestionState[],
  drafts: readonly (CallReply | null)[],
): readonly QuestionBranch[] | null => {
  if (
    !questions.some((one) => one.when !== undefined || one.author !== undefined)
  )
    return null;
  const roots: QuestionBranch[] = [];
  const nodes = questions.map((question, at) => ({
    question,
    at,
    state: states[at]!,
    ...nodeAnswer(question, states[at] === "open" ? drafts[at]! : null),
    children: [] as QuestionBranch[],
  }));
  for (const node of nodes) {
    const parent = node.question.when;
    const siblings =
      parent === undefined ? roots : nodes[parent.question - 1]!.children;
    siblings.push(node);
  }
  return roots;
};

export const answerPlanOf = (view: AskView, chosen: readonly Chosen[]) => {
  const drafts = draftsOf(view, chosen);
  const states = questionStates(view.questions, drafts);
  const branches = questionMapOf(view.questions, states, drafts);
  const reviews = view.questions.map((question, at) =>
    drafts[at] !== null && states[at] === "open"
      ? reviewOf(question, chosen[at]!, at)
      : null,
  );
  // Keep the original positions for the daemon, without sending a draft from another branch.
  const replies = drafts.map((reply, at): CallReply | null =>
    states[at] !== "open"
      ? { kind: "skipped", words: "" }
      : reviews[at]
        ? null
        : reply,
  );
  return {
    branches,
    states,
    reviews,
    caption:
      branches === null
        ? null
        : view.shared !== undefined
          ? `${view.questions.length} ${view.questions.length === 1 ? "question" : "questions"} · ${[...new Set(view.shared.sources.map((one) => one.who.name))].join(", ")}`
          : `${capitalised(countedWord(view.questions.length))} linked questions`,
    next: replies.findIndex((reply) => reply === null) + 1,
    left: replies.filter((reply) => reply === null).length,
    replies:
      replies.length > 0 && replies.every((reply) => reply !== null)
        ? replies
        : null,
  };
};

export const repliesOf = (
  view: AskView,
  chosen: readonly Chosen[],
): readonly CallReply[] | null => answerPlanOf(view, chosen).replies;

export const chose = (
  question: AskQuestionView,
  chosen: Chosen,
  label: string,
): Chosen => {
  if (!question.several)
    return {
      ...chosen,
      picked: [label],
      aside: "none",
      words: question.asides === "offered" ? chosen.words : "",
    };
  const picked = chosen.picked.includes(label)
    ? chosen.picked.filter((one) => one !== label)
    : [...chosen.picked, label];
  return { ...chosen, picked, aside: "none" };
};

export const wroteUnder = (
  chosen: Chosen,
  label: string,
  words: string,
): Chosen => ({
  ...chosen,
  picked: chosen.picked.includes(label) ? chosen.picked : [label],
  aside: "none",
  underOptions: { ...chosen.underOptions, [label]: words },
});

export const tookAside = (
  chosen: Chosen,
  aside: Exclude<Aside, "none">,
): Chosen => ({ ...chosen, picked: [], aside });

export const wroteOwn = (chosen: Chosen, words: string): Chosen => ({
  ...tookAside(chosen, "own"),
  words,
});

export const boxAnswerOf = (data: Data, tendy: TendyId): BoxAnswer | null => {
  const open = data.asks.filter(
    (ask) => ask.from === tendy && ask.askedBy === "program",
  );
  const [only] = open;
  if (open.length !== 1 || only === undefined) return null;
  const [question] = questionsOf(only);
  if (
    questionsOf(only).length !== 1 ||
    question === undefined ||
    question.ownWords !== "shown"
  )
    return null;
  return {
    ask: only.id,
    version: only.version,
    placeholder: `Enter answers “${question.question}”…`,
  };
};

export const HIDDEN_WORDS = "your own words, kept hidden";

export type AnsweredOptionView = {
  readonly key: string;
  readonly label: string;
  readonly consequence: string;
  readonly picked: boolean;
};

export type AnsweredQuestionView = {
  readonly key: string;
  readonly words: string;
  readonly options: readonly AnsweredOptionView[];
  readonly reply: string | null;
};

export type AnsweredView = {
  readonly key: string;
  readonly who: AskWho;
  readonly title: string;
  readonly why: string | null;
  readonly wordsDrawn: WordsDrawn;
  readonly said: string;
  readonly at: string;
  readonly questions: readonly AnsweredQuestionView[];
};

const CLEARED: Readonly<
  Record<Exclude<CallClosed, "answered" | "left">, string>
> = {
  cleared: "Cleared by you",
  wrote: "Cleared when you wrote again",
  ran: "Cleared: Safety let the same call through",
};

const saidOf = (
  answered: AnsweredCall,
  replies: readonly KeptReply[],
): string => {
  if (answered.closed === "left")
    return `You did not answer in time, which counts as ${leftOptionOf(answered.ask)?.label ?? "no answer"}`;
  return answered.closed === "answered"
    ? `You answered: ${replies
        .map(replyWords)
        .filter((words) => words !== "")
        .join("; ")}`
    : CLEARED[answered.closed];
};

const atOf = (answered: AnsweredCall, now: number): string =>
  answered.closed === "answered"
    ? `answered ${whenWords(answered.at, now)}`
    : whenWords(answered.at, now);

const ownWordsOf = (reply: KeptReply): string | null => {
  if (reply.kind === "withheld") return HIDDEN_WORDS;
  const words = reply.words.trim();
  return words === "" ? null : words;
};

export const LEFT_OUT_WORDS = "Left out";

export const replyWords = (reply: KeptReply): string => {
  const words = ownWordsOf(reply);
  if (reply.kind === "words" || reply.kind === "withheld") return words ?? "";
  if (reply.kind === "skipped")
    return words === null ? LEFT_OUT_WORDS : `${LEFT_OUT_WORDS}, “${words}”`;
  const labels = reply.labels.join(", ");
  return words === null ? labels : `${labels}, “${words}”`;
};

export const answeredWords = (
  view: AskView,
  replies: readonly CallReply[],
): string => {
  const states = questionStates(view.questions, replies);
  return replies
    .map((reply, at) =>
      replyWords(keptReplyOf(view.questions[at]!.ownWords, reply)),
    )
    .filter((_, at) => states[at] === "open")
    .join("; ");
};

const pickedIn = (reply: KeptReply | undefined, label: string): boolean =>
  (reply?.kind === "picked" || reply?.kind === "edited") &&
  reply.labels.includes(label);

const answeredReply = (reply: KeptReply | undefined): string | null => {
  if (reply === undefined) return null;
  return reply.kind === "skipped" ? replyWords(reply) : ownWordsOf(reply);
};

const answeredQuestionOf = (
  ask: Call,
  question: Question,
  index: number,
  reply: KeptReply | undefined,
): AnsweredQuestionView => ({
  key: `${ask.id}-${index}`,
  words: question.question,
  options: question.options.map((option, at) => ({
    key: letterOf(at),
    label: option.label,
    consequence: option.consequence,
    picked: pickedIn(reply, option.label),
  })),
  reply: answeredReply(reply),
});

const answeredViewOf = (
  data: Data,
  tendy: Tendy,
  answered: AnsweredCall,
  now: number,
): AnsweredView => {
  const questions = questionsOf(answered.ask);
  const states = questionStates(questions, answered.replies);
  const included = (_: unknown, at: number) => states[at] !== "excluded";
  return {
    key: answered.ask.id,
    who: askWhoOf(data, tendy),
    title: titleOf(answered.ask),
    why: whyOf(answered.ask),
    wordsDrawn: cardWays(answered.ask).words,
    said: saidOf(answered, answered.replies.filter(included)),
    at: atOf(answered, now),
    questions: questions
      .map((question, index) =>
        answeredQuestionOf(
          answered.ask,
          question,
          index,
          answered.replies[index],
        ),
      )
      .filter(included),
  };
};

export const answeredBy = (
  data: Data,
  tendies: readonly TendyId[],
  now: number,
): readonly AnsweredView[] =>
  [...data.answered]
    .sort((one, other) => Date.parse(other.at) - Date.parse(one.at))
    .flatMap((answered) => {
      const tendy = tendies.includes(answered.ask.from)
        ? data.tendies.find((one) => one.id === answered.ask.from)
        : undefined;
      return tendy === undefined
        ? []
        : [answeredViewOf(data, tendy, answered, now)];
    });
