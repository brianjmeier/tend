import {
  callerOf,
  loopThrough,
  loopWords,
  tendyAbove,
  type Json,
  type Store,
  type Stored,
  type Tend,
  type WaitsFor,
} from "tend";

import { client } from "../github/client";
import { sameBlock, withReason, withSet, type Names } from "./blocks";
import {
  arrowsIn,
  arrowsOf,
  commitWaits,
  decodeTrain,
  loopRefusal,
  NO_FAR,
  prBlock,
  recordAtOf,
  recordOf,
  trainOf,
  trainReason,
  trainsUnread,
  same,
  sameRepository,
  TRAIN_PREFIX,
  unedited,
  type Edge,
  type EdgeKind,
  type Edited,
  type Member,
  type Merges,
  type RecordAt,
  type Repo,
  type Rewritten,
  type Step,
  type Train,
  type TrainRead,
  type Far,
} from "./depends";
import { keptChecked, stillChecking } from "./far";
import { tenderOf, linkOf, nameOf } from "./tender";
import {
  actingHand,
  namesOf,
  settleMoved,
  startedBy,
  stillWaitsWords,
  thePerson,
} from "./landing";
import { fresh, type PrRef, type Refused } from "./reads";
import {
  decodeRecord,
  isTrain,
  keyOf,
  NOT_BLOCKED,
  type PrRecord,
} from "./record";
import { UNDRAWN_WORDS } from "./acting";
import { denied, named, wrote, type Wrote } from "./send";

export {
  sameRepository,
  TRAIN_PREFIX,
  type Edge,
  type EdgeKind,
  type Member,
  type Merges,
  type Step,
  type Train,
} from "./depends";

export const MOST_MEMBERS = 40;

export const MOST_EDGES = 80;

export const MOST_STEPS = 4;

export const RELEASING = [
  "pr.merge",
  "pr.autoMerge",
  "pr.ready",
  "pr.unblock",
  "pr.keepBlocks",
  "pr.proved",
  "pr.trainUnedge",
  "pr.trainOff",
  "pr.dismiss",
  "pr.confirmDismissal",
  "pr.resolve",
] as const;

export const MOST_INPUT_CHARS = 2_000;

export const trainGarden = (tend: Tend): string => {
  const me = callerOf(tend);
  const heads =
    me !== null &&
    tend
      .roster()
      .entries.some(
        (entry) => tendyAbove(entry) === me && entry.helping === null,
      );
  return heads ? me : tend.caller.garden;
};

const trainKey = (tend: Tend): string => `${TRAIN_PREFIX}${trainGarden(tend)}`;

const refusedWith = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "invalid",
  why,
});

type Read = { readonly kind: "train"; readonly train: Train } | Refused;

export const readTrain = async (tend: Tend): Promise<Read> =>
  decodeTrain(trainKey(tend), await tend.store.get(trainKey(tend)));

export type Drawn =
  | {
      readonly kind: "drawn";
      readonly train: Train;
      readonly arrows: readonly Edge[];
      readonly recordAt: RecordAt;
      readonly unread: readonly PrRef[];
    }
  | Refused;

const drawnIn = (stored: Stored, key: string): Drawn => {
  const read = decodeTrain(key, stored.get(key));
  if (read.kind === "refused") return read;
  const kept = new Map(
    read.train.members.map(
      (one) =>
        [
          keyOf(one.pull),
          decodeRecord(keyOf(one.pull), stored.get(keyOf(one.pull))),
        ] as const,
    ),
  );
  const elsewhere = recordAtOf(stored);
  const recordAt: RecordAt = (pull) => {
    const one = kept.get(keyOf(pull));
    return one === undefined
      ? elsewhere(pull)
      : one.kind === "kept"
        ? one.record
        : null;
  };
  const unread = read.train.members
    .map((one) => one.pull)
    .filter((pull) => kept.get(keyOf(pull))?.kind === "refused");
  return {
    kind: "drawn",
    train: read.train,
    arrows: arrowsOf(read.train, recordAt),
    recordAt,
    unread,
  };
};

