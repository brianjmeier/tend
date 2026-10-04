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
    if (command === "plugin:pairing|pairing_draft") return options.station ?? { initialCode: "", appearance: "light" };
    if (command === "plugin:pairing|return_to_connection" || command === "plugin:barcode-scanner|cancel") return;
    if (command.endsWith("permissions")) return { camera: permission };
    if (command === "take_opened_url") return options.incoming ?? null;
    if (command === "open_line" && options.lineError) throw new Error(options.lineError);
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
  const bindings = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), fetch: async (...args) => { fetches.push(args); return options.fetch?.(...args) ?? { ok: false, status: 404 }; }, ...pairUrl, ...reconnect, ...connectionModel, ...deadline, window, globalThis: window, document: window.document, localStorage: window.localStorage, location: { search, replace: address => departures.push(address) }, ...(options.address || options.probe ? { probeTendPage: async address => { probes.push(address); return options.probe?.(address) ?? true; } } : {}), ...(typeof options.timers === "function" ? options.timers(window) : options.timers ?? {}) };
  if (options.lookupTimeoutMs !== undefined) bindings.lookupPairingHome = (origin, code, ports) => reconnect.lookupPairingHome(origin, code, { ...ports, timeoutMs: options.lookupTimeoutMs });
  new Function(...Object.keys(bindings), source)(...Object.values(bindings));
  await new Promise(resolve => setTimeout(resolve, 0));
  return { window, calls, scans, requests, departures, failures, fetches, probes };
};

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const pin = "abcdefghijklmnopqrstuvwxyz234567";
const home = "s4bxaw6gfqo3joeiuby64khe4b";
const authority = `https://tend-relay.tend-relay.workers.dev/h/${home}/`;
const line = { lines: [authority.replace("https:", "wss:") + "pipe"], fingerprint: pin };
const qr = `${authority}#pair=ABCD-EFGH&key=${pin}`;

test("a fresh launcher offers QR scanning without code entry or lookup", async () => {
  const view = await launcher("", "granted", { fresh: true });
  expect(view.window.document.getElementById("code")).toBeNull();
  expect(view.window.document.querySelector('input')).toBeNull();
  expect(view.window.document.getElementById("scan-press").textContent).toContain("Scan");
  expect(view.fetches).toEqual([]);
  expect(view.calls).not.toContain("open_line");
});

test("legacy code handoff opens the QR camera and preserves its old connection", async () => {
  const view = await launcher("?connect=1", "granted", { line, station: { initialCode: "ABCD-EFGH", appearance: "dark" } });
  expect(view.calls).toContain("plugin:barcode-scanner|scan");
  expect(view.fetches).toEqual([]);
  expect(view.departures).toEqual([]);
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
  expect(view.window.document.documentElement.dataset.appearance).toBe("dark");
});

test("handoff waits for appearance before showing UI or opening the camera", async () => {
  let release;
  const station = new Promise(resolve => { release = resolve; });
  const view = await launcher("?scan=1", "granted", { station });
  expect(view.window.document.documentElement.hasAttribute("data-booting")).toBe(true);
  expect(view.calls).toEqual(["plugin:pairing|pairing_draft"]);
  release({ appearance: "light" });
  await tick();
  expect(view.window.document.documentElement.dataset.appearance).toBe("light");
  expect(view.window.document.documentElement.hasAttribute("data-booting")).toBe(false);
  expect(view.calls).toContain("plugin:barcode-scanner|scan");
});

test("a pinned QR opens a sealed line, exchanges its code once and remembers only trust", async () => {
  const view = await launcher("?scan=1", "granted", { fresh: true, local: "http://127.0.0.1:9137/" });
  view.scans[0]({ content: qr });
  await tick();
  await tick();
  expect(view.requests.find(request => request.command === "open_line").args).toEqual(line);
  expect(view.departures).toEqual(["http://127.0.0.1:9137/#pair=ABCD-EFGH"]);
  expect(view.fetches).toEqual([]);
  expect(view.probes).toEqual([]);
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
  expect(view.window.localStorage.getItem("tend.line")).not.toContain("ABCD-EFGH");
  expect(view.window.localStorage.getItem("tend.address")).toBeNull();
  const next = await launcher("", "granted", { line: JSON.parse(view.window.localStorage.getItem("tend.line")), local: "http://127.0.0.1:9137/" });
  expect(next.departures).toEqual(["http://127.0.0.1:9137/"]);
  expect(next.fetches).toEqual([]);
  expect(next.calls).not.toContain("plugin:barcode-scanner|scan");
});

