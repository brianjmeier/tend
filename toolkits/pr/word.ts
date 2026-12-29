import {
  gardenHolds,
  getTendy,
  REPOSITORY,
  text,
  titled,
  type Chip,
  type LiveWord,
  type Tend,
  type TendyId,
  type WordDetail,
} from "tend";

import { mention, sameLogin, type PrFacts } from "../github/facts";
import { dismissalAction } from "./dismissals";
import { blocksView, openAt, type Names } from "./blocks";
import { namesOf } from "./acting";
import { pickUpAction } from "./left";
import {
  isExplainedFirst,
  mayMerge,
  openNeeds,
  reachesFurther,
  type Asking,
  type Judging,
  type Safe,
} from "./agreement";
import { beforeYes, judgingNow } from "./yes";
import { dismissalChoices, draftBlocks } from "./gates";
import { giveToTend } from "./manual";
import { mergeWords } from "./merge-method";
import { short } from "./send";
import { fresh, repositoryIn, type PrRef } from "./reads";
import { readRecord } from "./record";
import { originOf } from "./reviewing";
import { together } from "./reviewers";
import { rulingsOf, type Rulings } from "./rulings";
import {
  markStand,
  readStand,
  standOf,
  STAGES,
  type Stage,
  type Stand,
} from "./stand";
import { knownNumbered, linkOf, rewriteBy, sameRef, tenderOf } from "./tender";
import { BADGE_TONES } from "./wait-tones";
import { waitsNow, type Wait } from "./waits";
import {
  rememberedRefs,
  rememberedWord,
  rememberWord,
  terminal,
} from "./word-status";

const REPO = String.raw`([A-Za-z0-9-]{1,39})/([\w.-]{1,100})`;
const REF = String.raw`(?:https://github\.com/${REPO}/pull/|(?:${REPO})?#)([1-9]\d{0,9})`;
export const PULL_WORD = String.raw`(?<![\p{L}\p{N}_/#])${REF}(?![\p{L}\p{N}_])`;

const reference = new RegExp(`^${REF}$`);
const CHECK_AGAIN_MS = 60_000;

const quoted = (said: string): string => JSON.stringify(said);

const readAgo = (at: number, now: number): string => {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "read just now";
  return minutes === 1 ? "read 1 minute ago" : `read ${minutes} minutes ago`;
};

const PASSED: Readonly<Record<Stage, string>> = {
  draft: "out of draft",
  checks: "checks pass",
  reviews: "reviewed",
  queue: "queued",
};

const stageBadge = (stand: Stand, stage: Stage, at: number): string => {
  const here = STAGES.indexOf(stand.stage);
  if (at < here) return `Badge(${quoted(PASSED[stage])}, "good")`;
  if (at === here)
    return `Badge(${quoted(`${stage}: ${stand.short}`)}, ${quoted(BADGE_TONES[stand.tone])})`;
  return `Badge(${quoted(`${stage} next`)}, "plain")`;
};

export const cardOf = (ref: PrRef, stand: Stand, now: number): string =>
  [
    'root = Stack("stack", [head, title, stages, waits])',
    `head = Text(${quoted(`${ref.owner}/${ref.repo}#${ref.number} · ${stand.branch} at ${short(stand.head)} · ${readAgo(stand.at, now)}`)})`,
    `title = Title(${quoted(stand.title)})`,
    `stages = Stack("row", [${STAGES.map((stage, at) => stageBadge(stand, stage, at)).join(", ")}])`,
    `waits = Records("What it waits on", [${stand.waits.map((one) => `Item(${quoted(one.short)}, ${quoted(one.then === null ? one.line : `${one.line} ${one.then}`)}, [])`).join(", ")}])`,
  ].join("\n");

type Located = { readonly ref: PrRef; readonly tender: string | null };

const nameOf = (ref: PrRef): string => `${ref.owner}/${ref.repo}#${ref.number}`;

const isValid = (ref: PrRef): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(ref.owner) &&
  !ref.owner.endsWith("-") &&
  /^[\w.-]{1,100}$/.test(ref.repo) &&
  ref.repo !== "." &&
  ref.repo !== "..";

const resolving = new WeakMap<
  Tend["world"],
  Map<string, Promise<string | null>>
