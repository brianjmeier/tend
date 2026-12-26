import { expect } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { read } from "../../test-support/motion-bed";

const source = fileURLToPath(new URL("../", import.meta.url));
const entry = fileURLToPath(
  new URL("../../test-support/phone-page.tsx", import.meta.url),
);
const bundled = async () => {
  const built = await Bun.build({
    entrypoints: [entry],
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
    await Bun.file(`${source}design-system.css`).text(),
    { base: source, loadStylesheet: read },
  );
  const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(source)].filter(
    (name) => !name.includes(".test."),
  );
  const texts = await Promise.all(
    files.map((file) => Bun.file(source + file).text()),
  );
  const classes = texts.flatMap((text) =>
    [...text.matchAll(/"([^"\n]*)"/g)].flatMap(([, words]) =>
      words!.split(" "),
    ),
  );
  return build([...new Set(classes)]);
};
const phone = async () => {
  const [code, css] = await Promise.all([bundled(), styled()]);
  const page = `<!doctype html><html data-phone data-appearance="light"><meta name="viewport" content="width=device-width"><style>${css}</style><div id="root"></div><script type="module" src="/page.js"></script>`;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/page.js") return new Response(code);
      if (path === "/")
        return new Response(page, { headers: { "content-type": "text/html" } });
      return new Response(null, { status: 404 });
    },
  });
  const view = new Bun.WebView({
    width: 390,
    height: 844,
    backend: { type: "chrome", url: false },
  });
  try {
    await view.navigate("data:text/html,<title>Phone</title>");
    await view.cdp("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await view.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    await view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await view.navigate(`http://127.0.0.1:${server.port}/`);
    expect(await view.evaluate("[innerWidth, innerHeight]")).toEqual([
      390, 844,
    ]);
    return await view.evaluate("window.boardPlaces()");
  } finally {
    view.close();
    await server.stop(true);
  }
};

browserTest(
  "a phone board reopens at the same place as its cards grow, until you scroll elsewhere",
  async () => {
    expect(await phone()).toEqual([900, 900, 900, 900, 360]);
  },
);
