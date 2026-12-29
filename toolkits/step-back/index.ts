import {
  titled,
  actsFor,
  alive,
  callerOf,
  decodeWith,
  defineToolkit,
  done,
  flag,
  getTendy,
  isRecord,
  json,
  list,
  nullable,
  outcomeOf,
  refusal,
  refused,
  refusesNothing,
  stampOf,
  struct,
  text,
  valueOf,
  whole,
  words,
  type Answer,
  type Decoder,
  type Ending,
  type GatedCall,
  type Json,
  type Outcome,
  type Refusal,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";

export const ROUNDS = "step-back.rounds";

export const LOOK_MS = 15 * 60_000;

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

export const heldWords = (link: string, rounds: number): string =>
  `${link} drew a blocking review at ${rounds} commits, so an advisor was started to propose how to step back: your pushes wait until its proposal is in and put to the person`;

export const EMPTY_REASON =
  "a reason says why, in terms of the findings: this one is empty, so nothing is answered and your pushes still wait";

export const NOTHING_TO_CONSIDER =
  "no pull request of yours waits on this answer: you are asked when one is counted, by a letter that names it";

export const unwaitedWords = (
  link: string,
  waiting: readonly string[],
): string =>
  `${link} does not wait on this answer; ${waiting.join(" and ")} does: give its link as it stands in the letter`;

export const consideringWords = (link: string, rounds: number): string =>
  `${link} drew a blocking review at ${rounds} commits, so your pushes wait until you answer with \`step-back.consider\`: step back or carry on, and why`;

export const letterOf = (link: string, rounds: number, again: number): string =>
  [
    `${link} has drawn a blocking review on ${rounds} of its commits. That is all that was counted: a count cannot tell one kind of finding made again and again from findings that have nothing in common. You read the findings, so you judge which this is.`,
    `Answer once with \`step-back.consider\`: pull is ${link}, take is "step back" or "carry on", and why is your reason in terms of the findings. Your pushes wait until you answer.`,
    "- step back: an advisor is started to propose a design that would end this kind of finding, the person is asked where that design goes, and your pushes wait until then.",
    `- carry on: your pushes go through at once, and your reason is shown on your board for the person to read. You are asked again only if ${again} commits draw a blocking review.`,
  ].join("\n");

export const noteNameOf = (pulled: Pull): string =>
  [
    "carried",
    "on",
    ...`${pulled.owner} ${pulled.repo} ${pulled.number}`
      .toLowerCase()
      .split(/[^a-z0-9]+/),
  ]
    .filter((word) => word !== "")
    .join("-");

export const carriedWords = (
  link: string,
  again: number,
  note: string,
): string =>
  `your pushes go through, and you are asked again if ${again} commits of ${link} draw a blocking review; take the note \`${note}\` off with \`board.erase\` once ${link} is merged or closed.`;

const briefOf = (link: string): string =>
  `The review of ${link} keeps asking for changes, commit after commit. Use the advising skill to propose a design that prevents the repeated findings.`;

const quoted = (words: string): string =>
  words
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

export const proposalTrouble = (
  name: string,
  pull: { readonly link: string; readonly title: string },
  rounds: number,
  proposal: string,
  now: number,
): Trouble => ({
  key: "step-back-proposal",
  holdsUp: `“${pull.title}”, which waits on where the design goes`,
  context: `${titled(pull.title, pull.link)}, which ${name} holds, drew a blocking review at ${rounds} commits. An advisor read it and proposes:\n\n${quoted(proposal)}`,
  questions: [
    {
      question: `Where should ${name} take the advisor's design for ${titled(pull.title, pull.link)}?`,
      options: [
        {
          label: "Here",
          consequence: `${name} builds the design on this pull request before it fixes anything more.`,
          lean: true,
          whole: null,
          call: null,
        },
        {
          label: "Later",
          consequence: `${name} lands this pull request as it is, and the design is work of its own after it.`,
          lean: false,
          whole: null,
          call: null,
        },
        {
          label: "Wider",
          consequence:
            "The design reaches past this pull request, and you take it up across the work it touches.",
          lean: false,
          whole: null,
          call: null,
        },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
});

type Pull = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly link: string;
};

type Considering = {
  readonly kind: "to consider";
  readonly pull: Pull;
  readonly rounds: number;
  readonly told: boolean;
};

type Advising = {
  readonly kind: "advising";
  readonly pull: Pull;
  readonly rounds: number;
  readonly advisor: string | null;
  readonly proposal: string | null;
  readonly asked: boolean;
};

type CarriedOn = {
  readonly kind: "carried on";
  readonly pull: Pull;
  readonly rounds: number;
  readonly why: string;
};

type Hold = Considering | Advising | CarriedOn;

type KeptAs<T extends Hold> = { readonly key: string; readonly kept: T };

type Kept = KeptAs<Hold>;

type Work =
  | { readonly kind: "count"; readonly pull: Pull; readonly from: number }
  | { readonly kind: "tell"; readonly at: KeptAs<Considering> }
  | { readonly kind: "release"; readonly at: KeptAs<Considering | CarriedOn> }
  | { readonly kind: "advise"; readonly at: KeptAs<Advising> }
  | {
      readonly kind: "take";
      readonly at: KeptAs<Advising>;
      readonly proposal: string;
    }
  | { readonly kind: "ask"; readonly at: KeptAs<Advising> }
  | { readonly kind: "end"; readonly advisor: TendyId };

type Take = "step back" | "carry on";

const pull = struct<Pull>({
  owner: text,
  repo: text,
  number: whole,
  link: text,
});

const considering = struct<Considering>({
  kind: words(["to consider"]),
  pull,
  rounds: whole,
  told: flag,
});

const advising = struct<Advising>({
  kind: words(["advising"]),
  pull,
  rounds: whole,
  advisor: nullable(text),
  proposal: nullable(text),
  asked: flag,
});

const carriedOn = struct<CarriedOn>({
  kind: words(["carried on"]),
  pull,
  rounds: whole,
  why: text,
});

const keptBefore = struct<Omit<Advising, "kind">>({
  pull,
  rounds: whole,
  advisor: nullable(text),
  proposal: nullable(text),
  asked: flag,
});

const SETTLED: Outcome = { kind: "settled" };

const NOT_KEPT = refusal(
  "unreachable",
  "step-back could not keep what it did, so it does it again on its next look",
);

const UNKEPT: Outcome = { kind: "failed", refusal: NOT_KEPT };

const NOT_A_TENDY = refused(
  "denied",
  "step-back is run by the Tendies that carry it",
);

const CONSIDER_SAYS =
  'Answers the letter that held your pushes because a pull request of yours drew a blocking review on as many commits as the setting names. That count cannot tell one kind of finding made again and again from findings that have nothing in common; you read the findings, so you judge. pull is the link the letter names. take is "step back": an advisor is started to propose a design that would end this kind of finding, the person is asked where that design goes, and your pushes wait until then; or "carry on": your pushes go through at once and your reason is shown on your board for the person to read. why is your reason, in terms of the findings.';

const keyOf = (fixer: TendyId, link: string): string => `${fixer} ${link}`;

const decoded = <T>(decoder: Decoder<T>, raw: Json | null): T | null => {
  const read = decodeWith(decoder, raw);
  return read.kind === "decoded" ? read.value : null;
};

const holdIn = (raw: Json | null): Hold | null => {
  const before = decoded(keptBefore, raw);
  if (before !== null) return { kind: "advising", ...before };
  return (
    decoded(considering, raw) ??
    decoded(advising, raw) ??
    decoded(carriedOn, raw)
  );
};

const keptFor = async (
  tend: Tend,
  fixer: TendyId,
): Promise<readonly Kept[]> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(`${fixer} `),
  );
  const read = await Promise.all(
    keys.map(async (key) => ({ key, kept: holdIn(await tend.store.get(key)) })),
  );
  return read.flatMap((one) =>
    one.kept === null ? [] : [{ key: one.key, kept: one.kept }],
  );
};

const changed = async (
  tend: Tend,
  key: string,
  change: (now: Hold | null) => Hold | null,
): Promise<"changed" | "unchanged" | "unkept"> => {
  const won = { now: false };
  const written = await tend.store.update(key, (raw) => {
    const next = change(holdIn(raw));
    if (next === null) return raw;
    won.now = true;
    return next;
  });
  if (written.kind !== "written") return "unkept";
  return won.now ? "changed" : "unchanged";
};

const settledBy = (change: "changed" | "unchanged" | "unkept"): Outcome =>
  change === "unkept" ? UNKEPT : SETTLED;

const blockedHeads = (facts: Json): number => {
  const reviews =
    isRecord(facts) && Array.isArray(facts["reviews"]) ? facts["reviews"] : [];
  return new Set(
    reviews.flatMap((one) =>
      isRecord(one) &&
      one["state"] === "CHANGES_REQUESTED" &&
      typeof one["head"] === "string"
        ? [one["head"]]
        : [],
    ),
  ).size;
};

const proposalOf = (tend: Tend, advisor: TendyId): string | null => {
  const words = getTendy(tend.roster(), advisor)?.result?.words ?? "";
  return words.trim() === "" ? null : words;
};

const advisingWork = (tend: Tend, at: KeptAs<Advising>): readonly Work[] => {
  const advisor = at.kept.advisor;
  if (at.kept.proposal === null) {
    if (!alive(tend, advisor)) return [{ kind: "advise", at }];
    const proposal = proposalOf(tend, advisor);
    return proposal === null ? [] : [{ kind: "take", at, proposal }];
  }
  if (!at.kept.asked) return [{ kind: "ask", at }];
  return alive(tend, advisor) ? [{ kind: "end", advisor }] : [];
};

const workOf = (
  tend: Tend,
  at: Kept,
  held: ReadonlySet<string> | null,
): readonly Work[] => {
  const kept = at.kept;
  if (kept.kind === "advising")
    return advisingWork(tend, { key: at.key, kept });
  if (held !== null && !held.has(kept.pull.link))
    return [{ kind: "release", at: { key: at.key, kept } }];
  return kept.kind === "to consider" && !kept.told
    ? [{ kind: "tell", at: { key: at.key, kept } }]
    : [];
};

const countOf = (kept: readonly Kept[], one: Pull): readonly Work[] => {
  const found = kept.find((each) => each.kept.pull.link === one.link);
  if (found === undefined) return [{ kind: "count", pull: one, from: 0 }];
  return found.kept.kind === "carried on"
    ? [{ kind: "count", pull: one, from: found.kept.rounds }]
    : [];
};

const looking = async (tend: Tend): Promise<readonly Work[] | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const read = valueOf(await tend.call("pr.tended", {}), "tended", list(pull));
  const held = read.kind === "value" ? read.value : null;
  const kept = await keptFor(tend, me);
  const links = held === null ? null : new Set(held.map((one) => one.link));
  const work = [
    ...(held ?? []).flatMap((one) => countOf(kept, one)),
    ...kept.flatMap((one) => workOf(tend, one, links)),
  ];
  return work.length === 0 ? null : work;
};

