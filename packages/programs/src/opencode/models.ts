import type { World } from "../../../world/src/index";
import type { Vars } from "../environment";
import { isFields } from "../fields";
import type { ModelOffer, ModelsAnswer } from "../index";
import { lines } from "../lines";
import {
  exitWords,
  listedOf,
  listModels,
  MODELS_CWD,
  MODELS_WITHIN_MS,
  offerOf,
  routeThrough,
  unavailable,
  unreadable,
  UNSAID,
} from "../models";
import {
  generationOf,
  UNKNOWN,
  VERSION_ARGS,
  type Generation,
} from "./generation";
import { personsLayer } from "./launch";

export const WHO = "OpenCode";

const MODEL_ID = /^[^/\s]+\/\S+$/;

export const chosenModel = (raw: string | null): string | null => {
  const person = personsLayer(raw);
  if (person.kind !== "layer") return null;
  const model = person.layer.model;
  if (typeof model === "string" && MODEL_ID.test(model)) return model;
  if (
    isFields(model) &&
    typeof model.providerID === "string" &&
    typeof model.model === "string"
  ) {
    const joined = `${model.providerID}/${model.model}`;
    return MODEL_ID.test(joined) ? joined : null;
  }
  return null;
};

export const offersOf = (
  said: readonly string[],
  chosen: string | null,
): ModelsAnswer => {
  const offers: ModelOffer[] = [];
  for (const [at, line] of said
    .map((one) => one.trim())
    .filter((one) => one !== "")
    .entries()) {
    if (!MODEL_ID.test(line))
      return unreadable(WHO, `line ${at + 1} is not a provider/model`);
    if (offers.some((one) => one.id === line))
      return unreadable(WHO, `${WHO} listed ${line} twice`);
    const made = offerOf(line, line, [], null, line === chosen, {
      ...UNSAID,
      route: routeThrough(line),
    });
    if (made.kind === "refused") return unreadable(WHO, made.why);
    offers.push(made.offer);
  }
  return listedOf(WHO, offers);
};

type Probed =
  | { readonly kind: "generation"; readonly generation: Generation }
  | { readonly kind: "unavailable"; readonly answer: ModelsAnswer };

const probeGeneration = async (
  world: World,
  executable: string,
  env: Vars,
  signal: AbortSignal,
): Promise<Probed> => {
  const cancelledWords = `the ask for ${WHO}'s models was cancelled`;
  if (signal.aborted)
    return { kind: "unavailable", answer: unavailable(cancelledWords) };
  const started = await world.processes.pipe({
    program: executable,
    args: VERSION_ARGS,
    cwd: MODELS_CWD,
    env,
    stdin: new Uint8Array(),
  });
  if (started.kind === "not-found")
    return {
      kind: "unavailable",
      answer: unavailable(`${WHO} is not at ${started.program}`),
    };
  if (started.kind === "denied")
    return {
      kind: "unavailable",
      answer: unavailable(`${WHO} at ${started.program} may not be run`),
    };
  if (started.kind === "other")
    return {
      kind: "unavailable",
      answer: unavailable(`${WHO} did not start: ${started.why}`),
    };
  const { piped } = started;
  const over = new AbortController();
  const late = new Promise<Probed>((resolve) => {
    const handle = world.clock.setTimeout(
      () =>
        resolve({
          kind: "unavailable",
          answer: unavailable(
            `${WHO} did not list its models within ${MODELS_WITHIN_MS / 1000} s`,
          ),
        }),
      MODELS_WITHIN_MS,
    );
    over.signal.addEventListener(
      "abort",
      () => world.clock.clearTimeout(handle),
      { once: true },
    );
  });
  const cancelled = new Promise<Probed>((resolve) => {
    const cancel = (): void =>
      resolve({ kind: "unavailable", answer: unavailable(cancelledWords) });
    if (signal.aborted) cancel();
    signal.addEventListener("abort", cancel, {
      once: true,
      signal: over.signal,
    });
  });
  const readVersion = async (): Promise<Probed> => {
    let first = "";
    try {
      for await (const line of lines(piped.output)) {
        if (first === "" && line.trim() !== "") first = line;
      }
    } catch {
      return { kind: "generation", generation: UNKNOWN };
    }
    const exit = await piped.group.wait();
    if (exit.kind !== "code" || exit.code !== 0)
      return { kind: "generation", generation: UNKNOWN };
    return { kind: "generation", generation: generationOf(first) };
  };
  try {
    return await Promise.race([readVersion(), late, cancelled]);
  } finally {
    over.abort();
    await piped.input.close().catch(() => null);
    await piped.group.kill();
  }
};

export const opencodeModels = async (
  world: World,
  executable: string,
  env: Vars,
  chosen: string | null,
  signal: AbortSignal,
): Promise<ModelsAnswer> => {
  const probed = await probeGeneration(world, executable, env, signal);
  if (probed.kind === "unavailable") return probed.answer;
  const command = {
    program: executable,
    args: probed.generation.modelsArgs,
    cwd: MODELS_CWD,
    env,
    stdin: new Uint8Array(),
  };
  return listModels(
    world,
    WHO,
    command,
    signal,
    async (piped, counted, tooMuch) => {
      const said: string[] = [];
      try {
        for await (const line of lines(counted)) said.push(line);
      } catch {
        return unavailable(
          tooMuch()
            ? `${WHO} said more than 1 MiB without listing its models`
            : `${WHO}'s list of models could not be read`,
        );
      }
      const exit = await piped.group.wait();
      if (exit.kind !== "code" || exit.code !== 0)
        return unavailable(
          `${WHO} did not list its models (${exitWords(exit)})`,
        );
      return offersOf(said, chosen);
    },
  );
};
