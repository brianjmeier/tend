import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { afterEach, expect, test } from "bun:test";
import * as pairUrl from "../bootstrap/pair-url.js";
import * as reconnect from "../bootstrap/reconnect.js";
import * as connectionModel from "../bootstrap/connection-model.js";
import * as deadline from "../bootstrap/deadline.js";

const windows = [];
afterEach(async () => { await Promise.all(windows.splice(0).map(window => window.happyDOM.close())); });

const launcher = async (search = "?scan=1", permission = "granted", options = {}) => {
  const window = new Window({ url: `http://tauri.localhost/index.html${search}` });
  windows.push(window);
  window.innerWidth = options.width ?? 820;
  window.stop = () => { window.stopped = true; };
  const html = await readFile(new URL("../bootstrap/index.html", import.meta.url), "utf8");
  window.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ""));
  const calls = [];
  const scans = [];
  const failures = [];
  const fetches = [];
  const requests = [];
  const departures = [];
  const probes = [];
  window.__TAURI__ = { core: { invoke: async (command, args) => {
    calls.push(command);
    requests.push({ command, args });
    if (command === "plugin:pairing|pairing_draft") return options.pairingDraft ?? { initialCode: "", appearance: "light" };
    if (command === "plugin:pairing|return_to_connection" || command === "plugin:barcode-scanner|cancel") return;
    if (command.endsWith("permissions")) return { camera: permission };
    if (command === "take_opened_url") return options.incoming ?? null;
    if (command === "saved_destinations") return options.catalog ?? null;
    if (command === "open_line" && options.openLine) return options.openLine(args);
    if (command === "open_line" && options.local) return options.local;
    if (command === "plugin:pairing|allow_connection") {
      if (options.grantError) throw new Error("Native permission unavailable");
      return options.grant;
    }
    return new Promise((resolve, reject) => { if (command.endsWith("|scan")) { scans.push(resolve); failures.push(reject); } });
  } } };
  window.__TAURI__.event = { listen: async () => () => {} };
  window.localStorage.setItem("tend.line", JSON.stringify({ lines: ["wss://remembered.test"], fingerprint: "remembered" }));
  if (options.line) window.localStorage.setItem("tend.line", JSON.stringify(options.line));
  if (options.address) {
    window.localStorage.removeItem("tend.line");
    window.localStorage.setItem("tend.address", options.address);
  }
  if (options.fresh) window.localStorage.clear();
  const source = (await readFile(new URL("../bootstrap/launcher.js", import.meta.url), "utf8")).replace(/import \{[\s\S]*?\} from "[^" ]+";/g, "");
  // The fixture window owns launcher timers, just as the real page does.
  // Closing it must retire navigation/reconnect deadlines before later tests run.
  const bindings = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), fetch: async (...args) => { fetches.push(args); return options.fetch?.(...args) ?? { ok: false, status: 404 }; }, ...pairUrl, ...reconnect, ...connectionModel, ...deadline, window, globalThis: window, document: window.document, localStorage: window.localStorage, location: { search, replace: address => departures.push(address) }, ...(options.address || options.probe ? { probeTendPage: async address => { probes.push(address); return options.probe?.(address) ?? true; } } : {}), ...(options.timers ?? {}) };
  new Function(...Object.keys(bindings), source)(...Object.values(bindings));
  await new Promise(resolve => setTimeout(resolve, 0));
  return { window, calls, scans, requests, departures, failures, fetches, probes };
};

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const form = window => window.document.getElementById("connection-form");
test("a typed code cannot select a relay home or start phone pairing", async () => {
  const view = await launcher("", "granted", { fresh: true, fetch: async () => Response.json({ home: "another-installation" }) });
  expect(view.window.document.getElementById("code")).toBeNull();
  form(view.window).dispatchEvent(new view.window.Event("submit", { cancelable: true }));
  await tick();
  expect(view.fetches).toEqual([]);
  expect(view.departures).toEqual([]);
});

