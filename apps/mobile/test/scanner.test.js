import { readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { afterEach, expect, test } from "bun:test";
import * as pairUrl from "../bootstrap/pair-url.js";
import * as reconnect from "../bootstrap/reconnect.js";

const windows = [];
afterEach(async () => { await Promise.all(windows.splice(0).map(window => window.happyDOM.close())); });

const launcher = async (search = "?scan=1", permission = "granted", options = {}) => {
  const window = new Window({ url: `http://tauri.localhost/index.html${search}` });
  windows.push(window);
  const html = await readFile(new URL("../bootstrap/index.html", import.meta.url), "utf8");
  window.document.write(html.replace(/<script type="module">[\s\S]*?<\/script>/, ""));
  const calls = [];
  const scans = [];
  const requests = [];
  const departures = [];
  window.__TAURI__ = { core: { invoke: async (command, args) => {
    calls.push(command);
    requests.push({ command, args });
    if (command.endsWith("permissions")) return { camera: permission };
    if (command === "take_opened_url") return null;
    if (command === "open_line" && options.local) return options.local;
    if (command === "plugin:pairing|allow_connection") {
      if (options.grantError) throw new Error("Native permission unavailable");
      return options.grant;
    }
    return new Promise(resolve => { if (command.endsWith("|scan")) scans.push(resolve); });
  } } };
  window.localStorage.setItem("tend.line", JSON.stringify({ lines: ["wss://remembered.test"], fingerprint: "remembered" }));
  if (options.address) {
    window.localStorage.removeItem("tend.line");
    window.localStorage.setItem("tend.address", options.address);
  }
  const source = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import \{[\s\S]*?\} from "[^" ]+";/g, "");
  const bindings = { ...pairUrl, ...reconnect, window, globalThis: window, document: window.document, localStorage: window.localStorage, location: { search, replace: address => departures.push(address) }, ...(options.address ? { probeTendPage: async () => true } : {}) };
  new Function(...Object.keys(bindings), source)(...Object.values(bindings));
  await new Promise(resolve => setTimeout(resolve, 0));
  return { window, calls, scans, requests, departures };
};

test("explicit scan handoff opens the camera instead of reopening a remembered route", async () => {
  const { window, calls } = await launcher();
  expect(calls).toEqual(["plugin:barcode-scanner|check_permissions", "plugin:barcode-scanner|scan"]);
  expect(window.document.body.dataset.screen).toBe("scan");
});

test("camera denial keeps the launcher usable for manual code entry", async () => {
  const { window, calls } = await launcher("?scan=1", "denied");
  expect(calls).not.toContain("plugin:barcode-scanner|scan");
  expect(window.document.getElementById("main-status").textContent).toContain("camera");
  window.document.getElementById("type-press").click();
  expect(window.document.body.dataset.screen).toBe("type");
});


test("cancelling a scan keeps the remembered connection and offers a way back", async () => {
  const { window, calls } = await launcher();
  const remembered = window.localStorage.getItem("tend.line");
  window.document.getElementById("scan-cancel").click();
  expect(window.document.body.dataset.screen).toBe("main");
  expect(window.localStorage.getItem("tend.line")).toBe(remembered);
  const resume = window.document.getElementById("resume-press");
  expect(resume?.hidden).toBe(false);
  resume.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls).toContain("plugin:pairing|return_to_connection");
  expect(calls).not.toContain("open_line");
  expect(calls).not.toContain("close_line");
});


test("a cancelled scan cannot switch hosts, while a fresh scan opens its chosen connection", async () => {
  const { window, calls, scans, requests } = await launcher();
  const content = "https://relay.example/h/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD&key=abcdefghijklmnopqrstuvwxyz234567";
  window.document.getElementById("scan-cancel").click();
  scans[0]({ content });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls).not.toContain("open_line");
  window.document.getElementById("scan-press").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(scans).toHaveLength(2);
  scans[1]({ content });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(requests.find(request => request.command === "open_line").args).toEqual({
    lines: ["wss://relay.example/h/abcdefghijklmnopqrstuvwxyz/pipe"], fingerprint: "abcdefghijklmnopqrstuvwxyz234567",
  });
});


test.each([
  ["remembered relay", { address: "https://tend-relay.tend-relay.workers.dev/h/abcdefghijklmnopqrstuvwxyz/" }, "https://tend-relay.tend-relay.workers.dev/h/abcdefghijklmnopqrstuvwxyz/"],
  ["sealed loopback", { local: "http://127.0.0.1:41873/" }, "http://127.0.0.1:41873/"],
])("%s receives the scanner handoff before the launcher navigates", async (_, route, destination) => {
  let grant;
  const pending = new Promise(resolve => { grant = resolve; });
  const { requests, departures } = await launcher("", "granted", { ...route, grant: pending });
  expect(requests.find(request => request.command === "plugin:pairing|allow_connection")?.args).toEqual({ address: destination });
  expect(departures).toEqual([]);
  grant();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(departures).toEqual([destination]);
});

test("a failed handoff grant keeps the launcher visible instead of opening a page with a broken Scan button", async () => {
  const { window, departures } = await launcher("", "granted", {
    address: "https://tend-relay.tend-relay.workers.dev/h/abcdefghijklmnopqrstuvwxyz/", grantError: true,
  });
  expect(departures).toEqual([]);
  expect(window.document.body.dataset.screen).toBe("error");
  expect(window.document.getElementById("error-text").textContent).toContain("could not be prepared");
});
