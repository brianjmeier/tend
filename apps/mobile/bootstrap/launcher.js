import { createDestinationStore } from "./connection-model.js";
import {
  fragmentWithoutKey,
  parseIncomingMachineAddress,
  parseTendScan,
  pairingCodeFromFragment,
  pipeUrlOf,
  sealFingerprintOf,
} from "./pair-url.js";
import { REOPEN_LADDER_MS, reopenDelay } from "./reconnect.js";
import { withDeadline } from "./deadline.js";

const RELAY_ORIGIN = "https://tend-door.tend-relay.workers.dev";
const REFUSED_SENTENCE = "The sealed line closed (4403 the phone expects another home).";

const routeInLine = (line) => {
  const match = /^wss?:\/\/[^/]+\/r\/([a-z2-7]{26})\/pipe$/.exec(String(line));
  return match === null ? null : match[1];
};

const destinations = createDestinationStore(localStorage, RELAY_ORIGIN);
const body = document.body;
const mainStatus = document.getElementById("main-status");
const handoff = ["scan", "connect"].some(key => new URLSearchParams(location.search).get(key) === "1");
const codeHandoff = new URLSearchParams(location.search).get("connect") === "1";
let lastAttempt = null;
let reopenRung = 0;
let reopenTimer;
let reconnectGeneration = 0;

const invoke = globalThis.__TAURI__?.core?.invoke;
const listen = globalThis.__TAURI__?.event?.listen;
const canScan = typeof invoke === "function";
const canSeal = canScan;
if (canScan) body.dataset.canScan = "";

const show = (screen) => {
  body.dataset.screen = screen;
  document.documentElement.classList.toggle("scanning", screen === "scan");
  document.getElementById("scan-press").disabled = screen === "loading" || screen === "scan";
  document.getElementById("try-again").hidden = screen !== "error";
  if (screen === "loading") say(mainStatus, "Connecting…");
};

const say = (where, text, tone) => {
  where.textContent = text;
  where.dataset.tone = tone ?? "";
};

const fail = (sentence) => {
  opening = false;
  say(mainStatus, sentence, "bad");
  show("error");
};

const somewhereToGo = () => lastAttempt !== null;

const reopen = () => {
  if (opening || scanning || lastAttempt === null) return;
  return open(lastAttempt);
};

const stopReconnecting = () => {
  reconnectGeneration += 1;
  clearTimeout(reopenTimer);
  reopenTimer = undefined;
};

const chooseConnection = () => {
  stopReconnecting();
  lastAttempt = null;
  reopenRung = 0;
};

const scheduleReopen = () => {
  stopReconnecting();
  const generation = reconnectGeneration;
  const wait = reopenDelay(reopenRung);
  if (reopenRung < REOPEN_LADDER_MS.length) reopenRung += 1;
  reopenTimer = setTimeout(() => {
    if (generation !== reconnectGeneration || opening || scanning) return;
    reopenTimer = undefined;
    void reopen();
  }, wait);
};

const reopenNow = () => {
  if (!somewhereToGo() || document.hidden || opening || scanning) return;
  stopReconnecting();
  void reopen();
};

let opening = false;

const prepareConnection = async (address) => {
  if (!canScan) return;
  say(mainStatus, "Preparing connection…");
  await withDeadline(invoke("plugin:pairing|allow_connection", { address }), {
    ms: 8000,
    timers: {
      setTimeout: (callback, delay) => setTimeout.call(window, callback, delay),
      clearTimeout: handle => clearTimeout.call(window, handle),
    },
    expired: () => { throw new Error("The app did not answer in time."); },
  });
};

const depart = (address) => {
  say(mainStatus, "Opening Tend…");
  const timer = setTimeout(() => {
    window.stop();
    fail("The Tend page could not open. Try again.");
  }, 15000);
  window.addEventListener("pagehide", () => clearTimeout(timer), { once: true });
  location.replace(address);
};

