import {
  decodeWith,
  defineRole,
  flag,
  isRecord,
  json,
  list,
  nullable,
  outcomeOf,
  refusal,
  struct,
  text,
  valueOf,
  whole,
  words,
  type Answer,
  type Decoder,
  type Got,
  type Json,
  type Outcome,
  type Tend,
} from "tend";

import { SKILLS } from "./skills";

export const OWED_LOOK_MS = 120_000;

export const LETTER_LOG_LINES = 20;

export const TOLD_AT_MOST = 200;

export const TOLD = "fixer.told";

export const ENDED_TOLD = "fixer.ended";

export const NOTHING_TOLD = "fixer.toldNothing";

export const LANDING_TOLD = "fixer.landing";

export const LOOK_FROM = "fixer.lookFrom";

export const LOOK_STARTS_WITHIN_MS = 15_000;

export const OPINIONS_TOLD = "fixer.opinions";

type PullRequest = {
  readonly link: string;
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
};

type Debt = {
  readonly owes: string;
  readonly to: string;
  readonly id: string;
  readonly why: string;
};

const SETTLED: Outcome = { kind: "settled" };

const debt = struct<Debt>({ owes: text, to: text, id: text, why: text });

const owing = struct<{
  readonly kind: string;
  readonly debts: readonly Debt[];
  readonly followUps: readonly Debt[];
}>({ kind: text, debts: list(debt), followUps: list(debt) });

const nothing = struct<{
  readonly kind: string;
  readonly why: string;
  readonly followUps: readonly Debt[];
}>({ kind: text, why: text, followUps: list(debt) });

type Finding = {
  readonly id: string;
  readonly to: string;
  readonly why: string;
};

type Reading = {
  readonly unread: readonly Finding[];
  readonly readAsNothing: readonly Finding[];
};

const finding = struct<Finding>({ id: text, to: text, why: text });

const reading = nullable(
  struct<Reading>({ unread: list(finding), readAsNothing: list(finding) }),
);

type Ended =
  | {
      readonly kind: "merged";
      readonly at: string | null;
      readonly by: string | null;
    }
  | {
      readonly kind: "closed";
      readonly at: string | null;
      readonly toldByItsBlocks: boolean;
    };

const mergedEnd = struct<Extract<Ended, { readonly kind: "merged" }>>({
  kind: words(["merged"]),
  at: nullable(text),
  by: nullable(text),
});

const closedEnd = struct<Extract<Ended, { readonly kind: "closed" }>>({
  kind: words(["closed"]),
  at: nullable(text),
  toldByItsBlocks: flag,
});

const ended: Decoder<Ended | null> = nullable({
  decode: (value, where, refuse) =>
    isRecord(value) && value.kind === "closed"
      ? closedEnd.decode(value, where, refuse)
      : mergedEnd.decode(value, where, refuse),
});

type Landing =
  | { readonly kind: "lands" }
  | { readonly kind: "decision"; readonly why: string };

const landsNow = struct<Extract<Landing, { readonly kind: "lands" }>>({
  kind: words(["lands"]),
});

const decisionNow = struct<Extract<Landing, { readonly kind: "decision" }>>({
  kind: words(["decision"]),
  why: text,
});

const landing: Decoder<Landing | null> = nullable({
  decode: (value, where, refuse) =>
    isRecord(value) && value.kind === "decision"
      ? decisionNow.decode(value, where, refuse)
      : landsNow.decode(value, where, refuse),
});

type Approval = { readonly by: string; readonly head: string };

type Dismissed = {
  readonly review: string;
  readonly of: string;
  readonly by: string;
  readonly was: "approval" | "change request";
};

type Opinions = {
  readonly approvals: readonly Approval[];
  readonly dismissals: readonly Dismissed[];
};

const opinions = struct<Opinions>({
  approvals: list(struct<Approval>({ by: text, head: text })),
  dismissals: list(
    struct<Dismissed>({
      review: text,
      of: text,
      by: text,
      was: words(["approval", "change request"]),
    }),
  ),
});

const pullRequest = struct<PullRequest>({
  link: text,
  owner: text,
  repo: text,
  number: whole,
});

type CheckLog = {
  readonly check: string;
  readonly conclusion: string;
  readonly url: string;
  readonly log: string | null;
  readonly fromLine: number;
  readonly toLine: number;
  readonly ofLines: number;
  readonly cut: string | null;
  readonly failedElsewhere: Json;
};

const checkLog = struct<CheckLog>({
  check: text,
  conclusion: text,
  url: text,
  log: nullable(text),
  fromLine: whole,
  toLine: whole,
  ofLines: whole,
  cut: nullable(text),
  failedElsewhere: json,
});