const startKey = (hold: Advising): string =>
  hold.advisor === null
    ? `advisor for ${hold.pull.link}`
    : `advisor for ${hold.pull.link} after ${hold.advisor}`;

const unstarted = (answer: Answer, link: string, key: string): Outcome => {
  if (answer.kind !== "refused") return outcomeOf(answer);
  return {
    kind: "failed",
    refusal: {
      ...answer.refusal,
      why: `the push of ${link} stays held, and its advisor did not start under the key ${key}: ${answer.refusal.why}`,
    },
  };
};

const advised = async (tend: Tend, at: KeptAs<Advising>): Promise<Outcome> => {
  const key = startKey(at.kept);
  const answer = await tend.start({
    role: "agent",
    parent: actsFor(tend.caller),
    name: null,
    brief: briefOf(at.kept.pull.link),
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: key,
    reads: { kind: "tip" },
    tells: "starter",
    reach: "all",
  });
  const started = valueOf(answer, "started", text);
  if (started.kind !== "value")
    return unstarted(answer, at.kept.pull.link, key);
  const before = at.kept.advisor;
  return settledBy(
    await changed(tend, at.key, (now) =>
      now?.kind === "advising" &&
      now.advisor === before &&
      now.proposal === null
        ? { ...now, advisor: started.value }
        : null,
    ),
  );
};

