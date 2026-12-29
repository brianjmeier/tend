import {
  askedOn,
  decodeWith,
  defineTool,
  doneAll,
  isRecord,
  list,
  refused,
  struct,
  type Answer,
  type AskedFar,
  type Json,
  type LinkedMachine,
  type Tend,
  type WaitsFor,
} from "tend";

import { sameBlock, withSet } from "./blocks";
import {
  commitWaits,
  loopRefusal,
  recordOf,
  unedited,
  waitsIn,
  type Committed,
  type Edited,
  type Far,
  type Repo,
  type Rewritten,
} from "./depends";
import {
  keyOf,
  reasonOf,
  type PrRecord,
  type Reason,
  prBlock,
  prRef,
  same,
  sameRepository,
} from "./record";
import type { PrRef, Refused } from "./reads";
import { named, wrote, type Wrote } from "./send";

const WAITS_HERE = "pr.waitsHere";

type Kept = { readonly waits: readonly WaitsFor<PrRef>[] };

const keptShape = struct<Kept>({
  waits: list(struct<WaitsFor<PrRef>>({ waits: prRef, on: prRef })),
});

const WHAT = "pull request waits";

const askedThere = (
  tend: Tend,
  pull: PrRef,
  row: LinkedMachine,
): Promise<AskedFar<Kept>> =>
  row.kind === "notConnected"
    ? Promise.resolve({
        kind: "unread",
        why: `${row.name} is not answering (${row.why}), so the ${WHAT} it keeps cannot be read: try again once it answers`,
      })
    : askedOn(
        tend,
        row.machine,
        WAITS_HERE,
        { owner: pull.owner, repo: pull.repo },
        WHAT,
        keptShape,
      );

export const farWaits = async (tend: Tend, pull: PrRef): Promise<Far> => {
  const asked = await Promise.all(
    tend.linked().map((row) => askedThere(tend, pull, row)),
  );
  const unread = asked.flatMap((one) =>
    one.kind === "unread" ? [one.why] : [],
  );
  if (unread.length > 0) return { kind: "unread", why: unread.join("; ") };
  return {
    kind: "read",
    waits: asked.flatMap((one) => (one.kind === "read" ? one.there.waits : [])),
  };
};

// A wait kept here is read against the linked machines again after its commit, since one of them may have kept the other half of a loop in between. Until that second read is kept, a note under OWED_PREFIX says the check is owed, so a restart or a closed store between the two still checks it.
export const OWED_PREFIX = "farCheck:";

export type Owed = {
  readonly waits: PrRef;
  readonly on: PrRef;
  readonly reason: Reason;
};

const owedShape = struct<Owed>({ waits: prRef, on: prRef, reason: reasonOf });

export const owedKey = (owed: Owed): string =>
  `${OWED_PREFIX}${JSON.stringify([keyOf(owed.waits), owed.on.number, owed.reason.kind, owed.reason.by, owed.reason.at])}`;

const exactly = (one: Reason, other: Reason): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const reasonsAt = (record: PrRecord, on: PrRef): readonly Reason[] =>
  record.blocked?.blocks.find((set) => sameBlock(set.block, prBlock(on)))
    ?.reasons ?? [];

const addedBy = (
  moved: readonly Rewritten[],
  added: WaitsFor<PrRef>,
): readonly Owed[] => {
  const one = moved.find((each) => same(each.pull, added.waits));
  if (one === undefined) return [];
  const before = reasonsAt(one.before, added.on);
  return reasonsAt(one.after, added.on)
    .filter((reason) => !before.some((kept) => exactly(kept, reason)))
    .map((reason) => ({ waits: added.waits, on: added.on, reason }));
};

const withoutOwed = (repo: Repo, owed: Owed): Edited<null> | Refused => {
  const read = recordOf(repo, owed.waits);
  if (read.kind === "refused") return read;
  const book = read.record.blocked;
  const reasons = reasonsAt(read.record, owed.on);
  if (book === null || !reasons.some((one) => exactly(one, owed.reason)))
    return unedited(null);
  const blocked = withSet(
    book,
    prBlock(owed.on),
    reasons.filter((one) => !exactly(one, owed.reason)),
  );
  return {
    ...unedited(null),
    records: [
      {
        pull: owed.waits,
        before: read.record,
        after: { ...read.record, blocked },
      },
    ],
  };
};

export type Rechecked =
  | { readonly kind: "clear" }
  | {
      readonly kind: "undone";
      readonly why: string;
      readonly moved: Rewritten | null;
    }
  | { readonly kind: "owed"; readonly why: string }
  | Refused;

type OnUnread = "undo" | "keep";

const settledWith = (
  key: string,
  value: Rechecked,
  edited: Edited<null>,
): Edited<Rechecked> => ({ ...edited, others: new Map([[key, null]]), value });

export type OwedAt = { readonly key: string; readonly owed: Owed };

export const recheck = async (
  tend: Tend,
  { key, owed }: OwedAt,
  onUnread: OnUnread,
): Promise<Rechecked> => {
  const far = await farWaits(tend, owed.waits);
  const checked = await commitWaits(
    tend,
    owed.waits,
    (repo): Edited<Rechecked> | Refused => {
      if (repo.kept(key) === null) return unedited({ kind: "clear" });
      const record = recordOf(repo, owed.waits);
      if (
        record.kind === "record" &&
        !reasonsAt(record.record, owed.on).some((one) =>
          exactly(one, owed.reason),
        )
      )
        return settledWith(key, { kind: "clear" }, unedited(null));
      if (far.kind === "unread" && onUnread === "keep")
        return unedited({ kind: "owed", why: far.why });
      const loop = loopRefusal(repo, owed, far);
      if (loop === null)
        return settledWith(key, { kind: "clear" }, unedited(null));
      const undone = withoutOwed(repo, owed);
      return undone.kind === "refused"
        ? undone
        : settledWith(
            key,
            { kind: "undone", why: loop, moved: undone.records[0] ?? null },
            undone,
          );
    },
    "the store closed before the check was kept",
  );
  return checked.kind === "refused" ? checked : checked.value;
};