export const drawnAt = async (
  store: Pick<Store, "transact">,
  key: string,
): Promise<Drawn> => {
  const outcome: { drawn: Drawn | null } = { drawn: null };
  const read = await store.transact((stored) => {
    outcome.drawn = drawnIn(stored, key);
    return new Map();
  });
  return read.kind === "closed" || outcome.drawn === null
    ? unreachable(`the call ended before pr could read ${key}`)
    : outcome.drawn;
};

export const drawnTrain = (tend: Tend): Promise<Drawn> =>
  drawnAt(tend.store, trainKey(tend));

const isMember = (now: Train, ref: PrRef): boolean =>
  now.members.some((one) => same(one.pull, ref));

const arrow = (edge: { readonly from: PrRef; readonly to: PrRef }): string =>
  `${named(edge.from)}→${named(edge.to)}`;

const MERGES_WORDS: { readonly [K in Merges["kind"]]: string } = {
  waitsForPerson: "waits for you",
};

export const unreadWords = (pull: PrRef): string =>
  `what pr keeps for ${named(pull)} does not read as this version's record, so the arrows into it cannot be shown`;

export const trainView = (
  tend: Tend,
  now: Train,
  arrows: readonly Edge[],
  unread: readonly PrRef[],
) => {
  const names = namesOf(tend);
  const shown = {
    members: now.members.map((one) => ({
      pull: named(one.pull),
      link: linkOf(one.pull),
      addedBy: names(one.by),
      merges: MERGES_WORDS[one.merges.kind],
    })),
    edges: arrows.map((one) => ({
      from: named(one.from),
      to: named(one.to),
      kind: one.kind,
      steps: one.steps as unknown as Json,
      drawnBy: names(one.by),
    })),
  };
  return unread.length === 0
    ? shown
    : { ...shown, unread: unread.map(unreadWords).join("; ") };
};

const answer = async (tend: Tend): Promise<Wrote> => {
  const read = await drawnTrain(tend);
  return read.kind === "drawn"
    ? wrote(trainView(tend, read.train, read.arrows, read.unread))
    : read;
};

const actorRefusal = (tend: Tend): Refused | null =>
  tend.caller.kind === "person" || tend.caller.kind === "tendy"
    ? null
    : denied("only the person or a Tendy changes the train");

const speaksFor = (tend: Tend, by: string): boolean =>
  thePerson(tend) || by === actingHand(tend) || startedBy(tend).includes(by);

export const trainRead = (tend: Tend): Promise<Wrote> => answer(tend);

const gardenName = (tend: Tend, garden: string): string =>
  tend.roster().entries.find((entry) => entry.id === garden)?.name ?? garden;

const tendedRefusal = (tend: Tend, repo: Repo, ref: PrRef): string | null => {
  const kept = recordOf(repo, ref);
  if (kept.kind === "refused") return kept.why;
  const tender = tenderOf(tend, kept.record.tending);
  if (tender === null)
    return `nobody tends ${named(ref)}: a Tendy of this garden takes it with pr.take first`;
  if (
    tender === callerOf(tend) ||
    kept.record.tending?.garden === trainGarden(tend)
  )
    return null;
  return `${nameOf(tend, tender)} tends ${named(ref)}, in another garden: a train takes only pull requests tended in its own garden`;
};

const elsewhereRefusal = (
  tend: Tend,
  repo: Repo,
  key: string,
  ref: PrRef,
): string | null => {
  const other = [...repo.trains].find(
    ([one, train]) => one !== key && isMember(train, ref),
  );
  return other === undefined
    ? null
    : `${named(ref)} is on the train of ${gardenName(tend, other[0].slice(TRAIN_PREFIX.length))}'s garden: a pull request rides one train`;
};

