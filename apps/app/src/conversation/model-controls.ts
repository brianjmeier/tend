import {
  answersTo,
  providerId,
  providerSelection,
  sameModelAccount,
  OWN_SIGN_IN,
  type ProviderChoice,
  type RunsOn,
  type Effort,
  type ModelOffer,
  type ModelOptions,
} from "../../../../packages/protocol/src/index";
import { providerWords, standsAside } from "../kit/provider-picker";
import type { Picks } from "../kit/route-picker";

export type ModelControls = {
  readonly current: RunsOn | null;
  readonly program: (
    on: RunsOn,
  ) => ModelOptions["catalog"]["entries"][number] | null;
  readonly labels: (on: RunsOn) => {
    provider?: string;
    locked?: string | null;
  };
  readonly effort: (
    on: RunsOn,
    model: string,
  ) => {
    offer: ModelOffer;
    stale: boolean;
    choose: (level: Effort) => ProviderChoice;
  } | null;
};
export const NO_MODEL_CONTROLS: ModelControls = {
  current: null,
  program: () => null,
  labels: () => ({}),
  effort: () => null,
};
const accountOf = (on: RunsOn) => ({
  program: on.program,
  credential: on.credential ?? OWN_SIGN_IN,
});
export const modelControls = (picks: Picks): ModelControls => {
  if (picks.kind !== "read") return NO_MODEL_CONTROLS;
  const options = picks.options;
  const { providers: catalog } = options;
  return {
    current: options.current,
    program: (on) =>
      options.catalog.entries.find((e) => e.name === on.program) ?? null,
    labels: (on) => {
      const { lock } = providerSelection(
        catalog.personal && standsAside(catalog.personal),
        standsAside(catalog.defaults),
      );
      const live = providerWords(options, accountOf(on));
      const fixed = lock ? providerWords(options, lock.account) : null;
      return {
        provider: live.name + (live.metered ? " · Metered" : ""),
        locked: fixed
          ? fixed.name + (fixed.endpoint ? " · " + fixed.endpoint : "")
          : null,
      };
    },
    effort: (on, model) => {
      const account = accountOf(on);
      const connection = catalog.connections.find((c) =>
        sameModelAccount(account, c.account),
      );
      const offer = connection?.offers.find((m) => m.id === model);
      if (!offer || !connection || !offer.efforts.length) return null;
      const names = answersTo(
        on.program,
        offer,
        catalog.matches,
        providerId(options.machine, connection),
      );
      const selected = providerSelection(
        catalog.personal,
        catalog.defaults,
      ).model;
      const release = names.find((name) => name === selected) ?? names[0];
      if (!release) return null;
      return {
        offer,
        stale: selected !== null && selected !== release,
        choose: (effort) => ({
          model: release,
          effort,
          lock: catalog.personal?.lock ?? null,
        }),
      };
    },
  };
};