test("a legacy typed-code handoff cannot replace an old route through the relay", async () => {
  const view = await launcher("?connect=1", "granted", {
    address: "https://tend-relay.tend-relay.workers.dev/i/old/m/machine/",
    pairingDraft: { initialCode: "ABCD-EFGH", appearance: "dark" },
    fetch: async () => Response.json({ home: "new-home" }),
  });
  expect(view.fetches).toEqual([]);
  expect(view.departures).toEqual([]);
  expect(view.window.localStorage.getItem("tend.address")).toBe("https://tend-relay.tend-relay.workers.dev/i/old/m/machine/");
  expect(view.window.document.getElementById("code")).toBeNull();
  expect(view.calls).not.toContain("plugin:barcode-scanner|scan");
});

test("a legacy typed-code handoff cannot replace a remembered sealed line", async () => {
  const view = await launcher("?connect=1", "granted", {
    pairingDraft: { initialCode: "ABCD-EFGH" },
    fetch: async () => Response.json({ home: "new-home" }),
    probe: async () => true,
  });
  expect(view.fetches).toEqual([]);
  expect(view.calls).not.toContain("open_line");
  expect(view.window.localStorage.getItem("tend.line")).not.toBeNull();
  expect(view.departures).toEqual([]);
});

test("scan handoff waits for appearance before showing UI or starting the camera", async () => {
  let release;
  const pairingDraft = new Promise(resolve => { release = resolve; });
  const { window, calls } = await launcher("?scan=1", "granted", { pairingDraft });
  expect(window.document.documentElement.hasAttribute("data-booting")).toBe(true);
  expect(calls).toEqual(["plugin:pairing|pairing_draft"]);
  release({ initialCode: "ABCD", appearance: "light" });
  await tick();
  expect(window.document.getElementById("code")).toBeNull();
  expect(window.document.documentElement.dataset.appearance).toBe("light");
  expect(window.document.documentElement.hasAttribute("data-booting")).toBe(false);
  expect(calls).toContain("plugin:barcode-scanner|scan");
  expect(calls).not.toContain("open_line");
});

test("fresh launcher offers Scan without a code input or typed pairing path", async () => {
  const { window } = await launcher("", "granted", { fresh: true });
  expect(form(window)).not.toBeNull();
  expect(window.getComputedStyle(form(window)).display).not.toBe("none");
  expect(window.document.getElementById("code")).toBeNull();
  expect(window.document.getElementById("scan-press")).not.toBeNull();
  expect(window.document.getElementById("type-press")).toBeNull();
  expect(window.document.getElementById("resume-press")).toBeNull();
  expect(window.document.querySelector('button[type="submit"]')).toBeNull();
});

test("camera denial leaves the scan form available without typed fallback", async () => {
  const { window, calls } = await launcher("?scan=1", "denied", { pairingDraft: { initialCode: "7KQ4", appearance: "dark" } });
  expect(calls).not.toContain("plugin:barcode-scanner|scan");
  expect(window.document.getElementById("main-status").textContent).toContain("camera");
  expect(window.document.getElementById("code")).toBeNull();
  expect(window.getComputedStyle(form(window)).display).not.toBe("none");
});

test("handoff cancellation immediately returns to the exact native connection without changing its remembered route", async () => {
  const { window, calls } = await launcher();
  const remembered = window.localStorage.getItem("tend.line");
  window.document.getElementById("scan-cancel").click();
  await tick();
  expect(calls).toContain("plugin:pairing|return_to_connection");
  expect(window.localStorage.getItem("tend.line")).toBe(remembered);
  expect(window.document.getElementById("resume-press")).toBeNull();
  expect(calls).not.toContain("open_line");
  expect(calls).not.toContain("close_line");
});

