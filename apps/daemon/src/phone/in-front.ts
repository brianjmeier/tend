import { HEARD_WAIT_MS } from "../../../../packages/protocol/src/overlay";
import { PHONE_GONE_MS } from "../../../../packages/protocol/src/phone-agent";
import type { Clock } from "../../../../packages/world/src/index";

const OVERDUE_MS = HEARD_WAIT_MS + PHONE_GONE_MS;

export type PhonesInFront = {
  readonly read: (phone: string, line: object, shown: boolean) => boolean;
  readonly ended: (phone: string, line: object) => void;
};

export const phonesInFront = (
  clock: Pick<Clock, "monotonic">,
): PhonesInFront => {
  const fronts = new Map<
    string,
    { readonly line: object; readonly until: number }
  >();
  return {
    read: (phone, line, shown) => {
      const now = clock.monotonic();
      if (shown) fronts.set(phone, { line, until: now + OVERDUE_MS });
      else fronts.delete(phone);
      for (const [one, { until }] of fronts)
        if (until <= now) fronts.delete(one);
      return fronts.size > 0;
    },
    ended: (phone, line) => {
      if (fronts.get(phone)?.line === line) fronts.delete(phone);
    },
  };
};
