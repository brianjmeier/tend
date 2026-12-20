import { ModelId } from "../../protocol/src/index";
import {
  thrownWords,
  type Command,
  type Exit,
  type Piped,
  type World,
} from "../../world/src/index";
import {
  Effort,
  type ModelDetails,
  type ModelOffer,
  type ModelPrice,
  type ModelsAnswer,
} from "./index";
import { lineBytes, lines } from "./lines";

export const MODELS_WITHIN_MS = 15_000;

export const MODELS_BYTES_AT_MOST = 1024 * 1024;

export const MODELS_AT_MOST = 512;

export const MODELS_CWD = "/";

export type Exchange = {
  readonly who: string;
  readonly command: Command;
  readonly asked: readonly string[];
  readonly hear: (line: string) => ModelsAnswer | null;
};

export const unavailable = (why: string): ModelsAnswer => ({
  kind: "unavailable",
  why,
});

export const unreadable = (who: string, why: string): ModelsAnswer =>
  unavailable(`${who}'s list of models does not read: ${why}`);

export const frameOf = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

export const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit status ${exit.code}`;
  if (exit.kind === "signal") return `signal ${exit.signal}`;
  return exit.why;
};

const plainText = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= 200 &&
  !/[\x00-\x1f\x7f]/.test(value);

export type Offered =
  | { readonly kind: "offer"; readonly offer: ModelOffer }
  | { readonly kind: "refused"; readonly why: string };

export const UNSAID: ModelDetails = {
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
};

const PRICE_AT_MOST = 1_000_000;

const TOKENS_AT_MOST = 1_000_000_000;

const rate = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= PRICE_AT_MOST;

export const priceOf = (cost: unknown): ModelPrice | null => {
  if (typeof cost !== "object" || cost === null) return null;
  const { input, output } = cost as Record<string, unknown>;
  return rate(input) && rate(output) ? { input, output } : null;
};

export const tokensOf = (value: unknown): number | null =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= TOKENS_AT_MOST
    ? value
    : null;

export const yesNoOf = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null;

export const imagesOf = (input: unknown): boolean | null => {
  if (
    !Array.isArray(input) ||
    !input.includes("text") ||
    !input.every((kind) => kind === "text" || kind === "image")
  )
    return null;
  return input.includes("image");
};

export const routeThrough = (value: string): string | null => {
  const slash = value.lastIndexOf("/");
  return slash > 0 ? value.slice(0, slash) : null;
};

export const offerOf = (
  id: string,
  name: unknown,
  efforts: readonly unknown[],
  defaultEffort: unknown,
  preferred: boolean,
  details: ModelDetails,
): Offered => {
  const model = ModelId.parse(id);
  if (model.kind === "refused")
    return {
      kind: "refused",
      why: `${JSON.stringify(id)} is not a model id Tend can name`,
    };
  if (!plainText(name))
    return { kind: "refused", why: `the model ${id} has no name` };
  const levels: Effort[] = [];
  for (const level of efforts) {
    const read = typeof level === "string" ? Effort.parse(level) : null;
    if (read === null || read.kind === "refused")
      return {
        kind: "refused",
        why: `the model ${id} names an effort level ${JSON.stringify(level)} Tend cannot name`,
      };
    if (!levels.includes(read.id)) levels.push(read.id);
  }
  const chosen = levels.find((level) => level === defaultEffort) ?? null;
  return {
    kind: "offer",
    offer: {
      id: model.id,
      name,
      efforts: levels,
      defaultEffort: chosen,
      preferred,
      ...details,
    },
  };
};

export const listedOf = (
  who: string,
  offers: readonly ModelOffer[],
): ModelsAnswer => {
  if (offers.length === 0) return unavailable(`${who} listed no models`);
  if (offers.length > MODELS_AT_MOST)
    return unavailable(
      `${who} listed ${offers.length} models, more than the ${MODELS_AT_MOST} Tend keeps`,
    );
  return { kind: "listed", models: offers };
};

export type Listen = (
  piped: Piped,
  counted: ReadableStream<Uint8Array>,
  tooMuch: () => boolean,
) => Promise<ModelsAnswer>;

export const listModels = async (
  world: World,
  who: string,
  command: Command,
  signal: AbortSignal,
  listen: Listen,
): Promise<ModelsAnswer> => {
  const cancelledWords = `the ask for ${who}'s models was cancelled`;
  if (signal.aborted) return unavailable(cancelledWords);
  const started = await world.processes.pipe(command);
  if (started.kind === "not-found")
    return unavailable(`${who} is not at ${started.program}`);
  if (started.kind === "denied")
    return unavailable(`${who} at ${started.program} may not be run`);
  if (started.kind === "other")
    return unavailable(`${who} did not start: ${started.why}`);
  const { piped } = started;
  let read = 0;
  const counted = piped.output.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        read += chunk.length;
        if (read > MODELS_BYTES_AT_MOST)
          controller.error(
            new Error(`more than ${MODELS_BYTES_AT_MOST} bytes`),
          );
        else controller.enqueue(chunk);
      },
    }),
  );
  const over = new AbortController();
  const late = new Promise<ModelsAnswer>((resolve) => {
    const handle = world.clock.setTimeout(
      () =>
        resolve(
          unavailable(
            `${who} did not list its models within ${MODELS_WITHIN_MS / 1000} s`,
          ),
        ),
      MODELS_WITHIN_MS,
    );
    over.signal.addEventListener(
      "abort",
      () => world.clock.clearTimeout(handle),
      { once: true },
    );
  });
  const cancelled = new Promise<ModelsAnswer>((resolve) => {
    const cancel = (): void => resolve(unavailable(cancelledWords));
    if (signal.aborted) cancel();
    signal.addEventListener("abort", cancel, {
      once: true,
      signal: over.signal,
    });
  });
  try {
    return await Promise.race([
      listen(piped, counted, () => read > MODELS_BYTES_AT_MOST),
      late,
      cancelled,
    ]);
  } finally {
    over.abort();
    await piped.input.close().catch(() => null);
    await piped.group.kill();
  }
};

const heard = async (
  piped: Piped,
  counted: ReadableStream<Uint8Array>,
  tooMuch: () => boolean,
  exchange: Exchange,
): Promise<ModelsAnswer> => {
  for (const line of exchange.asked)
    await piped.input.write(lineBytes(line)).catch(() => null);
  try {
    for await (const line of lines(counted)) {
      const answer = exchange.hear(line);
      if (answer !== null) return answer;
    }
  } catch (error) {
    if (tooMuch())
      return unavailable(
        `${exchange.who} said more than 1 MiB without listing its models`,
      );
    return unavailable(
      `${exchange.who}'s answer could not be read: ${thrownWords(error)}`,
    );
  }
  return unavailable(
    `${exchange.who} ended before it listed its models (${exitWords(await piped.group.wait())})`,
  );
};

export const exchanged = (
  world: World,
  exchange: Exchange,
  signal: AbortSignal,
): Promise<ModelsAnswer> =>
  listModels(
    world,
    exchange.who,
    exchange.command,
    signal,
    (piped, counted, tooMuch) => heard(piped, counted, tooMuch, exchange),
  );
