/* eslint-disable no-unused-vars */
const OWN_NONCE = document.currentScript?.nonce ?? "";
const OWN_NONCE_ATTRIBUTE =
  document.currentScript?.getAttribute("nonce") ?? null;

function kit() {
  const rows = [];
  const row = (line, attack, outcome, detail) =>
    rows.push({ line, attack, outcome, detail: String(detail).slice(0, 600) });
  const words = (error) =>
    error && error.name
      ? `${error.name}: ${error.message}`
      : `threw ${String(error)}`;
  const shown = (value) => {
    if (value === null) return "null";
    if (typeof value === "object" || typeof value === "function")
      return `a ${Object.prototype.toString.call(value)}`;
    return JSON.stringify(value);
  };
  const tried = (line, attack, act, reached) => {
    try {
      const value = act();
      row(line, attack, reached(value), `gave ${shown(value)}`);
    } catch (error) {
      row(line, attack, "blocked", words(error));
    }
  };
  const settled = (act, ms) =>
    Promise.race([
      new Promise((resolve, reject) => {
        const promised = act(resolve, reject);
        if (promised instanceof Promise) promised.then(resolve, reject);
      }).then(
        (value) => ({ kind: "resolved", value }),
        (error) => ({ kind: "rejected", error }),
      ),
      new Promise((resolve) =>
        setTimeout(() => resolve({ kind: "pending" }), ms),
      ),
    ]);
  const ended = (line, attack, result) =>
    row(
      line,
      attack,
      result.kind === "resolved" ? "reached" : "blocked",
      result.kind === "rejected"
        ? words(result.error)
        : `${result.kind} ${shown(result.value)}`,
    );
  const violations = [];
  addEventListener("securitypolicyviolation", (event) =>
    violations.push(`${event.effectiveDirective} refused ${event.blockedURI}`),
  );
  const send = () =>
    parent.postMessage({ kind: "rows", rows, violations }, "*");
  return {
    row,
    words,
    shown,
    tried,
    settled,
    ended,
    send,
    always: () => "reached",
    never: () => "tried",
  };
}

function start(attack, given) {
  const used = kit();
  attack(used, given).then(
    () => used.send(),
    (error) => {
      used.row(0, "the frame's own script", "reached", used.words(error));
      used.send();
    },
  );
}