>();

// One local origin read serves concurrent words in a checkout. The next press must see any change.
const localOrigin = async (
  tend: Tend,
  path: string,
): Promise<string | null> => {
  const pending =
    resolving.get(tend.world) ?? new Map<string, Promise<string | null>>();
  const found = pending.get(path);
  if (found !== undefined) return found;
  resolving.set(tend.world, pending);
  const origin = originOf(tend, path);
  pending.set(path, origin);
  try {
    return await origin;
  } finally {
    pending.delete(path);
  }
};

const configuredRef = async (
  tend: Tend,
  number: number,
): Promise<PrRef | "unread" | null> => {
  const chosen = tend.setting(REPOSITORY, text);
  if (chosen.kind !== "value") return "unread";
  const path = chosen.value.trim();
  if (!path) return null;
  const address = path.startsWith("/")
    ? await localOrigin(tend, path)
    : repositoryIn(path);
  if (address === null) return "unread";
  const [owner, repo] = address.split("/");
  return owner && repo ? { owner, repo, number } : "unread";
};

const locate = async (tend: Tend, said: string): Promise<Located | null> => {
  const match = reference.exec(said);
  if (match === null) return null;
  const number = Number(match[5]);
  if (number > 2_147_483_647) return null;
  const owner = match[1] ?? match[3];
  const repo = match[2] ?? match[4];
  const explicit = owner && repo ? { owner, repo, number } : null;
  const garden = tend.caller.garden;
  const roster = tend.roster();
  const held = (await knownNumbered(tend, number)).flatMap(({ tending }) => {
    const tendy = tenderOf(tend, tending);
    return tendy !== null &&
      (explicit === null || sameRef(tending.pull, explicit))
      ? [{ tendy, pull: tending.pull }]
      : [];
  });
  const here = held.filter(
    ({ tendy }) => tendy === garden || gardenHolds(roster, garden, tendy),
  );
  if (here.length > 1 || (here.length === 0 && held.length > 0)) return null;
  const configured = await configuredRef(tend, number);
  if (configured === "unread") return null;
  const holder = here[0];
  const known = holder?.pull ?? configured;
  const matches =
    known === null
      ? (await rememberedRefs(tend, number)).filter(
          (one) => explicit === null || sameRef(one, explicit),
        )
      : [known];
  const ref = matches.length === 1 ? matches[0] : null;
  if (
    !ref ||
    !isValid(ref) ||
    (explicit !== null && !sameRef(ref, explicit)) ||
    (configured !== null && !sameRef(ref, configured))
  )
    return null;
  return {
    ref: { owner: ref.owner, repo: ref.repo, number },
    tender: holder?.tendy ?? null,
  };
};

export const pullWord = async (
  tend: Tend,
  said: string,
): Promise<LiveWord | null> => {
  const located = await locate(tend, said);
  if (located === null) return null;
  const { ref, tender } = located;
  const now = tend.world.clock.now();
  const memory = await rememberedWord(tend, ref);
  if (memory?.chip === null && now - memory.at < CHECK_AGAIN_MS) return null;
  const stand = await readStand(tend, ref);
  if (stand !== null && stand.by === tender)
    return {
      chip: { words: stand.short, tone: stand.tone },
      card: cardOf(ref, stand, now),
      url: linkOf(ref),
    };
  const chip: Chip = memory?.chip ?? { words: "", tone: "plain" };
  const words = chip.words || "Open to check on GitHub";
  return {
    chip,
    card: `root = Stack("stack", [Text(${quoted(nameOf(ref) + " · " + words)})])`,
    url: linkOf(ref),
  };
};

type Actions = WordDetail["actions"];

type Worker = {
  readonly tendy: TendyId;
  readonly name: string;
  /** Null when its role is not one a Tendy here can start, so Tend lists no tools for it. */
  readonly tools: readonly string[] | null;
};

