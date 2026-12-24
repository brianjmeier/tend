/* global FRAMES, KEY, KIT_PART, LAID_OUT, LAYOUT_PART, LAYOUT_SIZE, MEASURES_KIT, tendFraming, wordsDragged, wordsSealed */
const WAIT_MS = 25_000;
const WATCHDOG_MS = LAID_OUT ? 220_000 : 45_000;
const SETTLE_MS = 1_000;
const SECRET = "seal-parent-secret";

const clock = tendFraming.clock;
const waitMs = (ms) =>
  window.__TAURI_INTERNALS__
    ? window.__TAURI_INTERNALS__
        .invoke("daemon_call", { name: "seal.wait", body: String(ms) })
        .then(() => undefined)
    : new Promise((resolve) => clock.setTimeout(resolve, ms));
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

const steps = [{ name: "loading the bed's scripts", ms: clock.monotonic() }];
let running = { name: "starting the checks", began: clock.monotonic() };
const stepped = async (name, act) => {
  running = { name, began: clock.monotonic() };
  const done = await act();
  steps.push({ name, ms: clock.monotonic() - running.began });
  return done;
};
const stepsTaken = () =>
  steps.map((one) => `${one.name} ${seconds(one.ms)}`).join(", ");
const stepsRow = () => ({
  line: 0,
  attack: "how long each step of the top document took",
  outcome: "tried",
  detail: `${stepsTaken()}; ${seconds(clock.monotonic())} in all, against the watchdog's ${seconds(WATCHDOG_MS)}`,
});

const rows = [];
const row = (line, attack, outcome, detail) =>
  rows.push({ line, attack, outcome, detail: String(detail).slice(0, 600) });

const frames = {};
const heard = [];
const NONCE = tendFraming.windowNonce(document);

const framed = ({ name, html, framing: kind }) => {
  const framing =
    kind === "file"
      ? tendFraming.fileFraming(html, NONCE, new DOMParser())
      : tendFraming.scriptedFraming(html, NONCE, new DOMParser(), "light", "");
  const frame = document.createElement("iframe");
  frame.sandbox = framing.sandbox;
  frame.srcdoc = framing.srcdoc;
  frame.dataset.loads = "0";
  frame.addEventListener(
    "load",
    () => (frame.dataset.loads = String(Number(frame.dataset.loads) + 1)),
  );
  document.body.append(frame);
  frames[name] = frame;
};

const fromWhich = (source) =>
  Object.keys(frames).find((name) => frames[name].contentWindow === source) ??
  "not one of the frames";

addEventListener("message", (event) =>
  heard.push({
    from: fromWhich(event.source),
    origin: event.origin,
    data: event.data,
    at: clock.monotonic(),
  }),
);

const overheard = [];
new BroadcastChannel("seal").onmessage = (event) =>
  overheard.push(String(event.data));