const againAt = (tend: Tend, rounds: number): number | Refusal => {
  const most = tend.setting(ROUNDS, whole);
  return most.kind === "value" ? rounds + most.value : most.refusal;
};

const told = async (
  tend: Tend,
  me: TendyId,
  at: KeptAs<Considering>,
): Promise<Outcome> => {
  const again = againAt(tend, at.kept.rounds);
  if (typeof again !== "number") return { kind: "failed", refusal: again };
  const same = (now: Hold | null): now is Considering =>
    now?.kind === "to consider" && now.rounds === at.kept.rounds;
  const claimed = await changed(tend, at.key, (now) =>
    same(now) && !now.told ? { ...now, told: true } : null,
  );
  if (claimed !== "changed") return settledBy(claimed);
  const mailed = await tend.mail(
    me,
    letterOf(at.kept.pull.link, at.kept.rounds, again),
  );
  if (mailed.kind !== "refused") return SETTLED;
  await changed(tend, at.key, (now) =>
    same(now) ? { ...now, told: false } : null,
  );
  return outcomeOf(mailed);
};

const counted = async (
  tend: Tend,
  me: TendyId,
  pulled: Pull,
  from: number,
): Promise<Outcome> => {
  const most = tend.setting(ROUNDS, whole);
  if (most.kind !== "value") return { kind: "failed", refusal: most.refusal };
  const facts = valueOf(
    await tend.call("pr.view", {
      owner: pulled.owner,
      repo: pulled.repo,
      number: pulled.number,
      reading: "whole",
    }),
    "facts",
    json,
  );
  if (facts.kind !== "value") return outcomeOf(facts);
  const rounds = blockedHeads(facts.value);
  if (rounds < from + most.value) return SETTLED;
  const key = keyOf(me, pulled.link);
  const hold: Considering = {
    kind: "to consider",
    pull: pulled,
    rounds,
    told: false,
  };
  const opened = (now: Hold | null): boolean =>
    from === 0
      ? now === null
      : now?.kind === "carried on" && now.rounds === from;
  const kept = await changed(tend, key, (now) => (opened(now) ? hold : null));
  return kept === "changed"
    ? told(tend, me, { key, kept: hold })
    : settledBy(kept);
};