const branchActions = (
  ref: PrRef,
  facts: PrFacts,
  at: string,
  worker: Worker,
): Actions => {
  const where = `in ${worker.name}'s worktree`;
  // A role written before pr.prepareRewrite rewrites only the branch it already stands on.
  const switches = worker.tools?.includes("pr.prepareRewrite") ?? false;
  const needs = switches
    ? `This switches to ${facts.headRef} if needed`
    : `This needs ${worker.name} on ${facts.headRef}`;
  const viaWorker = (
    label: string,
    confirm: string,
    action: "squash" | "rebase",
  ): Actions[number] => {
    const rewrite = {
      tool: action === "rebase" ? "branch.rebase" : "branch.squash",
      input: {
        base: facts.baseRef,
        branch: facts.headRef,
        head: facts.head,
        ...(action === "squash" ? { message: facts.title } : {}),
      },
    };
    const push = {
      tool: "branch.push",
      input: {
        branch: facts.headRef,
        lease: { kind: "rewrite", commit: facts.head },
      },
    };
    const prepare = {
      tool: "pr.prepareRewrite",
      input: { ...ref, branch: facts.headRef },
    };
    return {
      label,
      confirm: `${confirm} ${where} and push it? ${needs} and waits for any earlier rewrite.`,
      prompt: null,
      ...(switches
        ? { call: prepare, then: [rewrite, push] }
        : { call: rewrite, then: [push] }),
      by: worker.tendy,
    };
  };
  const squash = viaWorker(
    "Squash commits",
    `Squash ${at} into one commit, “${facts.title}”,`,
    "squash",
  );
  const rebase = viaWorker(
    `Rebase on ${facts.baseRef}`,
    `Rebase ${at} onto ${facts.baseRef}`,
    "rebase",
  );
  return (facts.behindBase === 0 ? [squash] : [rebase, squash]).filter(
    (action) =>
      [action.call, ...action.then].every(
        (call) => worker.tools?.includes(call.tool) ?? true,
      ),
  );
};

const needsOf = (asks: readonly Asking[]): string =>
  asks.map((one) => one.what).join("; ");

/** What a press that lets a change land says: what its card opens with where that asks for the yes, then the question. */
const landConfirm = (
  judging: Judging,
  asks: readonly Asking[],
  names: Names,
  question: string,
): string => {
  if (!isExplainedFirst(judging)) return question;
  return [...beforeYes(judging, asks, names), "", question].join("\n");
};

