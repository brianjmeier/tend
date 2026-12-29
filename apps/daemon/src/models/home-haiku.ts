import {
  ModelId,
  OWN_SIGN_IN,
  type Answer,
  type HomeHaiku,
  type KeptModels,
  type KeptProgram,
  type LadderStep,
  type Picked,
  type PinnedOn,
  type ProgramName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { matchModelOffer } from "../../../../packages/protocol/src/model-match";
import type { AdapterKind } from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";

export const HAIKU = ModelId.spelled("haiku");

const CLAUDE_CODE: AdapterKind = "claude-code";

const NO_HOME = "There is no Home on this machine yet.";

type Selection = Extract<PinnedOn, { kind: "choice" | "route" }>;
type Found = Selection | { readonly kind: "none"; readonly why: string };

export type HomeOnHaiku = {
  seen(): HomeHaiku;
  put(on: boolean): Promise<Answer>;
};

export const homeOnHaiku = ({
  home: homeNow,
  here,
  programs,
  lockedModel,
  steps,
  refuses,
  models,
  laidOver,
  layOver,
  takeOff,
}: {
  readonly home: () => TendyId | null;
  readonly here: () => string;
  readonly programs: (
    home: TendyId,
  ) => readonly Pick<KeptProgram, "name" | "kind">[];
  readonly lockedModel: (home: TendyId, model: ModelId) => Found | null;
  readonly steps: (home: TendyId) => readonly LadderStep[];
  readonly refuses: (home: TendyId, picked: Picked) => string | null;
  readonly models: (home: TendyId, program: ProgramName) => KeptModels | null;
  readonly laidOver: (home: TendyId) => boolean;
  readonly layOver: (home: TendyId, on: Selection) => Promise<Answer>;
  readonly takeOff: (home: TendyId) => Promise<Answer>;
}): HomeOnHaiku => {
  const unoffered = (home: TendyId, program: ProgramName): string | null => {
    const kept = models(home, program);
    if (kept === null) return null;
    if (kept.listed === null)
      return kept.failed === null
        ? null
        : `Claude Code on ${here()} has not said which models it runs: ${kept.failed.why}`;
    return matchModelOffer(
      { kind: "model", model: HAIKU },
      null,
      kept.listed.models,
    ) === null
      ? `Claude Code on ${here()} offers no Haiku model.`
      : null;
  };

  const found = (home: TendyId): Found => {
    const locked = lockedModel(home, HAIKU);
    if (locked) return locked;
    const claudes = programs(home).filter((one) => one.kind === CLAUDE_CODE);
    const walked = steps(home).filter((step) =>
      claudes.some((one) => one.name === step.program),
    );
    const accounts = [
      ...(["now", "free"] as const).flatMap((state) =>
        walked.filter((step) => step.state === state),
      ),
      ...claudes.map((one) => ({ program: one.name, credential: OWN_SIGN_IN })),
    ];
    const whys: string[] = [];
    for (const { program, credential } of accounts) {
      const picked = { program, credential, model: HAIKU, effort: null };
      const why = unoffered(home, program) ?? refuses(home, picked);
      if (why === null) return { kind: "route", route: picked };
      whys.push(why);
    }
    return {
      kind: "none",
      why:
        whys[0] ??
        `Claude Code is not set up on ${here()}, where Home runs. Add it under Programs to run Home on Haiku.`,
    };
  };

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
          : layOver(home, at);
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
};
