import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import ts from "typescript";

import { daemonEnv, hearing, waiting } from "./daemon";

const daemonStarts = (name: string, text: string) => {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest);
  const starts: { name: string; hasEnv: boolean }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(file) === "Bun.spawn"
    ) {
      const [args, options] = node.arguments;
      if (
        args &&
        ts.isArrayLiteralExpression(args) &&
        args.elements[0]?.getText(file) === "process.execPath" &&
        args.elements[1]?.getText(file) === "MAIN"
      ) {
        const hasEnv =
          !!options &&
          ts.isObjectLiteralExpression(options) &&
          options.properties.some(
            (property) => property.name?.getText(file) === "env",
          );
        starts.push({ name, hasEnv });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return starts;
};

test("every tracer names the environment of the daemon it starts, so none starts one that would ask the person's login shell", async () => {
  const names = (await readdir(import.meta.dir)).filter(
    (name) => name.endsWith(".ts") && name !== basename(import.meta.path),
  );
  const starts = (
    await Promise.all(
      names.map(async (name) =>
        daemonStarts(name, await readFile(join(import.meta.dir, name), "utf8")),
      ),
    )
  ).flat();

  expect(starts.length).toBeGreaterThan(20);
  expect(
    starts.filter(({ hasEnv }) => !hasEnv).map(({ name }) => name),
  ).toEqual([]);
});

test("the daemon a tracer starts is handed where the person's programs and files are, and none of the settings of the shell the tests run in", () => {
  const shell: Readonly<Record<string, string>> = {
    PATH: "/usr/bin:/bin",
    HOME: "/people/fern",
    TMPDIR: "/tmp/fern",
    USER: "fern",
    LANG: "en_GB.UTF-8",
    SHELL: "/bin/zsh",
    CLAUDE_CONFIG_DIR: "/people/fern/.claude",
    ANTHROPIC_BASE_URL: "http://localhost:1",
    ANTHROPIC_DEFAULT_OPUS_MODEL: "made-up",
    CLAUDE_CODE_USE_BEDROCK: "1",
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
    OPENAI_API_KEY: "made-up",
  };
  expect(daemonEnv({ var: (name) => shell[name] ?? null })).toEqual({
    PATH: "/usr/bin:/bin",
    HOME: "/people/fern",
    TMPDIR: "/tmp/fern",
    USER: "fern",
    LANG: "en_GB.UTF-8",
  });
  expect(daemonEnv({ var: () => null })).toEqual({});
});

type Served = {
  readonly socket: string;
  readonly send: (line: string) => void;
  readonly close: () => void;
  readonly heard: () => readonly (string | null)[];
  readonly end: () => Promise<void>;
};

const served = async (): Promise<Served> => {
  const root = await mkdtemp(`${tmpdir()}/tend-waiting-`);
  const socket = `${root}/s`;
  const heard: (string | null)[] = [];
  let push: ((line: string) => void) | null = null;
  let closing: (() => void) | null = null;
  const server = Bun.serve({
    unix: socket,
    fetch: (request) => {
      heard.push(request.headers.get("authorization"));
      return new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            push = (line) =>
              controller.enqueue(new TextEncoder().encode(`${line}\n`));
            closing = () => controller.close();
            push("whole");
          },
        }),
      );
    },
  });
  return {
    socket,
    send: (line) => push?.(line),
    close: () => closing?.(),
    heard: () => heard,
    end: async () => {
      await server.stop(true);
      await rm(root, { recursive: true, force: true });
    },
  };
};

describe("waiting on a daemon's data stream", () => {
  test("it looks once before any line, and gives back what it saw when that already holds", async () => {
    const serving = await served();
    const waits = await waiting(
      serving.socket,
      "app-credential",
      new AbortController().signal,
    );
    try {
      let looks = 0;
      const seen = await waits.until(
        "the jar",
        async () => {
          looks += 1;
          return "jam";
        },
        (seen) => seen === "jam",
      );
      expect([seen, looks, serving.heard()]).toEqual([
        "jam",
        1,
        ["Bearer app-credential"],
      ]);
    } finally {
      await serving.end();
    }
  });

  test("it looks again after each line, and resolves once the condition comes to hold", async () => {
    const serving = await served();
    const waits = await waiting(
      serving.socket,
      "app-credential",
      new AbortController().signal,
    );
    try {
      const shelf: string[] = [];
      const looked: number[] = [];
      const waited = waits.until(
        "two jars",
        async () => {
          looked.push(shelf.length);
          return shelf.length;
        },
        (seen) => seen === 2,
      );
      await Promise.resolve();
      shelf.push("plum");
      serving.send("one");
      shelf.push("fig");
      serving.send("two");
      expect(await waited).toBe(2);
      expect(looked[0]).toBe(0);
      expect(looked.at(-1)).toBe(2);
    } finally {
      await serving.end();
    }
  });

  test("two waits at once on one stream each wake on the same line", async () => {
    const serving = await served();
    const waits = await waiting(
      serving.socket,
      "app-credential",
      new AbortController().signal,
    );
    try {
      const shelf: string[] = [];
      const both = Promise.all([
        waits.until(
          "plum",
          async () => shelf.includes("plum"),
          (seen) => seen,
        ),
        waits.until(
          "fig",
          async () => shelf.includes("fig"),
          (seen) => seen,
        ),
      ]);
      await Promise.resolve();
      shelf.push("plum", "fig");
      serving.send("both");
      expect(await both).toEqual([true, true]);
    } finally {
      await serving.end();
    }
  });

  test("cut, it throws with the words and the last thing it saw", async () => {
    const serving = await served();
    const cut = new AbortController();
    const waits = await waiting(serving.socket, "app-credential", cut.signal);
    try {
      const waited = waits.until(
        "the honey",
        async () => ({ jars: ["plum"] }),
        () => false,
      );
      cut.abort();
      await expect(waited).rejects.toThrow(
        'the honey never came; last seen: {"jars":["plum"]}',
      );
    } finally {
      await serving.end();
    }
  });

  test("the stream ending fails the wait instead of holding it", async () => {
    const serving = await served();
    const waits = await waiting(
      serving.socket,
      "app-credential",
      new AbortController().signal,
    );
    try {
      const waited = waits.until(
        "the honey",
        async () => null,
        () => false,
      );
      serving.close();
      await expect(waited).rejects.toThrow("the data stream ended");
    } finally {
      await serving.end();
    }
  });
});

describe("waiting on lines handed to a callback", () => {
  test("it looks before any line, and gives back every line heard once the condition holds", async () => {
    const heard = hearing<string>(new AbortController().signal);
    let looks = 0;
    const waited = heard.until("the honey", (got) => {
      looks += 1;
      return got.includes("honey");
    });
    expect(looks).toBe(1);
    heard.hear("jam");
    heard.hear("honey");
    expect(await waited).toEqual(["jam", "honey"]);
  });

  test("cut, it throws with the words and every line heard", async () => {
    const cut = new AbortController();
    const heard = hearing<string>(cut.signal);
    const waited = heard.until("the honey", (got) => got.includes("honey"));
    heard.hear("jam");
    cut.abort();
    await expect(waited).rejects.toThrow(
      'the honey never came; heard: ["jam"]',
    );
  });
});