const placed = (tend: Tend, repo: Repo, key: string, ref: PrRef): TrainRead => {
  const unread = trainsUnread(repo);
  if (unread !== null) return unread;
  const now = trainOf(repo, key);
  if (now.kind === "refused") return now;
  if (isMember(now.train, ref))
    return refusedWith(`${named(ref)} is on this garden's train already`);
  if (now.train.members.length >= MOST_MEMBERS)
    return refusedWith(
      `the train holds ${MOST_MEMBERS} pull requests, the most a graph draws`,
    );
  const placing =
    tendedRefusal(tend, repo, ref) ?? elsewhereRefusal(tend, repo, key, ref);
  return placing === null ? now : refusedWith(placing);
};

export const trainAdd = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const actor = actorRefusal(tend);
  if (actor !== null) return actor;
  const by = actingHand(tend);
  if (by === null) return denied(UNDRAWN_WORDS);
  const key = trainKey(tend);
  const checked = await commitWaits(tend, ref, (repo) => {
    const now = placed(tend, repo, key, ref);
    return now.kind === "train" ? unedited(null) : now;
  });
  if (checked.kind === "refused") return checked;
  const found = await fresh(tend, ref, "all");
  if (found.kind === "refused") return found;
  if (found.facts.state !== "open")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "gone",
      why: `${named(ref)} is ${found.facts.state}`,
    };
  const member: Member = {
    pull: ref,
    by,
    at: tend.world.clock.now(),
    merges: { kind: "waitsForPerson" },
  };
  const committed = await commitWaits(tend, ref, (repo) => {
    const now = placed(tend, repo, key, ref);
    return now.kind === "train"
      ? {
          ...unedited(null),
          trains: new Map([
            [key, { ...now.train, members: [...now.train.members, member] }],
          ]),
        }
      : now;
  });
  return committed.kind === "refused" ? committed : answer(tend);
};

const RELEASING_WORDS = `a step merges or releases a merge: ${RELEASING.slice(0, -1).join(", ")} and ${RELEASING.at(-1)} are not steps`;

const stepsRefusal = (steps: readonly Step[]): string | null => {
  if (steps.length > MOST_STEPS)
    return `an edge carries ${MOST_STEPS} steps at most`;
  if (
    steps.some((step) =>
      RELEASING.some((call) => call.toLowerCase() === step.call.toLowerCase()),
    )
  )
    return RELEASING_WORDS;
  const long = steps.find(
    (step) => JSON.stringify(step.input).length > MOST_INPUT_CHARS,
  );
  if (long !== undefined)
    return `a step's input is at most ${MOST_INPUT_CHARS} characters of JSON, and ${long.call}'s is ${JSON.stringify(long.input).length}`;
  const bad = steps.find(
    (step) => !/^[a-z][\w-]*\.[a-zA-Z]\w*$/.test(step.call),
  );
  if (bad !== undefined)
    return `"${bad.call}" names no call: a step is one call such as pr.view`;
  return null;
};

const dependency = (edge: Edge): WaitsFor<PrRef> => ({
  waits: edge.to,
  on: edge.from,
});

const shapeRefusal = (
  now: Train,
  arrows: readonly Edge[],
  edge: Edge,
): string | null => {
  if (same(edge.from, edge.to))
    return `an edge from ${named(edge.from)} to ${named(edge.to)} waits on itself`;
  const missingOne = [edge.from, edge.to].find((one) => !isMember(now, one));
  if (missingOne !== undefined)
    return `${named(missingOne)} is not on this garden's train: add it with pr.trainAdd first`;
  if (!sameRepository(edge.from, edge.to))
    return `an edge joins pull requests of one repository: ${named(edge.from)} and ${named(edge.to)} are not`;
  if (arrows.some((one) => same(one.from, edge.from) && same(one.to, edge.to)))
    return `${arrow(edge)} is drawn already`;
  if (arrows.length >= MOST_EDGES)
    return `the train holds ${MOST_EDGES} edges, the most a graph draws`;
  return null;
};

const drawnLoop = (arrows: readonly Edge[], edge: Edge): string | null => {
  const path = loopThrough(arrows.map(dependency), dependency(edge), keyOf);
  return path === null ? null : loopWords(dependency(edge), path, named);
};

