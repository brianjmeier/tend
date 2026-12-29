import {
  canonical,
  sameJson,
  declaredIn,
  isRecord,
  decodeWith,
  WORD_BODY_LIMIT,
  wordDetail,
  liveWord,
  type Answer,
  type TendyId,
  type WordAction,
  type WordAsked,
  type WordDetail,
  type WordOpened,
  type WordPressed,
  type FoundWord,
  type Json,
  type WordsFound,
} from "../../protocol/src/index";
import { refused } from "./answers";
import { callsRefusal, type OfferedCall } from "./offer";
import { sleep, type Timers } from "../../world/src/index";
import { toolkitOf, toolOf, type CallName, type ToolkitId } from "./ids";
import { readSource, type Opening } from "./tend";
import type { LiveWords, Toolkit } from "./toolkit";

const WORDS_AT_ONCE = 40;

export type Words = {
  readonly presses: Set<Press>;
  readonly timers: Timers;
  readonly toolkits: () => readonly Toolkit[];
  readonly hand: (toolkit: ToolkitId) => Opening;
  readonly report: (what: string, error: unknown) => void;
};

type Said = {
  readonly toolkit: ToolkitId;
  readonly word: LiveWords;
  readonly said: string;
};

const saidIn = (
  toolkits: readonly Toolkit[],
  texts: readonly string[],
): readonly Said[] => {
  const seen = new Map<string, Said>();
  for (const toolkit of toolkits)
    for (const word of toolkit.words)
      for (const text of texts)
        for (const match of text.matchAll(word.pattern))
          if (match[0] !== "" && !seen.has(match[0]))
            seen.set(match[0], { toolkit: toolkit.id, word, said: match[0] });
  return [...seen.values()];
};

type Read =
  | { readonly kind: "found"; readonly found: FoundWord }
  | { readonly kind: "plain"; readonly said: string }
  | { readonly kind: "unread" };

const readOne = async (words: Words, one: Said): Promise<Read> => {
  const outcome = await readSource(
    words.timers,
    words.hand(one.toolkit),
    (tend) => one.word.read(tend, one.said) as Promise<Json>,
  );
  if (outcome.kind === "failed") {
    words.report(
      `${one.toolkit} could not say more about ${one.said}, so it is shown as it was`,
      new Error(outcome.why),
    );
    return { kind: "unread" };
  }
  if (outcome.value === null) return { kind: "plain", said: one.said };
  const read = decodeWith(liveWord, outcome.value);
  if (read.kind === "decoded") {
    const { url } = read.value;
    return {
      kind: "found",
      found: {
        said: one.said,
        ...read.value,
        url: url !== null && validUrl(url) ? url : null,
      },
    };
  }
  words.report(
    `${one.toolkit} said more about ${one.said} in a shape a chip cannot draw, so it is shown as it was`,
    new Error(read.why),
  );
  return { kind: "unread" };
};

export const findWords = async (
  words: Words,
  texts: readonly string[],
): Promise<WordsFound> => {
  const matches = saidIn(words.toolkits(), texts);
  const reads: Read[] = [];
  for (let at = 0; at < matches.length; at += WORDS_AT_ONCE) {
    const batch = matches.slice(at, at + WORDS_AT_ONCE);
    reads.push(...(await Promise.all(batch.map((one) => readOne(words, one)))));
  }
  return {
    found: reads.flatMap((one) => (one.kind === "found" ? [one.found] : [])),
    plain: reads.flatMap((one) => (one.kind === "plain" ? [one.said] : [])),
  };
};

type Offer = {
  readonly toolkit: ToolkitId;
  readonly detail: WordDetail;
  readonly follows: LiveWords["follows"];
  readonly nextInput: LiveWords["nextInput"];
  readonly current: () => boolean;
};
type Pick = (
  toolkit: ToolkitId,
  call: OfferedCall,
  by: TendyId | null,
) => Promise<Answer>;

const CALLS_AT_MOST = 4;

const callsOf = (
  action: WordAction,
): readonly [OfferedCall, ...OfferedCall[]] => [action.call, ...action.then];

const anyoneCalls = (toolkits: readonly Toolkit[], tool: string): boolean => {
  const call = tool as CallName;
  const owner = toolkits.find((one) => one.id === toolkitOf(call));
  return (
    owner !== undefined &&
    declaredIn(owner.tools, toolOf(call))?.calledBy === "anyone"
  );
};

const actionRefused = (
  toolkits: readonly Toolkit[],
  action: WordAction,
): boolean => {
  const calls = callsOf(action);
  if (!action.label.trim() || !action.confirm.trim()) return true;
  if (calls.length > CALLS_AT_MOST) return true;
  if (
    action.by !== null &&
    !calls.every((call) => anyoneCalls(toolkits, call.tool))
  )
    return true;
  if (action.prompt === null) return false;
  return (
    !action.prompt.trim() ||
    action.then.length > 0 ||
    !isRecord(action.call.input) ||
    "body" in action.call.input
  );
};

