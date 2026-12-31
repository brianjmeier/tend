import {
  answersTo,
  routeCandidates,
  legacyLock,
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
  const { providers } = options;
  return {
    current: options.current,
    program: (on) =>
      options.catalog.entries.find((e) => e.name === on.program) ?? null,
    labels: (on) => {
      const lock = legacyLock(
        providerSelection(
          providers.personal && standsAside(providers.personal),
          standsAside(providers.defaults),
        ),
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
      const provider = providers.catalog.find((c) =>
        sameModelAccount(account, c),
      );
      const offer = provider?.offers.find((m) => m.id === model);
      if (!offer || !provider || !offer.efforts.length) return null;
      const names = answersTo(
        on.program,
        offer,
        providers.matches,
        provider.id,
      );
      const selected = providerSelection(
        providers.personal,
        providers.defaults,
      );
      const hit = routeCandidates(
        [provider],
        selected,
        providers.matches,
        providers.families,
      ).find((h) => h.route.model === offer.id);
      if ("routes" in selected)
        return {
          offer,
          stale: !hit,
          choose: (effort) => ({
            routes: selected.routes.map((r, i) =>
              i === hit?.index ? { ...r, effort } : r,
            ),
          }),
        };
      const release = selected.model ?? names[0];
      if (!release) return null;
      return {
        offer,
        stale: selected.model !== null && !hit,
        choose: (effort) => ({
          model: release,
          effort,
          lock: legacyLock(providers.personal),
        }),
      };
    },
  };
};