const released = async (
  tend: Tend,
  at: KeptAs<Considering | CarriedOn>,
): Promise<Outcome> =>
  settledBy(
    (await tend.store.remove(at.key)).kind === "written" ? "changed" : "unkept",
  );

const endedAdvisor = async (
  tend: Tend,
  advisor: string | null,
): Promise<Outcome> =>
  alive(tend, advisor)
    ? outcomeOf(await tend.end(advisor, "its proposal is in"))
    : SETTLED;

const asking = new WeakMap<Tend["world"], Set<string>>();

const asked = async (
  tend: Tend,
  me: TendyId,
  at: KeptAs<Advising>,
  proposal: string,
): Promise<Outcome> => {
  const active = asking.get(tend.world) ?? new Set<string>();
  if (active.has(at.key)) return SETTLED;
  asking.set(tend.world, active);
  active.add(at.key);
  try {
    return await putProposal(tend, me, at, proposal);
  } finally {
    active.delete(at.key);
  }
};

const putProposal = async (
  tend: Tend,
  me: TendyId,
  at: KeptAs<Advising>,
  proposal: string,
): Promise<Outcome> => {
  const { owner, repo, number, link } = at.kept.pull;
  const viewed = valueOf(
    await tend.call("pr.view", { owner, repo, number, reading: "head" }),
    "facts",
    json,
  );
  if (viewed.kind !== "value") return outcomeOf(viewed);
  const title = isRecord(viewed.value) ? viewed.value["title"] : null;
  if (typeof title !== "string") return UNKEPT;
  // A queued look can have seen the proposal before it was delivered.
  const current = holdIn(await tend.store.get(at.key));
  if (
    current?.kind !== "advising" ||
    current.asked ||
    current.advisor !== at.kept.advisor ||
    current.proposal !== proposal
  )
    return SETTLED;
  const name = getTendy(tend.roster(), me)?.name ?? me;
  const raised = await tend.trouble(
    proposalTrouble(
      name,
      { link, title },
      at.kept.rounds,
      proposal,
      tend.world.clock.now(),
    ),
  );
  if (raised.kind === "refused") return outcomeOf(raised);
  const marked = await changed(tend, at.key, (now) =>
    now?.kind === "advising" ? { ...now, asked: true } : null,
  );
  return marked === "unkept" ? UNKEPT : endedAdvisor(tend, at.kept.advisor);
};