const runChain = async (
  [first, ...rest]: readonly [OfferedCall, ...OfferedCall[]],
  nextInput: LiveWords["nextInput"],
  run: (call: OfferedCall) => Promise<Answer>,
): Promise<Answer> => {
  let answer = await run(first);
  for (const call of rest) {
    if (answer.kind !== "done") return answer;
    answer = await run(
      nextInput
        ? { tool: call.tool, input: nextInput(call, answer.done) }
        : call,
    );
  }
  return answer;
};

const validUrl = (text: string): boolean => {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  return url.protocol === "https:" && !url.username && !url.password;
};

const sourceOf = (words: Words, said: string) => {
  const toolkits = words.toolkits();
  const match =
    said && said.length <= 2048
      ? saidIn(toolkits, [said]).find((one) => one.said === said)
      : undefined;
  return { toolkits, match, said };
};

export const detailOfWord = (words: Words, said: string) =>
  readOffer(words, sourceOf(words, said));

const readOffer = async (
  words: Words,
  { toolkits, match, said }: ReturnType<typeof sourceOf>,
): Promise<Offer | null | undefined> => {
  const detail = match?.word.detail;
  if (!match) return null;
  if (!detail) return undefined;
  const toolkit = toolkits.find((one) => one.id === match.toolkit);
  const current = () =>
    words
      .toolkits()
      .some(
        (active) => active === toolkit && active.words.includes(match.word),
      );
  if (!toolkit || (await readOne(words, match)).kind !== "found" || !current())
    return null;
  const outcome = await readSource(
    words.timers,
    words.hand(match.toolkit),
    (tend) => detail(tend, said),
  );
  if (outcome.kind === "failed") throw new Error(outcome.why);
  if (outcome.value === null) return null;
  const read = decodeWith(wordDetail, outcome.value);
  if (read.kind !== "decoded")
    throw new Error("The provider returned an incomplete card.");
  const shown = read.value;
  const { actions } = shown;
  if (
    !validUrl(shown.url) ||
    !shown.revision ||
    !shown.title ||
    !shown.provider ||
    !shown.reference ||
    actions.length > 32 ||
    actions.some((one) => actionRefused(toolkits, one))
  ) {
    throw new Error("The provider returned an invalid card.");
  }
  const mistake = callsRefusal(
    toolkit.id,
    actions.filter((one) => one.by === null).flatMap(callsOf),
    [actions.map((one) => one.label)],
    (tool) =>
      declaredIn(toolkit.tools, toolOf(tool as CallName))?.calledBy ===
      "anyone",
  );
  if (mistake !== null)
    throw new Error(
      "The card must offer distinct actions from its own toolkit.",
    );
  return {
    toolkit: toolkit.id,
    detail: shown,
    follows: match.word.follows,
    nextInput: match.word.nextInput,
    current,
  };
};

const buttonFor = (
  asked: WordAsked,
  offer: Offer,
  action: WordDetail["actions"][number],
) => {
  const { garden, said } = asked;
  const { url, reference, revision } = offer.detail;
  const id = new Bun.CryptoHasher("sha256")
    .update(
      JSON.stringify(
        canonical([
          garden,
          said,
          offer.toolkit,
          url,
          reference,
          revision,
          action,
        ]),
      ),
    )
    .digest("hex");
  return {
    id,
    label: action.label,
    confirm: action.confirm,
    prompt: action.prompt,
  };
};

const READ_FAILED =
  "The provider could not confirm this item. Check your connection and access, then refresh.";

export const openWord = async (
  words: Words,
  asked: WordAsked,
): Promise<WordOpened> => {
  try {
    const offer = await detailOfWord(words, asked.said);
    if (offer === undefined) return { kind: "original" };
    if (!offer || !offer.current()) return { kind: "plain" };
    const { provider, reference, url, title, subtitle, status, card, actions } =
      offer.detail;
    return {
      kind: "card",
      detail: {
        provider,
        reference,
        url,
        title,
        subtitle,
        status,
        card,
        actions: actions.map((action) => buttonFor(asked, offer, action)),
      },
    };
  } catch {
    return { kind: "failed", why: READ_FAILED };
  }
};

type Choice = { offer: Offer; action: WordAction };
type Press = {
  asked: WordAsked;
  choice: Promise<Choice | null>;
  result: Promise<Answer>;
};
const gone = () =>
  refused("gone", "This card has changed. Refresh it before trying again.");

