import { expect, test } from "bun:test";
import { createPrivateRendererFetch } from "./private-renderer-fetch";

test("refuses a redirect before any request reaches another loopback service", async () => {
  let reached = false;
  const destination = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { reached = true; return new Response("private destination"); } });
  const renderer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.redirect(`http://127.0.0.1:${destination.port}/secret`, 302) });
  try {
    const url = `http://127.0.0.1:${renderer.port}/redirect`;
    expect(await (await fetch(new Request(url, { redirect: "follow" }))).text()).toBe("private destination");
    expect(reached).toBe(true);
    reached = false;
    const fetchRenderer = createPrivateRendererFetch(String(renderer.port), fetch);
    await expect(fetchRenderer(new Request(url, { redirect: "follow" }), { redirect: "follow" })).rejects.toThrow("redirect");
    expect(reached).toBe(false);
  } finally {
    await Promise.all([renderer.stop(true), destination.stop(true)]);
  }
});

test("reports redirect response cleanup failure without hiding the refusal", async () => {
  const cleanupFailure = new Error("fictional stream cancellation failed");
  const response = new Response(new ReadableStream({ cancel: () => Promise.reject(cleanupFailure) }), { status: 302, headers: { Location: "http://127.0.0.1:1/elsewhere" } });
  const fetchRenderer = createPrivateRendererFetch("5217", async () => response);
  let failure: unknown;
  try { await fetchRenderer("http://127.0.0.1:5217/redirect"); }
  catch (error) { failure = error; }
  if (!(failure instanceof Error)) throw new Error("Redirect cleanup did not refuse.");
  expect(failure.message).toContain("refuses renderer redirects; response cleanup failed");
  expect(failure.cause).toBe(cleanupFailure);
});

test("accepts exact renderer GET and HEAD Requests but refuses POST and other ports", async () => {
  const renderer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => new Response(request.method === "HEAD" ? null : "renderer") });
  try {
    const fetchRenderer = createPrivateRendererFetch(String(renderer.port), fetch);
    const url = `http://127.0.0.1:${renderer.port}/health`;
    expect(await (await fetchRenderer(new Request(url))).text()).toBe("renderer");
    expect((await fetchRenderer(new Request(url, { method: "HEAD" }))).status).toBe(200);
    expect(await (await fetchRenderer(new Request(url, { method: "HEAD" }), { method: "GET" })).text()).toBe("renderer");
    expect(() => fetchRenderer(new Request(url, { method: "POST" }))).toThrow("private loopback renderer");
    expect(() => fetchRenderer(url, { method: "POST" })).toThrow("private loopback renderer");
    expect(() => fetchRenderer(`http://127.0.0.1:${Number(renderer.port) + 1}/health`)).toThrow("private loopback renderer");
  } finally {
    await renderer.stop(true);
  }
});