test("local cancellation rejects a late scan result", async () => {
  const { window, calls, scans } = await launcher("", "granted", { fresh: true });
  window.document.getElementById("scan-press").click();
  await tick();
  window.document.getElementById("scan-cancel").click();
  scans[0]({ content: "https://relay.example/h/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD&key=abcdefghijklmnopqrstuvwxyz234567" });
  await tick();
  expect(calls).not.toContain("plugin:pairing|return_to_connection");
  expect(calls).not.toContain("open_line");
  expect(window.document.getElementById("code")).toBeNull();
  expect(window.document.documentElement.classList.contains("scanning")).toBe(false);
});

test.each(["not a pairing code", "7KQ4-M2XD", "https://example.com/a-long-unrelated-page", "?"])("untrusted QR %s remains on the form without lookup", async content => {
  const { window, scans, fetches } = await launcher();
  scans[0]({ content });
  await tick();
  expect(fetches).toHaveLength(0);
  expect(window.document.getElementById("main-status").textContent).toContain("Scan the QR shown by Tend on your computer");
  expect(window.getComputedStyle(form(window)).display).not.toBe("none");
});

test("native failure reports on the same form; native cancellation returns immediately", async () => {
  const broken = await launcher();
  broken.failures[0](new Error("Camera unavailable"));
  await tick();
  expect(broken.window.document.getElementById("main-status").textContent).toContain("could not scan");
  expect(broken.calls).not.toContain("plugin:pairing|return_to_connection");
  const cancelled = await launcher();
  cancelled.failures[0](new Error("cancelled"));
  await tick();
  expect(cancelled.calls).toContain("plugin:pairing|return_to_connection");
});

test("a valid sealed QR opens its selected line", async () => {
  const { scans, requests } = await launcher();
  scans[0]({ content: "https://relay.example/h/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD&key=abcdefghijklmnopqrstuvwxyz234567" });
  await tick();
  expect(requests.find(request => request.command === "open_line").args).toEqual({
    lines: ["wss://relay.example/h/abcdefghijklmnopqrstuvwxyz/pipe"], fingerprint: "abcdefghijklmnopqrstuvwxyz234567", pairingCode: "7KQ4-M2XD",
  });
});

test.each([
  ["remembered gateway", { address: "192.168.0.217:7420" }, "http://192.168.0.217:7420/"],
  ["sealed loopback", { local: "http://127.0.0.1:41873/" }, "http://127.0.0.1:41873/"],
])("%s receives the scanner handoff before navigation", async (_, route, destination) => {
  let grant;
  const { requests, departures } = await launcher("", "granted", { ...route, grant: new Promise(resolve => { grant = resolve; }) });
  expect(requests.find(request => request.command === "plugin:pairing|allow_connection")?.args).toEqual({ address: destination });
  expect(departures).toEqual([]);
  grant();
  await tick();
  expect(departures).toEqual([destination]);
});

test("a failed handoff grant keeps the form usable", async () => {
  const { window, departures } = await launcher("", "granted", { address: "192.168.0.217:7420", grantError: true });
  expect(departures).toEqual([]);
  expect(window.document.getElementById("main-status").textContent).toContain("could not be prepared");
  expect(window.getComputedStyle(form(window)).display).not.toBe("none");
});

test("a stalled native grant releases the form and a late grant cannot navigate", async () => {
  const timers = controlledTimers();
  let grant;
  const view = await launcher("", "granted", {
    address: "https://old.example/", timers: timers.bindings,
    grant: new Promise(resolve => { grant = resolve; }),
  });
  timers.pending.find(timer => timer.delay === 8000).callback();
  await tick();
  expect(view.window.document.getElementById("scan-press").disabled).toBe(false);
  grant();
  await tick();
  expect(view.departures).toEqual([]);
});

test("a navigation that never leaves the launcher releases the form", async () => {
  const timers = controlledTimers();
  const view = await launcher("", "granted", { address: "https://old.example/", timers: timers.bindings });
  expect(view.departures).toHaveLength(1);
  timers.pending.find(timer => timer.delay === 15000).callback();
  expect(view.window.stopped).toBe(true);
  expect(view.window.document.getElementById("scan-press").disabled).toBe(false);
  expect(view.window.document.getElementById("main-status").textContent).toContain("page could not open");
});