const waitLoop = (edge: Edge, repo: Repo, far: Far): string | null =>
  edge.kind === "after" ? loopRefusal(repo, dependency(edge), far) : null;

const drawRefusal = (
  now: Train,
  arrows: readonly Edge[],
  edge: Edge,
  repo: Repo,
  far: Far,
): string | null =>
  shapeRefusal(now, arrows, edge) ??
  drawnLoop(arrows, edge) ??
  waitLoop(edge, repo, far);

const githubRefusal = async (
  tend: Tend,
  from: PrRef,
  to: PrRef,
  kind: EdgeKind,
  steps: readonly Step[],
): Promise<Refused | null> => {
  if (kind === "after" && steps.length === 0) return null;
  const github = client(tend);
  const source = await fresh(tend, from, "all", github);
  if (source.kind === "refused") return source;
  if (steps.length > 0 && source.facts.state === "merged")
    return refusedWith(
      `${named(from)} merged already: its steps would never run`,
    );
  if (kind === "after") return null;
  const waiting = await fresh(tend, to, "all", github);
  if (waiting.kind === "refused") return waiting;
  return waiting.facts.baseRef === source.facts.headRef
    ? null
    : refusedWith(
        `stacked: ${named(to)}'s base is not ${named(from)}'s branch`,
      );
};

const unreachable = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "unreachable",
  why,
});

type Records = Map<string, Rewritten>;

const recordIn = (
  repo: Repo,
  records: Records,
  pull: PrRef,
):
  | {
      readonly kind: "record";
      readonly record: PrRecord;
      readonly before: PrRecord;
    }
  | Refused => {
  const touched = records.get(keyOf(pull));
  if (touched !== undefined)
    return { kind: "record", record: touched.after, before: touched.before };
  const read = recordOf(repo, pull);
  return read.kind === "refused"
    ? read
    : { kind: "record", record: read.record, before: read.record };
};

const drawAfter = (
  repo: Repo,
  records: Records,
  edge: Edge,
): Refused | null => {
  const read = recordIn(repo, records, edge.to);
  if (read.kind === "refused") return read;
  const blocked = withReason(
    read.record.blocked ?? NOT_BLOCKED,
    prBlock(edge.from),
    trainReason(edge),
  );
  records.set(keyOf(edge.to), {
    pull: edge.to,
    before: read.before,
    after: { ...read.record, blocked },
  });
  return null;
};

type Undrawing = { readonly records: Records; readonly still: string[] };

const undrawAfter = (
  repo: Repo,
  undrawing: Undrawing,
  edge: Edge,
  names: Names,
): Refused | null => {
  const read = recordIn(repo, undrawing.records, edge.to);
  if (read.kind === "refused") return read;
  const book = read.record.blocked ?? NOT_BLOCKED;
  const block = prBlock(edge.from);
  const existing = book.blocks.find((set) => sameBlock(set.block, block));
  if (existing === undefined) return null;
  const blocked = withSet(
    book,
    block,
    existing.reasons.filter((one) => !isTrain(one)),
  );
  const left = blocked.blocks.find((set) => sameBlock(set.block, block));
  if (left !== undefined)
    undrawing.still.push(stillWaitsWords(edge.to, left, names));
  undrawing.records.set(keyOf(edge.to), {
    pull: edge.to,
    before: read.before,
    after: { ...read.record, blocked },
  });
  return null;
};

const edited = <T>(
  records: Records,
  key: string,
  train: Train,
  value: T,
): Edited<T> => ({
  ...unedited(value),
  records: [...records.values()],
  trains: new Map([[key, train]]),
});

const blocksOfRecord = (record: PrRecord): readonly string[] =>
  (record.blocked?.blocks ?? []).map((set) => JSON.stringify(set.block)).sort();

const blocksMoved = (one: Rewritten): boolean =>
  JSON.stringify(blocksOfRecord(one.before)) !==
  JSON.stringify(blocksOfRecord(one.after));