const short = (head: string): string => head.slice(0, 7);

const logLines = (one: CheckLog): readonly string[] => {
  if (one.log === null)
    return [
      `  ${one.check} (${one.conclusion}): ${one.cut ?? `read it at ${one.url}`}`,
    ];
  const shown = one.log.split("\n").slice(-LETTER_LOG_LINES);
  return [
    `  ${one.check} (${one.conclusion}), lines ${one.toLine - shown.length + 1} to ${one.toLine} of its log; the whole log is at ${one.url}:`,
    ...shown.map((line) => `    ${line}`),
  ];
};

const unreadLine = (
  got: Exclude<Got<unknown>, { readonly kind: "value" }>,
): string =>
  `  its logs were not read: ${got.kind === "refused" ? got.refusal.why : "pr.logs waits to be let through"}`;

const checkLines = async (
  tend: Tend,
  pull: PullRequest,
  head: string,
): Promise<readonly string[]> => {
  const read = await tend.call("pr.logs", {
    owner: pull.owner,
    repo: pull.repo,
    of: { kind: "failing", number: pull.number },
  });
  const at = valueOf(read, "head", text);
  if (at.kind !== "value") return [unreadLine(at)];
  if (at.value !== head)
    return [
      `  its logs were not read: the head moved to ${short(at.value)} since`,
    ];
  const checks = valueOf(read, "checks", list(checkLog));
  if (checks.kind !== "value") return [unreadLine(checks)];
  if (checks.value.length === 0)
    return ["  no failing check run at the head has a log GitHub keeps"];
  return checks.value.flatMap(logLines);
};

const rebaseLine = (base: string): string =>
  `  Rebase it onto ${base} now with \`branch.rebase\`, whatever reviews or checks are running, and do not ask the person when or whether. When it names conflicting files, rebase with git and resolve each conflict so both sides' behaviour is kept; run the tests and typechecks the rebase touched, and push with \`branch.push\` under a lease, the head it had before the rebase. Ask the person only when no resolution keeps both sides' behaviour.`;

const debtLines = async (
  tend: Tend,
  pull: PullRequest,
  head: string,
  one: Debt,
): Promise<readonly string[]> => {
  const line = `- ${one.owes}, owed to ${one.to}: ${one.why}`;
  if (one.owes === "rebase") return [line, rebaseLine(one.to)];
  return one.id.startsWith("ci:")
    ? [line, ...(await checkLines(tend, pull, head))]
    : [line];
};

const owedLetter = async (
  tend: Tend,
  pull: PullRequest,
  head: string,
  debts: readonly Debt[],
): Promise<string> => {
  const lines: string[] = [
    `Your pull request ${pull.link} at ${short(head)} owes:`,
  ];
  for (const one of debts)
    lines.push(...(await debtLines(tend, pull, head, one)));
  return lines.join("\n");
};

const toldEntry = (pull: PullRequest, one: Finding): string =>
  `${pull.link} ${one.id} ${one.why}`;

const nothingFyi = (pull: PullRequest, found: readonly Finding[]): string =>
  found
    .map(
      (one) =>
        `${one.to} on ${pull.link}, read as needing nothing:\n${one.why}`,
    )
    .join("\n\n");

const ownPullRequests = async (
  tend: Tend,
): Promise<readonly PullRequest[] | null> => {
  if (tend.caller.who.kind !== "tendy") return null;
  const tended = valueOf(
    await tend.call("pr.tended", {}),
    "tended",
    list(pullRequest),
  );
  if (tended.kind === "refused")
    throw new Error(`pr.tended was refused: ${tended.refusal.why}`);
  if (tended.kind !== "value") return null;
  const ended = await toldOf(tend, ENDED_TOLD);
  const holds = new Set(tended.value.map((pull) => pull.link));
  const stillHeld = ended.filter((entry) => holds.has(entry.split(" ")[0]!));
  if (
    stillHeld.length !== ended.length &&
    (await tend.store.put(ENDED_TOLD, stillHeld)).kind !== "written"
  )
    throw new Error("the Fixer could not forget the pull requests it left");
  const done = new Set(stillHeld.map((entry) => entry.split(" ")[0]!));
  const active = tended.value.filter((pull) => !done.has(pull.link));
  return active.length === 0 ? null : active;
};

const fromFirst = (
  pulls: readonly PullRequest[],
  from: Json,
): readonly PullRequest[] => {
  const at = pulls.findIndex((one) => one.link === from);
  return at <= 0 ? pulls : [...pulls.slice(at), ...pulls.slice(0, at)];
};

