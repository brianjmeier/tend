import { expect } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { browserTest } from "./test-support/browser";

const RENDER = JSON.stringify(join(import.meta.dir, "render"));
const REAL = JSON.stringify(join(import.meta.dir, "../../../world/src/real"));

browserTest(
  "a program that draws a board leaves no profile in the temporary folder, whether it ends or is killed, and the next one draws in the same place",
  async () => {
    const home = await mkdtemp(join(tmpdir(), "tend-profile-"));
    const temporary = join(home, "temporary");
    await mkdir(temporary);
    const drawn = async (ends: "exits" | "is killed"): Promise<string> => {
      const child = Bun.spawn(
        [
          process.execPath,
          "-e",
          `const { render } = await import(${RENDER});
           const { webViewsIn } = await import(${REAL});
           const openWebView = webViewsIn(${JSON.stringify(join(home, "browser"))});
           const [html] = await render({ openWebView }, "Fern", [{ kind: "text", text: "Work" }], "html", new AbortController().signal);
           console.log(html.images.length);
           ${ends === "exits" ? "process.exit(0);" : 'process.kill(process.pid, "SIGKILL");'}`,
        ],
        {
          env: { ...process.env, TMPDIR: temporary },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      const said = await new Response(child.stdout).text();
      await child.exited;
      return said.trim();
    };
    try {
      expect([
        await drawn("exits"),
        await drawn("is killed"),
        await drawn("exits"),
      ]).toEqual(["1", "1", "1"]);
      expect(
        (await readdir(temporary)).filter((name) =>
          name.endsWith(".bun-chrome"),
        ),
      ).toEqual([]);
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 5 });
    }
  },
);