test.each(["ABCD-EFGH", `${authority}#pair=ABCD-EFGH`, `${authority}#pair=ABCD-EFGH&key=bad`, "https://example.com/not-tend"])("an untrusted QR %s never probes or opens a relay page", async content => {
  const view = await launcher("?scan=1", "granted", { fresh: true, probe: async () => true });
  view.scans[0]({ content });
  await tick();
  expect(view.probes).toEqual([]);
  expect(view.fetches).toEqual([]);
  expect(view.departures).toEqual([]);
  expect(view.calls).not.toContain("open_line");
  expect(view.window.localStorage.length).toBe(0);
  expect(view.window.document.body.dataset.screen).toBe("form");
  expect(view.window.document.getElementById("main-status").textContent).toContain("trusted Tend QR");
});

test("camera denial leaves QR retry usable and does not resume the old connection", async () => {
  const view = await launcher("?scan=1", "denied", { line });
  expect(view.calls).not.toContain("plugin:barcode-scanner|scan");
  expect(view.calls).not.toContain("open_line");
  expect(view.window.document.getElementById("scan-press").disabled).toBe(false);
  expect(view.window.document.getElementById("main-status").textContent).toContain("camera");
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
});

test("native scanner failure keeps QR retry available; cancellation returns to the handoff", async () => {
  const broken = await launcher();
  broken.failures[0](new Error("Camera unavailable"));
  await tick();
  expect(broken.window.document.getElementById("main-status").textContent).toContain("could not scan");
  expect(broken.window.document.getElementById("scan-press").disabled).toBe(false);
  const cancelled = await launcher();
  cancelled.failures[0](new Error("cancelled"));
  await tick();
  expect(cancelled.calls).toContain("plugin:pairing|return_to_connection");
});

test("cancelling a handoff scan fences a late result and keeps the remembered line", async () => {
  const view = await launcher("?scan=1", "granted", { line });
  view.window.document.getElementById("scan-cancel").click();
  view.scans[0]({ content: qr });
  await tick();
  expect(view.calls).toContain("plugin:pairing|return_to_connection");
  expect(view.calls).not.toContain("open_line");
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
});

test("foreground recovery cancels a handed-off camera and fences its late result", async () => {
  const view = await launcher();
  Object.defineProperty(view.window.document, "hidden", { configurable: true, value: false });
  view.window.document.dispatchEvent(new view.window.Event("visibilitychange"));
  view.scans[0]({ content: qr });
  await tick();
  expect(view.calls.filter(command => command === "plugin:pairing|return_to_connection")).toHaveLength(1);
  expect(view.calls).not.toContain("open_line");
});

test.each([390, 820])("the camera at %ipx preserves the QR launcher and cancels cleanly", async width => {
  const view = await launcher("?scan=1", "granted", { width, fresh: true });
  expect(view.window.getComputedStyle(view.window.document.getElementById("camera")).position).toBe(width < 600 ? "fixed" : "static");
  expect(view.requests.find(request => request.command === "plugin:barcode-scanner|scan").args.windowed).toBe(true);
  view.window.document.getElementById("scan-cancel").click();
  await tick();
  expect(view.window.document.documentElement.classList.contains("scanning")).toBe(false);
});

test("the selected local door receives scanner permission before navigation", async () => {
  let grant;
  const view = await launcher("", "granted", { line, local: "http://127.0.0.1:9137/", grant: new Promise(resolve => { grant = resolve; }) });
  expect(view.requests.find(request => request.command === "plugin:pairing|allow_connection").args).toEqual({ address: "http://127.0.0.1:9137/" });
  expect(view.departures).toEqual([]);
  grant();
  await tick();
  expect(view.departures).toEqual(["http://127.0.0.1:9137/"]);
});

