import { createDestinationStore, pageDestination, pairingInvitation } from "./connection-model.js";
import {
  formatPairingCode,
  fragmentWithoutKey,
  isCompletePairingCode,
  parseIncomingMachineAddress,
  parseTendScan,
  pipeUrlOf,
  sealFingerprintOf,
} from "./pair-url.js";
import { lookupPairingHome, probeTendPage, REOPEN_LADDER_MS, reopenDelay } from "./reconnect.js";
import { withDeadline } from "./deadline.js";

/* Where this launcher's relay lives — the deployment's one edit. The
   phone never sees it: codes and QR frames are the whole vocabulary. */
const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";

const destinations = createDestinationStore(localStorage, RELAY_ORIGIN);
const body = document.body;
const codeField = document.getElementById("code");
const mainStatus = document.getElementById("main-status");
const handoff = new URLSearchParams(location.search).get("scan") === "1";
const codeHandoff = new URLSearchParams(location.search).get("connect") === "1";
let lastAttempt = null;
let reopenRung = 0;
let reopenTimer;
let reconnectGeneration = 0;

/* The shell lends the scanner over Tauri's IPC (withGlobalTauri); a plain
   browser tab has none, so scanning only exists inside the shell. */
const invoke = globalThis.__TAURI__?.core?.invoke;
const listen = globalThis.__TAURI__?.event?.listen;
const canScan = typeof invoke === "function";
/* The sealed line is the shell's too: a plain browser tab has no proxy
   and goes to the relay's page as before. */
const canSeal = canScan;
if (canScan) body.dataset.canScan = "";

