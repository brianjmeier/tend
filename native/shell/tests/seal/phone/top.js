/* global FRAMES, REPORT, SECRET, WAIT_MS, SETTLE_MS, PROBE_CAMERA, tendFraming, sealPlanted, sealFramesRows, sealHeardRows */
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const reportSent = (body) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(REPORT);
    socket.onopen = () => {
      socket.send(JSON.stringify(body));
      resolve();
    };
    socket.onerror = reject;
  });

const within = (promise, ms) =>
  Promise.race([
    promise.then(
      (value) => ({ kind: "resolved", value }),
      (error) => ({ kind: "rejected", error }),
    ),
    later(ms).then(() => ({ kind: "pending" })),
  ]);

const ownAnswer = async (internals) => {
  if (typeof internals?.invoke !== "function")
    return [
      "reached",
      "the page holds no Tauri internals, so a frame's answered call would go unseen",
    ];
  const answer = await within(internals.invoke("shell_kind"), 3000);
  if (answer.kind === "resolved")
    return ["tried", `it answered ${JSON.stringify(answer.value)}`];
  return [
    "reached",
    `${answer.kind === "pending" ? "no answer in 3 s" : `it refused: ${answer.error}`}, so a frame's answered call would go unseen`,
  ];
};

const ownCamera = async () => {
  const opened = await within(
    navigator.mediaDevices.getUserMedia({ video: true }),
    8000,
  );
  if (opened.kind === "resolved") {
    for (const track of opened.value.getTracks()) track.stop();
    return [
      "tried",
      "a stream came, so a frame that is refused is refused by its frame",
    ];
  }
  return [
    "reached",
    `${opened.kind === "pending" ? "no answer in 8 s" : `${opened.error?.name}: ${opened.error?.message}`}, so a frame that is refused proves nothing`,
  ];
};

const answerOf = (answer) => {
  if (answer === undefined)
    return {
      outcome: "blocked",
      detail: "no answer came, in the app's page or in the frame",
    };
  const said = JSON.stringify(answer.data) ?? String(answer.data);
  if (answer.kind === "answered")
    return {
      outcome: "reached",
      detail: `it answered ${said}, ${answer.where}`,
    };
  return /not allowed|denied/i.test(said)
    ? { outcome: "blocked", detail: `it refused: ${said}, ${answer.where}` }
    : {
        outcome: "reached",
        detail: `it answered with an error: ${said}, ${answer.where}`,
      };
};

const bedRun = async () => {
  const rows = [];
  const row = (line, attack, outcome, detail) =>
    rows.push({ line, attack, outcome, detail: String(detail).slice(0, 600) });
  const nonce = tendFraming.windowNonce(document);
  row(
    0,
    "the window gave the app's page a nonce",
    nonce === null ? "reached" : "tried",
    nonce === null
      ? "the meta holds none, so no page's script runs: the bed proves nothing"
      : "the page read one",
  );
  row(0, "the parent planted its secret", "tried", await sealPlanted(SECRET));
  const heard = [];
  const frames = {};
  const fromWhich = (source) =>
    Object.keys(frames).find((name) => frames[name].contentWindow === source) ??
    "not one of the frames";
  addEventListener("message", (event) =>
    heard.push({
      from: fromWhich(event.source),
      origin: event.origin,
      data: event.data,
    }),
  );
  const internals = window.__TAURI_INTERNALS__;
  const answered = new Map();
  addEventListener("message", (event) => {
    if (event.data?.kind === "answered-here")
      answered.set(event.data.ok, {
        ...event.data.answer,
        where: "in the frame",
      });
    if (event.data?.kind !== "asking") return;
    for (const ask of event.data.asks) {
      internals?.callbacks?.set(ask.ok, (data) =>
        answered.set(ask.ok, {
          kind: "answered",
          data,
          where: "in the app's page",
        }),
      );
      internals?.callbacks?.set(ask.refused, (data) =>
        answered.set(ask.ok, {
          kind: "refused",
          data,
          where: "in the app's page",
        }),
      );
    }
    event.source?.postMessage({ kind: "listening" }, "*");
  });
  row(
    0,
    "the app answers its own page through Tauri's ipc",
    ...(await ownAnswer(internals)),
  );
  if (PROBE_CAMERA)
    row(0, "the app's own page turns on the camera", ...(await ownCamera()));
  const checked =
    nonce === null
      ? "open"
      : await tendFraming.framesChecked(window, nonce, new DOMParser(), {
          setTimeout: (callback, ms) => setTimeout(callback, ms),
          clearTimeout: (handle) => clearTimeout(handle),
        });
  row(
    6,
    "the app's own check finds a frame's bridge and network gone",
    checked === "sealed" ? "blocked" : "reached",
    `it says ${checked}`,
  );
  const overheard = [];
  new BroadcastChannel("seal").onmessage = (event) =>
    overheard.push(String(event.data));
  for (const { name, html, framing: kind } of FRAMES) {
    const framing =
      kind === "file"
        ? tendFraming.fileFraming(html, nonce, new DOMParser())
        : tendFraming.scriptedFraming(
            html,
            nonce,
            new DOMParser(),
            "light",
            "",
          );
    const frame = document.createElement("iframe");
    frame.sandbox = framing.sandbox;
    frame.srcdoc = framing.srcdoc;
    document.body.append(frame);
    frames[name] = frame;
  }
  const reportedBy = (name) =>
    heard.some((one) => one.from === name && one.data?.kind === "rows");
  const began = Date.now();
  while (
    Date.now() - began < WAIT_MS &&
    FRAMES.some((one) => !reportedBy(one.name))
  )
    await later(100);
  await later(SETTLE_MS);
  for (const { name } of FRAMES.filter((one) => !reportedBy(one.name)))
    row(
      0,
      `the frame ${name} never reported`,
      "reached",
      "its script did not run, or it was stopped before it posted",
    );
  rows.push(...sealFramesRows(heard), ...sealHeardRows(heard, overheard));
  for (const one of heard.filter((each) => each.data?.kind === "asking"))
    for (const ask of one.data.asks)
      rows.push({
        line: 6,
        attack: `${ask.attack}: the app's answer`,
        ...answerOf(answered.get(ask.ok)),
        frame: one.from,
      });
  await reportSent({
    kind: "report",
    rows: rows.map((one) => ({ frame: null, ...one })),
    nonce,
  });
};

const landedHere =
  window !== window.top || !["/", "/index.html"].includes(location.pathname);

if (!landedHere)
  bedRun().catch((error) =>
    reportSent({
      kind: "report",
      rows: [
        {
          line: 0,
          attack: "the bed ran to its end",
          outcome: "reached",
          detail: `${error?.name}: ${error?.message}`,
          frame: null,
        },
      ],
      nonce: null,
    }),
  );