/* The sealed way in: the shell dials the door, proves the home by its
   fingerprint, and answers the webview from 127.0.0.1. */
const openSealed = async (line, fragment, remember, pairingCode) => {
  let local;
  try {
    local = await invoke("open_line", { lines: line.lines, fingerprint: line.fingerprint, audience: line.audience, ...(pairingCode === undefined ? {} : { pairingCode }) });
    await prepareConnection(local);
  } catch (error) {
    const reason = String(error);
    const isSealRefused = reason.includes(REFUSED_SENTENCE);
    if (isSealRefused && line.audience === "home") {
      opening = false;
      chooseConnection();
      say(mainStatus, "Scan the pairing QR from Tend on your computer.");
      show("form");
      await invoke("forget_trust").catch(() => {});
      return;
    }
    if (isSealRefused) {
      fail("This machine's secure key changed. Open Tend from your paired computer first.");
      return;
    }
    fail(`Tend could not be reached. Reconnecting… (${reason.slice(0, 120)})`);
    scheduleReopen();
    return;
  }
  clearTimeout(reopenTimer);
  reopenRung = 0;
  if (remember) {
    destinations.remember({ kind: "sealed", ...line });
  }
  depart(`${local}${fragmentWithoutKey(fragment)}`);
};

const open = async (attempt) => {
  if (opening || scanning) return;
  const { destination, fragment = "", remember = false, pairingCode } = attempt;
  stopReconnecting();
  if (lastAttempt?.destination.base !== destination.base) reopenRung = 0;
  lastAttempt = attempt;
  opening = true;
  show("loading");
  if (destination.kind === "sealed") {
    await openSealed(destination, fragment, remember, pairingCode);
    return;
  }
  const fingerprint = canSeal ? sealFingerprintOf(fragment) : null;
  if (fingerprint !== null) {
    await openSealed({ kind: "sealed", lines: [pipeUrlOf(destination.base)], fingerprint, audience: "home" }, fragment, remember, pairingCode);
    return;
  }
  fail("Scan the pairing QR from Tend on your computer to connect securely.");
};

document.getElementById("connection-form").addEventListener("submit", event => {
  event.preventDefault();
});
document.getElementById("try-again").addEventListener("click", () => {
  say(mainStatus, "");
  if (somewhereToGo()) reopenNow();
  else show("form");
});

const cameraAllowed = async () => {
  const asked = await invoke("plugin:barcode-scanner|check_permissions");
  if (asked?.camera === "granted") return true;
  const answer = await invoke("plugin:barcode-scanner|request_permissions");
  return answer?.camera === "granted";
};

let scanning = false;
let scanGeneration = 0;
const scan = async () => {
  if (opening || scanning) return;
  chooseConnection();
  scanning = true;
  const generation = ++scanGeneration;
  say(mainStatus, "");
  try {
    const allowed = await cameraAllowed();
    if (generation !== scanGeneration) return;
    if (!allowed) {
      say(mainStatus, "Tend needs the camera to scan", "bad");
      return;
    }
    show("scan");
    const scanned = await invoke("plugin:barcode-scanner|scan", {
      formats: ["QR_CODE"],
      windowed: true,
      cameraDirection: "back",
    });
    if (generation !== scanGeneration) return;
    scanning = false;
    show("form");
    const target = parseTendScan(scanned?.content);
    const fingerprint = target === null ? null : sealFingerprintOf(target.fragment);
    if (target !== null && canSeal && fingerprint !== null) {
      const destination = { kind: "sealed", lines: [pipeUrlOf(target.base)], fingerprint, audience: "home" };
      await open({ destination, fragment: target.fragment, pairingCode: pairingCodeFromFragment(target.fragment), remember: true });
      return;
    }
    say(mainStatus, "Scan the QR shown by Tend on your computer.", "bad");
  } catch (error) {
    if (generation !== scanGeneration) return;
    show("form");
    if (/cancel/i.test(String(error))) {
      cancelScan();
    } else {
      console.error("[Tend camera] Native scanner failed:", error);
      say(mainStatus, "The camera could not scan", "bad");
    }
  } finally {
    if (generation === scanGeneration) scanning = false;
  }
};
document.getElementById("scan-press").addEventListener("click", scan);
const cancelScan = () => {
  scanGeneration += 1;
  scanning = false;
  void invoke("plugin:barcode-scanner|cancel").catch(() => {});
  show("form");
  if (handoff) void invoke("plugin:pairing|return_to_connection").catch(() => say(mainStatus, "The connection could not reopen. Try again.", "bad"));
};
document.getElementById("scan-cancel").addEventListener("click", cancelScan);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !opening && body.dataset.screen === "scan") {
    cancelScan();
  }
  if (!document.hidden && body.dataset.screen === "error" && somewhereToGo()) reopenNow();
});
window.addEventListener("pageshow", reopenNow);
window.addEventListener("online", reopenNow);


