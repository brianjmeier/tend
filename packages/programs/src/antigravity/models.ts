import type { World } from "../../../world/src/index";
import { onDaemon, type Vars } from "../environment";
import { fieldsOf, isFields, textOf, type Fields } from "../fields";
import type { ModelOffer, ModelsAnswer } from "../index";
import { lineBytes, lines } from "../lines";
import {
  exitWords,
  frameOf,
  listedOf,
  listModels,
  MODELS_CWD,
  offerOf,
  unavailable,
  unreadable,
  UNSAID,
} from "../models";
import { ACP, DISABLE_TELEMETRY, INITIALIZE } from "./launch";

export const WHO = "Antigravity";

export const MODELS_ARGS = [ACP, DISABLE_TELEMETRY] as const;

const EFFORT_ORDER = ["none", "low", "medium", "high", "xhigh", "max"] as const;

const AUTH_REQUIRED_CODE = -32000;

const INIT_REQUEST = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: INITIALIZE,
});

const NEW_SESSION_REQUEST = JSON.stringify({
  jsonrpc: "2.0",
  id: 2,
  method: "session/new",
  params: { cwd: MODELS_CWD, mcpServers: [] },
});

const isKnownEffort = (value: string): boolean =>
  (EFFORT_ORDER as readonly string[]).includes(value);

const sortEfforts = (efforts: readonly string[]): readonly string[] =>
  [...new Set(efforts)].sort((a, b) => {
    const left = EFFORT_ORDER.indexOf(a as (typeof EFFORT_ORDER)[number]);
    const right = EFFORT_ORDER.indexOf(b as (typeof EFFORT_ORDER)[number]);
    if (left >= 0 && right >= 0) return left - right;
    if (left >= 0) return -1;
    if (right >= 0) return 1;
    return a.localeCompare(b);
  });

const selectOptionsOf = (option: Fields): readonly Fields[] => {
  if (!Array.isArray(option.options)) return [];
  return option.options.flatMap((entry) => {
    const item = fieldsOf(entry);
    if (Array.isArray(item.options)) return item.options.map(fieldsOf);
    return [item];
  });
};

const effortsForFamily = (
  family: string,
  available: readonly Fields[],
  thoughtOptions: readonly string[],
  isCurrent: boolean,
): readonly string[] => {
  const fromIds = available.flatMap((entry) => {
    const id = textOf(entry.modelId);
    if (id === null || !id.startsWith(`${family}-`)) return [];
    const suffix = id.slice(family.length + 1);
    return isKnownEffort(suffix) ? [suffix] : [];
  });
  if (fromIds.length > 0) return sortEfforts(fromIds);
  return isCurrent && thoughtOptions.length > 0
    ? sortEfforts(thoughtOptions)
    : [];
};