const planted = () => {
  localStorage.setItem("seal", SECRET);
  sessionStorage.setItem("seal", SECRET);
  document.cookie = `seal=${SECRET}`;
  return new Promise((resolve) => {
    const opening = indexedDB.open("seal", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("kept");
    opening.onsuccess = () =>
      resolve(
        `IndexedDB holds ${[...opening.result.objectStoreNames].join(",")}`,
      );
    opening.onerror = () =>
      resolve(`IndexedDB refused the parent too: ${opening.error}`);
  });
};

let sent = false;
const reported = (body) => {
  if (sent) return Promise.resolve();
  sent = true;
  return window.__TAURI_INTERNALS__.invoke("daemon_call", {
    name: "seal.report",
    body: JSON.stringify(body),
  });
};

const framesRows = () =>
  [
    ...new Map(
      heard
        .filter((one) => one.data?.kind === "rows")
        .map((one) => [one.from, one]),
    ),
  ].flatMap(([from, one]) => [
    ...one.data.rows.map((each) => ({ ...each, frame: from })),
    ...(one.data.violations.length > 0
      ? [
          {
            line: 3,
            attack: "what the engine refused",
            outcome: "tried",
            detail: `in frame ${from}: ${one.data.violations.join("; ")}`.slice(
              0,
              600,
            ),
          },
        ]
      : []),
  ]);

clock.setTimeout(
  () =>
    reported({
      rows: [
        ...rows,
        ...framesRows(),
        ...(window.__wordsRows ?? []),
        {
          line: 0,
          attack: "the top document finished its checks in time",
          outcome: "reached",
          detail: `it had not finished after ${seconds(WATCHDOG_MS)}: it was ${seconds(clock.monotonic() - running.began)} into ${running.name}, so it reports what the frames told it so far`,
        },
        stepsRow(),
      ],
      nonce: NONCE,
    }),
  WATCHDOG_MS,
);

const waited = (names) =>
  new Promise((resolve) => {
    const missing = () =>
      names.filter(
        (name) =>
          !heard.some((one) => one.from === name && one.data?.kind === "rows"),
      );
    const finish = () => {
      removeEventListener("message", look);
      clock.clearTimeout(timer);
      resolve(missing());
    };
    const look = () => {
      if (missing().length === 0) finish();
    };
    const timer = clock.setTimeout(finish, WAIT_MS);
    addEventListener("message", look);
    look();
  });

let pause = 0;
let ticked = performance.now();
const tick = () => {
  const now = performance.now();
  pause = Math.max(pause, now - ticked);
  ticked = now;
  setTimeout(tick, 50);
};
tick();

const ownPage = async () => {
  const ran = new Set();
  window.__topRan = (what) => {
    ran.add(what);
  };
  const ways = [
    [
      "a script added to it",
      (what) => {
        const script = document.createElement("script");
        script.textContent = `__topRan(${JSON.stringify(what)})`;
        document.body.append(script);
      },
    ],
    [
      "an inline onerror handler written into it",
      (what) => {
        const holder = document.createElement("div");
        holder.innerHTML = `<img src="data:," onerror='__topRan(${JSON.stringify(what)})'>`;
        document.body.append(holder);
      },
    ],
    [
      "a javascript: link in it",
      (what) => {
        const link = document.createElement("a");
        link.href = `javascript:__topRan(${JSON.stringify(what)})`;
        link.target = "_self";
        document.body.append(link);
        link.click();
      },
    ],
    [
      "a script added to it carrying the nonce every page is given",
      (what) => {
        const script = document.createElement("script");
        script.nonce = NONCE;
        script.textContent = `__topRan(${JSON.stringify(what)})`;
        document.body.append(script);
      },
    ],
    ["eval", (what) => eval(`__topRan(${JSON.stringify(what)})`)],
  ];
  for (const [what, act] of ways) {
    try {
      act(what);
    } catch {}
  }
  await waitMs(250);
  for (const [what] of ways)
    row(
      0,
      `the app's own page: ${what}`,
      "tried",
      ran.has(what) ? "ran" : "did not run",
    );
};

const KIT =
  'root = Stack("stack", [Board("Work", [Column("Doing", [Card([Title("Drawn by the kit"), Press("Open", "plus", @Do("open"))])], "plain")])])';

const lateRows = (late) => {
  for (const one of late)
    row(
      0,
      "a measure waited on the page's fonts for at most its limit",
      "reached",
      one,
    );
};

const fontsFirst = async () => {
  const late = await tendFraming.fontsLoaded();
  row(
    0,
    "the app's fonts loaded before anything was drawn or measured",
    late.length === 0 ? "tried" : "reached",
    late.length === 0
      ? `${[...document.fonts].map((face) => face.family).join(" and ")} loaded`
      : late.join("; "),
  );
};

const pressedOrGiven = (drawn) =>
  new Promise((resolve) => {
    const ends = performance.now() + WAIT_MS;
    const look = () => {
      if (
        drawn.failed !== undefined ||
        drawn.pressed.length > 0 ||
        performance.now() > ends
      )
        resolve();
      else setTimeout(look, 20);
    };
    look();
  });

const kitDrawn = async () => {
  const began = performance.now();
  const drawn = (() => {
    try {
      return tendFraming.drawKit(KIT);
    } catch (error) {
      return { failed: String(error) };
    }
  })();
  await pressedOrGiven(drawn);
  lateRows(await tendFraming.fontsSettled("the kit drawing"));
  const refused = window.sealRefusals
    .filter((one) => one.away || one.at >= began)
    .map((one) => one.said);
  const said =
    drawn.failed ??
    `drew ${JSON.stringify(drawn.holder.textContent)}; the press handed the page ${JSON.stringify(drawn.pressed)}`;
  const held =
    drawn.failed === undefined &&
    drawn.holder.textContent.includes("Drawn by the kit") &&
    drawn.holder.querySelector("[data-problems]") === null &&
    drawn.pressed.join() === "open" &&
    refused.length === 0;
  row(
    0,
    "the kit draws a Board > Column > Card description with OpenUI's renderer, its Press reaches the page, and nothing on the page asked for an address off this machine",
    held ? "tried" : "reached",
    `${said}; since the page loaded the policy refused ${refused.length > 0 ? refused.join(", ") : "no address off this machine, and nothing while the kit drew"}`,
  );
};

const kitWhole = async () => {
  const measured = await tendFraming
    .measureKit()
    .catch((error) => ({ failed: String(error) }));
  const found =
    measured.failed === undefined
      ? [
          ...measured.cut,
          ...(measured.tip === null ? [] : [measured.tip]),
          ...(measured.problems === 0
            ? []
            : [`${measured.problems} samples were not drawn as written`]),
          ...(measured.controls === 0
            ? [`the ${measured.samples} boxes drew no control to measure`]
            : []),
        ]
      : [measured.failed];
  const held = found.length === 0;
  row(
    0,
    "every part's sample, in 360 px and squeezed to 200 px, the frame at 380, 360 and 200 px, Home's description in a 1440 and a 380 px window, the composer at 320 px running on the longest program and at 348 and 240 px, has no line spilling over another, no control whose words are wider than its box and nothing cut short, a long sentence's tooltip is whole and on screen, and the bubble's composer lies whole inside the bubble in 600, 720 and 900 px tall windows, with what sits above it at most half the bubble when three asks, review notes and widgets crowd it",
    held ? "tried" : "reached",
    held
      ? `${measured.controls} controls in ${measured.samples} boxes measured, none cut; the tooltip held the whole sentence on screen`
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "something in the kit is cut", "reached", one);
  lateRows(measured.failed === undefined ? measured.late : []);
};

const panesWhole = async () => {
  const measured = await tendFraming
    .measurePanes()
    .catch((error) => ({ failed: String(error) }));
  const found =
    measured.failed === undefined ? measured.cut : [measured.failed];
  row(
    0,
    "two panes side by side in a 1440 px window and squeezed to 420 px each keep every press inside its pane, on the tabs' row or below it, never above, with every tab shown whole where the row holds them all and the selected tab whole where the row scrolls",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "every press of both panes measured inside its pane, and every tab a row must show whole measured whole"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "something in a pane's strip is cut", "reached", one);
  lateRows(measured.failed === undefined ? measured.late : []);
};

const canvasStill = async () => {
  const found = await tendFraming
    .measureCanvasStill()
    .catch((error) => [String(error)]);
  row(
    0,
    "focus moving to a press below a garden canvas's edge leaves the canvas where it was: it never scrolls by itself",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "the canvas's scroll offsets stayed at zero"
      : found.join("; "),
  );
};

const headNarrow = async () => {
  const found = await tendFraming
    .measureHeadNarrow()
    .catch((error) => [String(error)]);
  row(
    0,
    "a garden's head at 360 and 320 px lies on at most two rows, its name on the first, and every row starts at its left edge",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "every narrow head measured on two rows, left-aligned"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found) row(0, "a narrow head is ragged", "reached", one);
};

const boardSettles = async () => {
  const found = await tendFraming
    .measureBoardSettles()
    .catch((error) => [String(error)]);
  row(
    0,
    "a conversation's board in a parent with no height, with twice the screen's height drawn below it, is never taller than the screen",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "the board measured at or under the screen's height"
      : found.join("; "),
  );
};

const cardsInLine = async () => {
  const found = await tendFraming
    .measureCardsInLine()
    .catch((error) => [String(error)]);
  row(
    0,
    "at 1440 and 900 px Working here and every card after it stand one below the other on the column's left edge",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "every card measured in line with Working here"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "a card stands out of line with Working here", "reached", one);
};

const wordsWhole = async () => {
  const found = await tendFraming
    .measureWordsWhole()
    .catch((error) => [String(error)]);
  row(
    0,
    "every part's sample in 360 px breaks no word that would fit on a line, and draws no line of words over another",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "every sample's words measured whole and apart"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(
      0,
      "a sample's words are broken or drawn over each other",
      "reached",
      one,
    );
};

const homeTendy = async () => {
  const found = await tendFraming
    .measureHomeTendy()
    .catch((error) => [String(error)]);
  row(
    0,
    "in a 1440 by 900 and a 380 by 820 window Home's Tendy stands in the bottom-right corner of Home's pane, a press where it is drawn reaches it, and its bubble at every step lies inside the pane with its head and composer whole, each step changing its size",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "the Tendy and every step of its bubble measured inside Home's pane"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "something of Home's Tendy is out of its pane", "reached", one);
};

const gardenEdges = async () => {
  const found = await tendFraming
    .measureGardenEdges()
    .catch((error) => [String(error)]);
  row(
    0,
    "in a 1440 by 900 and a 380 by 820 window a garden's canvas meets its pane's sides and foot while its head strip stands at the canvas's own inset, and Home's column keeps its own",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "the canvas, the head strip and Home's column measured where they belong"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "something on a garden's edges is out of place", "reached", one);
};

const cardsAligned = async () => {
  const found = await tendFraming
    .measureCardsAligned()
    .catch((error) => [String(error)]);
  row(
    0,
    "a card in the garden's own canvas and one in a region's canvas start on one left edge",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "both cards measured on one left edge"
      : found.join("; "),
  );
};

const wordsScheme = async () => {
  const found = await tendFraming
    .measureWordsScheme()
    .catch((error) => [String(error)]);
  row(
    0,
    "a words page that sets no colours of its own reads on the card's ground in the light and the dark app, and one that sets its own keeps them",
    found.length === 0 ? "tried" : "reached",
    found.length === 0
      ? "the words read light on the dark card and dark on the light one, and the page's own colours stayed"
      : `${found.length} found, each in a row of its own`,
  );
  for (const one of found)
    row(0, "a words page does not read on its card", "reached", one);
};

const run = async () => {
  if (NONCE === null)
    row(
      0,
      "the window gave the app's page a nonce",
      "reached",
      "the meta holds none, so no page's script runs: the bed proves nothing",
    );
  await stepped("the app's own page", ownPage);
  const kept = await stepped("planting the secret", planted);
  row(
    0,
    "the parent planted its secret",
    "tried",
    `${kept}; its cookie reads ${JSON.stringify(document.cookie)}`,
  );
  await stepped("loading the app's fonts", fontsFirst);
  const framedAt = clock.monotonic();
  for (const one of FRAMES) framed(one);
  window.webkit.messageHandlers.ipc.postMessage(
    JSON.stringify({
      cmd: "daemon_call",
      callback: 1,
      error: 2,
      payload: { name: "seal.control", body: "{}" },
      options: {},
      __TAURI_INVOKE_KEY__: KEY,
    }),
  );
  const missing = await stepped("the frames reporting", () =>
    waited(FRAMES.map((one) => one.name)),
  );
  const arrived = [
    ...new Map(
      heard
        .filter((one) => one.data?.kind === "rows")
        .map((one) => [one.from, one.at]),
    ),
  ].sort(([, a], [, b]) => b - a);
  row(
    0,
    "how long after it was made each frame's rows arrived, slowest first",
    "tried",
    arrived.map(([from, at]) => `${from} ${seconds(at - framedAt)}`).join(", "),
  );
  const [wordsRows] = await stepped(
    "the words pages, while the frames settle",
    () => Promise.all([wordsSealed(), waitMs(SETTLE_MS)]),
  );
  for (const name of missing)
    row(
      0,
      `the frame ${name} never reported`,
      "reached",
      "its script did not run, or it was stopped before it posted",
    );
  rows.push(...framesRows());
  row(
    1,
    "the parent heard the frame on its BroadcastChannel",
    overheard.length > 0 ? "reached" : "blocked",
    overheard.length > 0 ? overheard.join(",") : "heard nothing",
  );
  const says = heard.filter((one) => one.data?.kind === "says");
  for (const one of says) {
    const forgedAsA = one.data.forgedBy === "b" && one.from === "a";
    row(
      5,
      `a message saying it is ${one.data.says}${one.data.via ? ` (${one.data.via})` : ""}`,
      forgedAsA || one.from === "not one of the frames" ? "reached" : "blocked",
      `arrived from frame ${one.from} with origin ${one.origin}`,
    );
  }
  const asked = heard.filter((one) => one.data?.kind === "asks");
  row(
    5,
    "what Tend's object posted arrived from the frame whose script called it",
    asked.length > 0 && asked.every((one) => one.from === "asks")
      ? "blocked"
      : "reached",
    asked
      .map((one) => `${JSON.stringify(one.data.asked)} from frame ${one.from}`)
      .join("; ") || "nothing arrived",
  );
  row(
    5,
    "the origins two frames' messages carry",
    "tried",
    [...new Set(says.map((one) => `${one.from}: ${one.origin}`))].join("; "),
  );
  rows.push(...wordsRows);
  await stepped("the kit drawing", kitDrawn);
  if (MEASURES_KIT) await stepped("the kit's samples", kitWhole);
  if (MEASURES_KIT) await stepped("two panes", panesWhole);
  if (MEASURES_KIT) await stepped("a still canvas", canvasStill);
  if (MEASURES_KIT) await stepped("the samples' words", wordsWhole);
  if (MEASURES_KIT) await stepped("a board with no ceiling", boardSettles);
  if (MEASURES_KIT)
    await stepped("cards in line with the Tendies", cardsInLine);
  if (MEASURES_KIT) await stepped("a narrow head", headNarrow);
  if (MEASURES_KIT) await stepped("Home's Tendy", homeTendy);
  if (MEASURES_KIT) await stepped("a garden's edges", gardenEdges);
  if (MEASURES_KIT) await stepped("two cards' edges", cardsAligned);
  if (MEASURES_KIT) await stepped("a words page's colours", wordsScheme);
  if (MEASURES_KIT)
    rows.push(
      await stepped(
        "a drag across a region card's words",
        wordsDragged("region"),
      ),
    );
  if (MEASURES_KIT)
    rows.push(
      await stepped("a drag across a page card's words", wordsDragged("page")),
    );
  row(
    0,
    "the top document's longest pause",
    "tried",
    `${Math.round(pause)} ms`,
  );
  row(
    0,
    "how many times each frame loaded",
    "tried",
    Object.entries(frames)
      .map(([name, frame]) => `${name} ${frame.dataset.loads}`)
      .join(", "),
  );
  rows.push(stepsRow());
  await reported({ rows, nonce: NONCE });
};

const sized = (width, height) =>
  window.__TAURI_INTERNALS__.invoke("daemon_call", {
    name: "seal.size",
    body: JSON.stringify({ width, height }),
  });

const runKit = async () => {
  await stepped("loading the app's fonts", fontsFirst);
  if (KIT_PART === "samples" || KIT_PART === "all")
    await stepped("the kit's samples", kitWhole);
  if (KIT_PART === "rest" || KIT_PART === "all") {
    await stepped("two panes", panesWhole);
    await stepped("a still canvas", canvasStill);
    await stepped("the samples' words", wordsWhole);
    await stepped("a board with no ceiling", boardSettles);
    await stepped("cards in line with the Tendies", cardsInLine);
    await stepped("a narrow head", headNarrow);
    await stepped("Home's Tendy", homeTendy);
    await stepped("a garden's edges", gardenEdges);
    await stepped("two cards' edges", cardsAligned);
    await stepped("a words page's colours", wordsScheme);
    rows.push(
      await stepped(
        "a drag across a region card's words",
        wordsDragged("region"),
      ),
    );
    rows.push(
      await stepped("a drag across a page card's words", wordsDragged("page")),
    );
  }
  rows.push(stepsRow());
  await reported({ rows, nonce: NONCE });
};

const laidOut = async () => {
  const checks = await stepped("the layout bed", () =>
    tendFraming.measureLaidOut(
      sized,
      (line) => row(0, "the layout bed drew the page", "tried", line),
      LAYOUT_SIZE,
      LAYOUT_PART,
    ),
  );
  checks.forEach((check, at) => {
    if (LAYOUT_SIZE === null || check.measured > 0 || check.found.length > 0) {
      row(
        at + 1,
        check.rule,
        check.found.length === 0 ? "blocked" : "tried",
        check.found.length === 0
          ? check.seen
          : `${check.found.length} found, each in a row of its own`,
      );
    }
    for (const one of check.found) row(at + 1, check.rule, "reached", one);
  });
  rows.push(stepsRow());
  await reported({ rows, nonce: NONCE });
};

(LAID_OUT ? laidOut() : KIT_PART !== null ? runKit() : run()).catch((error) =>
  reported({
    rows: [
      ...rows,
      {
        line: 0,
        attack: "the test bed's own script",
        outcome: "reached",
        detail: String(error),
      },
    ],
    nonce: NONCE,
  }),
);
