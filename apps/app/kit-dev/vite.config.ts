import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL("./", import.meta.url));
const repository = fileURLToPath(new URL("../../../", import.meta.url));

const noDaemon: Plugin = {
  name: "tend-kit-dev-no-daemon",
  configureServer: (server) => {
    server.middlewares.use("/v1", (_request, response) => {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("The kit page has no daemon.");
    });
  },
};

export default defineConfig({
  root,
  publicDir: `${repository}apps/app/public`,
  cacheDir: `${repository}.cache/tend/vite-kit`,
  plugins: [noDaemon, tailwindcss(), react()],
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
