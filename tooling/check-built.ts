import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const CDNS = [
  "cdn.jsdelivr.net",
  "unpkg.com",
  "esm.sh",
  "cdnjs.cloudflare.com",
  "cdn.skypack.dev",
] as const;

export type Built = { readonly path: string; readonly text: string };

export const cdnAddressesIn = (built: readonly Built[]): readonly string[] =>
  built.flatMap((one) =>
    CDNS.filter((cdn) => one.text.includes(cdn)).map(
      (cdn) => `${one.path}: ${cdn}`,
    ),
  );

export const DEV_ONLY = "tend-dev-only";

export const devOnlyIn = (built: readonly Built[]): readonly string[] =>
  built
    .filter((one) => one.text.includes(DEV_ONLY))
    .map((one) => `${one.path}: ${DEV_ONLY}`);

export const TELEMETRY = ["cloudfront.net", "phc_"] as const;

export const telemetryIn = (built: readonly Built[]): readonly string[] =>
  built.flatMap((one) =>
    TELEMETRY.filter((mark) => one.text.includes(mark)).map(
      (mark) => `${one.path}: ${mark}`,
    ),
  );

const scripts = async (path: string): Promise<readonly string[]> => {
  if (path.endsWith(".js")) return [path];
  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.(js|html)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
};

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const paths = (
    await Promise.all(
      process.argv.slice(2).map((path) => scripts(resolve(root, path))),
    )
  ).flat();
  const built = await Promise.all(
    paths.map(async (path) => ({ path, text: await readFile(path, "utf8") })),
  );
  const found = [
    ...cdnAddressesIn(built),
    ...devOnlyIn(built),
    ...telemetryIn(built),
  ];
  if (paths.length === 0 || found.length > 0) {
    console.error(
      paths.length === 0 ? "no built file to check" : found.join("\n"),
    );
    process.exitCode = 1;
  } else {
    console.log(
      `No CDN address, no telemetry and nothing dev-only in ${paths.length} built files.`,
    );
  }
}
