import { isRecord } from "../../../protocol/src/index";
import type { ModelOffer, ModelsAnswer } from "../index";
import {
  frameOf,
  listedOf,
  offerOf,
  unavailable,
  unreadable,
  UNSAID,
} from "../models";

export const MODELS_REQUEST = "tend-models";

export const PREFERRED = "default";

export const MODELS_ARGS = [
  "-p",
  "--safe-mode",
  "--no-session-persistence",
  "--input-format",
  "stream-json",
  "--output-format",
  "stream-json",
  "--verbose",
] as const;

export const modelsAsked = (): string =>
  JSON.stringify({
    type: "control_request",
    request_id: MODELS_REQUEST,
    request: { subtype: "initialize" },
  });

export const WHO = "Claude Code";

const offersOf = (models: unknown): ModelsAnswer => {
  if (!Array.isArray(models))
    return unreadable(WHO, "its answer carries no list of models");
  const offers: ModelOffer[] = [];
  for (const [index, model] of models.entries()) {
    if (!isRecord(model) || typeof model.value !== "string")
      return unreadable(WHO, `model ${index + 1} has no value`);
    const levels =
      model.supportsEffort === true &&
      Array.isArray(model.supportedEffortLevels)
        ? model.supportedEffortLevels
        : [];
    const offered = offerOf(
      model.value,
      model.displayName,
      levels,
      null,
      model.value === PREFERRED,
      UNSAID,
    );
    if (offered.kind === "refused") return unreadable(WHO, offered.why);
    if (offers.some((one) => one.id === offered.offer.id))
      return unreadable(WHO, `it lists ${offered.offer.id} twice`);
    offers.push(offered.offer);
  }
  return listedOf(WHO, offers);
};

export const heardModels = (line: string): ModelsAnswer | null => {
  const frame = frameOf(line);
  if (
    !isRecord(frame) ||
    frame.type !== "control_response" ||
    !isRecord(frame.response)
  )
    return null;
  const envelope = frame.response;
  if (envelope.request_id !== MODELS_REQUEST) return null;
  if (envelope.subtype !== "success")
    return unavailable(
      `${WHO} refused to say its models: ${typeof envelope.error === "string" ? envelope.error : "it gave no reason"}`,
    );
  if (!isRecord(envelope.response))
    return unreadable(WHO, "its answer carries nothing");
  return offersOf(envelope.response.models);
};