const settledAll = async (
  tend: Tend,
  moved: readonly Rewritten[],
  by: string,
  at: number,
  failing: (pull: PrRef, why: string) => string,
): Promise<readonly string[]> => {
  const failed: string[] = [];
  for (const one of moved.filter(blocksMoved)) {
    const answer = await settleMoved(tend, one, by, at);
    if (answer.kind === "refused") failed.push(failing(one.pull, answer.why));
  }
  return failed;
};

export const edgeIn = (
  repo: Repo,
  key: string,
  edge: Edge,
  far: Far,
): Edited<null> | Refused => {
  const read = arrowsIn(repo, key);
  if (read.kind === "refused") return read;
  const drawing = drawRefusal(read.train, read.arrows, edge, repo, far);
  if (drawing !== null) return refusedWith(drawing);
  if (edge.kind === "stacked")
    return edited(
      new Map(),
      key,
      { ...read.train, edges: [...read.train.edges, edge] },
      null,
    );
  const records: Records = new Map();
  return (
    drawAfter(repo, records, edge) ?? {
      ...unedited(null),
      records: [...records.values()],
    }
  );
};

export const trainEdge = async (
  tend: Tend,
  from: PrRef,
  to: PrRef,
  kind: EdgeKind,
  steps: readonly Step[],
): Promise<Wrote> => {
  const actor = actorRefusal(tend);
  if (actor !== null) return actor;
  const by = actingHand(tend);
  if (by === null) return denied(UNDRAWN_WORDS);
  const stepping = stepsRefusal(steps);
  if (stepping !== null) return denied(stepping);
  const key = trainKey(tend);
  const edge: Edge = { from, to, kind, steps, by, at: tend.world.clock.now() };
  const read = await drawnTrain(tend);
  if (read.kind === "refused") return read;
  const shape = shapeRefusal(read.train, read.arrows, edge);
  if (shape !== null) return refusedWith(shape);
  const seen = await githubRefusal(tend, from, to, kind, steps);
  if (seen !== null) return seen;
  const committed =
    kind === "after"
      ? await keptChecked(tend, dependency(edge), (repo, far) =>
          edgeIn(repo, key, edge, far),
        )
      : await commitWaits(tend, to, (repo) => edgeIn(repo, key, edge, NO_FAR));
  if (committed.kind === "refused") return committed;
  const settled = await settledAll(
    tend,
    committed.moved,
    by,
    edge.at,
    (_pull, why) =>
      `${arrow(edge)} is drawn and ${named(to)} waits on ${named(from)}, but ${why}`,
  );
  return settled.length === 0
    ? stillChecking(await answer(tend), committed)
    : unreachable(
        [
          ...settled,
          ...(committed.kind === "unchecked" ? [committed.why] : []),
        ].join("; "),
      );
};

export type Speaking = {
  readonly speaksFor: (by: string) => boolean;
  readonly names: Names;
};

const speakingOf = (tend: Tend): Speaking => ({
  speaksFor: (by) => speaksFor(tend, by),
  names: namesOf(tend),
});

const undrawn = (
  repo: Repo,
  key: string,
  now: Train,
  edges: readonly Edge[],
  off: PrRef | null,
  names: Names,
): Edited<readonly string[]> | Refused => {
  const undrawing: Undrawing = { records: new Map(), still: [] };
  for (const edge of edges.filter((one) => one.kind === "after")) {
    const refused = undrawAfter(repo, undrawing, edge, names);
    if (refused !== null) return refused;
  }
  const gone = (one: Edge): boolean =>
    edges.some((edge) => same(one.from, edge.from) && same(one.to, edge.to));
  const members =
    off === null
      ? now.members
      : now.members.filter((one) => !same(one.pull, off));
  const train = { members, edges: now.edges.filter((one) => !gone(one)) };
  const moved =
    train.members.length !== now.members.length ||
    train.edges.length !== now.edges.length;
  return moved
    ? edited(undrawing.records, key, train, undrawing.still)
    : {
        ...unedited(undrawing.still),
        records: [...undrawing.records.values()],
      };
};