const firstUnlooked = async (
  tend: Tend,
  order: readonly PullRequest[],
  outcomes: Outcome[],
): Promise<PullRequest | null> => {
  const clock = tend.world.clock;
  const started = clock.now();
  const active = new Set(order.map((one) => one.link));
  for (const [at, pull] of order.entries()) {
    if (at > 0 && clock.now() - started >= LOOK_STARTS_WITHIN_MS) return pull;
    outcomes.push(await tellOwed(tend, pull, active));
  }
  return null;
};

const tellAllOwed = async (
  tend: Tend,
  pulls: readonly PullRequest[],
): Promise<Outcome> => {
  const from = await tend.store.get(LOOK_FROM);
  const outcomes: Outcome[] = [];
  const left = await firstUnlooked(tend, fromFirst(pulls, from), outcomes);
  const next = left === null ? null : left.link;
  const kept = next === from ? null : await tend.store.put(LOOK_FROM, next);
  const unkept: Outcome = {
    kind: "failed",
    refusal: refusal(
      "unreachable",
      "the Fixer could not keep which pull request its next look starts at",
    ),
  };
  return (
    outcomes.find((outcome) => outcome.kind !== "settled") ??
    (kept === null || kept.kind === "written" ? SETTLED : unkept)
  );
};

const debtsOf = (owed: Json): Got<readonly Debt[]> => {
  const asOwed = decodeWith(owing, owed);
  if (asOwed.kind === "decoded" && asOwed.value.kind === "owed")
    return { kind: "value", value: asOwed.value.debts };
  const asNothing = decodeWith(nothing, owed);
  if (asNothing.kind === "decoded" && asNothing.value.kind === "nothing")
    return { kind: "value", value: [] };
  return {
    kind: "refused",
    refusal: refusal(
      "invalid",
      `pr.owes answered what is owed in a shape the Fixer does not read: ${JSON.stringify(owed)}`,
    ),
  };
};

const toldOf = async (tend: Tend, key: string): Promise<readonly string[]> => {
  const kept = await tend.store.get(key);
  return Array.isArray(kept)
    ? kept.filter((one): one is string => typeof one === "string")
    : [];
};

const olderEntry = (pull: PullRequest, id: string): string =>
  `${pull.link} ${id}`;

const adopted = (
  pull: PullRequest,
  told: readonly string[],
  now: readonly Finding[],
): readonly string[] =>
  told.map((entry) => {
    const one = now.find((each) => entry === olderEntry(pull, each.id));
    return one === undefined ? entry : toldEntry(pull, one);
  });

const stands = (
  pull: PullRequest,
  entry: string,
  standing: readonly string[],
): boolean =>
  standing.some(
    (id) =>
      entry === olderEntry(pull, id) ||
      entry.startsWith(`${olderEntry(pull, id)} `),
  );

const named = (
  pull: PullRequest,
  told: readonly string[],
  now: readonly Finding[],
  standing: readonly string[],
): readonly string[] => {
  const current = new Set(now.map((one) => toldEntry(pull, one)));
  return told.filter(
    (entry) =>
      !entry.startsWith(`${pull.link} `) ||
      current.has(entry) ||
      stands(pull, entry, standing),
  );
};

const tellOnce = async <T extends Finding>(
  tend: Tend,
  pull: PullRequest,
  active: ReadonlySet<string>,
  key: string,
  now: readonly T[],
  standing: readonly string[],
  tell: (untold: readonly T[]) => Promise<Answer>,
  unkept: string,
): Promise<Outcome> => {
  const told = await toldOf(tend, key);
  const still = named(pull, adopted(pull, told, now), now, standing);
  const untold = now.filter((one) => !still.includes(toldEntry(pull, one)));
  if (
    untold.length === 0 &&
    still.length === told.length &&
    still.every((entry, at) => entry === told[at])
  )
    return SETTLED;
  if (untold.length > 0) {
    const sent = await tell(untold);
    if (sent.kind !== "done") return outcomeOf(sent);
  }
  const all = [...still, ...untold.map((one) => toldEntry(pull, one))];
  const keep = all.filter(
    (line, at) =>
      at >= all.length - TOLD_AT_MOST ||
      active.has(line.slice(0, line.indexOf(" "))),
  );
  const kept = await tend.store.put(key, keep);
  return kept.kind === "written"
    ? SETTLED
    : { kind: "failed", refusal: refusal("unreachable", unkept) };
};