test("failed native permission retains the trusted line and shows a recoverable error", async () => {
  const view = await launcher("", "granted", { line, local: "http://127.0.0.1:9137/", grantError: true });
  expect(view.departures).toEqual([]);
  expect(view.window.document.getElementById("scan-press").disabled).toBe(false);
  expect(view.window.document.getElementById("main-status").textContent).toContain("could not be reached");
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
});

const controlledTimers = () => {
  const pending = [], cleared = new Set();
  return { pending, cleared, bindings: {
    setTimeout: (callback, delay) => { const timer = { callback, delay }; pending.push(timer); return timer; },
    clearTimeout: timer => { if (timer) cleared.add(timer); },
  } };
};

test("an explicit scan cancels an old sealed reconnect and fences the old callback", async () => {
  const timers = controlledTimers();
  const view = await launcher("", "granted", { line, lineError: "away", timers: timers.bindings });
  const retry = timers.pending.find(timer => timer.delay === 1000);
  expect(retry).toBeDefined();
  view.window.document.getElementById("scan-press").click();
  await tick();
  retry.callback();
  view.window.dispatchEvent(new view.window.Event("online"));
  await tick();
  expect(timers.cleared.has(retry)).toBe(true);
  expect(view.calls.filter(command => command === "open_line")).toHaveLength(1);
  expect(view.departures).toEqual([]);
  expect(view.window.document.documentElement.classList.contains("scanning")).toBe(true);
});

test("a navigation that never departs releases QR retry", async () => {
  const timers = controlledTimers();
  const view = await launcher("", "granted", { line, local: "http://127.0.0.1:9137/", timers: timers.bindings });
  expect(view.departures).toHaveLength(1);
  timers.pending.find(timer => timer.delay === 15000).callback();
  expect(view.window.stopped).toBe(true);
  expect(view.window.document.getElementById("scan-press").disabled).toBe(false);
  expect(view.window.document.getElementById("main-status").textContent).toContain("page could not open");
});

const machineAddress = `https://tend-relay.tend-relay.workers.dev/i/${home}/m/o6v7jaozchxo4ft6w3hvjg4g43/`;
test.each([authority, machineAddress])("an unpinned saved route %s cannot probe a plaintext page", async address => {
  const view = await launcher("", "granted", { address, probe: async () => true });
  expect(view.departures).toEqual([]);
  expect(view.probes).toEqual([]);
  expect(view.fetches).toEqual([]);
  expect(view.calls).not.toContain("open_line");
  expect(view.window.localStorage.getItem("tend.address")).toBe(address);
});

test("an incoming trusted machine selects its own namespace and restarts there without pairing", async () => {
  const machineLine = { lines: [machineAddress.replace("https:", "wss:") + "pipe"], fingerprint: pin };
  const view = await launcher("", "granted", { incoming: `tend://open?url=${encodeURIComponent(`${machineAddress}#key=${pin}`)}`, local: "http://127.0.0.1:9137/" });
  expect(view.requests.find(request => request.command === "open_line").args).toEqual(machineLine);
  expect(view.departures).toEqual(["http://127.0.0.1:9137/"]);
  expect(view.fetches).toEqual([]);
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(machineLine);
  const next = await launcher("", "granted", { line: machineLine, local: "http://127.0.0.1:9137/" });
  expect(next.requests.find(request => request.command === "open_line").args).toEqual(machineLine);
  expect(next.calls).not.toContain("plugin:barcode-scanner|scan");
});

test("an incoming machine without its pin cannot resume another saved connection", async () => {
  const view = await launcher("", "granted", { incoming: `tend://open?url=${encodeURIComponent(machineAddress)}`, line });
  expect(view.calls).not.toContain("open_line");
  expect(view.departures).toEqual([]);
  expect(view.window.document.body.textContent).toContain("trusted fingerprint");
  expect(JSON.parse(view.window.localStorage.getItem("tend.line"))).toEqual(line);
});
