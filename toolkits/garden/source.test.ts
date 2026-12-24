import { describe, expect, test } from "bun:test";
import { parseCommitId, type CommitId } from "tend";
import { garden } from "tend/testing";

import { BuildId } from "../../packages/protocol/src/index";
import { gardenWith } from "./index";
import { sourceWithin } from "./source";

const commit = (letter: string): CommitId => {
  const result = parseCommitId(letter.repeat(40));
  if (typeof result !== "string") throw new Error(result.text);
  return result;
};

const LIMITS = { file: 32 * 1024, text: 64 * 1024 };
const source = sourceWithin(LIMITS);
const SHA = commit("a");
const url = (id: CommitId) =>
  `https://codeload.github.com/brianjmeier/tend/tar.gz/${id}`;
const Archive = (
  Bun as typeof Bun & {
    Archive: new (
      files: Record<string, string | Uint8Array>,
      options: { compress: "gzip" },
    ) => { bytes(): Promise<Uint8Array> };
  }
).Archive;
const LONG_LINE = "x".repeat(500) + "last column";
const archived = (id: CommitId) =>
  new Archive(
    {
      [`tend-${id}/apps/app/src/open.ts`]:
        "const ready = true\nexport const view = ready\n",
      [`tend-${id}/apps/daemon/src/open.ts`]: "export const open = true",
      [`tend-${id}/packages/client/src/long.ts`]: Array.from(
        { length: 150 },
        (_, i) => `line ${i + 1}`,
      ).join("\n"),
      [`tend-${id}/binary.png`]: "\x00open",
      [`tend-${id}/wide.ts`]: LONG_LINE,
    },
    { compress: "gzip" },
  ).bytes();

const planted = () => garden({ toolkits: [gardenWith(LIMITS)], roles: [] });
const streamed = async (body: Uint8Array) => ({
  kind: "response" as const,
  status: 200,
  headers: [],
  body: new Blob([body.slice()]).stream(),
});
const search = { path: "", find: "ready", from: 1 };

