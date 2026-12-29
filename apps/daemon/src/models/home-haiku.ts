import {
  modelIdentity,
  providerId,
  providerSelection,
  connectionOffer,
  ModelId,
  type Answer,
  type HomeHaiku,
  type ProviderView,
  type ProviderChoice,
  type ProgramName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { matchModelOffer } from "../../../../packages/protocol/src/model-match";
import { done, refused } from "../../../../packages/tend/src/answers";
const HAIKU = ModelId.spelled("haiku");
const NO_HOME = "There is no Home on this machine yet.";
type Catalog = {
  machine: string;
  providers: ProviderView;
  claude: (program: ProgramName) => boolean;
};
type Found =
  | { kind: "found"; choice: ProviderChoice }
  | { kind: "none"; why: string };
export type HomeOnHaiku = {
  seen(): HomeHaiku;
  put(on: boolean): Promise<Answer>;
};

function findHaiku(
  { machine, providers, claude }: Catalog,
  here: string,
): Found {
  const { personal, defaults, matches } = providers;
  const { lock } = providerSelection(personal, defaults);
  const connections = providers.connections.filter((c) =>
    claude(c.account.program),
  );
  for (const connection of connections) {
    const offer = matchModelOffer(
      { kind: "model", model: HAIKU },
      null,
      connection.offers,
    )?.offer;
    if (!offer) continue;
    const model = modelIdentity(
      connection.account.program,
      offer,
      matches,
      providerId(machine, connection),
    );
    if (
      connectionOffer(
        connection,
        machine,
        { model, effort: null, lock },
        matches,
      )
    )
      return {
        kind: "found",
        choice: { model, effort: null, lock: personal?.lock ?? null },
      };
  }
  if (lock)
    return {
      kind: "none",
      why: "The locked provider cannot run Home on Haiku.",
    };
  return {
    kind: "none",
    why: connections.length
      ? `Claude Code on ${here} offers no Haiku model.`
      : `Claude Code is not set up on ${here}, where Home runs. Add it under Programs and models to run Home on Haiku.`,
  };
}
export function homeOnHaiku({
  home: homeNow,
  here,
  catalog,
  laidOver,
  layOver,
  takeOff,
}: {
  readonly home: () => TendyId | null;
  readonly here: () => string;
  readonly catalog: (home: TendyId) => Catalog;
  readonly laidOver: (home: TendyId) => boolean;
  readonly layOver: (home: TendyId, choice: ProviderChoice) => Promise<Answer>;
  readonly takeOff: (home: TendyId) => Promise<Answer>;
}): HomeOnHaiku {
  const found = (home: TendyId) => findHaiku(catalog(home), here());
  return {
    seen: () => {
      const home = homeNow();
      if (home === null) return { on: false, why: NO_HOME };
      if (laidOver(home)) return { on: true, why: null };
      const at = found(home);
      return { on: false, why: at.kind === "none" ? at.why : null };
    },
    put: async (on) => {
      const home = homeNow();
      if (home === null) return refused("unreachable", NO_HOME);
      if (on === laidOver(home)) return done("on", on);
      if (on) {
        const at = found(home);
        return at.kind === "none"
          ? refused("invalid", at.why)
          : layOver(home, at.choice);
      }
      const back = await takeOff(home);
      return back.kind === "refused"
        ? refused(
            "invalid",
            `Home stays on Haiku, as what it ran on before cannot be used. ${back.refusal.why} Pick another model in Home's chat instead.`,
          )
        : back;
    },
  };
}