test.each([390, 820])("camera at %ipx is fullscreen on phones and inline beside the tablet scan form", async width => {
  const { window, requests } = await launcher("?scan=1", "granted", { width, pairingDraft: { initialCode: "7KQ4", appearance: "dark" } });
  const style = element => window.getComputedStyle(window.document.getElementById(element));
  expect(style("camera").position).toBe(width < 600 ? "fixed" : "static");
  expect(window.document.getElementById("code")).toBeNull();
  expect(requests.find(request => request.command === "plugin:barcode-scanner|scan").args.windowed).toBe(true);
  if (width >= 600) expect(window.getComputedStyle(window.document.querySelector(".aperture")).height).toBe("280px");
});

test("foreground recovery returns a handed-off scan and fences its late result", async () => {
  const { window, calls, scans } = await launcher();
  Object.defineProperty(window.document, "hidden", { configurable: true, value: false });
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  scans[0]({ content: "7KQ4-M2XD" });
  await tick();
  expect(calls.filter(command => command === "plugin:pairing|return_to_connection")).toHaveLength(1);
  expect(window.document.documentElement.classList.contains("scanning")).toBe(false);
});


const controlledTimers = () => {
  const pending = [];
  const cleared = new Set();
  return {
    pending, cleared,
    bindings: {
      setTimeout: (callback, delay) => { const timer = { callback, delay }; pending.push(timer); return timer; },
      clearTimeout: timer => { if (timer) cleared.add(timer); },
    },
  };
};

test("an explicit scan cancels and fences the old reconnect callback", async () => {
  const timers = controlledTimers();
  let reachable = false;
  const view = await launcher("", "granted", {
    address: "https://old.example/",
    timers: timers.bindings, probe: () => reachable,
  });
  const retry = timers.pending.find(timer => timer.delay === 1000);
  expect(retry).toBeDefined();
  reachable = true;
  view.window.document.getElementById("scan-press").click();
  await tick();
  // Even a callback already queued before clearTimeout must be harmless.
  retry.callback();
  view.window.dispatchEvent(new view.window.Event("online"));
  await tick();
  expect(timers.cleared.has(retry)).toBe(true);
  expect(view.probes).toHaveLength(1);
  expect(view.departures).toEqual([]);
  expect(view.window.document.documentElement.classList.contains("scanning")).toBe(true);
});

test("cancelled replacement scan does not let foreground events resume an old target", async () => {
  const timers = controlledTimers();
  const view = await launcher("", "granted", { address: "https://old.example/", timers: timers.bindings, probe: () => false });
  view.window.document.getElementById("scan-press").click();
  await tick();
  view.window.document.getElementById("scan-cancel").click();
  view.window.dispatchEvent(new view.window.Event("pageshow"));
  await tick();
  expect(view.probes).toHaveLength(1);
  expect(view.window.document.body.dataset.screen).toBe("form");
});

test("remembered connection still retries when no user flow takes over", async () => {
  const timers = controlledTimers();
  let reachable = false;
  const address = "https://old.example/";
  const view = await launcher("", "granted", { address, timers: timers.bindings, probe: () => reachable });
  reachable = true;
  timers.pending.find(timer => timer.delay === 1000).callback();
  await tick();
  expect(view.probes).toHaveLength(2);
  expect(view.departures).toEqual([address]);
});

const machineAddress = "https://tend-relay.tend-relay.workers.dev/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/";

const machineFingerprint = "abcdefghijklmnopqrstuvwxyz234567";

test("an unpinned saved machine refuses before any plaintext probe", async () => {
  const view = await launcher("", "granted", { address: machineAddress });
  expect(view.departures).toEqual([]);
  expect(view.fetches).toEqual([]);
  expect(view.probes).toEqual([]);
  expect(view.window.document.body.dataset.screen).toBe("error");
  expect(view.window.document.body.textContent).toContain("trusted machine link");
});