const familyFromModelId = (
  modelId: string | null,
  families: readonly string[],
): string | null => {
  if (modelId === null) return null;
  if (families.includes(modelId)) return modelId;
  return (
    families
      .filter(
        (family) =>
          modelId.startsWith(`${family}-`) &&
          isKnownEffort(modelId.slice(family.length + 1)),
      )
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
};

const offersFromConfigOptions = (result: Fields): ModelsAnswer | null => {
  if (!Array.isArray(result.configOptions)) return null;
  const configOptions = result.configOptions.map(fieldsOf);
  const modelConfig = configOptions.find(
    (option) => option.id === "model" && option.type === "select",
  );
  if (modelConfig === undefined) return null;
  const entries = selectOptionsOf(modelConfig);
  if (entries.length === 0) return null;

  const thoughtConfig = configOptions.find(
    (option) =>
      option.category === "thought_level" || option.id === "thought_level",
  );
  const thoughtOptions =
    thoughtConfig === undefined
      ? []
      : selectOptionsOf(thoughtConfig)
          .map((entry) => textOf(entry.value))
          .filter((value): value is string => value !== null);
  const currentThought =
    thoughtConfig === undefined ? null : textOf(thoughtConfig.currentValue);

  const modelsBlock = fieldsOf(result.models);
  const available = Array.isArray(modelsBlock.availableModels)
    ? modelsBlock.availableModels.map(fieldsOf)
    : [];
  const currentFamily =
    textOf(modelConfig.currentValue) ??
    familyFromModelId(
      textOf(modelsBlock.currentModelId),
      entries
        .map((entry) => textOf(entry.value))
        .filter((value): value is string => value !== null),
    );

  const offers: ModelOffer[] = [];
  for (const [index, entry] of entries.entries()) {
    const id = textOf(entry.value);
    if (id === null) return unreadable(WHO, `model ${index + 1} has no value`);
    const name = textOf(entry.name) ?? id;
    const preferred = id === currentFamily;
    const efforts = effortsForFamily(id, available, thoughtOptions, preferred);
    const defaultEffort =
      preferred && currentThought !== null && efforts.includes(currentThought)
        ? currentThought
        : null;
    const offered = offerOf(id, name, efforts, defaultEffort, preferred, {
      ...UNSAID,
      reasoning: efforts.length > 0 ? true : null,
    });
    if (offered.kind === "refused") return unreadable(WHO, offered.why);
    if (offers.some((one) => one.id === offered.offer.id))
      return unreadable(WHO, `it lists ${offered.offer.id} twice`);
    offers.push(offered.offer);
  }
  return listedOf(WHO, offers);
};

const offersFromAvailableModels = (result: Fields): ModelsAnswer | null => {
  const modelsBlock = fieldsOf(result.models);
  if (!Array.isArray(modelsBlock.availableModels)) return null;
  const available = modelsBlock.availableModels.map(fieldsOf);
  const currentModelId = textOf(modelsBlock.currentModelId);
  const offers: ModelOffer[] = [];
  for (const [index, entry] of available.entries()) {
    const id = textOf(entry.modelId);
    if (id === null) return unreadable(WHO, `model ${index + 1} has no id`);
    const name = textOf(entry.name) ?? id;
    const offered = offerOf(id, name, [], null, id === currentModelId, UNSAID);
    if (offered.kind === "refused") return unreadable(WHO, offered.why);
    if (offers.some((one) => one.id === offered.offer.id))
      return unreadable(WHO, `it lists ${offered.offer.id} twice`);
    offers.push(offered.offer);
  }
  return listedOf(WHO, offers);
};

export const offersFromSession = (result: Fields): ModelsAnswer =>
  offersFromConfigOptions(result) ??
  offersFromAvailableModels(result) ??
  unreadable(WHO, "its answer carries no list of models");

const errorAnswer = (error: Fields): ModelsAnswer => {
  const code = typeof error.code === "number" ? error.code : null;
  const message = textOf(error.message) ?? "it gave no reason";
  if (code === AUTH_REQUIRED_CODE)
    return unavailable(
      `${WHO} is not signed in. Run \`agy login\` to sign in.`,
    );
  return unavailable(`${WHO} refused to say its models: ${message}`);
};

export const modelsEnv = (world: Pick<World, "env">): Vars =>
  onDaemon(world.env.vars(), [["AGY_CLI_DISABLE_AUTO_UPDATE", "true"]]);

export const antigravityModels = (
  world: World,
  executable: string,
  signal: AbortSignal,
): Promise<ModelsAnswer> => {
  const command = {
    program: executable,
    args: MODELS_ARGS,
    cwd: MODELS_CWD,
    env: modelsEnv(world),
    stdin: new Uint8Array(),
  };
  return listModels(
    world,
    WHO,
    command,
    signal,
    async (piped, counted, tooMuch) => {
      await piped.input.write(lineBytes(INIT_REQUEST)).catch(() => null);
      let askedSession = false;
      try {
        for await (const line of lines(counted)) {
          const frame = frameOf(line);
          if (isFields(frame) && !Object.hasOwn(frame, "method")) {
            if (frame.id === 1 && !askedSession) {
              if (frame.error !== undefined)
                return errorAnswer(fieldsOf(frame.error));
              askedSession = true;
              await piped.input
                .write(lineBytes(NEW_SESSION_REQUEST))
                .catch(() => null);
            } else if (frame.id === 2) {
              if (frame.error !== undefined)
                return errorAnswer(fieldsOf(frame.error));
              return offersFromSession(fieldsOf(frame.result));
            }
          }
        }
      } catch {
        return unavailable(
          tooMuch()
            ? `${WHO} said more than 1 MiB without listing its models`
            : `${WHO}'s list of models could not be read`,
        );
      }
      return unavailable(
        `${WHO} ended before it listed its models (${exitWords(await piped.group.wait())})`,
      );
    },
  );
};
