import { expect } from "bun:test";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";

import { browserTest } from "../../../packages/renderer/src/boards/test-support/browser";
import { read } from "../test-support/motion-bed";

const SHEET = new URL("./design-system.css", import.meta.url);

const script = await Bun.file(
  new URL("../public/web-view.js", import.meta.url),
).text();

const styled = async (): Promise<string> =>
  (
    await compile(await Bun.file(SHEET).text(), {
      base: fileURLToPath(new URL(".", SHEET)),
      loadStylesheet: read,
    })
  ).build([]);

const opens = () =>
  new Bun.WebView({
    width: 360,
    height: 640,
    backend: { type: "chrome", url: false },
  });

if (process.platform === "darwin") {
  const first = opens();
  await first.navigate("data:text/html,<title>Touch</title>");
  first.close();
}

const LAST_WORDS = `[...document.querySelectorAll("#root p")].at(-1).getBoundingClientRect().bottom <= innerHeight`;

browserTest(
  "on a small or turned phone with large text, a swipe brings the last words on updating into sight",
  async () => {
    const page = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><style>${await styled()}</style><body><div id="root"></div><script>${script}</script></body></html>`;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () =>
        new Response(page, { headers: { "content-type": "text/html" } }),
    });
    const view = opens();
    const swiped = async (
      width: number,
      height: number,
      text: number,
      before: string,
    ) => {
      await view.cdp("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await view.navigate(`http://127.0.0.1:${server.port}/`);
      await view.evaluate(`(() => {
        for (const line of document.querySelectorAll("#root > *"))
          line.style.fontSize = parseFloat(getComputedStyle(line).fontSize) * ${text} + "px";
        ${before}
      })()`);
      const first = await view.evaluate(LAST_WORDS);
      // Chrome on Linux can acknowledge a synthesized scroll with only
      // touchstart and touchend. Send the intervening moves explicitly.
      const touch = (type: string, y: number) =>
        view.cdp("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x: width / 2, y, id: 1 }],
        });
      const start = height / 2;
      await touch("touchStart", start);
      for (const distance of [0.25, 1, 2, 4])
        await touch("touchMove", start - distance * height);
      await touch("touchEnd", 0);
      await view.evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
      return [first, await view.evaluate(LAST_WORDS)];
    };
    try {
      await view.navigate("data:text/html,<title>Phone</title>");
      await view.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
      await view.cdp("Emulation.setUserAgentOverride", {
        userAgent:
          "Mozilla/5.0 (Linux; Android 13; Handset; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.0.0 Mobile Safari/537.36",
      });
      const sizes = [
        await swiped(360, 640, 2, ""),
        await swiped(640, 360, 1.3, ""),
        await swiped(568, 320, 1, ""),
      ];
      const asTheAppHoldsIt = await swiped(
        568,
        320,
        1,
        `document.body.style.overflow = ""`,
      );
      expect({ sizes, asTheAppHoldsIt }).toEqual({
        sizes: [
          [false, true],
          [false, true],
          [false, true],
        ],
        asTheAppHoldsIt: [false, false],
      });
    } finally {
      view.close();
      await server.stop(true);
    }
  },
);
