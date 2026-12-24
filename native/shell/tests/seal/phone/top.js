/* global FRAMES, REPORT, SECRET, WAIT_MS, SETTLE_MS, tendFraming, sealPlanted, sealFramesRows, sealHeardRows */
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