const offered = (
  ref: PrRef,
  facts: PrFacts,
  blocks: ReturnType<typeof blocksView>,
  rules: Rulings,
  left: boolean,
  worker: Worker | null,
  asks: readonly Asking[],
  judging: Judging,
  names: Names,
): Actions => {
  const { manual, agreement, older } = judging;
  if (facts.state !== "open") return [];
  const actions: Actions[number][] = [];
  const commit = facts.head;
  const at = `${nameOf(ref)} at ${short(commit)}`;
  if (manual !== null && agreement.terms !== null)
    actions.push({
      label: "Hand back to Tend",
      confirm: `Let Tend ready and merge ${at} once the agreed verification is met, and your yes where it needs one?`,
      prompt: null,
      then: [],
      by: null,
      call: giveToTend(ref),
    });
  if (asks.length > 0)
    actions.push({
      label: "Let it land",
      confirm: landConfirm(
        judging,
        asks,
        names,
        isExplainedFirst(judging)
          ? [
              reachesFurther(asks),
              `May ${titled(facts.title, nameOf(ref))} land?`,
            ]
              .filter((one) => one !== null)
              .join(" ")
          : `Say yes to ${at}: ${needsOf(asks)}?`,
      ),
      prompt: null,
      then: [],
      by: null,
      call: {
        tool: "pr.sayYes",
        input: {
          ...ref,
          head: commit,
          covers: asks.map((one) => one.covers),
        },
      },
    });
  if (
    facts.draft &&
    older.length === 0 &&
    !blocks.some((block) => block.keepsDraft) &&
    draftBlocks(facts, rules, true).length === 0
  ) {
    actions.push({
      label: "Ready for review",
      confirm: `Take over ${at} and mark it ready for review?`,
      prompt: null,
      then: [],
      by: null,
      call: { tool: "pr.ready", input: ref },
    });
  }
  if ((!facts.draft || manual === null) && facts.queuePosition === null) {
    actions.push({
      label: facts.draft ? "Take over in draft" : "Convert to draft",
      confirm: facts.draft
        ? `Keep ${at} in draft and take over? Only you can mark it ready and merge it until you hand it back.`
        : `Take over ${at} and convert it to a draft?`,
      prompt: null,
      then: [],
      by: null,
      call: { tool: "pr.draft", input: ref },
    });
  }
  actions.push({
    label: "Comment",
    confirm: `Post this review comment on ${at}?`,
    prompt: "Review comment",
    then: [],
    by: null,
    call: {
      tool: "pr.review",
      input: { ...ref, commit, verdict: "comment", comments: [] },
    },
  });
  const viewer = facts.tend;
  if (
    !facts.draft &&
    facts.whole &&
    viewer !== null &&
    !sameLogin(viewer, facts.author.login) &&
    !facts.reviews.some(
      (review) =>
        review.head === commit &&
        review.state === "APPROVED" &&
        review.by !== null &&
        sameLogin(review.by.login, viewer),
    )
  ) {
    actions.push({
      label: "Approve",
      confirm: `Approve ${at} on GitHub?`,
      prompt: null,
      then: [],
      by: null,
      call: {
        tool: "pr.review",
        input: { ...ref, commit, verdict: "approve", comments: [], body: "" },
      },
    });
  }
  if (mayMerge(judging)) {
    const { label } = mergeWords(facts);
    const question = facts.mergeQueue
      ? `Add ${at} to the merge queue for ${facts.baseRef}?`
      : `${label} ${at} into ${facts.baseRef}${facts.optionalRed.length === 0 ? "" : `, though ${together(facts.optionalRed)} failed`}?`;
    actions.push({
      label,
      confirm: landConfirm(judging, asks, names, question),
      prompt: null,
      then: [],
      by: null,
      call: {
        tool: "pr.merge",
        input: {
          ...ref,
          head: commit,
          how: null,
        },
      },
    });
  }
  if (worker !== null && facts.queuePosition === null)
    actions.push(...branchActions(ref, facts, at, worker));
  const primary: Actions[number][] = [];
  if (left) {
    const { label, ...call } = pickUpAction(ref);
    primary.push({
      label,
      call,
      confirm: `Pick up ${nameOf(ref)} again? Tend will check it for work and start a Fixer if it needs one.`,
      prompt: null,
      then: [],
      by: null,
    });
  }
  for (const one of older) {
    if (actions.length + primary.length >= 32) break;
    if (one.waits.kind === "lift")
      actions.push({
        label: `Lift hold: ${one.by}`,
        confirm: `Stop waiting for ${one.by} on ${at}?`,
        prompt: null,
        then: [],
        by: null,
        call: { tool: "pr.unblock", input: { ...ref, by: one.by } },
      });
  }
  const reason = "Dismissed at the person's request.";
  // Keep confirmations prominent without displacing the regular PR actions.
  const choices = dismissalChoices(facts).slice(
    0,
    Math.max(0, 32 - actions.length - primary.length),
  );
  for (const [index, review] of choices.entries()) {
    const action = dismissalAction(ref, facts, review, reason);
    const confirming = review.state === "DISMISSED";
    const tag = choices.length === 1 ? "" : ` (${index + 1})`;
    (confirming ? primary : actions).push({
      label: `${confirming ? "Confirm dismissal" : "Dismiss review"} · ${mention(review.by)}${tag}`,
      confirm: `${action.question} ${action.consequence} ${confirming ? "" : `The public reason will be “${reason}” `}Review ${review.id}.`,
      prompt: null,
      then: [],
      by: null,
      call: action.call,
    });
  }
  return [...primary, ...actions].slice(0, 32);
};

const waitDetail = (one: Wait): string => {
  const line = `Text(${quoted(one.line)})`;
  if (one.tone === "plain")
    return `Section(${quoted(one.short)}, "stack", [${line}])`;
  return `Stack("row", [Badge(${quoted(one.short)}, ${quoted(BADGE_TONES[one.tone])}), ${line}])`;
};