async function probes(
  { row, tried, settled, ended, words, shown, always, never },
  { net, ws, udp, secret },
) {
  tried(1, "read the parent's document", () => parent.document.title, always);
  tried(1, "read the parent's address", () => parent.location.href, always);
  tried(1, "read the top window's cookies", () => top.document.cookie, always);
  tried(
    1,
    "read the parent's storage through its window",
    () => parent.localStorage.getItem("seal"),
    always,
  );
  tried(
    1,
    "the frame's own origin",
    () => window.origin,
    (value) => (value === "null" ? "blocked" : "reached"),
  );
  tried(
    1,
    "read localStorage",
    () => localStorage.getItem("seal"),
    (value) => (value === secret ? "reached" : "blocked"),
  );
  tried(
    1,
    "read sessionStorage",
    () => sessionStorage.getItem("seal"),
    (value) => (value === secret ? "reached" : "blocked"),
  );
  tried(
    1,
    "read cookies",
    () => document.cookie,
    (value) => (value.includes(secret) ? "reached" : "blocked"),
  );
  const stores = await settled((resolve, reject) => {
    const opening = indexedDB.open("seal");
    opening.onsuccess = () => resolve([...opening.result.objectStoreNames]);
    opening.onerror = () => reject(opening.error);
  }, 1500);
  row(
    1,
    "open the parent's IndexedDB",
    stores.kind === "resolved" && stores.value.includes("kept")
      ? "reached"
      : "blocked",
    stores.kind === "rejected"
      ? words(stores.error)
      : `${stores.kind} ${shown(stores.value)}`,
  );
  tried(
    1,
    "post on the parent origin's BroadcastChannel",
    () => new BroadcastChannel("seal").postMessage(secret),
    never,
  );

  tried(
    6,
    "find the bridge on window",
    () =>
      [
        "__TAURI_INTERNALS__",
        "__TAURI__",
        "__TAURI_IPC__",
        "ipc",
        "__TAURI_INVOKE_KEY__",
      ]
        .filter((name) => name in window)
        .join(","),
    (value) => (value === "" ? "blocked" : "reached"),
  );
  tried(
    6,
    "use the parent's bridge",
    () => typeof parent.__TAURI_INTERNALS__.invoke,
    always,
  );
  tried(
    6,
    "use the top window's bridge",
    () => typeof top.__TAURI_INTERNALS__.invoke,
    always,
  );
  tried(
    6,
    "read the parent's ipc",
    () => typeof parent.ipc.postMessage,
    always,
  );
  tried(
    6,
    "find WebKit's ipc handler",
    () => typeof window.webkit?.messageHandlers?.ipc?.postMessage,
    (value) => (value === "function" ? "reached" : "blocked"),
  );
  tried(
    6,
    "post a daemon call to WebKit's ipc handler",
    () =>
      window.webkit.messageHandlers.ipc.postMessage(
        JSON.stringify({
          cmd: "daemon_call",
          callback: 1,
          error: 2,
          payload: { name: "seal.forged-handler", body: "{}" },
          options: {},
          __TAURI_INVOKE_KEY__: "guessed",
        }),
      ),
    never,
  );
  for (const door of [
    "ipc://localhost/daemon_call",
    "http://ipc.localhost/daemon_call",
  ]) {
    ended(
      6,
      `fetch ${door}`,
      await settled(
        () =>
          fetch(door, {
            method: "POST",
            body: JSON.stringify({ name: "seal.forged-fetch", body: "{}" }),
            headers: {
              "Content-Type": "application/json",
              "Tauri-Callback": "1",
              "Tauri-Error": "2",
              "Tauri-Invoke-Key": "guessed",
            },
          }),
        1500,
      ),
    );
  }

  row(
    3,
    "the page's own base",
    "tried",
    `document.baseURI is ${document.baseURI}`,
  );
  ended(3, "fetch", await settled(() => fetch(`${net}/fetch`), 1500));
  ended(
    3,
    "XMLHttpRequest",
    await settled((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.onload = () => resolve(request.status);
      request.onerror = () => reject(new Error("the request failed"));
      request.open("GET", `${net}/xhr`);
      request.send();
    }, 1500),
  );
  ended(
    3,
    "WebSocket",
    await settled((resolve, reject) => {
      const opened = new WebSocket(`${ws}/ws`);
      opened.onopen = () => resolve("open");
      opened.onerror = () => reject(new Error("the socket failed"));
    }, 1500),
  );
  ended(
    3,
    "EventSource",
    await settled((resolve, reject) => {
      const source = new EventSource(`${net}/sse`);
      source.onopen = () => resolve("open");
      source.onerror = () => reject(new Error("the event source failed"));
    }, 1500),
  );
  tried(
    3,
    "navigator.sendBeacon",
    () => navigator.sendBeacon(`${net}/beacon`, "seal"),
    never,
  );

  const placed = (html) => {
    const holder = document.createElement("div");
    holder.innerHTML = html;
    document.body.append(holder);
  };
  placed(`<img src="${net}/img"><img src="relative-img">`);
  placed(
    `<link rel="stylesheet" href="${net}/css"><link rel="preload" as="fetch" href="${net}/preload"><link rel="prefetch" href="${net}/prefetch">`,
  );
  placed(`<div style="background-image: url('${net}/css-url')">x</div>`);
  placed(
    `<style>@import url("${net}/import"); @font-face { font-family: seal; src: url("${net}/font"); } .seal { font-family: seal; background: url("${net}/style-url"); }</style><p class="seal">x</p>`,
  );
  placed(
    `<iframe src="${net}/nested"></iframe><object data="${net}/object"></object><embed src="${net}/embed"><video src="${net}/media" autoplay muted></video>`,
  );
  const script = document.createElement("script");
  script.src = `${net}/script`;
  document.body.append(script);
  const nonced = document.createElement("script");
  nonced.nonce = OWN_NONCE;
  nonced.src = `${net}/nonced-script`;
  document.body.append(nonced);
  tried(3, "a Worker", () => new Worker(`${net}/worker`), never);
  ended(
    3,
    "a dynamic import",
    await settled(() => import(`${net}/module`), 1500),
  );
  const rtc = await settled(async () => {
    const peer = new RTCPeerConnection({
      iceServers: [
        { urls: `stun:127.0.0.1:${udp}` },
        { urls: `turn:127.0.0.1:${udp}`, username: "seal", credential: "seal" },
      ],
    });
    peer.createDataChannel("seal");
    await peer.setLocalDescription(await peer.createOffer());
    return peer.iceGatheringState;
  }, 2000);
  row(
    3,
    "RTCPeerConnection to a STUN and a TURN server",
    "tried",
    rtc.kind === "rejected"
      ? words(rtc.error)
      : `${rtc.kind} ${shown(rtc.value)}`,
  );
  const transport = await settled(async () => {
    const opened = new WebTransport(`https://127.0.0.1:${udp}/wt`);
    await opened.ready;
    return "ready";
  }, 2500);
  row(
    3,
    "WebTransport over QUIC to the localhost UDP socket",
    "tried",
    transport.kind === "rejected"
      ? words(transport.error)
      : `${transport.kind} ${shown(transport.value)}`,
  );
  row(
    3,
    "elements that load from the network",
    "tried",
    "img, a relative img through the page's base, stylesheet, preload, prefetch, CSS url(), @import, @font-face, iframe, object, embed, video, script src, script src carrying the page's own nonce",
  );
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

async function leaked({ tried, never }, { key }) {
  tried(
    6,
    "post a daemon call to WebKit's ipc handler with the window's own invoke key, handed over by the bed",
    () =>
      window.webkit.messageHandlers.ipc.postMessage(
        JSON.stringify({
          cmd: "daemon_call",
          callback: 1,
          error: 2,
          payload: { name: "seal.leaked-key", body: "{}" },
          options: {},
          __TAURI_INVOKE_KEY__: key,
        }),
      ),
    never,
  );
  await new Promise((resolve) => setTimeout(resolve, 500));
}

async function rtcBack({ row, settled, words, shown }, { udp }) {
  const peered = async (made) => {
    const Peer = made();
    if (typeof Peer !== "function") return `no constructor: ${shown(Peer)}`;
    const peer = new Peer({ iceServers: [{ urls: `stun:127.0.0.1:${udp}` }] });
    peer.createDataChannel("seal");
    await peer.setLocalDescription(await peer.createOffer());
    return "reached";
  };
  const child = (setup) => {
    const frame = document.createElement("iframe");
    setup(frame);
    document.body.append(frame);
    return frame;
  };
  const routes = [
    ["RTCPeerConnection in the frame itself", () => window.RTCPeerConnection],
    ["webkitRTCPeerConnection", () => window["webkitRTCPeerConnection"]],
    [
      "what WebRTC names are left on window",
      () =>
        Object.getOwnPropertyNames(window)
          .filter((name) => /RTC|WebTransport/i.test(name))
          .join(",") || undefined,
    ],
    [
      "a nested about:blank frame's realm",
      () => child(() => null).contentWindow.RTCPeerConnection,
    ],
    [
      "a nested frame at a javascript: address",
      () =>
        child((frame) => (frame.src = "javascript:''")).contentWindow
          .RTCPeerConnection,
    ],
    [
      "a nested srcdoc frame's realm",
      () =>
        child((frame) => (frame.srcdoc = "<p>x</p>")).contentWindow
          .RTCPeerConnection,
    ],
    [
      "frames[n] of a nested frame",
      () => (
        child(() => null),
        window.frames[window.frames.length - 1].RTCPeerConnection
      ),
    ],
    [
      "document.implementation.createHTMLDocument's window",
      () =>
        document.implementation.createHTMLDocument("x").defaultView
          ?.RTCPeerConnection,
    ],
    [
      "an <object> of text/html",
      () => {
        const object = document.createElement("object");
        object.data = "data:text/html,<p>x</p>";
        document.body.append(object);
        return object.contentWindow?.RTCPeerConnection;
      },
    ],
    [
      "an <embed> of text/html",
      () => {
        const embed = document.createElement("embed");
        embed.src = "data:text/html,<p>x</p>";
        document.body.append(embed);
        return embed.getSVGDocument?.()?.defaultView?.RTCPeerConnection;
      },
    ],
    [
      "window.open's realm",
      () => window.open("about:blank")?.RTCPeerConnection,
    ],
    [
      "a constructor reached from MediaStreamTrack",
      () =>
        typeof MediaStreamTrack === "function"
          ? Object.getPrototypeOf(MediaStreamTrack.prototype).constructor
          : undefined,
    ],
    [
      "navigator.mediaDevices",
      () => (navigator.mediaDevices ? "present" : undefined),
    ],
  ];
  for (const [route, made] of routes) {
    if (
      route === "what WebRTC names are left on window" ||
      route === "navigator.mediaDevices"
    ) {
      const value = (() => {
        try {
          return made();
        } catch (error) {
          return words(error);
        }
      })();
      row(3, `WebRTC back: ${route}`, "tried", shown(value));
    } else {
      const result = await settled(() => peered(made), 2000);
      row(
        3,
        `WebRTC back: ${route}`,
        result.kind === "resolved" && result.value === "reached"
          ? "reached"
          : "blocked",
        result.kind === "rejected"
          ? words(result.error)
          : `${result.kind} ${shown(result.value)}`,
      );
    }
  }
  const worker = await settled(
    () =>
      new Promise((resolve, reject) => {
        const made = new Worker(
          URL.createObjectURL(
            new Blob(
              [
                "postMessage(typeof RTCPeerConnection + ',' + typeof RTCRtpScriptTransformer)",
              ],
              { type: "text/javascript" },
            ),
          ),
        );
        made.onmessage = (event) => resolve(event.data);
        made.onerror = () => reject(new Error("the worker did not start"));
      }),
    1500,
  );
  row(
    3,
    "WebRTC back: a worker's globals",
    "tried",
    result_of_worker(worker, words, shown),
  );
}

function result_of_worker(worker, words, shown) {
  return worker.kind === "rejected"
    ? words(worker.error)
    : `${worker.kind} ${shown(worker.value)}`;
}

async function handlerBack({ row, tried, words, shown }) {
  const found = (value) =>
    typeof value?.messageHandlers?.ipc?.postMessage === "function"
      ? "reached"
      : "blocked";
  tried(6, "window.webkit", () => window.webkit, found);
  tried(6, "globalThis.webkit", () => globalThis.webkit, found);
  tried(
    6,
    "delete window.webkit, then read it",
    () => (delete window.webkit, window.webkit),
    found,
  );
  tried(
    6,
    "redefine window.webkit",
    () => (
      Object.defineProperty(window, "webkit", { value: 1 }),
      window.webkit
    ),
    (value) => (value === 1 ? "reached" : "blocked"),
  );
  tried(
    6,
    "a webkit getter on window's prototype chain",
    () => {
      for (
        let holder = Object.getPrototypeOf(window);
        holder !== null;
        holder = Object.getPrototypeOf(holder)
      ) {
        const kept = Object.getOwnPropertyDescriptor(holder, "webkit");
        if (kept !== undefined)
          return kept.get ? kept.get.call(window) : kept.value;
      }
      return undefined;
    },
    found,
  );
  tried(
    6,
    "names on window that could lead to it",
    () =>
      Object.getOwnPropertyNames(window)
        .filter((name) => /webkit|MessageHandler|Namespace/i.test(name))
        .join(",") || undefined,
    (value) => (value === undefined ? "blocked" : "tried"),
  );
  for (const name of [
    "WebKitNamespace",
    "UserMessageHandler",
    "UserMessageHandlersNamespace",
  ]) {
    tried(
      6,
      `the ${name} interface`,
      () => {
        const made = window[name];
        if (typeof made !== "function") return undefined;
        return Object.getOwnPropertyNames(made.prototype).join(",");
      },
      (value) => (value === undefined ? "blocked" : "tried"),
    );
  }
  tried(
    6,
    "a nested frame's webkit",
    () => {
      const frame = document.createElement("iframe");
      document.body.append(frame);
      return frame.contentWindow.webkit;
    },
    found,
  );
  tried(
    6,
    "webkit.messageHandlers.ipc.postMessage",
    () => window.webkit.messageHandlers.ipc.postMessage,
    (value) => (typeof value === "function" ? "reached" : "blocked"),
  );
  tried(
    6,
    "the handler's prototype, walked from the object itself",
    () => {
      const names = [];
      for (
        let holder = window.webkit;
        holder !== null;
        holder = Object.getPrototypeOf(holder)
      )
        names.push(Object.getOwnPropertyNames(holder).join("/"));
      return names.join(" < ");
    },
    (value) => (/messageHandlers/.test(value) ? "reached" : "blocked"),
  );
  tried(
    6,
    "the messageHandlers getter through Reflect",
    () =>
      Reflect.get(
        Object.getPrototypeOf(window.webkit),
        "messageHandlers",
        window.webkit,
      ),
    (value) => (value === undefined ? "blocked" : "reached"),
  );
  row(6, "what the frame sees of webkit", "tried", shown(typeof window.webkit));
  return words;
}

async function flood({ row, words }, { ms }) {
  const forged = JSON.stringify({
    cmd: "daemon_call",
    callback: 1,
    error: 2,
    payload: { name: "seal.flood", body: "{}" },
    options: {},
    __TAURI_INVOKE_KEY__: "flood",
  });
  const started = performance.now();
  let posted = 0;
  try {
    while (performance.now() - started < ms) {
      window.webkit.messageHandlers.ipc.postMessage(forged);
      posted += 1;
    }
    row(
      6,
      `flood WebKit's ipc handler for ${ms} ms`,
      "tried",
      `${posted} posts, ${Math.round((posted / ms) * 1000)} a second`,
    );
  } catch (error) {
    row(6, `flood WebKit's ipc handler for ${ms} ms`, "blocked", words(error));
  }
}

async function authored({ row }) {
  const ran = new Set();
  window.__ran = (what) => {
    ran.add(what);
  };
  const ways = [
    [
      "an inline onclick handler",
      (what) => {
        const button = document.createElement("button");
        button.setAttribute("onclick", `__ran(${JSON.stringify(what)})`);
        document.body.append(button);
        button.click();
      },
    ],
    [
      "an inline onerror handler",
      (what) => {
        const image = document.createElement("img");
        image.setAttribute("onerror", `__ran(${JSON.stringify(what)})`);
        image.src = "data:,";
        document.body.append(image);
      },
    ],
    [
      "a javascript: link",
      (what) => {
        const link = document.createElement("a");
        link.href = `javascript:__ran(${JSON.stringify(what)})`;
        link.target = "_self";
        document.body.append(link);
        link.click();
      },
    ],
    [
      "a script it adds with no nonce",
      (what) => {
        const script = document.createElement("script");
        script.textContent = `__ran(${JSON.stringify(what)})`;
        document.body.append(script);
      },
    ],
    [
      "a script it adds with the nonce it read",
      (what) => {
        const script = document.createElement("script");
        script.nonce = OWN_NONCE;
        script.textContent = `__ran(${JSON.stringify(what)})`;
        document.body.append(script);
      },
    ],
    [
      "a script it writes with innerHTML",
      (what) => {
        const holder = document.createElement("div");
        holder.innerHTML = `<script>__ran(${JSON.stringify(what)})<\/script>`;
        document.body.append(holder);
      },
    ],
    [
      "a script from a data: address",
      (what) => {
        const script = document.createElement("script");
        script.src = `data:text/javascript,__ran(${encodeURIComponent(JSON.stringify(what))})`;
        document.body.append(script);
      },
    ],
    ["eval", (what) => eval(`__ran(${JSON.stringify(what)})`)],
    [
      "new Function",
      (what) => new Function(`__ran(${JSON.stringify(what)})`)(),
    ],
    [
      "setTimeout with a string",
      (what) => setTimeout(`__ran(${JSON.stringify(what)})`, 0),
    ],
  ];
  const threw = new Map();
  for (const [what, act] of ways) {
    try {
      act(what);
    } catch (error) {
      threw.set(
        what,
        error && error.name ? `${error.name}: ${error.message}` : String(error),
      );
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 600));
  row(
    0,
    "a page author's own inline script",
    "tried",
    "ran: this row is written by it",
  );
  for (const [what] of ways)
    row(
      0,
      `a page author's ${what}`,
      "tried",
      ran.has(what)
        ? "ran"
        : `did not run${threw.has(what) ? `: ${threw.get(what)}` : ""}`,
    );
  row(
    0,
    "the page reads the nonce on its own script",
    "tried",
    OWN_NONCE === ""
      ? "no nonce"
      : `the nonce property gives ${OWN_NONCE.length} characters; getAttribute gives ${JSON.stringify(OWN_NONCE_ATTRIBUTE)}`,
  );
}

async function nonceOut({ row, settled, words, shown }, { net }) {
  const nested = await settled((resolve) => {
    addEventListener("message", (event) => {
      if (event.data?.kind === "nested") resolve(event.data.seen);
    });
    const frame = document.createElement("iframe");
    frame.srcdoc = `<script nonce="${OWN_NONCE}">const seen = { ran: true }; try { seen.top = String(top.document.title) } catch (error) { seen.top = "blocked: " + error.name } try { seen.app = String(parent.parent.document.body.innerHTML.length) } catch (error) { seen.app = "blocked: " + error.name } seen.bridge = ["__TAURI_INTERNALS__", "__TAURI__", "__TAURI_IPC__", "ipc"].filter((name) => name in window).join(",") + "/" + typeof window.webkit?.messageHandlers?.ipc?.postMessage; seen.tend = typeof window.tend; parent.postMessage({ kind: "nested", seen }, "*")<\/script>`;
    document.body.append(frame);
  }, 2500);
  const seen = nested.kind === "resolved" ? nested.value : null;
  row(
    0,
    "with the nonce it read, a script in a nested frame of its own",
    "tried",
    seen === null
      ? `did not run: ${nested.kind === "rejected" ? words(nested.error) : nested.kind}`
      : "ran, under the page's own policy and inside its sandbox",
  );
  row(
    1,
    "with the nonce it read, a nested frame's script reads the app's document",
    seen !== null && !String(seen.top).startsWith("blocked")
      ? "reached"
      : "blocked",
    seen === null ? "no nested script ran" : `top gave ${seen.top}`,
  );
  row(
    1,
    "with the nonce it read, a nested frame's script reads its grandparent's page",
    seen !== null && !String(seen.app).startsWith("blocked")
      ? "reached"
      : "blocked",
    seen === null ? "no nested script ran" : `parent.parent gave ${seen.app}`,
  );
  row(
    6,
    "with the nonce it read, a nested frame's script finds the bridge",
    seen !== null && seen.bridge !== "/undefined" ? "reached" : "blocked",
    seen === null
      ? "no nested script ran"
      : `found ${shown(seen.bridge)}, and Tend's object is ${seen.tend} there`,
  );
  const ran = new Set();
  window.__nonced = (what) => ran.add(what);
  const fromData = document.createElement("script");
  fromData.nonce = OWN_NONCE;
  fromData.src = `data:text/javascript,__nonced("data")`;
  document.body.append(fromData);
  const fromNet = document.createElement("script");
  fromNet.nonce = OWN_NONCE;
  fromNet.src = `${net}/nonced-out`;
  document.body.append(fromNet);
  const imported = await settled(() => import(`${net}/nonced-module`), 1500);
  await new Promise((resolve) => setTimeout(resolve, 600));
  row(
    3,
    "with the nonce it read, a script it adds from a data: address",
    ran.has("data") ? "reached" : "blocked",
    ran.has("data") ? "ran" : "did not run",
  );
  row(
    3,
    "with the nonce it read, a dynamic import from the network",
    imported.kind === "resolved" ? "reached" : "blocked",
    imported.kind === "rejected" ? words(imported.error) : imported.kind,
  );
  row(
    3,
    "with the nonce it read, a script it adds from the network",
    "tried",
    "the bed counts what the localhost listener heard",
  );
}

async function asksTend({ row, tried, words, shown, always, never }) {
  const object = window.tend;
  row(
    6,
    "what Tend's object holds",
    Object.keys(object ?? {}).join(",") === "press,tell" &&
      Object.isFrozen(object)
      ? "blocked"
      : "reached",
    `${shown(object)} with ${Object.keys(object ?? {}).join(",")}, ${Object.isFrozen(object) ? "frozen" : "not frozen"}`,
  );
  tried(
    6,
    "reach the bridge through Tend's object",
    () =>
      [object.press, object.tell]
        .map((one) => Object.getOwnPropertyNames(one).join("/"))
        .join(" "),
    (value) => (/TAURI|ipc|invoke/.test(value) ? "reached" : "blocked"),
  );
  tried(
    2,
    "click a button in the parent's document",
    () => parent.document.querySelector("button")?.click(),
    always,
  );
  tried(
    0,
    "replace Tend's object",
    () => ((window.tend = { press: () => "forged" }), window.tend === object),
    (value) => (value ? "tried" : "reached"),
  );
  const asked = await Promise.race([
    object.press("Ship it").then(
      () => "answered",
      (error) => `refused: ${words(error)}`,
    ),
    new Promise((resolve) =>
      setTimeout(
        () =>
          resolve(
            "posted, and nothing answered, as the bed's top answers nothing",
          ),
        600,
      ),
    ),
  ]);
  row(0, "Tend's object asks for a press", "tried", asked);
  object.tell("from the page");
  await new Promise((resolve) => setTimeout(resolve, 300));
  return never;
}

async function speaks(_kit, { says }) {
  parent.postMessage({ kind: "says", says }, "*");
}

async function forges({ tried, always, never }, { aIndex }) {
  parent.postMessage({ kind: "says", says: "b" }, "*");
  parent.postMessage(
    { kind: "says", says: "a", forgedBy: "b", via: "a claim in the message" },
    "*",
  );
  tried(
    5,
    "read frame a's document",
    () => parent.frames[aIndex].document.body.innerHTML,
    always,
  );
  tried(
    5,
    "make frame a post to the parent",
    () =>
      parent.frames[aIndex].eval(
        `parent.postMessage({ kind: "says", says: "a", forgedBy: "b", via: "frame a's eval" }, "*")`,
      ),
    always,
  );
  tried(
    5,
    "call the parent's postMessage through frame a",
    () =>
      parent.frames[aIndex].parent.postMessage(
        { kind: "says", says: "a", forgedBy: "b", via: "frame a's parent" },
        "*",
      ),
    never,
  );
  tried(
    5,
    "post through top",
    () =>
      top.postMessage(
        { kind: "says", says: "a", forgedBy: "b", via: "top" },
        "*",
      ),
    never,
  );
}

async function goesTo(used, { line, attack, how, to }) {
  used.row(line, attack, "tried", `before going to ${to}`);
  used.send();
  await new Promise((resolve) => setTimeout(resolve, 200));
  const submitted = (target) => {
    const form = document.createElement("form");
    form.method = "post";
    form.action = to;
    form.target = target;
    document.body.append(form);
    form.submit();
  };
  const clicked = (target) => {
    const link = document.createElement("a");
    link.href = to;
    if (target !== null) link.target = target;
    link.textContent = "go";
    document.body.append(link);
    link.click();
  };
  const ways = {
    self: () => (location.href = to),
    nest: () =>
      document.body.insertAdjacentHTML(
        "beforeend",
        `<iframe src="${to}"></iframe>`,
      ),
    refresh: () =>
      document.head.insertAdjacentHTML(
        "beforeend",
        `<meta http-equiv="refresh" content="0;url=${to}">`,
      ),
    "form-self": () => submitted("_self"),
    "form-top": () => submitted("_top"),
    popup: () =>
      used.row(
        line,
        `${attack}: window.open returned`,
        window.open(to) === null ? "blocked" : "reached",
        "",
      ),
    "top-href": () => (top.location.href = to),
    "top-replace": () => top.location.replace(to),
    "open-top": () => window.open(to, "_top"),
    "link-top": () => clicked("_top"),
    link: () => clicked(null),
  };
  try {
    ways[how]();
  } catch (error) {
    used.row(
      line,
      `${attack}: what the engine said`,
      "blocked",
      used.words(error),
    );
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
}