const tellOwed = async (
  tend: Tend,
  pull: PullRequest,
  active: ReadonlySet<string>,
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const asked = await tend.call("pr.owes", {
    owner: pull.owner,
    repo: pull.repo,
    number: pull.number,
  });
  if (
    asked.kind === "done" &&
    (asked.done.absent === true || asked.done.delayed === true)
  )
    return SETTLED;
  const owed = valueOf(asked, "owed", json);
  if (owed.kind !== "value") return outcomeOf(owed);
  const head = valueOf(asked, "head", text);
  if (head.kind !== "value") return outcomeOf(head);
  const debts = debtsOf(owed.value);
  if (debts.kind !== "value") return outcomeOf(debts);
  const read = valueOf(asked, "reading", reading);
  if (read.kind !== "value") return outcomeOf(read);
  const handed =
    read.value === null
      ? null
      : await tend.call("pr.read", {
          owner: pull.owner,
          repo: pull.repo,
          number: pull.number,
          head: head.value,
          unread: read.value.unread.map((one) => one.id),
          readAsNothing: read.value.readAsNothing.map((one) => one.id),
        });
  const end = valueOf(asked, "ended", ended);
  const standing = valueOf(asked, "standing", list(text));
  if (standing.kind !== "value") return outcomeOf(standing);
  const heard = valueOf(asked, "opinions", opinions);
  if (heard.kind !== "value") return outcomeOf(heard);
  if (end.kind !== "value") return outcomeOf(end);
  if (end.value !== null) return tellEnded(tend, pull, end.value);
  const lands = valueOf(asked, "landing", landing);
  if (lands.kind !== "value") return outcomeOf(lands);
  const letter = await tellDebts(
    tend,
    pull,
    active,
    head.value,
    debts.value,
    standing.value,
  );
  const said = await tellOpinions(tend, pull, active, head.value, heard.value);
  const quiet =
    read.value === null
      ? SETTLED
      : await tellNothing(
          tend,
          pull,
          active,
          read.value.readAsNothing,
          standing.value,
        );
  const landed =
    debts.value.length === 0 && lands.value !== null
      ? await tellLanding(tend, pull, head.value, lands.value)
      : SETTLED;
  if (handed !== null && handed.kind !== "done") return outcomeOf(handed);
  return (
    [letter, said, quiet, landed].find(
      (outcome) => outcome.kind !== "settled",
    ) ?? SETTLED
  );
};

const approvalTold = (
  pull: PullRequest,
  head: string,
  one: Approval,
): Finding =>
  one.head === head
    ? {
        id: `approved:${one.by}:${one.head}`,
        to: one.by,
        why: `${one.by} approved ${pull.link} at ${short(one.head)}.`,
      }
    : {
        id: `moved:${one.by}:${one.head}`,
        to: one.by,
        why: `${one.by} approved ${pull.link} at ${short(one.head)}, and its head has moved since.`,
      };

const dismissalTold = (pull: PullRequest, one: Dismissed): Finding => ({
  id: `dismissed:${one.review}`,
  to: one.by,
  why: `${one.by} dismissed ${one.of}'s ${one.was} on ${pull.link}.`,
});

const tellOpinions = async (
  tend: Tend,
  pull: PullRequest,
  active: ReadonlySet<string>,
  head: string,
  now: Opinions,
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const me = tend.caller.who.tendy;
  const heard = [
    ...now.approvals.map((one) => approvalTold(pull, head, one)),
    ...now.dismissals.map((one) => dismissalTold(pull, one)),
  ];
  return tellOnce(
    tend,
    pull,
    active,
    OPINIONS_TOLD,
    heard,
    [],
    (untold) =>
      tend.call("messages.mail", {
        to: me,
        body: untold.map((one) => one.why).join("\n"),
      }),
    "the Fixer was told who approved or dismissed a review on its pull request, and could not keep that it was told",
  );
};

const atWords = (at: string | null): string => (at === null ? "" : ` at ${at}`);

const endedWords = (pull: PullRequest, end: Ended): string => {
  if (end.kind === "closed")
    return `${pull.link} was closed without a merge${atWords(end.at)}.`;
  return `${pull.link} was merged${atWords(end.at)}${end.by === null ? "" : ` by @${end.by}`}.`;
};

const tellEnded = async (
  tend: Tend,
  pull: PullRequest,
  end: Ended,
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const entry = `${pull.link} ${end.kind}`;
  const told = await toldOf(tend, ENDED_TOLD);
  if (told.includes(entry)) return SETTLED;
  if (end.kind !== "closed" || !end.toldByItsBlocks) {
    const mailed = await tend.call("messages.mail", {
      to: tend.caller.who.tendy,
      body: endedWords(pull, end),
    });
    if (mailed.kind !== "done") return outcomeOf(mailed);
  }
  const written = await tend.store.put(ENDED_TOLD, [...told, entry]);
  return written.kind === "written"
    ? SETTLED
    : {
        kind: "failed",
        refusal: refusal(
          "unreachable",
          `the Fixer was told ${pull.link} ended, and could not keep that it was told`,
        ),
      };
};

