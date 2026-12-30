import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";

import { openOwnChrome } from "../../../packages/world/src/real";
import { read } from "./motion-bed";

const SOURCE = fileURLToPath(new URL("../src/", import.meta.url));
const FONT = "/fonts/geist-latin.woff2";

const bundled = async (entry: string) => {
  const built = await Bun.build({
    entrypoints: [fileURLToPath(new URL(entry, import.meta.url))],
    target: "browser",
    loader: { ".md": "text" },
    plugins: [
      {
        name: "raw",
        setup(build) {
          build.onResolve({ filter: /\.md\?raw$/ }, ({ path, importer }) => ({
            path: resolve(dirname(importer), path.slice(0, -4)),
          }));
        },
      },
    ],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  return built.outputs.find((one) => one.path.endsWith(".js"))!;
};

const styled = async () => {
  const { build } = await compile(
    await Bun.file(`${SOURCE}design-system.css`).text(),
    { base: SOURCE, loadStylesheet: read },
  );
  const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(SOURCE)].filter(
    (name) => !name.includes(".test."),
  );
  const texts = await Promise.all(
    files.map((file) => Bun.file(SOURCE + file).text()),
  );
  const classes = texts.flatMap((text) =>
    [...text.matchAll(/"([^"\n]*)"/g)].flatMap(([, words]) =>
      words!.split(" "),
    ),
  );
  return build([...new Set(classes)]);
};

export type AppPage = { readonly code: Blob; readonly css: string };

export const builtPage = async (entry: string): Promise<AppPage> => {
  const starting = openOwnChrome({ width: 1, height: 1 });
  try {
    const [code, css] = await Promise.all([
      bundled(entry),
      styled(),
      starting.navigate("about:blank"),
    ]);
    return { code, css };
  } finally {
    starting.close();
  }
};

export type Held = {
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
};

export const WINDOW: Held = { width: 1280, height: 800, mobile: false };

const served = ({ code, css }: AppPage, board: string) => {
  const page = `<!doctype html><html data-appearance="light"><meta name="viewport" content="width=device-width"><style>${css}</style><div id="root"></div><script type="text/plain" id="board">${board}</script><script type="module" src="/page.js"></script>`;
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/page.js") return new Response(code);
      if (/^\/assets\/tendy-[a-z]+-dense\.webp$/.test(path))
        return new Response(Bun.file(`${SOURCE}face${path}`));
      if (path === FONT)
        return new Response(
          Bun.file(new URL(`../public${FONT}`, import.meta.url)),
        );
      if (path === "/")
        return new Response(page, { headers: { "content-type": "text/html" } });
      return new Response(null, { status: 404 });
    },
  });
};

export const onPage = async <T>(
  page: AppPage,
  board: string,
  { width, height, mobile }: Held,
  run: (view: Bun.WebView) => Promise<T>,
): Promise<T> => {
  const server = served(page, board);
  const view = openOwnChrome({ width, height });
  try {
    await view.navigate("data:text/html,<title>Tend</title>");
    await view.cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await view.cdp("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await view.navigate(`http://127.0.0.1:${server.port}/`);
    await view.evaluate(`document.fonts.load("1em Geist").then(() => null)`);
    return await run(view);
  } finally {
    view.close();
    await server.stop(true);
  }
};