describe("garden.source", () => {
  test("a role can search and read this machine’s public commit without sharing the search or a credential with GitHub", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    g.world.env.set("GH_TOKEN", "private");
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 200,
      headers: [],
      body: await archived(SHA),
    });
    const ask = (path: string, find: string, from: number) =>
      g.tendOf(g.home).call("garden.source", { path, find, from });
    const path = "apps/app/src/open.ts";
    expect(await ask("open", "", 1)).toMatchObject({
      kind: "done",
      done: {
        commit: SHA,
        files: [path, "apps/daemon/src/open.ts"],
        next: null,
      },
    });
    expect(await ask("binary", "", 1)).toMatchObject({
      kind: "done",
      done: { files: [] },
    });
    expect(await ask("", "ready", 1)).toMatchObject({
      kind: "done",
      done: {
        matches: [
          { path, line: 1, text: "const ready = true" },
          { path, line: 2, text: "export const view = ready" },
        ],
      },
    });
    expect(await ask(path, "", 2)).toMatchObject({
      kind: "done",
      done: {
        matches: [{ path, line: 2, text: "export const view = ready" }],
        next: null,
      },
    });
    expect(await ask("wide.ts", "", 1)).toMatchObject({
      kind: "done",
      done: { matches: [{ path: "wide.ts", line: 1, text: LONG_LINE }] },
    });
    expect(await ask("../../private", "not public", 1)).toMatchObject({
      kind: "done",
      done: { matches: [] },
    });
    const first = await ask("packages/client/src/long.ts", "", 1);
    if (first.kind !== "done" || typeof first.done.next !== "number")
      throw new Error("missing next page");
    const next = await ask("packages/client/src/long.ts", "", first.done.next);
    if (next.kind !== "done" || !Array.isArray(next.done.matches))
      throw new Error("no second page");
    expect(next.done.matches[0]).toMatchObject({
      line: first.done.next,
      text: `line ${first.done.next}`,
    });
    expect(g.world.http.sent()).toEqual([
      {
        method: "GET",
        url: url(SHA),
        headers: [],
        socket: null,
        body: new Uint8Array(),
        redirects: "answer",
      },
    ]);
  });

  test("a single long line cannot fill more than a page or hide the following line", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const path = "generated.ts";
    const body = await new Archive(
      { [`tend-${SHA}/${path}`]: "x".repeat(20_000) + "\nnext line" },
      { compress: "gzip" },
    ).bytes();
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 200,
      headers: [],
      body,
    });
    const tend = g.tendOf(g.home);
    const first = await source(tend, { path, find: "", from: 1 });
    if (first.kind !== "done" || !Array.isArray(first.done.matches))
      throw new Error("expected matches");
    expect(first.done.matches[0].text).toEndWith("…");
    expect(first.done.matches[0].text.length).toBeLessThanOrEqual(16_384);
    expect(first.done.next).toBe(2);
    expect(await source(tend, { path, find: "", from: 2 })).toMatchObject({
      kind: "done",
      done: { matches: [{ line: 2, text: "next line" }], next: null },
    });
  });

  test("unknown or dirty builds and invalid page numbers never cause an outbound request", async () => {
    const g = planted();
    expect(await g.tendOf(g.home).call("garden.source", search)).toMatchObject({
      kind: "refused",
      refusal: { why: expect.stringContaining("commit") },
    });
    g.built({ kind: "commit", commit: SHA });
    const dirty = {
      ...g.tendOf(g.home),
      build: BuildId.spelled("1.0.0+abcdef012345-dirty"),
    };
    expect(await source(dirty, search)).toMatchObject({
      kind: "refused",
      refusal: {
        why: expect.stringMatching(
          /commit.*Say what you could not check\. Never guess it\.$/,
        ),
      },
    });
    for (const from of [0, -1, 1.5])
      expect(
        await g.tendOf(g.home).call("garden.source", { ...search, from }),
      ).toMatchObject({
        kind: "refused",
        refusal: { kind: { kind: "invalid" } },
      });
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a broad search surfaces different files on the first page even when one file has many hits", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const body = await new Archive(
      {
        [`tend-${SHA}/a.ts`]: "find me\n".repeat(60),
        [`tend-${SHA}/b.ts`]: "other\nfind me",
        [`tend-${SHA}/c.test.ts`]: "find me too\nfind me again",
      },
      { compress: "gzip" },
    ).bytes();
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 200,
      headers: [],
      body,
    });
    const read = (from: number) =>
      g
        .tendOf(g.home)
        .call("garden.source", { path: "", find: "find me", from });
    const first = await read(1);
    if (
      first.kind !== "done" ||
      !Array.isArray(first.done.matches) ||
      typeof first.done.next !== "number"
    )
      throw new Error("expected multiple pages");
    expect(first.done.matches.slice(0, 3).map((hit) => hit.path)).toEqual([
      "a.ts",
      "c.test.ts",
      "b.ts",
    ]);
    const last = await read(first.done.next);
    if (last.kind !== "done" || !Array.isArray(last.done.matches))
      throw new Error("expected matches");
    expect(
      new Set(
        [...first.done.matches, ...last.done.matches].map(
          (hit) => `${hit.path}:${hit.line}`,
        ),
      ).size,
    ).toBe(63);
  });

  test("concurrent lookups share a download and a new build never reuses the previous source", async () => {
    const g = planted();
    for (const id of [SHA, commit("b")]) {
      g.built({ kind: "commit", commit: id });
      g.world.http.respond("GET", url(id), {
        kind: "response",
        status: 200,
        headers: [],
        body: await archived(id),
      });
      const tend = g.tendOf(g.home);
      const results = await Promise.all([
        source(tend, search),
        source(tend, { ...search, find: "open" }),
      ]);
      for (const result of results)
        expect(result).toMatchObject({ kind: "done", done: { commit: id } });
    }
    expect(g.world.http.sent().map((one) => one.url)).toEqual([
      url(SHA),
      url(commit("b")),
    ]);
  });

  test("leaving one lookup does not cancel the download another Tendy still needs", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const tend = g.tendOf(g.home);
    const first = new AbortController();
    const sent = Promise.withResolvers<void>();
    const signals: AbortSignal[] = [];
    const world = {
      ...tend.world,
      http: {
        ...tend.world.http,
        stream: async (_: unknown, signal: AbortSignal | null) => {
          if (!signal) throw new Error("source requests must be cancellable");
          signals.push(signal);
          await sent.promise;
          signal.throwIfAborted();
          return streamed(await archived(SHA));
        },
      },
    };
    const one = source({ ...tend, world, signal: first.signal }, search);
    const two = source({ ...tend, world }, search);
    first.abort(new Error("left"));
    sent.resolve();
    await expect(one).rejects.toThrow("left");
    expect(await two).toMatchObject({ kind: "done", done: { commit: SHA } });
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
  });

  test("the last reader leaving stops the request and a new reader can try again", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const tend = g.tendOf(g.home);
    const reader = new AbortController();
    const signals: AbortSignal[] = [];
    const world = {
      ...tend.world,
      http: {
        ...tend.world.http,
        stream: async (_: unknown, signal: AbortSignal | null) => {
          if (!signal) throw new Error("source requests must be cancellable");
          signals.push(signal);
          if (signals.length === 1)
            await new Promise<void>((resolve) =>
              signal.addEventListener("abort", () => resolve(), { once: true }),
            );
          signal.throwIfAborted();
          return streamed(await archived(SHA));
        },
      },
    };
    const reading = source({ ...tend, world, signal: reader.signal }, search);
    reader.abort(new Error("left"));
    await expect(reading).rejects.toThrow("left");
    expect(signals[0]?.aborted).toBe(true);
    expect(await source({ ...tend, world }, search)).toMatchObject({
      kind: "done",
    });
    expect(signals).toHaveLength(2);
  });

  test("a missing revision, redirect, malformed archive or a different revision never supplies answers or falls back to main", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    for (const [status, body] of [
      [404, new Uint8Array()],
      [302, new Uint8Array()],
      [200, new TextEncoder().encode("corrupt")],
      [200, await archived(commit("b"))],
    ] as const) {
      g.world.http.respond("GET", url(SHA), {
        kind: "response",
        status,
        headers: [],
        body,
      });
      expect(
        await g.tendOf(g.home).call("garden.source", search),
      ).toMatchObject({ kind: "refused" });
    }
    expect(g.world.http.sent().map((one) => one.url)).toEqual(
      Array(4).fill(url(SHA)),
    );
  });

  test("pictures and videos past the source limit do not keep the text beside them from being read", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const deep = `${"folder/".repeat(20)}deep.ts`;
    const wide = `${"w".repeat(120)}.ts`;
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 200,
      headers: [],
      body: await new Archive(
        {
          [`tend-${SHA}/site/watch.mp4`]: new Uint8Array(4 * LIMITS.text),
          [`tend-${SHA}/${deep}`]: "export const ready = 1",
          [`tend-${SHA}/${wide}`]: "export const ready = 2",
        },
        { compress: "gzip" },
      ).bytes(),
    });
    expect(await g.tendOf(g.home).call("garden.source", search)).toMatchObject({
      kind: "done",
      done: {
        commit: SHA,
        matches: [
          { path: deep, line: 1, text: "export const ready = 1" },
          { path: wide, line: 1, text: "export const ready = 2" },
        ],
      },
    });
  });

  test("a refusal names the build’s commit and says whether asking again can help", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const ask = () => g.tendOf(g.home).call("garden.source", search);
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 404,
      headers: [],
      body: new Uint8Array(),
    });
    expect(await ask()).toMatchObject({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: `Commit ${SHA} is not in the public repository brianjmeier/tend. Asking again will not help. Do not substitute another revision.`,
      },
    });
    const whole = await archived(SHA);
    const tar = Bun.gunzipSync(whole);
    for (const [body, why] of [
      [
        await new Archive(
          Object.fromEntries(
            Array.from({ length: 3 }, (_, i) => [
              `tend-${SHA}/big/${i}.ts`,
              "x".repeat(LIMITS.file),
            ]),
          ),
          { compress: "gzip" },
        ).bytes(),
        `The public source of commit ${SHA} holds more text than Tend reads.`,
      ],
      [
        new TextEncoder().encode("corrupt"),
        `GitHub's archive of commit ${SHA} is broken.`,
      ],
      [
        Bun.gzipSync(tar.subarray(0, tar.length / 2)),
        `GitHub's archive of commit ${SHA} is broken.`,
      ],
      [new Uint8Array(), `GitHub's archive of commit ${SHA} is broken.`],
    ] as const) {
      g.world.http.respond("GET", url(SHA), {
        kind: "response",
        status: 200,
        headers: [],
        body,
      });
      expect(await ask()).toMatchObject({
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: `${why} Asking again will not help. Do not substitute another revision.`,
        },
      });
    }
    const cut = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: (controller) => {
        controller.enqueue(whole.slice(0, 64));
        controller.error(new Error("the connection closed"));
      },
    });
    for (const answer of [
      { kind: "unreachable", why: "github.com did not answer." },
      {
        kind: "response",
        status: 503,
        headers: [],
        body: new Blob().stream(),
      },
      {
        kind: "response",
        status: 429,
        headers: [],
        body: new Blob().stream(),
      },
      { kind: "response", status: 200, headers: [], body: cut },
    ] as const) {
      g.world.http.respondStreamed("GET", url(SHA), answer);
      expect(await ask()).toMatchObject({
        kind: "refused",
        refusal: {
          kind: { kind: "unreachable" },
          why: expect.stringMatching(
            new RegExp(
              `^The public source of commit ${SHA} could not be reached now \\(.+\\)\\. Asking again may help\\. Do not substitute another revision\\.$`,
            ),
          ),
        },
      });
    }
  });

  test("a path header longer than a file Tend reads is passed over, not kept", async () => {
    const g = planted();
    g.built({ kind: "commit", commit: SHA });
    const long = `${"p/".repeat(LIMITS.file)}long.ts`;
    g.world.http.respond("GET", url(SHA), {
      kind: "response",
      status: 200,
      headers: [],
      body: await new Archive(
        {
          [`tend-${SHA}/${long}`]: "export const ready = 1",
          [`tend-${SHA}/after.ts`]: "export const ready = 2",
        },
        { compress: "gzip" },
      ).bytes(),
    });
    const answer = await g.tendOf(g.home).call("garden.source", search);
    if (answer.kind !== "done" || !Array.isArray(answer.done.matches))
      throw new Error("expected matches");
    const paths = answer.done.matches.map((hit) => hit.path);
    expect(paths).toContain("after.ts");
    expect(paths).not.toContain(long);
  });

  test("the download is let go wherever reading stops", async () => {
    const g = planted();
    const tooMuch = (id: CommitId) =>
      new Archive(
        Object.fromEntries(
          Array.from({ length: 3 }, (_, i) => [
            `tend-${id}/big/${i}.ts`,
            "x".repeat(LIMITS.file),
          ]),
        ),
        { compress: "gzip" },
      ).bytes();
    const words = (text: string) => async () => new TextEncoder().encode(text);
    for (const [letter, status, bytes, kind] of [
      ["b", 200, archived, "done"],
      ["c", 200, tooMuch, "refused"],
      ["d", 403, words("forbidden"), "refused"],
      ["e", 200, words("corrupt"), "refused"],
    ] as const) {
      const id = commit(letter);
      const body = await bytes(id);
      let cancelled = false;
      g.world.http.respondStreamed("GET", url(id), {
        kind: "response",
        status,
        headers: [],
        body: new ReadableStream<Uint8Array<ArrayBuffer>>({
          start: (controller) => controller.enqueue(body.slice()),
          cancel: () => {
            cancelled = true;
          },
        }),
      });
      g.built({ kind: "commit", commit: id });
      expect((await g.tendOf(g.home).call("garden.source", search)).kind).toBe(
        kind,
      );
      expect(cancelled).toBe(true);
    }
  });
});
