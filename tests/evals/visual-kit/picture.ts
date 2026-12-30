import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import type { Call } from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";

const compile = async () => {
  const { build } = await import("vite");
  const { default: kit } =
    await import("../../../apps/app/kit-dev/vite.config");
  const result = await build({
    ...kit,
    base: "https://preview.invalid/",
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      copyPublicDir: false,
      cssCodeSplit: false,
      rolldownOptions: {
        input: resolve(import.meta.dir, "drawing.tsx"),
        output: { codeSplitting: false },
      },
    },
  });
  if (!("output" in result)) throw new Error("Expected one preview bundle");
  const js = result.output.find(
    (item) => item.type === "chunk" && item.isEntry,
  );
  const css = result.output.find((item) => item.fileName.endsWith(".css"));
  if (js?.type !== "chunk" || css?.type !== "asset")
    throw new Error("Missing preview assets");
  return { js: js.code, css: String(css.source) };
};
let bundle: ReturnType<typeof compile> | undefined;

const WIDE = 980;

export const savePicture = async (
  content: string | Call,
  file: string,
  width: number = WIDE,
) => {
  const jpeg = await pictureOf(content, width);
  writeFileSync(file, Buffer.from(jpeg, "base64"), { mode: 0o600 });
  return jpeg;
};

export const pictureOf = async (text: string | Call, width: number = WIDE) => {
  const { js, css } = await (bundle ??= compile());
  const view = realWorld().openWebView(width, 960);
  try {
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-eval'"><body style="background:#f4f7f4"><main data-app="" style="padding:18px"></main></body>`;
    await view.navigate("data:text/html," + encodeURIComponent(html));
    await view.evaluate(`(() => {
      window.errors = [];
      window.addEventListener("error", e => window.errors.push(e.message));
      const sheet = document.createElement("style");
      sheet.textContent = ${JSON.stringify(css)};
      document.head.append(sheet);
      const script = document.createElement("script");
      script.type = "module";
      script.nonce = "eval";
      script.text = ${JSON.stringify(js)};
      document.head.append(script);
    })()`);
    const height = await view.evaluate(`(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      for (let i = 0; !window.draw && i < 60; i++) await frame();
      if (!window.draw) return JSON.stringify(window.errors);
      window.draw(${JSON.stringify(text)});
      for (let i = 0; i < 6; i++) await frame();
      const main = document.querySelector("main");
      if (${typeof text !== "string"}) {
        if (!main.querySelector("[data-ask] [data-question]") || main.querySelector("[data-could-not-draw]")) return "No usable question rendered";
      } else if (!main.querySelector("[data-diagram-room], [data-graph-room]")) return "No graph or diagram rendered";
      const height = Math.ceil(main.getBoundingClientRect().height);
      if (height > 2400) {
        main.style.transformOrigin = "top center";
        main.style.transform = "scale(" + 2400 / height + ")";
      }
      return Math.min(2400, height);
    })()`);
    if (typeof height !== "number" || height < 50)
      throw new Error("Empty preview: " + height);
    await view.resize(width, height);
    return await view.screenshot({
      format: "jpeg",
      encoding: "base64",
      quality: 94,
    });
  } finally {
    view.close();
  }
};
