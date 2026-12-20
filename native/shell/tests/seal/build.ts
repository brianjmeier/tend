import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { BunPlugin } from "bun";
import { withoutAnalyticsDefaults } from "../../../../apps/app/openui-build";

const RAW = /\?raw$/;

const asText: BunPlugin = {
  name: "raw",
  setup: (build) => {
    build.onResolve({ filter: RAW }, (args) => ({
      path: resolve(dirname(args.importer), args.path.replace(RAW, "")),
      namespace: "raw",
    }));
    build.onLoad({ filter: /.*/, namespace: "raw" }, async (args) => ({
      contents: await readFile(args.path, "utf8"),
      loader: "text",
    }));
  },
};

const openUi: BunPlugin = {
  name: "tend-no-openui-telemetry",
  setup: (build) => {
    build.onLoad(
      { filter: /\/node_modules\/@openuidev\/lang-core\/dist\/.*\.[cm]?js$/ },
      async ({ path }) => ({
        contents: withoutAnalyticsDefaults(await readFile(path, "utf8")),
        loader: "js",
      }),
    );
  },
};

const ASSET = /new URL\("(\.\/[^"]+\.(png|webp))", import\.meta\.url\)/g;

const inlineAssets: BunPlugin = {
  name: "tend-inline-assets",
  setup: (build) => {
    build.onLoad(
      { filter: /\/apps\/app\/src\/kit\/.*\.tsx$/ },
      async ({ path }) => {
        const source = await readFile(path, "utf8");
        const assets = [...source.matchAll(ASSET)];
        const encoded = await Promise.all(
          assets.map(
            async ([, asset, kind]) =>
              `new URL("data:image/${kind};base64,${(await readFile(resolve(dirname(path), asset!))).toString("base64")}")`,
          ),
        );
        return {
          contents: assets.reduce(
            (inlined, [whole], at) => inlined.replace(whole, encoded[at]!),
            source,
          ),
          loader: "tsx",
        };
      },
    );
  },
};

const root = resolve(import.meta.dir, "../../../..");

const built = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "framing.ts")],
  outdir: resolve(root, ".cache/seal"),
  naming: "[name].[ext]",
  format: "iife",
  target: "browser",
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env": '{"NODE_ENV":"production"}',
    "import.meta.url": '"https://seal.invalid/"',
  },
  plugins: [asText, openUi, inlineAssets],
});

if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exitCode = 1;
}
