import { PINS, pinnedIn } from "../../apps/channel/src/pins";
import type { Files } from "../../packages/world/src/index";
import { realWorld } from "../../packages/world/src/real";
import type { HomeRequest, HomeRequests } from "./requests";

export const USAGE =
  "bun tooling/release/requests-beside.ts <absolute source folder> <absolute build folder>";

export const BEFORE = `${import.meta.dir}/requests-before.ts`;

export const BEFORE_VERSIONS = ["0.0.8", "0.0.9", "0.0.10"] as const;

export const RENDERED = "requests.json";

export const sourceRequests = (source: string): string =>
  `${source}/tooling/release/requests.ts`;

type Refused = { readonly kind: "refused"; readonly why: string };

const refused = (why: string): Refused => ({ kind: "refused", why });

type Readable = Pick<Files, "kind" | "read">;

export const versionOf = async (
  files: Readable,
  source: string,
): Promise<string | null> => {
  const pin = PINS[0]!;
  const path = `${source}/${pin.path}`;
  if ((await files.kind(path)).kind !== "file") return null;
  return pinnedIn(pin, new TextDecoder().decode(await files.read(path)));
};

export type Chosen =
  | {
      readonly kind: "chosen";
      readonly module: string;
      readonly version: string;
    }
  | Refused;

export const requestsOf = async (
  files: Readable,
  source: string,
): Promise<Chosen> => {
  const version = await versionOf(files, source);
  if (version === null)
    return refused(`${source} pins no Tend version in ${PINS[0]!.path}`);
  if ((await files.kind(sourceRequests(source))).kind === "file")
    return { kind: "chosen", module: sourceRequests(source), version };
  if ((BEFORE_VERSIONS as readonly string[]).includes(version))
    return { kind: "chosen", module: BEFORE, version };
  return refused(
    `Tend ${version} at ${source} carries no tooling/release/requests.ts, and requests-before.ts speaks only for Tend ${BEFORE_VERSIONS.join(", ")}`,
  );
};

type Asked<Name extends keyof HomeRequests> = Parameters<HomeRequests[Name]>[0];

export const PARAMS: {
  readonly [Name in keyof HomeRequests]: readonly (keyof Asked<Name> &
    string)[];
} = {
  tendies: [],
  startHome: ["machine"],
  programs: ["tendy", "executable"],
  ladders: ["tendy"],
  links: [],
  write: ["tendy", "id", "value"],
  writeHere: ["id", "value"],
  yours: ["machine"],
  start: ["parent", "machine"],
  say: ["tendy", "words", "id"],
  transcript: ["tendy"],
  keep: ["key", "value"],
  kept: ["key"],
};

export const NAMES = Object.keys(PARAMS) as (keyof HomeRequests)[];

export type Rendered = {
  readonly params: readonly string[];
  readonly procedure: string;
  readonly input: unknown;
};

export type Rendering = {
  readonly version: string;
  readonly requests: Readonly<Record<string, Rendered>>;
};

export const slot = (param: string): string => `{{${param}}}`;

const isRecord = (raw: unknown): raw is Readonly<Record<string, unknown>> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);

const isRendered = (raw: unknown): raw is Rendered =>
  isRecord(raw) &&
  Array.isArray(raw.params) &&
  raw.params.every((one) => typeof one === "string") &&
  typeof raw.procedure === "string" &&
  "input" in raw;

type Ask = (asked: Readonly<Record<string, unknown>>) => HomeRequest;

const isAsk = (raw: unknown): raw is Ask => typeof raw === "function";

export const rendered = (
  offered: Readonly<Record<string, unknown>>,
  version: string,
): { readonly kind: "rendered"; readonly rendering: Rendering } | Refused => {
  const asks = new Map(
    NAMES.flatMap((name) => {
      const one = offered[name];
      return isAsk(one) ? [[name, one] as const] : [];
    }),
  );
  const missing = NAMES.filter((name) => !asks.has(name));
  if (missing.length > 0)
    return refused(
      `Tend ${version}'s requests offer no ${missing.join(", ")}, which a gate asks the Home of that build`,
    );
  return {
    kind: "rendered",
    rendering: {
      version,
      requests: Object.fromEntries(
        NAMES.map((name) => {
          const params = PARAMS[name];
          const request = asks.get(name)!(
            Object.fromEntries(params.map((param) => [param, slot(param)])),
          );
          return [
            name,
            { params, procedure: request.procedure, input: request.input },
          ];
        }),
      ),
    },
  };
};

const WHOLE = /^\{\{([a-zA-Z]+)\}\}$/;

