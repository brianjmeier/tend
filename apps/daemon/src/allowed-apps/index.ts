import {
  decodeWith,
  movedSinceRead,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  allowedApp,
  allowedApps,
  isSameYes,
  isStanding,
  type AllowedApp,
} from "../../../../packages/tend/src/allowed-apps";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { TendyLookup } from "../../../../packages/tend/src/ports";
import type { Settings } from "../settings/index";
import { OVERLAY_ALLOWED, valueOf } from "../settings/tend";

type AllowedAppsOptions = {
  readonly lookup: Pick<TendyLookup, "ended" | "get" | "now">;
  readonly settings: Pick<Settings, "add" | "here" | "writeAll">;
};

export type AllowedApps = {
  /** Keeps the person's yes, for as long as the garden it is for stands where it stood. */
  allow(app: AllowedApp): Promise<Answer>;
  /** Takes back what was allowed to gardens that have ended or moved. */
  giveBack(): Promise<void>;
};

const gardenGoneWords = (app: AllowedApp): string =>
  `${app.in} has ended or moved since this was asked, so nothing was allowed.`;

export const openAllowedApps = ({
  lookup,
  settings,
}: AllowedAppsOptions): AllowedApps => {
  const kept = (): Json => valueOf(settings.here(OVERLAY_ALLOWED));

  // One this machine only cannot see now keeps it, unused.
  const isOver = (one: AllowedApp): boolean =>
    lookup.get(one.garden) === null
      ? lookup.ended(one.garden)
      : !isStanding(lookup.now(), one);

  const giveBack = async (): Promise<void> => {
    const was = kept();
    if (!Array.isArray(was)) return;
    // One that does not read stays for the person to remove.
    const value = was.filter((item) => {
      const read = decodeWith(allowedApp, item);
      return read.kind === "refused" || !isOver(read.value);
    });
    if (value.length === was.length) return;
    await settings.writeAll(
      { kind: "machine" },
      [{ id: OVERLAY_ALLOWED, value, was }],
      movedSinceRead,
    );
  };

  return {
    allow: async (app) => {
      if (!isStanding(lookup.now(), app))
        return refused("gone", gardenGoneWords(app));
      const read = decodeWith(allowedApps, kept());
      if (
        read.kind === "decoded" &&
        read.value.some((one) => isSameYes(one, app))
      )
        return done("written", OVERLAY_ALLOWED);
      const added = await settings.add(
        { kind: "machine" },
        OVERLAY_ALLOWED,
        app as unknown as Json,
      );
      if (added.kind === "refused" || isStanding(lookup.now(), app))
        return added;
      // It ended while its yes was written, which no change of the roster would show again.
      await giveBack();
      return refused("gone", gardenGoneWords(app));
    },
    giveBack,
  };
};
