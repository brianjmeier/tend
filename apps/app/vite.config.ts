import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";

const proxies = (
  daemon: ReturnType<typeof daemonOf>,
): Record<string, ProxyOptions> =>
  daemon.kind === "ready"
    ? { "/v1": proxyTo(daemon.socket, daemon.credential) }
    : {};

import { BUILT_PAGE } from "../pack/src/app";
import { doorOver, servedOver } from "./hot-door";
import { noOpenUiTelemetry } from "./vite.shared";
import {
  DENIED,
  bearerOf,
  daemonOf,
  endsWith,
  fromThePage,
  portOf,
  unreached,
} from "./proxy";

const root = fileURLToPath(new URL("./", import.meta.url));
const repository = fileURLToPath(new URL("../../", import.meta.url));

const PORT = portOf(process.env);

const single = (header: string | string[] | undefined): string | null =>
  typeof header === "string" ? header : null;

const proxyTo = (socket: string, credential: string): ProxyOptions => ({
  target: { socketPath: socket, host: "tend.local", port: 0 } as never,
  configure: (proxy) => {
    proxy.on("proxyReq", (request) => {
      request.removeHeader("authorization");
      const text = readCredential(credential);
      if (text !== null) request.setHeader("authorization", bearerOf(text));
    });
    proxy.on("proxyRes", (upstream, _request, answer) =>
      endsWith(upstream, answer),
    );
    proxy.on("error", (_error, _request, answer) => {
      if ("writeHead" in answer) unreached(answer);
      else answer.destroy();
    });
  },
});

const pageOnly = (daemon: ReturnType<typeof daemonOf>): Plugin => ({
  name: "tend-page-only",
  configureServer: (server) => {
    if (daemon.kind === "ready")
      servedOver(
        server.ws,
        doorOver(daemon.socket, () => readCredential(daemon.credential)),
      );
    server.middlewares.use("/v1", (request, response, proceed) => {
      const asked = {
        method: request.method ?? "",
        host: single(request.headers.host),
        origin: single(request.headers.origin),
        site: single(request.headers["sec-fetch-site"]),
        contentType: single(request.headers["content-type"]),
      };
      if (fromThePage(asked, PORT)) return proceed();
      response.writeHead(403, { "content-type": "application/json" });
      response.end(JSON.stringify(DENIED));
    });
  },
});

const readCredential = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

export default defineConfig(({ command }) => {
  const daemon = daemonOf(process.env);
  if (command === "serve" && daemon.kind === "refused")
    throw new Error(`apps/app will not start:\n${daemon.why}`);
  return {
    root,
    cacheDir: `${repository}.cache/tend/vite`,
    publicDir: `${root}public`,
    plugins: [pageOnly(daemon), noOpenUiTelemetry, tailwindcss(), react()],
    resolve: {
      alias: {
        "@openuidev/devtools": `${root}src/descriptions/no-devtools.ts`,
      },
    },
    build: {
      outDir: `${repository}${BUILT_PAGE}`,
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "vendor-react",
                test: /node_modules\/(react|react-dom|scheduler|use-sync-external-store)\//,
              },
              {
                name: "vendor-base-ui",
                test: /node_modules\/(@base-ui|@floating-ui)\//,
              },
              { name: "vendor-zod", test: /node_modules\/zod\// },
              { name: "vendor-openui", test: /node_modules\/@openuidev\// },
              { name: "vendor-icons", test: /node_modules\/lucide-react\// },
              {
                name: "vendor-graph",
                test: /node_modules\/(@dagrejs|d3-shape|d3-path)\//,
              },
              { name: "vendor-tauri", test: /node_modules\/@tauri-apps\// },
              { name: "settings", test: /apps\/app\/src\/settings\// },
            ],
          },
        },
      },
    },
    server: {
      host: "127.0.0.1",
      port: PORT,
      strictPort: true,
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
      proxy: proxies(daemon),
    },
  };
});