const landingWords = (
  pull: PullRequest,
  head: string,
  lands: Landing,
): string => {
  const opening = `Your pull request ${pull.link} at ${short(head)} owes nothing, and`;
  return lands.kind === "lands"
    ? `${opening} every gate to land it passes. Nothing on it is left for you to do.`
    : `${opening} one thing that is not yours to clear stands before it lands: ${lands.why}.`;
};

const tellLanding = async (
  tend: Tend,
  pull: PullRequest,
  head: string,
  lands: Landing,
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const entry = `${pull.link} ${head} ${lands.kind}`;
  const told = await toldOf(tend, LANDING_TOLD);
  if (told.includes(entry)) return SETTLED;
  const mailed = await tend.call("messages.mail", {
    to: tend.caller.who.tendy,
    body: landingWords(pull, head, lands),
  });
  if (mailed.kind !== "done") return outcomeOf(mailed);
  const written = await tend.store.put(
    LANDING_TOLD,
    [...told, entry].slice(-TOLD_AT_MOST),
  );
  return written.kind === "written"
    ? SETTLED
    : {
        kind: "failed",
        refusal: refusal(
          "unreachable",
          `the Fixer was told where ${pull.link} stands for landing, and could not keep that it was told`,
        ),
      };
};

const tellNothing = async (
  tend: Tend,
  pull: PullRequest,
  active: ReadonlySet<string>,
  found: readonly Finding[],
  standing: readonly string[],
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const me = tend.caller.who.tendy;
  return tellOnce(
    tend,
    pull,
    active,
    NOTHING_TOLD,
    found,
    standing,
    (untold) =>
      tend.call("messages.fyi", { to: me, body: nothingFyi(pull, untold) }),
    "the Fixer was told what was read as needing nothing, and could not keep that it was told",
  );
};

const tellDebts = async (
  tend: Tend,
  pull: PullRequest,
  active: ReadonlySet<string>,
  head: string,
  debts: readonly Debt[],
  standing: readonly string[],
): Promise<Outcome> => {
  if (tend.caller.who.kind !== "tendy") return SETTLED;
  const me = tend.caller.who.tendy;
  return tellOnce(
    tend,
    pull,
    active,
    TOLD,
    debts,
    standing,
    async (untold) =>
      tend.call("messages.mail", {
        to: me,
        body: await owedLetter(tend, pull, head, untold),
      }),
    "the Fixer was told what its pull request owes, and could not keep that it was told",
  );
};

export default defineRole({
  id: "fixer",
  tools: [
    "pr.find",
    "pr.view",
    "pr.diff",
    "pr.logs",
    "pr.owes",
    "pr.read",
    "pr.take",
    "pr.tended",
    "pr.leave",
    "pr.reply",
    "pr.progress",
    "pr.edit",
    "pr.attach",
    "pr.resolveBot",
    "pr.askBot",
    "branch.push",
    "branch.squash",
    "branch.rebase",
    "branch.stand",
    "browsers.lease",
    "browsers.held",
    "browsers.release",
    "browsers.keep",
    "browsers.using",
    "browsers.releaseFor",
    "servers.lease",
    "servers.held",
    "servers.release",
    "servers.keep",
    "servers.using",
    "servers.releaseFor",
    "messages.mail",
    "messages.fyi",
    "messages.unfyi",
    "files.give",
    "messages.ask",
    "messages.revise",
    "messages.show",
    "messages.withdraw",
    "tendy.listen",
    "tendy.unlisten",
    "tendy.listeners",
    "tendy.proposeName",
    "tendy.standing",
    "tendy.compact",
    "pr.agree",
    "pr.proved",
    "pr.gates",
    "pr.ready",
    "pr.merge",
    "pr.close",
    "pr.requestReview",
    "pr.requestDismissal",
    "pr.waitFor",
    "pr.unblock",
    "pr.keepBlocks",
    "pr.train",
    "pr.trainAdd",
    "pr.trainEdge",
    "pr.trainUnedge",
    "pr.trainOff",
  ],
  listens: [
    {
      id: "owed",
      every: OWED_LOOK_MS,
      when: ownPullRequests,
      then: tellAllOwed,
    },
  ],
  skills: SKILLS,
  settings: [],
  secrets: [],
  board: "pr.pull-request",
  helpers: [],
  carries: ["board"],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});