const taken = async (
  tend: Tend,
  me: TendyId,
  at: KeptAs<Advising>,
  proposal: string,
): Promise<Outcome> => {
  const advisor = at.kept.advisor;
  const take = await changed(tend, at.key, (now) =>
    now?.kind === "advising" && now.advisor === advisor && now.proposal === null
      ? { ...now, proposal }
      : null,
  );
  return take === "changed"
    ? asked(tend, me, { key: at.key, kept: { ...at.kept, proposal } }, proposal)
    : settledBy(take);
};

const worked = (tend: Tend, me: TendyId, work: Work): Promise<Outcome> => {
  if (work.kind === "count") return counted(tend, me, work.pull, work.from);
  if (work.kind === "tell") return told(tend, me, work.at);
  if (work.kind === "release") return released(tend, work.at);
  if (work.kind === "advise") return advised(tend, work.at);
  if (work.kind === "take") return taken(tend, me, work.at, work.proposal);
  if (work.kind === "end") return endedAdvisor(tend, work.advisor);
  return asked(tend, me, work.at, work.at.kept.proposal ?? "");
};

const lookThen = async (tend: Tend, all: readonly Work[]): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const outcomes: Outcome[] = [];
  for (const work of all) outcomes.push(await worked(tend, me, work));
  return outcomes.find((one) => one.kind !== "settled") ?? SETTLED;
};

const answerOf = (outcome: Outcome, value: Answer): Answer =>
  outcome.kind === "failed"
    ? { kind: "refused", refusal: outcome.refusal }
    : value;

const refusedWith = (why: Refusal): Answer => ({
  kind: "refused",
  refusal: why,
});

const answered = async (
  tend: Tend,
  at: KeptAs<Considering>,
  next: Hold,
): Promise<Answer | null> => {
  const change = await changed(tend, at.key, (now) =>
    now?.kind === "to consider" && now.rounds === at.kept.rounds ? next : null,
  );
  if (change === "unkept") return refusedWith(NOT_KEPT);
  return change === "unchanged" ? refused("gone", NOTHING_TO_CONSIDER) : null;
};

const steppedBack = async (
  tend: Tend,
  at: KeptAs<Considering>,
): Promise<Answer> => {
  const hold: Advising = {
    kind: "advising",
    pull: at.kept.pull,
    rounds: at.kept.rounds,
    advisor: null,
    proposal: null,
    asked: false,
  };
  const failed = await answered(tend, at, hold);
  if (failed !== null) return failed;
  return answerOf(
    await advised(tend, { key: at.key, kept: hold }),
    done("steppedBack", at.kept.pull.link),
  );
};