test("an incoming pinned machine replaces the previously sealed connection and persists its exact namespace", async () => {
  const view = await launcher("", "granted", {
    incoming: `tend://open?url=${encodeURIComponent(`${machineAddress}#key=${machineFingerprint}`)}`,
    local: "http://127.0.0.1:9137/",
  });
  expect(view.departures).toEqual(["http://127.0.0.1:9137/"]);
  expect(view.requests.find(request => request.command === "open_line").args).toEqual({
    lines: [machineAddress.replace("https:", "wss:") + "pipe"], fingerprint: machineFingerprint,
  });
  expect(view.fetches).toEqual([]);
  expect(view.probes).toEqual([]);
  expect(view.window.localStorage.getItem("tend.address")).toBeNull();
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual({
    lines: [machineAddress.replace("https:", "wss:") + "pipe"], fingerprint: machineFingerprint,
  });
});

test("a machine link without its pin cannot reopen a different remembered destination", async () => {
  const view = await launcher("", "granted", { incoming: `tend://open?url=${encodeURIComponent(machineAddress)}` });
  expect(view.departures).toEqual([]);
  expect(view.calls).not.toContain("open_line");
  expect(view.fetches).toEqual([]);
  expect(view.window.document.body.textContent).toContain("trusted fingerprint");
});

test("a cached pinned machine reconnects through its exact sealed route without a Mac handoff", async () => {
  const line = { lines: [machineAddress.replace("https:", "wss:") + "pipe"], fingerprint: machineFingerprint };
  const view = await launcher("", "granted", { line, local: "http://127.0.0.1:9137/" });
  expect(view.requests.find(request => request.command === "open_line").args).toEqual(line);
  expect(view.departures).toEqual(["http://127.0.0.1:9137/"]);
  expect(view.fetches).toEqual([]);
  expect(view.probes).toEqual([]);
});

test("a cold launch opens the saved home's trusted local shell while home is offline", async () => {
  const installation = "a".repeat(26), route = "b".repeat(26);
  const home = { lines: [`wss://tend-relay.tend-relay.workers.dev/h/${installation}/pipe`], fingerprint: "c".repeat(32) };
  const machine = { lines: [`wss://tend-relay.tend-relay.workers.dev/i/${installation}/m/${route}/pipe`], fingerprint: "d".repeat(32) };
  const view = await launcher("", "granted", {
    fresh: true,
    catalog: { home, machines: [machine] },
    openLine: async ({ lines }) => {
      if (lines[0] === home.lines[0]) return "http://127.0.0.1:9137/";
      throw new Error("unexpected line");
    },
  });
  await tick();
  expect(view.requests.filter(request => request.command === "open_line").map(request => request.args)).toEqual([home]);
  expect(view.departures).toEqual(["http://127.0.0.1:9137/"]);
  expect(JSON.parse(view.window.localStorage.getItem("tend.home-line"))).toEqual({ kind: "sealed", ...home });
});

test("a saved home whose native shell cannot open never silently selects a peer endpoint", async () => {
  const installation = "a".repeat(26), route = "b".repeat(26);
  const home = { lines: [`wss://tend-relay.tend-relay.workers.dev/h/${installation}/pipe`], fingerprint: "c".repeat(32) };
  const machine = { lines: [`wss://tend-relay.tend-relay.workers.dev/i/${installation}/m/${route}/pipe`], fingerprint: "d".repeat(32) };
  const view = await launcher("", "granted", { fresh: true, catalog: { home, machines: [machine] }, openLine: async () => { throw new Error("native shell unavailable"); } });
  expect(view.requests.filter(request => request.command === "open_line").map(request => request.args)).toEqual([home]);
  expect(view.departures).toEqual([]);
  expect(view.window.document.body.dataset.screen).toBe("error");
})