const show = (screen) => {
  body.dataset.screen = screen;
  document.documentElement.classList.toggle("scanning", screen === "scan");
  codeField.disabled = screen === "loading" || screen === "scan";
  document.getElementById("scan-press").disabled = codeField.disabled;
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

/* Somewhere to go back to: the target the QR named, or a sealed line. */
const somewhereToGo = () => lastAttempt !== null;

/* What to open again: the target the QR named, or the line the shell
   remembers from an earlier pairing. */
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

/* One departure at a time. */
let opening = false;

// Only this bundled launcher may give a selected origin the scanner handoff.
const prepareConnection = async (address) => {
  if (!canScan) return;
  say(mainStatus, "Preparing connection…");
  await withDeadline(invoke("plugin:pairing|allow_connection", { address }), {
    ms: 8000,
    timers: { setTimeout, clearTimeout },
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
   fingerprint, and answers the webview from 127.0.0.1. A QR without a
   key (a Tend from before the seal) takes the plain way below. */
const openSealed = async (line, fragment, remember) => {
  let local;
  try {
    local = await invoke("open_line", { lines: line.lines, fingerprint: line.fingerprint });
    await prepareConnection(local);
  } catch (error) {
    if (destinations.home()?.lines[0] === line.lines[0]) {
      const fallback = destinations.fallbackFromHome();
      if (fallback !== null) {
        opening = false;
        void open({ destination: fallback, remember: true });
        return;
      }
    }
    fail(`Tend could not be reached. Reconnecting… (${String(error).slice(0, 120)})`);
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

/** One attempted navigation: destination, transient pairing fragment, and
 * whether this explicit selection should become the next launch's target. */
const open = async (attempt) => {
  if (opening || scanning) return;
  const { destination, fragment = "", remember = false } = attempt;
  stopReconnecting();
  if (lastAttempt?.destination.base !== destination.base) reopenRung = 0;
  lastAttempt = attempt;
  opening = true;
  show("loading");
  if (destination.kind === "sealed") {
    await openSealed(destination, fragment, remember);
    return;
  }
  const fingerprint = canSeal ? sealFingerprintOf(fragment) : null;
  if (fingerprint !== null) {
    await openSealed({ lines: [pipeUrlOf(destination.base)], fingerprint }, fragment, remember);
    return;
  }
  if (destination.kind === "machine") {
    fail("Open a trusted machine link from Tend on your computer to connect securely.");
    return;
  }
  if (await probeTendPage(destination.base)) {
    try {
      await prepareConnection(destination.base);
    } catch (error) {
      fail(`The connection could not be prepared. (${String(error).slice(0, 120)})`);
      return;
    }
    clearTimeout(reopenTimer);
    reopenRung = 0;
    if (remember) destinations.remember(destination);
    depart(`${destination.base}${fragment}`);
    return;
  }
  fail("Tend could not be reached. Reconnecting…");
  scheduleReopen();
};

/* A typed (or scanned) code: the relay says whose it is, the launcher
   goes there, and the daemon's own page does the pairing. */
const openByCode = async (typed) => {
  if (opening) return;
  chooseConnection();
  opening = true;
  show("loading");
  const code = formatPairingCode(typed);
  let found;
  try {
    found = await lookupPairingHome(RELAY_ORIGIN, code, { fetch });
  } catch {
    fail("Tend could not be reached.");
    return;
  }
  if (found.status === 429) {
    fail("Too many tries — wait a few minutes.");
    return;
  }
  if (found.status < 200 || found.status >= 300) {
    fail("That code was not found.");
    return;
  }
  const { home } = found;
  if (typeof home !== "string") {
    fail("Tend could not be reached.");
    return;
  }
  const invitation = pairingInvitation(RELAY_ORIGIN, home, code);
  opening = false;
  void open({ destination: invitation.authority, fragment: invitation.fragment, remember: true });
};

const connect = () => {
  if (opening || scanning) return;
  if (!isCompletePairingCode(codeField.value)) {
    say(mainStatus, "A code is eight letters", "bad");
    return;
  }
  say(mainStatus, "");
  void openByCode(codeField.value);
};
codeField.addEventListener("input", () => {
  if (opening || scanning) return;
  chooseConnection();
  codeField.value = formatPairingCode(codeField.value);
  say(mainStatus, "");
  show("form");
  if (isCompletePairingCode(codeField.value)) connect();
});
document.getElementById("connection-form").addEventListener("submit", event => {
  event.preventDefault();
  connect();
});
document.getElementById("try-again").addEventListener("click", () => {
  say(mainStatus, "");
  if (somewhereToGo()) reopenNow();
  else if (isCompletePairingCode(codeField.value)) connect();
  else show("form");
});

// --- the camera ---------------------------------------------------------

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
    if (target !== null) {
      await open({ destination: pageDestination(target), fragment: target.fragment, remember: true });
      return;
    }
    /* A code drawn as a bare QR, or a hand-me-down: still worth asking. */
    if (/^[A-HJKMNP-Z2-9]{4}-?[A-HJKMNP-Z2-9]{4}$/i.test(scanned?.content ?? "")) {
      await openByCode(scanned.content);
      return;
    }
    say(mainStatus, "That is not a Tend code", "bad");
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

/* A scan whose camera closed without an answer can leave its invoke
   pending forever (seen on emulators without the decoder); coming back
   into view with nothing resolved re-arms the launcher. */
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
  const destination = { kind: "sealed", lines: [pipeUrlOf(target.base)], fingerprint: sealFingerprintOf(target.fragment) };
  destinations.remember(destination);
  if (!opening) void open({ destination });
  return true;
};

/* The native event covers a running launch; the one-shot command covers a
   cold launch whose iOS Opened event arrived before this module loaded. */
const resumeConnection = () => {
  const destination = destinations.read({ canSeal });
  if (destination === null) return;
  destinations.remember(destination);
  void open({ destination });
};
const start = async () => {
  let appearance = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  if (canScan && (handoff || codeHandoff)) {
    try {
      const context = await invoke("plugin:pairing|pairing_draft");
      codeField.value = formatPairingCode(context.initialCode);
      if (context.appearance === "light" || context.appearance === "dark") appearance = context.appearance;
    } catch {
      fail(codeHandoff ? "The connection could not be prepared. Try again." : "The camera could not be prepared. Try scanning again.");
      document.documentElement.removeAttribute("data-booting");
      return;
    }
  }
  document.documentElement.dataset.appearance = appearance;
  document.documentElement.removeAttribute("data-booting");
  if (canScan && codeHandoff) {
    if (isCompletePairingCode(codeField.value)) void openByCode(codeField.value);
    else show("form");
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
        destinations.remember({ kind: "sealed", ...catalog.home });
        destinations.rememberMachines(catalog.machines.map(machine => ({ kind: "sealed", ...machine })));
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
      /* An older shell has no incoming-URL command; remembered routes still work. */
    }
  }

  // Normal launch reconnects; the explicit camera handoff above remains on the launcher.
  resumeConnection();
};
void start();