const undrawnAnswer = async (
  tend: Tend,
  committed: Awaited<ReturnType<typeof commitWaits<readonly string[]>>>,
  by: string,
  at: number,
  done: string,
): Promise<Wrote> => {
  if (committed.kind === "refused") return committed;
  const failed = await settledAll(
    tend,
    committed.moved,
    by,
    at,
    (pull, why) =>
      `${done}, so ${named(pull)} stopped waiting for it, but ${why}`,
  );
  if (failed.length > 0) return unreachable(failed.join("; "));
  const shown = await answer(tend);
  return shown.kind === "done" && committed.value.length > 0
    ? wrote({
        ...(shown.done as { readonly [field: string]: Json }),
        stillWaits: committed.value.join("; "),
      })
    : shown;
};

export const unedgeIn = (
  repo: Repo,
  key: string,
  from: PrRef,
  to: PrRef,
  speaking: Speaking,
): Edited<readonly string[]> | Refused => {
  const read = arrowsIn(repo, key);
  if (read.kind === "refused") return read;
  const edge = read.arrows.find(
    (one) => same(one.from, from) && same(one.to, to),
  );
  if (edge === undefined)
    return refusedWith(
      `${arrow({ from, to })} is not drawn on this garden's train`,
    );
  if (!speaking.speaksFor(edge.by))
    return denied(
      `${speaking.names(edge.by)} drew ${arrow(edge)}: keep it, or ask the person`,
    );
  return undrawn(repo, key, read.train, [edge], null, speaking.names);
};

export const trainUnedge = async (
  tend: Tend,
  from: PrRef,
  to: PrRef,
): Promise<Wrote> => {
  const actor = actorRefusal(tend);
  if (actor !== null) return actor;
  const by = actingHand(tend);
  if (by === null) return denied(UNDRAWN_WORDS);
  const key = trainKey(tend);
  const at = tend.world.clock.now();
  const committed = await commitWaits(tend, to, (repo) =>
    unedgeIn(repo, key, from, to, speakingOf(tend)),
  );
  return undrawnAnswer(
    tend,
    committed,
    by,
    at,
    `${arrow({ from, to })} is off the train`,
  );
};

const othersEdge = (speaking: Speaking, edge: Edge): boolean =>
  !speaking.speaksFor(edge.by) &&
  (edge.kind === "after" || edge.steps.length > 0);

const memberOf = (now: Train, ref: PrRef): Member | null =>
  now.members.find((one) => same(one.pull, ref)) ?? null;

export const offIn = (
  repo: Repo,
  key: string,
  ref: PrRef,
  speaking: Speaking,
): Edited<readonly string[]> | Refused => {
  const read = arrowsIn(repo, key);
  if (read.kind === "refused") return read;
  const now = read.train;
  const member = memberOf(now, ref);
  if (member === null)
    return refusedWith(`${named(ref)} is not on this garden's train`);
  const touching = read.arrows.filter(
    (one) => same(one.from, ref) || same(one.to, ref),
  );
  const others = touching.find((one) => othersEdge(speaking, one));
  if (others !== undefined)
    return denied(
      `taking ${named(ref)} off removes ${arrow(others)}, which ${speaking.names(others.by)} drew: ask the person`,
    );
  if (!speaking.speaksFor(member.by))
    return denied(
      `${speaking.names(member.by)} put ${named(ref)} on the train: keep it, or ask the person`,
    );
  return undrawn(repo, key, now, touching, ref, speaking.names);
};

export const trainOff = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const actor = actorRefusal(tend);
  if (actor !== null) return actor;
  const by = actingHand(tend);
  if (by === null) return denied(UNDRAWN_WORDS);
  const key = trainKey(tend);
  const at = tend.world.clock.now();
  const committed = await commitWaits(tend, ref, (repo) =>
    offIn(repo, key, ref, speakingOf(tend)),
  );
  return undrawnAnswer(
    tend,
    committed,
    by,
    at,
    `${named(ref)} is off the train`,
  );
};
