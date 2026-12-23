import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin, UserConfig } from "vite";
import { withoutAnalyticsDefaults } from "./openui-build";

const repository = fileURLToPath(new URL("../../", import.meta.url));

const OPENUI = "/node_modules/@openuidev/lang-core/dist/";

const NO_CI_INFO = "\0tend-no-ci-info";

export const noOpenUiTelemetry: Plugin = {
  name: "tend-no-openui-telemetry",
  enforce: "pre",
  resolveId: (source, importer) =>
    source === "ci-info" && importer?.includes(OPENUI) ? NO_CI_INFO : null,
  load: (id) =>
    id === NO_CI_INFO
      ? "export const id = null\nexport const isCI = false\n"
      : null,
  transform: (code, id) =>
    id.includes(OPENUI) ? withoutAnalyticsDefaults(code) : null,
};

export const pageOutsideTheDaemon = (cache: string): UserConfig => ({
  publicDir: `${repository}apps/app/public`,
  cacheDir: `${repository}.cache/tend/${cache}`,
  plugins: [noOpenUiTelemetry, tailwindcss(), react()],
  resolve: {
    alias: {
      "@openuidev/devtools": `${repository}apps/app/src/descriptions/no-devtools.ts`,
    },
  },
  server: {
    host: "127.0.0.1",
    cors: false,
    allowedHosts: ["localhost", "127.0.0.1"],
    fs: {
      strict: true,
      allow: [
        `${repository}apps`,
        `${repository}packages`,
        `${repository}node_modules`,
      ],
    },
  },
});