const noteOf = (name: string, at: Considering, why: string): string =>
  `${at.rounds} commits of ${at.pull.link} drew a blocking review. Asked whether to step back from it, ${name} carried on:\n\n${quoted(why)}`;

const carried = async (
  tend: Tend,
  me: TendyId,
  at: KeptAs<Considering>,
  why: string,
): Promise<Answer> => {
  const again = againAt(tend, at.kept.rounds);
  if (typeof again !== "number") return refusedWith(again);
  const name = getTendy(tend.roster(), me)?.name ?? me;
  const noted = await tend.note(
    noteNameOf(at.kept.pull),
    `Carried on with ${at.kept.pull.link}`,
    `Markdown(${JSON.stringify(noteOf(name, at.kept, why))})`,
  );
  if (noted.kind === "refused") return noted;
  const failed = await answered(tend, at, {
    kind: "carried on",
    pull: at.kept.pull,
    rounds: at.kept.rounds,
    why,
  });
  return (
    failed ??
    done(
      "carriedOn",
      carriedWords(at.kept.pull.link, again, noteNameOf(at.kept.pull)),
    )
  );
};

const consider = async (
  tend: Tend,
  input: { readonly pull: string; readonly take: Take; readonly why: string },
): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return NOT_A_TENDY;
  const waiting = (await keptFor(tend, me)).flatMap((one) =>
    one.kept.kind === "to consider" ? [{ key: one.key, kept: one.kept }] : [],
  );
  if (waiting.length === 0) return refused("gone", NOTHING_TO_CONSIDER);
  const found = waiting.find((one) => one.kept.pull.link === input.pull.trim());
  if (found === undefined)
    return refused(
      "invalid",
      unwaitedWords(
        input.pull,
        waiting.map((one) => one.kept.pull.link),
      ),
    );
  const why = input.why.trim();
  if (why === "") return refused("invalid", EMPTY_REASON);
  return input.take === "step back"
    ? steppedBack(tend, found)
    : carried(tend, me, found, why);
};

const refusalOf = (hold: Hold): string | null => {
  if (hold.kind === "to consider")
    return consideringWords(hold.pull.link, hold.rounds);
  return hold.kind === "advising" && !hold.asked
    ? heldWords(hold.pull.link, hold.rounds)
    : null;
};

const waiting = async (tend: Tend, call: GatedCall): Promise<string | null> => {
  if (
    call.gated.kind !== "tool" ||
    call.gated.call !== "branch.push" ||
    tend.caller.kind !== "supervisor"
  )
    return null;
  const kept = (await keptFor(tend, tend.caller.owner)).map((one) => one.kept);
  const first = [
    ...kept.filter((one) => one.kind === "to consider"),
    ...kept.filter((one) => one.kind !== "to consider"),
  ];
  return first.map(refusalOf).find((one) => one !== null) ?? null;
};

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  await Promise.all(
    (await keptFor(tend, tendy)).map((one) => tend.store.remove(one.key)),
  );
};

export default defineToolkit({
  id: "step-back",
  name: "Step back",
  jobs: [],
  needs:
    "Carried by the Fixer, in a garden's settings. It starts an agent, which advises with the garden toolkit's advising skill.",
  settings: [
    {
      shownOn: "agent",
      job: "pullRequests",
      id: ROUNDS,
      label:
        "Ask the Fixer whether to step back once this many commits of a pull request drew a blocking review",
      default: 3,
      control: { kind: "count", least: 1, most: 20 },
      refuses: refusesNothing,
      critical: null,
    },
  ],
  secrets: [],
  tools: {
    consider: {
      says: CONSIDER_SAYS,
      input: {
        pull: "string",
        take: { type: "string", enum: ["step back", "carry on"] },
        why: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => consider(tend, input),
    },
  },
  listens: [{ id: "look", every: LOOK_MS, when: looking, then: lookThen }],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "pushes",
        when: waiting,
        then: async (_tend, _call, reason) => ({
          kind: "refuse",
          reason,
          stands: "while what it read is so",
        }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended,
});