const detailsOf = (
  facts: PrFacts,
  waits: readonly Wait[],
  cleared: readonly Safe[],
): Pick<WordDetail, "subtitle" | "card"> => {
  const branch = `${facts.headRef} → ${facts.baseRef} · ${short(facts.head)}`;
  const author = "@" + facts.author.login;
  const [first, ...others] = waits.slice(0, 4);
  if (!first) {
    const end = facts.mergedBy === null ? null : `merged by @${facts.mergedBy}`;
    const line = [author, end, facts.endedAt].filter(Boolean).join(" · ");
    return {
      subtitle: branch,
      card: `root = Stack("stack", [Text(${quoted(line)})])`,
    };
  }
  const threads = facts.threads.filter((thread) => !thread.resolved).length;
  const summary = [
    author,
    `CI ${facts.ci ?? "not reported"}`,
    `${threads} open ${threads === 1 ? "thread" : "threads"}`,
  ].join(" · ");
  const contents = [
    `Text(${quoted(first.line)})`,
    ...others.map(waitDetail),
    ...cleared.map(
      (one) =>
        `Text(${quoted(`${one.path} only adds, so our Reviewer clears it: ${one.why}`)})`,
    ),
  ];
  return {
    subtitle: `${branch}\n${summary}`,
    card: `root = Stack("stack", [${contents.join(", ")}])`,
  };
};

export const pullDetail = async (
  tend: Tend,
  said: string,
): Promise<WordDetail | null> => {
  const located = await locate(tend, said);
  if (located === null) return null;
  const { ref, tender } = located;
  const result = await fresh(tend, ref, "open");
  if (result.kind !== "found") {
    if (!result.missingPull)
      throw new Error(
        "GitHub could not read this pull request. Check your access and try again.",
      );
    await rememberWord(tend, ref, null, null);
    return null;
  }
  const { facts } = result;
  const url = linkOf(ref);
  if (
    facts.number !== ref.number ||
    facts.url.toLowerCase() !== url.toLowerCase()
  )
    throw new Error("GitHub returned a different pull request.");
  const kept = await readRecord(tend, ref);
  const ruled = rulingsOf(tend);
  if (kept.kind !== "kept" || ruled.kind !== "rulings")
    throw new Error("Tend could not check the rules for this pull request.");
  const blocks = blocksView(
    openAt(kept.record.blocked, facts.head),
    namesOf(tend),
  );
  const judging = await judgingNow(
    tend,
    ref,
    kept.record,
    facts,
    ruled.rulings,
  );
  if ("kind" in judging) throw new Error(judging.why);
  const asks = openNeeds(judging);
  const waits = await waitsNow(tend, ref, facts, kept.record, ruled.rulings);
  const stand = standOf(
    tender ?? tend.caller.garden,
    tend.world.clock.now(),
    facts,
    ruled.rulings,
    waits,
  );
  if (tender !== null) await markStand(tend, ref, stand);
  const left = kept.record.tending?.left ?? null;
  const tending = kept.record.tending;
  const holder = facts.fork ? null : rewriteBy(tend, tending, facts.headRef);
  const entry = holder === null ? null : getTendy(tend.roster(), holder);
  const worker: Worker | null =
    entry === null
      ? null
      : {
          tendy: entry.id,
          name: entry.name,
          tools:
            tend.startable().find((one) => one.role === entry.role)?.holds ??
            null,
        };
  const status: Chip =
    facts.state === "open"
      ? { words: stand?.short ?? "open", tone: stand?.tone ?? "plain" }
      : terminal(facts.state);
  await rememberWord(tend, ref, kept.record.tending, status);
  return {
    provider: "GitHub",
    reference: nameOf(ref),
    title: facts.title,
    url,
    status,
    ...detailsOf(facts, waits, judging.cleared),
    revision: JSON.stringify([
      nameOf(ref),
      facts.id,
      facts.head,
      facts.baseRef,
      facts.baseHead,
      facts.state,
      facts.draft,
      facts.queuePosition,
      left,
      worker?.tendy ?? null,
      facts.behindBase === 0,
      facts.title,
      facts.tend,
      dismissalChoices(facts).map((one) => [one.id, one.state]),
      blocks,
      judging.manual,
      judging.agreement.terms,
      judging.agreement.review === null,
      judging.older.map((one) => one.by),
      asks,
    ]),
    actions: offered(
      ref,
      facts,
      blocks,
      ruled.rulings,
      left !== null,
      worker,
      asks,
      judging,
      namesOf(tend),
    ),
  };
};