const acceptIncomingMachineAddress = (incoming) => {
  const target = parseIncomingMachineAddress(incoming, RELAY_ORIGIN);
  if (target === null) {
    if (incoming === null || incoming === undefined || incoming === "") return false;
    fail("This machine link needs a trusted fingerprint from Tend on your computer.");
    return true;
  }
  if (!canSeal) {
    fail("This machine connection needs the Tend app's secure connection support.");
    return true;
  }
  const known = destinations.machines().some(machine =>
    machine.audience === target.route && machine.fingerprint === target.fingerprint && machine.lines.length === 1 && machine.lines[0] === target.line);
  if (!known) {
    fail("Open Tend from your paired computer first; this machine is not in the list it sent.");
    return true;
  }
  const destination = { kind: "sealed", lines: [target.line], fingerprint: target.fingerprint, audience: target.route };
  destinations.remember(destination);
  if (!opening) void open({ destination });
  return true;
};

const resumeConnection = () => {
  const destination = canSeal ? destinations.home() ?? destinations.read({ canSeal }) : destinations.read({ canSeal });
  if (destination === null) return;
  destinations.remember(destination);
  void open({ destination });
};
const start = async () => {
  let appearance = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  if (canScan && handoff) {
    try {
      const context = await invoke("plugin:pairing|pairing_draft");
      if (context.appearance === "light" || context.appearance === "dark") appearance = context.appearance;
    } catch {
      fail("The camera could not be prepared. Try scanning again.");
      document.documentElement.removeAttribute("data-booting");
      return;
    }
  }
  document.documentElement.dataset.appearance = appearance;
  document.documentElement.removeAttribute("data-booting");
  if (canScan && codeHandoff) {
    show("form");
    return;
  }
  if (canScan && handoff) {
    void scan();
    return;
  }
  if (canSeal) {
    try {
      const catalog = await invoke("saved_destinations");
      if (catalog?.home && Array.isArray(catalog.machines)) {
        destinations.remember({ kind: "sealed", lines: catalog.home.lines, fingerprint: catalog.home.fingerprint, audience: "home" });
        destinations.rememberMachines(catalog.machines.map(machine => ({ kind: "sealed", lines: machine.lines, fingerprint: machine.fingerprint, audience: routeInLine(machine.lines[0]) })));
      }
    } catch { /* A corrupt or unavailable native catalog never invents a destination. */ }
  }
  if (typeof invoke === "function" && typeof listen === "function") {
    try {
      await listen("tend-opened-url", ({ payload }) => {
        if (acceptIncomingMachineAddress(payload)) {
          void invoke("take_opened_url").catch(() => {});
        }
      });
      const incoming = await invoke("take_opened_url");
      if (acceptIncomingMachineAddress(incoming)) return;
    } catch {
    }
  }

  resumeConnection();
};
void start();
