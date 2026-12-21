import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { RELAY_MAIN, relayFilesIn } from "../../pack/src/relay";

const RELAY = resolve(import.meta.dir, "..");
const REPOSITORY = resolve(RELAY, "../..");

type Rule = { readonly include: boolean; readonly glob: Bun.Glob };

const recipe = async (): Promise<readonly string[]> =>
  (await Bun.file(resolve(RELAY, "Dockerfile")).text())
    .split("\n")
    .map((line) => line.trim());

const rules = async (): Promise<readonly Rule[]> =>
  (await Bun.file(resolve(RELAY, "Dockerfile.dockerignore")).text())
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => ({
      include: line.startsWith("!"),
      glob: new Bun.Glob(line.replace(/^!/, "")),
    }));

const sent = (path: string, kept: readonly Rule[]): boolean =>
  kept.reduce(
    (include, rule) => (rule.glob.match(path) ? rule.include : include),
    true,
  );

const copied = (
  lines: readonly string[],
): readonly (readonly [string, string])[] =>
  lines
    .filter(
      (line) => line.startsWith("COPY ") && !line.startsWith("COPY --from="),
    )
    .map((line) => {
      const [source, destination] = line
        .slice("COPY ".length)
        .trim()
        .split(/\s+/);
      return [source!, destination!] as const;
    });

const held = async (): Promise<ReadonlySet<string>> => {
  const kept = await rules();
  const sources = copied(await recipe()).map(([source]) => source);
  const files = (
    await Promise.all(
      ["apps/relay/**/*", "packages/**/*"].map((pattern) =>
        Array.fromAsync(
          new Bun.Glob(pattern).scan({ cwd: REPOSITORY, onlyFiles: true }),
        ),
      ),
    )
  ).flat();
  return new Set(
    files.filter(
      (path) =>
        sources.some((source) => path.startsWith(`${source}/`)) &&
        sent(path, kept),
    ),
  );
};

test("the relay's build context holds exactly the files the relay imports, the list the app carries too, and the relay imports nothing from node_modules, so it starts with no install step", async () => {
  const image = [...(await held())].sort();
  const carried = await relayFilesIn(realWorld().files, REPOSITORY);
  const paths = carried.kind === "carried" ? [...carried.paths] : [carried.why];
  expect([image, paths.includes(RELAY_MAIN)]).toEqual([paths, true]);
});

test("the image compiles for its host and runs only the standalone relay as an unprivileged user", async () => {
  const lines = await recipe();
  const run = lines.find((line) => line.startsWith("ENTRYPOINT ")) ?? "";
  expect([
    lines.filter((line) => line.startsWith("WORKDIR ")),
    copied(lines).filter(
      ([source, destination]) => destination !== `./${source}`,
    ),
    lines.filter((line) => line.startsWith("RUN ")),
    lines.filter((line) => line.startsWith("COPY --from=")),
    lines.includes("USER 1000:1000"),
    run.includes("exec tend-relay"),
    run.includes("--host 0.0.0.0"),
  ]).toEqual([
    ["WORKDIR /tend"],
    [],
    [`RUN bun compile --no-script ${RELAY_MAIN} --outfile /tend/tend-relay`],
    ["COPY --from=build /tend/tend-relay /usr/local/bin/tend-relay"],
    true,
    true,
    true,
  ]);
});

test("the image holds no test, no test support and nothing of the app, the daemon or Cloudflare", async () => {
  const image = [...(await held())];
  expect(
    image.filter((path) =>
      /\.test\.ts$|test-support|^apps\/(app|daemon)\/|worker\.ts$|alarm\.ts$|wrangler/.test(
        path,
      ),
    ),
  ).toEqual([]);
});
