import { isRecord } from "../../../protocol/src/index";
import type { ModelOffer, ModelsAnswer } from "../index";
import {
  frameOf,
  imagesOf,
  listedOf,
  offerOf,
  priceOf,
  routeThrough,
  tokensOf,
  unavailable,
  unreadable,
  yesNoOf,
} from "../models";

export const STATE_REQUEST = "tend-models-state";

export const LIST_REQUEST = "tend-models-list";

export const MODELS_ARGS = [
  "--mode",
  "rpc",
  "--no-session",
  "--no-context-files",
  "--no-skills",
] as const;

export const modelsAsked = (): readonly string[] => [
  JSON.stringify({ type: "get_state", id: STATE_REQUEST }),
  JSON.stringify({ type: "get_available_models", id: LIST_REQUEST }),
];

const REASONING_LEVELS = ["off", "minimal", "low", "medium", "high"] as const;

const TOP_LEVELS = ["xhigh", "max"] as const;

export const WHO = "Pi";

const offered =
  (map: Record<string, unknown>, unmapped: boolean) =>
  (level: string): boolean =>
    Object.hasOwn(map, level) ? map[level] !== null : unmapped;

const levelsOf = (model: Record<string, unknown>): readonly string[] => {
  if (model.reasoning !== true) return [];
  const map = isRecord(model.thinkingLevelMap) ? model.thinkingLevelMap : {};
  return [
    ...REASONING_LEVELS.filter(offered(map, true)),
    ...TOP_LEVELS.filter(offered(map, false)),
  ];
};

const routeOf = (model: unknown): string | null =>
  isRecord(model) &&
  typeof model.provider === "string" &&
  typeof model.id === "string"
    ? `${model.provider}/${model.id}`
    : null;

const offersOf = (
  state: Record<string, unknown>,
  listed: unknown,
): ModelsAnswer => {
  const models = isRecord(listed) ? listed.models : undefined;
  if (!Array.isArray(models))
    return unreadable(WHO, "its answer carries no list of models");
  const current = routeOf(state.model);
  const offers: ModelOffer[] = [];
  for (const [index, model] of models.entries()) {
    const route = routeOf(model);
    if (route === null || !isRecord(model))
      return unreadable(WHO, `model ${index + 1} has no provider and id`);
    const details = {
      route: routeThrough(route),
      price: priceOf(model.cost),
      context: tokensOf(model.contextWindow),
      output: tokensOf(model.maxTokens),
      reasoning: yesNoOf(model.reasoning),
      images: imagesOf(model.input),
    };
    const offered = offerOf(
      route,
      model.name,
      levelsOf(model),
      state.thinkingLevel,
      route === current,
      details,
    );
    if (offered.kind === "refused") return unreadable(WHO, offered.why);
    if (!offers.some((one) => one.id === offered.offer.id))
      offers.push(offered.offer);
  }
  return listedOf(WHO, offers);
};

const COMMANDS: Readonly<Record<string, string>> = {
  [STATE_REQUEST]: "get_state",
  [LIST_REQUEST]: "get_available_models",
};

export const hearing = (): ((line: string) => ModelsAnswer | null) => {
  const data = new Map<string, unknown>();
  return (line) => {
    const frame = frameOf(line);
    if (
      !isRecord(frame) ||
      frame.type !== "response" ||
      typeof frame.id !== "string" ||
      !Object.hasOwn(COMMANDS, frame.id)
    )
      return null;
    if (frame.success !== true)
      return unavailable(
        `${WHO} refused ${COMMANDS[frame.id]}: ${typeof frame.error === "string" ? frame.error : "it gave no reason"}`,
      );
    data.set(frame.id, frame.data);
    const state = data.get(STATE_REQUEST);
    if (!data.has(LIST_REQUEST) || state === undefined) return null;
    return isRecord(state)
      ? offersOf(state, data.get(LIST_REQUEST))
      : unreadable(WHO, "its state is not a record");
  };
};