const dispatch = async (
  choice: Choice,
  body: string | null,
  pick: Pick,
): Promise<Answer> => {
  const { offer, action } = choice;
  if (!offer.current()) return gone();
  const { call, prompt, by } = action;
  if (prompt === null && body === null)
    return runChain(callsOf(action), offer.nextInput, (one) =>
      pick(offer.toolkit, one, by),
    );
  if (prompt === null || body === null || !isRecord(call.input))
    return refused("invalid", "The message does not match this action.");
  return pick(
    offer.toolkit,
    { tool: call.tool, input: { ...call.input, body: body.trim() } },
    by,
  );
};

export const pressChoice = async (
  words: Words,
  asked: WordAsked,
  body: string | null,
  matches: (offer: Offer, action: WordAction) => boolean,
  pick: Pick,
): Promise<Answer> => {
  const source = sourceOf(words, asked.said);
  const active = words.presses;
  const queues = body === null && !!source.match?.word.follows;
  const earlier = queues ? [...active] : [];
  const choose = async (): Promise<Choice | null> => {
    // A button ID proves which offer the person saw. A label alone does not.
    if ("id" in asked) {
      for (const prior of earlier) {
        if (
          prior.asked.garden !== asked.garden ||
          prior.asked.said !== asked.said
        )
          continue;
        const before = await prior.choice;
        if (!before?.offer.current() || before.action.by === null) continue;
        const old = before.offer.detail.actions.find(
          (one) =>
            one.prompt === null &&
            one.by === before.action.by &&
            matches(before.offer, one),
        );
        if (old) return { offer: before.offer, action: old };
      }
    }
    const offer = await readOffer(words, source);
    if (!offer?.current()) return null;
    const action = offer.detail.actions.find((one) => matches(offer, one));
    return action ? { offer, action } : null;
  };
  const choice = choose();
  const run = async (): Promise<Answer> => {
    const selected = await choice.catch(() => false as const);
    if (selected === false) return refused("unreachable", READ_FAILED);
    if (!selected) return gone();
    const { offer, action } = selected;
    if (
      action.by === null ||
      !offer.follows ||
      body !== null ||
      action.prompt !== null
    )
      return dispatch(selected, body, pick);
    let waited = false;
    let priorResult: Answer | null = null;
    for (const prior of earlier) {
      const before = await prior.choice;
      if (!before?.offer.follows || before.action.by !== action.by) continue;
      waited = true;
      if (
        before.offer.detail.url !== offer.detail.url ||
        before.offer.toolkit !== offer.toolkit
      ) {
        await prior.result.catch(() => undefined);
        continue;
      }
      const result = await prior.result;
      if (before.action.label === action.label)
        return sameJson(before.action, action) ? result : gone();
      priorResult = result;
    }
    if (!waited) return dispatch(selected, body, pick);
    if (priorResult && priorResult.kind !== "done")
      return refused(
        "gone",
        priorResult.kind === "refused"
          ? `Queued action cancelled: ${priorResult.refusal.why}`
          : `Queued action cancelled: the previous change waits for ${priorResult.condition.waitsFor}.`,
      );
    for (const attempt of [1, 2]) {
      const fresh = await detailOfWord(words, asked.said).catch(
        () => false as const,
      );
      if (fresh === false) return refused("unreachable", READ_FAILED);
      if (
        !offer.current() ||
        !fresh ||
        fresh.toolkit !== offer.toolkit ||
        fresh.detail.url !== offer.detail.url
      )
        return gone();
      const next = fresh.detail.actions.find(
        (one) =>
          one.by === action.by &&
          one.label === action.label &&
          one.call.tool === action.call.tool &&
          one.prompt === null,
      );
      if (!next) return gone();
      const follows = priorResult
        ? offer.follows(action, next, priorResult.done)
        : matches(fresh, next);
      if (follows === true)
        return dispatch({ offer: fresh, action: next }, body, pick);
      if (follows !== "retry" || attempt === 2) break;
      await sleep(words.timers, 2_000, null);
    }
    return gone();
  };
  const pending = { asked, choice: choice.catch(() => null), result: run() };
  if (!queues) return pending.result;
  active.add(pending);
  try {
    return await pending.result;
  } finally {
    active.delete(pending);
  }
};

export const pressWord = async (
  words: Words,
  asked: WordPressed,
  pick: Pick,
): Promise<Answer> => {
  const { body, id } = asked;
  if (
    !/^[a-f0-9]{64}$/.test(id) ||
    (body !== null && (!body.trim() || body.length > WORD_BODY_LIMIT))
  )
    return refused("invalid", "The action or its message is invalid.");
  return pressChoice(
    words,
    asked,
    body,
    (offer, action) => buttonFor(asked, offer, action).id === id,
    pick,
  );
};
