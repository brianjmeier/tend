import {
  andJoined,
  at as atCodec,
  decodeWith,
  dict,
  TendyId as TendyIdCodec,
  type Answer,
  type At,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { tendyRowOf } from "../../../../packages/view/src/fill";
import {
  ARCHIVE_OFFERED_AFTER_MS,
  offersArchive,
  type Data,
  type Tendy,
} from "../../../../packages/view/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Change, Doc } from "../state/index";

export const LOOKS_AFTER_MS = 60_000;

export const offerWords = (names: readonly string[]): string => {
  const one = names.length === 1;
  return `${andJoined(names)} ${one ? "has" : "have"} been idle for an hour or more with nothing to wait for. ${one ? "If its" : "For each: if its"} work is done, archive it with garden.end. If not, mail it what comes next. Leave it as it is if you or the person still need it: Tend does not ask again until it has worked again.`;
};

export type Offered = ReadonlyMap<TendyId, At>;

const offeredCodec = dict(TendyIdCodec, atCodec);

const OFFERED = partKey(["roster", "idle-offers"]);

export const idleOffersIn = (doc: Doc): Offered => {
  const part = doc.part(OFFERED);
  if (part === null) return new Map();
  const read = decodeWith(offeredCodec, part);
  return read.kind === "decoded"
    ? new Map(Object.entries(read.value) as [TendyId, At][])
    : new Map();
};

export const idleOffersChange = (offered: Offered): Change =>
  new Map([[OFFERED, Object.fromEntries(offered)]]);

export type IdleOffersOptions = {
  readonly machine: string;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly data: () => Data;
  readonly goesOn: (tendy: TendyId) => Promise<boolean>;
  readonly offered: () => Offered;
  readonly keep: (offered: Offered) => Promise<void>;
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>;
  readonly own: (what: string, work: () => Promise<void>) => void;
  readonly report: Report;
};

export type IdleOffers = {
  observed(): void;
  close(): void;
};

const restsKey = (resting: readonly Tendy[]): string =>
  new Bun.CryptoHasher("sha256")
    .update(
      resting
        .map((tendy) => `${tendy.id}@${tendy.activeAt}`)
        .sort()
        .join(),
    )
    .digest("hex")
    .slice(0, 32);

type Resting = {
  readonly tendy: Tendy;
  readonly parent: TendyId;
  readonly due: boolean;
  readonly left: number;
};

export const idleOffers = ({
  machine,
  clock,
  data,
  goesOn,
  offered,
  keep,
  send,
  own,
  report,
}: IdleOffersOptions): IdleOffers => {
  let look: { readonly at: number; readonly timer: unknown } | null = null;
  let looking = false;
  let closed = false;

  const disarm = (): void => {
    if (look !== null) clock.clearTimeout(look.timer);
    look = null;
  };

  const armed = (within: number): void => {
    const at = clock.now() + within;
    if (closed || (look !== null && look.at <= at)) return;
    disarm();
    look = { at, timer: clock.setTimeout(looked, within) };
  };

  const restingIn = (seen: Data): readonly Resting[] => {
    const told = offered();
    return seen.tendies.flatMap((tendy) => {
      if (
        tendy.machine !== machine ||
        tendy.parent === null ||
        tendy.state.kind !== "idle" ||
        told.get(tendy.id) === tendy.activeAt
      )
        return [];
      const rest = tendyRowOf(seen, clock.now(), tendy.id)?.rest ?? null;
      return rest?.kind !== "nothing"
        ? []
        : [
            {
              tendy,
              parent: tendy.parent,
              due: offersArchive(rest),
              left: ARCHIVE_OFFERED_AFTER_MS - rest.quietFor,
            },
          ];
    });
  };

  const dueUnder = (parent: TendyId): readonly Resting[] =>
    restingIn(data()).filter((one) => one.due && one.parent === parent);

  const keepOffered = (due: readonly Resting[]): Promise<void> => {
    const here = new Set(data().tendies.map((tendy) => tendy.id));
    return keep(
      new Map([
        ...[...offered()].filter(([tendy]) => here.has(tendy)),
        ...due.map(({ tendy }) => [tendy.id, tendy.activeAt] as const),
      ]),
    );
  };

  const offerUnder = async (parent: TendyId): Promise<void> => {
    const going = new Set<TendyId>();
    for (const { tendy } of dueUnder(parent))
      if (await goesOn(tendy.id)) going.add(tendy.id);
    const due = dueUnder(parent).filter(({ tendy }) => !going.has(tendy.id));
    if (closed || due.length === 0) return;
    const answer = await send(
      parent,
      offerWords(due.map(({ tendy }) => tendy.name)),
      `idle/${parent}/${restsKey(due.map(({ tendy }) => tendy))}`,
    );
    if (answer.kind === "refused")
      report(
        `telling ${parent} which Tendies have nothing to wait for`,
        new Error(answer.refusal.why),
      );
    await keepOffered(due);
  };

  const offerAll = async (): Promise<void> => {
    const resting = restingIn(data());
    const left = resting.filter((one) => !one.due).map((one) => one.left);
    if (left.length > 0) armed(Math.min(...left));
    const parents = new Set(
      resting.filter((one) => one.due).map((one) => one.parent),
    );
    for (const parent of parents) await offerUnder(parent);
  };

  const looked = (): void => {
    look = null;
    if (looking) return armed(LOOKS_AFTER_MS);
    looking = true;
    own("offering idle Tendies to the Tendy above them", async () => {
      try {
        await offerAll();
      } finally {
        looking = false;
      }
    });
  };

  return {
    observed: () => armed(LOOKS_AFTER_MS),
    close: () => {
      closed = true;
      disarm();
    },
  };
};
