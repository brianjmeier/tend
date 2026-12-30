import { expect, test as browserTest } from "bun:test";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";

import { openOwnChrome } from "../../../../packages/world/src/real";
import { read } from "../../test-support/motion-bed";

const PAGE = fileURLToPath(
  new URL("../../test-support/opening-page.tsx", import.meta.url),
);
const SHEET = new URL("../design-system.css", import.meta.url);

const opens = () => openOwnChrome({ width: 390, height: 700 });

if (process.platform === "darwin") {
  const first = opens();
  await first.navigate("data:text/html,<title>Touch</title>");
  first.close();
}

const styled = async (): Promise<string> => {
  const { build } = await compile(await Bun.file(SHEET).text(), {
    base: fileURLToPath(new URL(".", SHEET)),
    loadStylesheet: read,
  });
  const view = await Bun.file(
    new URL("./opening-view.tsx", import.meta.url),
  ).text();
  return build(
    [...view.matchAll(/"([^"\n]*)"/g)].flatMap(([, names]) =>
      names!.split(" "),
    ),
  );
};

browserTest(
  "a tap while Tendy lands ends the opening and presses nothing underneath, however long it is held, and the next tap goes through",
  async () => {
    const built = await Bun.build({ entrypoints: [PAGE], target: "browser" });
    const code = await built.outputs[0]!.text();
    const page = `<!doctype html><meta name="viewport" content="width=device-width"><style>${await styled()}</style><div id="root"></div><script type="module" src="/page.js"></script>`;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        new URL(request.url).pathname === "/page.js"
          ? new Response(code, {
              headers: { "content-type": "text/javascript" },
            })
          : new Response(page, { headers: { "content-type": "text/html" } }),
    });
    const view = opens();
    const finger = (type: string, down: boolean) =>
      view.cdp("Input.dispatchTouchEvent", {
        type,
        touchPoints: down ? [{ x: 190, y: 320 }] : [],
      });
    const until = (holds: string) =>
      view.evaluate(`(async () => {
        while (!window.layer || !(${holds})) await new Promise(requestAnimationFrame);
      })()`);
    const taps = async (heldMs: number, ends: "touchEnd" | "touchCancel") => {
      await finger("touchStart", true);
      await Bun.sleep(heldMs);
      await finger(ends, false);
    };
    try {
      for (const [heldMs, ends] of [
        [0, "touchEnd"],
        [90, "touchEnd"],
        [40, "touchCancel"],
      ] as const) {
        await view.navigate(`http://127.0.0.1:${server.port}/`);
        await view.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
        await until("window.lands()");
        await taps(heldMs, ends);
        await until("!window.layer()");
        expect(await view.evaluate("window.heard")).toEqual([]);
        await taps(0, "touchEnd");
        await until("window.heard.includes('click')");
      }
    } finally {
      view.close();
      await server.stop(true);
    }
  },
);
