import { expect, test as browserTest } from "bun:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compile } from "tailwindcss";

import { realWorld } from "../../../../packages/world/src/real";
import { read } from "../../test-support/motion-bed";
import { BottomSheet } from "./native";

const SHEET = new URL("../design-system.css", import.meta.url);

browserTest(
  "focus landing in a sheet that is still below the screen does not lift it off the foot of the screen",
  async () => {
    const markup = renderToStaticMarkup(
      createElement(
        BottomSheet,
        { title: "A pairing link arrived", onDismiss: null, children: null },
        createElement("button", { type: "button" }, "Pair with the computer"),
      ),
    );
    const { build } = await compile(await Bun.file(SHEET).text(), {
      base: fileURLToPath(new URL(".", SHEET)),
      loadStylesheet: read,
    });
    const styles = build(
      [...markup.matchAll(/class="([^"]*)"/g)].flatMap(([, names]) =>
        names!.replaceAll("&amp;", "&").split(" "),
      ),
    );
    const view = realWorld().openWebView(400, 800);
    try {
      await view.navigate("data:text/html,<!doctype html><title>Sheet</title>");
      const seen = await view.evaluate(`(async () => {
        document.documentElement.dataset.phone = "";
        const style = document.createElement("style");
        style.textContent = ${JSON.stringify(styles)};
        document.head.append(style);
        document.body.innerHTML = ${JSON.stringify(markup)};
        const sheet = document.querySelector("[role=dialog]");
        const slide = sheet.getAnimations()[0];
        slide.pause();
        slide.currentTime = 0;
        const drawn = () => new Promise(requestAnimationFrame);
        const start = sheet.getBoundingClientRect().top;
        const shiftAfter = async (focused) => {
          focused.focus();
          await drawn();
          await drawn();
          if (document.activeElement !== focused)
            throw new Error("Focus missed its target");
          return sheet.getBoundingClientRect().top - start;
        };
        return {
          atFoot: Math.abs(start - innerHeight) < 1,
          onSheet: await shiftAfter(sheet),
          onButton: await shiftAfter(sheet.querySelector("button")),
        };
      })()`);
      expect(seen).toEqual({ atFoot: true, onSheet: 0, onButton: 0 });
    } finally {
      view.close();
    }
  },
);
