import type { Answer, TendyId } from "../../../../packages/protocol/src/index";
import { tendyRowOf } from "../../../../packages/view/src/fill";
import {
  ARCHIVE_OFFERED_AFTER_MS,
  offersArchive,
  type Data,
  type Tendy,
} from "../../../../packages/view/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";

export const LOOKS_AFTER_MS = 60_000;

export const offerWords = (name: string): string =>
  `${name} has been idle for an hour with nothing to wait for. If its work is done, archive it with garden.end. If not, mail it what comes next. Leave it as it is if you or the person still need it: Tend does not ask again until it has worked again.`;

export type IdleOffersOptions = {
  readonly machine: string;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly data: () => Data;
  readonly goesOn: (tendy: TendyId) => Promise<boolean>;
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>;
  readonly own: (what: string, work: () => Promise<void>) => void;
  readonly report: Report;
};

export type IdleOffers = {
  observed(): void;
  close(): void;
};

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
  send,
  own,
  report,
}: IdleOffersOptions): IdleOffers => {
  const offered = new Map<TendyId, string>();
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

  const restingIn = (seen: Data): readonly Resting[] =>
    seen.tendies.flatMap((tendy) => {
      if (
        tendy.machine !== machine ||
        tendy.parent === null ||
        tendy.state.kind !== "idle" ||
        offered.get(tendy.id) === tendy.activeAt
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

  const offer = async ({ tendy, parent }: Resting): Promise<void> => {
    if (await goesOn(tendy.id)) return;
    offered.set(tendy.id, tendy.activeAt);
    const answer = await send(
      parent,
      offerWords(tendy.name),
      `idle/${tendy.id}/${tendy.activeAt}`,
    );
    if (answer.kind === "refused")
      report(
        `telling ${parent} that ${tendy.id} has nothing to wait for`,
        new Error(answer.refusal.why),
      );
  };

  const offerAll = async (): Promise<void> => {
    const seen = data();
    const here = new Set(seen.tendies.map((tendy) => tendy.id));
    for (const tendy of offered.keys())
      if (!here.has(tendy)) offered.delete(tendy);
    const resting = restingIn(seen);
    const left = resting.filter((one) => !one.due).map((one) => one.left);
    if (left.length > 0) armed(Math.min(...left));
    for (const one of resting) if (one.due && !closed) await offer(one);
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