const INSIDE = /\{\{([a-zA-Z]+)\}\}/g;

const sameNames = (one: readonly string[], other: readonly string[]): boolean =>
  JSON.stringify([...one].sort()) === JSON.stringify([...other].sort());

const filled = (
  value: unknown,
  values: Readonly<Record<string, unknown>>,
): unknown => {
  const valueOf = (name: string): unknown => {
    if (!(name in values)) throw new Error(`no value for ${slot(name)}`);
    return values[name];
  };
  if (typeof value === "string") {
    const whole = WHOLE.exec(value);
    if (whole !== null) return valueOf(whole[1]!);
    return value.replace(INSIDE, (_, name: string) => {
      const one = valueOf(name);
      if (typeof one !== "string")
        throw new Error(
          `${slot(name)} sits inside text, and its value ${JSON.stringify(one)} is no text`,
        );
      return one;
    });
  }
  if (Array.isArray(value)) return value.map((one) => filled(one, values));
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, filled(one, values)]),
    );
  return value;
};

export const fillIn = (
  name: string,
  one: Rendered,
  values: Readonly<Record<string, unknown>>,
): HomeRequest => {
  if (!sameNames(Object.keys(values), one.params))
    throw new Error(
      `${name} takes ${[...one.params].sort().join(", ")}, and was given ${Object.keys(values).sort().join(", ")}`,
    );
  return { procedure: one.procedure, input: filled(one.input, values) };
};

export type Read =
  | {
      readonly kind: "read";
      readonly version: string;
      readonly requests: HomeRequests;
    }
  | Refused;

export const readRendered = (raw: unknown, where: string): Read => {
  if (
    !isRecord(raw) ||
    typeof raw.version !== "string" ||
    !isRecord(raw.requests)
  )
    return refused(`${where} is no rendering of the requests a Home reads`);
  const { version, requests: offered } = raw;
  const read = new Map(
    NAMES.flatMap((name) => {
      const one = offered[name];
      return isRendered(one) && sameNames(one.params, PARAMS[name])
        ? [[name, one] as const]
        : [];
    }),
  );
  const missing = NAMES.filter((name) => !read.has(name));
  if (missing.length > 0)
    return refused(
      `${where} (Tend ${version}) offers no ${missing.join(", ")} in the words a gate asks`,
    );
  const ask =
    (name: keyof HomeRequests): Ask =>
    (values) =>
      fillIn(name, read.get(name)!, values);
  const requests: HomeRequests = {
    tendies: ask("tendies"),
    startHome: ask("startHome"),
    programs: ask("programs"),
    ladders: ask("ladders"),
    links: ask("links"),
    write: ask("write"),
    writeHere: ask("writeHere"),
    yours: ask("yours"),
    start: ask("start"),
    say: ask("say"),
    transcript: ask("transcript"),
    keep: ask("keep"),
    kept: ask("kept"),
  };
  return { kind: "read", version, requests };
};

export const requestsIn = async (
  files: Readable,
  build: string,
): Promise<Read> => {
  const path = `${build}/${RENDERED}`;
  if ((await files.kind(path)).kind !== "file")
    return refused(
      `${build} carries no ${RENDERED}, the requests its Home reads`,
    );
  try {
    return readRendered(
      JSON.parse(new TextDecoder().decode(await files.read(path))),
      path,
    );
  } catch (error) {
    return refused(`${path} is no JSON: ${String(error)}`);
  }
};

export const render = async (
  files: Readable,
  source: string,
): Promise<
  { readonly kind: "rendered"; readonly rendering: Rendering } | Refused
> => {
  const chosen = await requestsOf(files, source);
  if (chosen.kind === "refused") return chosen;
  const { HOME_REQUESTS: offered } = (await import(chosen.module)) as {
    readonly HOME_REQUESTS: unknown;
  };
  if (!isRecord(offered))
    return refused(`${chosen.module} exports no HOME_REQUESTS`);
  return rendered(offered, chosen.version);
};

if (import.meta.main) {
  const [source, build, ...rest] = process.argv.slice(2);
  if (source === undefined || build === undefined || rest.length > 0) {
    console.error(USAGE);
    process.exit(2);
  }
  const files = realWorld().files;
  const made = await render(files, source);
  if (made.kind === "refused") {
    console.error(`requests-beside: ${made.why}`);
    process.exit(1);
  }
  await files.writeAtomic(
    `${build}/${RENDERED}`,
    new TextEncoder().encode(`${JSON.stringify(made.rendering, null, 2)}\n`),
  );
}