const uncheckedWords = (owed: Owed, why: string): string =>
  `${named(owed.waits)} waits for ${named(owed.on)}. Tend is still checking the linked machines for a loop (${why}): if the wait closes one, Tend takes it back off and tells you.`;

// The wait is kept; only its second read against the linked machines is still owed, so the answer is done and says so.
export const stillChecking = (
  answer: Wrote,
  committed: Checked<unknown>,
): Wrote =>
  committed.kind !== "unchecked" ||
  answer.kind !== "done" ||
  !isRecord(answer.done)
    ? answer
    : wrote({ ...answer.done, checking: committed.why });

export type Checked<T> =
  | Committed<T>
  | {
      readonly kind: "unchecked";
      readonly moved: readonly Rewritten[];
      readonly value: T;
      readonly why: string;
    };

// Commits a wait read against the linked machines, then reads them again; when that second read shows a loop, or cannot be read, it takes back exactly the reasons this call added, and nothing that was there before.
export const keptChecked = async <T>(
  tend: Tend,
  added: WaitsFor<PrRef>,
  edit: (repo: Repo, far: Far) => Edited<T> | Refused,
): Promise<Checked<T>> => {
  const far = await farWaits(tend, added.waits);
  const committed = await commitWaits(tend, added.waits, (repo) => {
    const edited = edit(repo, far);
    if (edited.kind === "refused") return edited;
    const owed = addedBy(edited.records, added);
    return owed.length === 0
      ? edited
      : {
          ...edited,
          others: new Map([
            ...edited.others,
            ...owed.map(
              (one) => [owedKey(one), one as unknown as Json] as const,
            ),
          ]),
        };
  });
  if (committed.kind === "refused") return committed;
  for (const owed of addedBy(committed.moved, added)) {
    const checked = await recheck(tend, { key: owedKey(owed), owed }, "undo");
    if (checked.kind === "undone")
      return {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: checked.why,
      };
    if (checked.kind === "refused" || checked.kind === "owed")
      return {
        kind: "unchecked",
        moved: committed.moved,
        value: committed.value,
        why: uncheckedWords(owed, checked.why),
      };
  }
  return committed;
};

export const owedIn = async (tend: Tend): Promise<readonly OwedAt[]> => {
  const owed: OwedAt[] = [];
  for (const key of (await tend.store.keys())
    .filter((one) => one.startsWith(OWED_PREFIX))
    .sort()) {
    const read = decodeWith(owedShape, await tend.store.get(key));
    if (read.kind === "decoded") owed.push({ key, owed: read.value });
  }
  return owed;
};

// A replacement cannot remove the previous list and roll back later. Advertise
// the proposed edges to linked readers until the one local commit finishes.
const proposals = new WeakMap<
  Tend["world"],
  Set<{ readonly machine: Tend["machine"]; readonly edge: WaitsFor<PrRef> }>
>();

const proposedHere = (tend: Tend, pull: PrRef): readonly WaitsFor<PrRef>[] =>
  [...(proposals.get(tend.world) ?? [])].flatMap(({ machine, edge }) =>
    machine === tend.machine && sameRepository(edge.waits, pull) ? [edge] : [],
  );

export const replaceChecked = async <T>(
  tend: Tend,
  pull: PrRef,
  numbers: readonly number[],
  edit: (repo: Repo, far: Far) => Edited<T> | Refused,
): Promise<Committed<T>> => {
  const edges = numbers.map((number) => ({
    machine: tend.machine,
    edge: {
      waits: pull,
      on: { ...pull, number },
    },
  }));
  const pending =
    proposals.get(tend.world) ?? new Set<(typeof edges)[number]>();
  proposals.set(tend.world, pending);
  for (const edge of edges) pending.add(edge);
  try {
    const far = await farWaits(tend, pull);
    return await commitWaits(tend, pull, (repo) =>
      edit(
        repo,
        far.kind === "read"
          ? { kind: "read", waits: [...far.waits, ...proposedHere(tend, pull)] }
          : far,
      ),
    );
  } finally {
    for (const edge of edges) pending.delete(edge);
  }
};

const waitsHere = async (
  tend: Tend,
  owner: string,
  repo: string,
): Promise<Answer> => {
  const pull = { owner, repo, number: 0 };
  const read = await commitWaits(tend, pull, (now) =>
    now.unreadable.length > 0
      ? {
          kind: "refused",
          missingPull: false,
          refusing: "invalid",
          why: `what pr keeps for ${now.unreadable.join(", ")} does not read here`,
        }
      : unedited([...waitsIn(now), ...proposedHere(tend, pull)]),
  );
  return read.kind === "committed"
    ? doneAll({ waits: read.value as unknown as Json })
    : refused(read.refusing, read.why);
};

export const farTools = {
  waitsHere: defineTool({
    says: "The pull request waits this machine keeps in one repository, read by Tend from another machine before a new wait is written, so a loop across machines is refused like one here.",
    input: { owner: "string", repo: "string" },
    onlyReads: true,
    calledBy: "toolkits",
    call: async (tend, input) => waitsHere(tend, input.owner, input.repo),
  }),
};
