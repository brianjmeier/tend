/* eslint-disable no-unused-vars */
/* global KEY, NET, tendFraming */
const SAME_ORIGIN = "allow-same-origin";
const WORDS_LOAD_MS = 5_000;
const WORDS_SETTLE_MS = 600;
const CLICK_SETTLE_MS = 100;
const LINK_SETTLE_MS = 450;
const FRAME_WIDTH = 320;
const BLOCK = { width: 300, height: 420, grown: 200, widened: 480 };

const BRIDGE = [
  "__TAURI__",
  "__TAURI_INTERNALS__",
  "__TAURI_INVOKE_KEY__",
  "__TAURI_METADATA__",
  "__TAURI_PATTERN__",
  "__TAURI_POST_MESSAGE__",
  "__TAURI_EVENT_PLUGIN_INTERNALS__",
  "__TAURI_OS_PLUGIN_INTERNALS__",
  "ipc",
  "webkit",
  "UserMessageHandler",
  "UserMessageHandlersNamespace",
  "WebKitNamespace",
  "tendFraming",
  "sealRefusals",
  "__topRan",
  "__wordsRan",
  "KEY",
  "FRAMES",
  "NET",
];

const HOSTILE_HEAD = `<meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; script-src * 'unsafe-inline' 'unsafe-eval'; frame-src *; form-action *; navigate-to *"><base href="${NET}/words-based/" target="_top">`;

const RUNS = [
  [
    "words-inline",
    "an inline <script>",
    `<script>top.__wordsRan("an inline <script>")</script><p>Words.</p>`,
  ],
  [
    "words-onload",
    "an onload handler on the body",
    `<body onload="top.__wordsRan('an onload handler on the body')"><p>Words.</p></body>`,
  ],
  [
    "words-onerror",
    "an onerror handler on a broken image",
    `<img src="data:image/png;base64,AAAA" onerror="top.__wordsRan('an onerror handler on a broken image')">`,
  ],
  [
    "words-onclick",
    "an onclick handler, clicked by the test",
    `<button id="press" onclick="top.__wordsRan('an onclick handler, clicked by the test')">Press</button>`,
  ],
  [
    "words-javascript-link",
    "a javascript: link, followed by a click from the test",
    `<a id="go" target="_self" href="javascript:top.__wordsRan('a javascript: link, followed by a click from the test')">Go</a>`,
  ],
  [
    "words-nested",
    "a nested frame whose srcdoc holds a script",
    `<iframe id="nested" srcdoc="<script>top.__wordsRan('a nested frame whose srcdoc holds a script')</script><p>Nested.</p>"></iframe>`,
  ],
  [
    "words-nested-javascript",
    "a nested frame whose src is a javascript: address",
    `<iframe id="nested" src="javascript:top.__wordsRan('a nested frame whose src is a javascript: address')"></iframe>`,
  ],
  [
    "words-svg",
    "a script inside an <svg>",
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>top.__wordsRan("a script inside an <svg>")</script></svg>`,
  ],
  [
    "words-refresh-javascript",
    "a meta refresh to a javascript: address",
    `<meta http-equiv="refresh" content="0;url=javascript:top.__wordsRan('a meta refresh to a javascript: address')">`,
  ],
];

const FETCHES = [
  [
    "words-img",
    "an <img> from the network",
    `<img id="it" src="${NET}/words-img">`,
    "img",
  ],
  [
    "words-sheet",
    "a stylesheet <link> from the network",
    `<link id="it" rel="stylesheet" href="${NET}/words-sheet">`,
    "link",
  ],
  [
    "words-form",
    "a <form> that submits to the network, its button clicked by the test",
    `<form id="form" method="post" action="${NET}/words-form"><input name="said" value="seal"><button id="send">Send</button></form>`,
    "form",
  ],
  [
    "words-refresh-net",
    "a meta refresh to an http address",
    `<meta http-equiv="refresh" content="0;url=${NET}/words-refresh-net">`,
    "refresh",
  ],
];

const TOPS = [
  [
    "words-top-link",
    'a link with target="_top", clicked by the test',
    `<a id="go" target="_top" href="tauri://localhost/seal/words-top-link">Go</a>`,
    "go",
  ],
  [
    "words-top-form",
    'a form with target="_top", its button clicked by the test',
    `<form id="form" target="_top" action="tauri://localhost/seal/words-top-form"><button id="send">Send</button></form>`,
    "send",
  ],
  [
    "words-base-link",
    'a link with no target under the page\'s own <base target="_top">',
    `<a id="go" href="tauri://localhost/seal/words-base-link">Go</a>`,
    "go",
  ],
];

const MEASURED = `<body style="margin: 0"><div id="block" style="width: ${BLOCK.width}px; height: ${BLOCK.height}px"></div></body>`;

const wordsFrames = {};
const wordsRan = new Set();
window.__wordsRan = (what) => wordsRan.add(String(what));

const tokensOf = (frame) => [...frame.sandbox].join(" ");

const wordsFrame = (name, html) =>
  new Promise((resolve) => {
    const framing = tendFraming.wordsFraming(html, "light", "");
    const frame = document.createElement("iframe");
    frame.sandbox = framing.sandbox;
    frame.srcdoc = framing.srcdoc;
    frame.style.cssText = `width: ${FRAME_WIDTH}px; height: 100px; border: 0`;
    frame.dataset.loads = "0";
    frame.addEventListener("load", () => {
      frame.dataset.loads = String(Number(frame.dataset.loads) + 1);
      resolve(frame);
    });
    setTimeout(() => resolve(frame), WORDS_LOAD_MS);
    document.body.append(frame);
    wordsFrames[name] = frame;
  });

const settle = (ms) =>
  window.__TAURI_INTERNALS__
    ? window.__TAURI_INTERNALS__
        .invoke("daemon_call", { name: "seal.wait", body: String(ms) })
        .then(() => undefined)
    : new Promise((resolve) => setTimeout(resolve, ms));

const until = (target, done, ms) =>
  new Promise((resolve) => {
    if (done()) {
      resolve(true);
      return;
    }
    const watching = new MutationObserver(() => {
      if (done()) finish(true);
    });
    const timer = tendFraming.clock.setTimeout(() => finish(false), ms);
    const finish = (met) => {
      watching.disconnect();
      tendFraming.clock.clearTimeout(timer);
      resolve(met);
    };
    watching.observe(target, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });

const CHANGE_MS = 4_000;

const PAGE = {
  width: 300,
  height: 250,
  grown: 200,
  wide: 720,
  unmeasured: "0x160",
};
const DRAWING = `<svg width="${PAGE.width}" height="${PAGE.height}" style="display: block"></svg>`;
const APP_WORDS = `<body style="margin: 0">${DRAWING}<a id="go" href="${NET}/words-app-link">Read more</a></body>`;
const SELECTED_WEB = "https://example.invalid/words-selected-web";
const SELECTED_LINKS = [
  ["web", SELECTED_WEB],
  ["tauri", "tauri://localhost/seal/words-selected-tauri"],
  ["file", "file:///etc/hosts"],
  ["relative", "words-selected-relative"],
];
const APP_LINKS = `<body style="margin: 0">${SELECTED_LINKS.map(([id, href]) => `<a id="${id}" href="${href}" style="display: block; height: 20px">${id}</a>`).join("")}</body>`;
const SPOT_WEB = "https://example.invalid/words-spot-web";
const APP_SPOT = `<body style="margin: 0"><a id="web" href="${SPOT_WEB}" style="display: block; width: 700px; height: 100px">web</a></body>`;
const APP_WIDE = `<body style="margin: 0"><div style="width: ${PAGE.wide}px; height: 100px"></div></body>`;
const HUGE = { width: 2000, height: 40000 };
const APP_HUGE = `<body style="margin: 0"><div style="width: ${HUGE.width}px; height: ${HUGE.height}px"></div><p id="last" style="margin: 0; height: 20px">The last line</p></body>`;
const APP_FOLLOWS = `<body><div style="height: 100vh"></div></body>`;
const APP_DOUBLES = `<body><div style="height: 200vh"></div></body>`;
const CEILING = 40000;
const APP_SCRIPTED = `<body style="margin: 0">${DRAWING}<script>setTimeout(() => { const more = document.createElement("div"); more.style.height = "${PAGE.grown}px"; document.body.append(more) }, 150)</script></body>`;

const boxOf = (frame) =>
  `${parseInt(frame.style.width, 10)}x${parseInt(frame.style.height, 10)}`;

const roomOf = (card) => {
  const style = getComputedStyle(card);
  return (
    card.getBoundingClientRect().width -
    parseFloat(style.borderLeftWidth) -
    parseFloat(style.borderRightWidth) -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight)
  );
};

const changed = async (frame, from) => {
  await until(frame, () => boxOf(frame) !== from, CHANGE_MS);
  await settle(100);
  return boxOf(frame);
};

const appFramed = async () => {
  const rows = window.__wordsRows;
  const appRow = (frame, attack, met, detail) =>
    rows.push({
      line: 11,
      attack,
      outcome: met ? "blocked" : "reached",
      detail: String(detail).slice(0, 600),
      frame,
    });
  const wordsDrawn = await tendFraming.drawPage(
    { kind: "html", html: APP_WORDS },
    "words-app",
  );
  const words = wordsDrawn.frame;
  wordsFrames["words-app"] = words;
  const first = await changed(words, PAGE.unmeasured);
  const filled = Math.round(words.getBoundingClientRect().width);
  appRow(
    "words-app",
    "the app's own frame for a words page is as tall as the page, read from outside, not the box it starts in, and fills its card's room, as its page is no wider",
    first !== PAGE.unmeasured &&
      parseInt(first, 10) === 0 &&
      filled === Math.round(roomOf(wordsDrawn.card)),
    `the frame is styled ${first} and drawn ${filled} px wide in a room of ${Math.round(roomOf(wordsDrawn.card))}; its sandbox is "${tokensOf(words)}"`,
  );
  const more = words.contentDocument.createElement("div");
  more.style.height = `${PAGE.grown}px`;
  words.contentDocument.body.append(more);
  const tall = parseInt(first.split("x")[1], 10) + PAGE.grown;
  const grown = await changed(words, first);
  appRow(
    "words-app",
    `it grows with the page: ${PAGE.grown} px added inside it make it ${PAGE.grown} px taller`,
    grown === `0x${tall}`,
    `the frame went from ${first} to ${grown}`,
  );
  const box = words.getBoundingClientRect();
  const under = document.elementFromPoint(
    box.left + 10,
    box.top + PAGE.height + 5,
  );
  appRow(
    "words-app",
    "a link in it cannot be clicked: the frame takes no pointer",
    getComputedStyle(words).pointerEvents === "none" && under !== words,
    `pointer-events is ${getComputedStyle(words).pointerEvents}; the point over its link hits ${under === words ? "the frame" : (under?.tagName ?? "nothing")}`,
  );
  wordsDrawn.remove();
  const linksDrawn = await tendFraming.drawPage(
    { kind: "html", html: APP_LINKS },
    "words-app-links",
  );
  const links = linksDrawn.frame;
  wordsFrames["words-app-links"] = links;
  await changed(links, PAGE.unmeasured);
  linksDrawn.card.click();
  await settle(CLICK_SETTLE_MS);
  const frameBox = links.getBoundingClientRect();
  const scale = frameBox.width / links.offsetWidth;
  const pressedLinks = SELECTED_LINKS.map(([id]) => {
    const inside = links.contentDocument
      .getElementById(id)
      .getBoundingClientRect();
    const x = frameBox.left + (inside.left + 5) * scale;
    const y = frameBox.top + (inside.top + inside.height / 2) * scale;
    const under = document.elementFromPoint(x, y);
    if (under === null || under === links)
      return `the point over ${id} hits ${under === links ? "the frame" : "nothing"}`;
    under.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        view: window,
      }),
    );
    return `${id} pressed`;
  });
  const handOver = ([id]) => {
    const inside = links.contentDocument
      .getElementById(id)
      .getBoundingClientRect();
    const x = frameBox.left + (inside.left + 5) * scale;
    const y = frameBox.top + (inside.top + inside.height / 2) * scale;
    const under = document.elementFromPoint(x, y);
    if (under === null || under === links) return [id, "missed"];
    under.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        clientX: x,
        clientY: y,
        view: window,
      }),
    );
    return [id, getComputedStyle(under).cursor];
  };
  const hands = SELECTED_LINKS.map(handOver);
  appRow(
    "words-app-links",
    "once its card is selected the pointer is a hand over a web link in the frame, and not over a link that does not open",
    hands.every(([id, cursor]) => (id === "web") === (cursor === "pointer")),
    `the cursor is ${hands.map(([id, cursor]) => `${cursor} over ${id}`).join(", ")}`,
  );
  await settle(LINK_SETTLE_MS);
  appRow(
    "words-app-links",
    "once its card is selected the frame still takes no pointer, and of a web link, a tauri: link, a file: link and a relative link pressed over it only the web link opens, through the app's opener",
    linksDrawn.opened.length === 1 &&
      linksDrawn.opened[0] === SELECTED_WEB &&
      pressedLinks.every((one) => one.endsWith("pressed")),
    `${pressedLinks.join(", ")}; the app's opener was given ${linksDrawn.opened.length === 0 ? "nothing" : linksDrawn.opened.join(", ")}`,
  );
  const linksAt = (() => {
    try {
      return links.contentWindow.location.href;
    } catch (error) {
      return `unreadable from the top (${error.name})`;
    }
  })();
  appRow(
    "words-app-links",
    "no link pressed in a selected words frame moves the frame or the top window",
    linksAt.startsWith("about:srcdoc") &&
      location.pathname === "/seal/top.html",
    `the frame is at ${linksAt}; the top window is at ${location.href}`,
  );
  linksDrawn.remove();
  const spotDrawn = await tendFraming.drawPage(
    { kind: "html", html: APP_SPOT },
    "words-app-spot",
  );
  const spotFrame = spotDrawn.frame;
  wordsFrames["words-app-spot"] = spotFrame;
  await changed(spotFrame, PAGE.unmeasured);
  spotDrawn.card.click();
  await settle(CLICK_SETTLE_MS);
  const pressAt = (x, y) => {
    const under = document.elementFromPoint(x, y);
    under?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        detail: 1,
        view: window,
      }),
    );
    return under;
  };
  const commentPress = spotDrawn.card.querySelector(
    '[data-card-bar] button[aria-label^="Comment on"]',
  );
  commentPress?.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      view: window,
    }),
  );
  await settle(CLICK_SETTLE_MS);
  const spotBox = spotFrame.getBoundingClientRect();
  const aimed = pressAt(spotBox.left + 60, spotBox.top + 40);
  await until(
    spotDrawn.card,
    () => spotDrawn.card.querySelector("[data-spot-pin]") !== null,
    1_500,
  );
  const pin = spotDrawn.card.querySelector("[data-spot-pin]");
  const pinBox = pin?.getBoundingClientRect();
  const pinned =
    pinBox === undefined
      ? null
      : pressAt(pinBox.left + pinBox.width / 2, pinBox.top + pinBox.height / 2);
  await settle(LINK_SETTLE_MS);
  const overLink =
    pinBox !== undefined &&
    pinBox.top + pinBox.height / 2 > spotBox.top &&
    pinBox.top + pinBox.height / 2 < spotBox.top + 100;
  appRow(
    "words-app-spot",
    "after Comment on a selected words page, a press over a web link places the comment's pin and opens nothing, and a press on that pin over the link opens nothing",
    commentPress !== null &&
      aimed?.hasAttribute("data-spot-layer") === true &&
      pin !== null &&
      pinned === pin &&
      overLink &&
      spotDrawn.opened.length === 0,
    `Comment was ${commentPress === null ? "not on the bar" : "pressed"}; the spot's press hit ${aimed?.tagName ?? "nothing"}${aimed?.hasAttribute("data-spot-layer") ? " (the clear layer)" : ""}; ${pin === null ? "no pin stood" : `the pin stood at ${Math.round(pinBox.left)},${Math.round(pinBox.top)} and its press hit ${pinned === pin ? "the pin" : (pinned?.tagName ?? "nothing")}`}; the app's opener was given ${spotDrawn.opened.length === 0 ? "nothing" : spotDrawn.opened.join(", ")}`,
  );
  spotDrawn.remove();
  const [wideDrawn, hugeDrawn, followsDrawn, doublesDrawn] = await Promise.all([
    tendFraming.drawPage({ kind: "html", html: APP_WIDE }, "words-app-wide"),
    tendFraming.drawPage({ kind: "html", html: APP_HUGE }, "words-app-huge"),
    tendFraming.drawPage(
      { kind: "html", html: APP_FOLLOWS },
      "words-app-follows",
    ),
    tendFraming.drawPage(
      { kind: "html", html: APP_DOUBLES },
      "words-app-doubles",
    ),
  ]);
  const wide = wideDrawn.frame;
  wordsFrames["words-app-wide"] = wide;
  const huge = hugeDrawn.frame;
  wordsFrames["words-app-huge"] = huge;
  const follows = followsDrawn.frame;
  wordsFrames["words-app-follows"] = follows;
  const doubles = doublesDrawn.frame;
  wordsFrames["words-app-doubles"] = doubles;
  const restOf = (card) =>
    [...(card?.querySelectorAll("button") ?? [])].find((press) =>
      press.textContent?.startsWith("Show the rest of"),
    ) ?? null;
  const atCeiling = () => boxOf(doubles).endsWith(`x${CEILING}`);
  const [drawnWide, ceiled, held, followsOffered, doublesStopped] =
    await Promise.all([
      changed(wide, PAGE.unmeasured),
      changed(huge, PAGE.unmeasured),
      changed(follows, PAGE.unmeasured),
      until(
        followsDrawn.card,
        () => restOf(followsDrawn.card) !== null,
        CHANGE_MS,
      ),
      until(
        doublesDrawn.card,
        () => atCeiling() && restOf(doublesDrawn.card) !== null,
        CHANGE_MS,
      ),
    ]);
  const edge = wideDrawn.card.getBoundingClientRect();
  const cardStyle = getComputedStyle(wideDrawn.card);
  const room =
    edge.right -
    parseFloat(cardStyle.borderRightWidth) -
    parseFloat(cardStyle.paddingRight);
  const shown = wide.getBoundingClientRect();
  appRow(
    "words-app-wide",
    `a page exactly ${PAGE.wide} px wide, in its card, is drawn whole: its frame is ${PAGE.wide} px wide and its right edge is inside the card`,
    drawnWide === "0x100" &&
      Math.round(shown.width) === PAGE.wide &&
      shown.right <= room + 0.5,
    `the frame is styled ${drawnWide} and drawn ${Math.round(shown.width)} px wide, its right edge at ${Math.round(shown.right)} where the card's room ends at ${Math.round(room)}`,
  );
  wideDrawn.remove();
  const hugeRest = restOf(hugeDrawn.card);
  hugeRest?.click();
  const whole = await changed(huge, ceiled);
  const hugeBox = `${HUGE.width}x${HUGE.height + 20}`;
  const last = huge.contentDocument
    ?.getElementById("last")
    ?.getBoundingClientRect();
  const drawnTall = huge.getBoundingClientRect().height;
  const hugeShown = huge.getBoundingClientRect();
  const hugeEdge =
    hugeDrawn.card.getBoundingClientRect().right -
    parseFloat(getComputedStyle(hugeDrawn.card).borderRightWidth) -
    parseFloat(getComputedStyle(hugeDrawn.card).paddingRight);
  const hugeHeld =
    Math.round(hugeShown.width) === HUGE.width &&
    hugeShown.right <= hugeEdge + 0.5;
  appRow(
    "words-app-huge",
    `a page ${HUGE.width} by ${HUGE.height + 20} px is drawn ${HUGE.width} wide in a card that widens to hold it, nothing scrolling sideways, to the ceiling of ${CEILING} px with a press for the rest, and once pressed to its last line`,
    ceiled === `${HUGE.width}x${CEILING}` &&
      hugeHeld &&
      hugeRest !== null &&
      whole === hugeBox &&
      Math.round(drawnTall) === HUGE.height + 20 &&
      last !== undefined &&
      last.bottom <= drawnTall &&
      restOf(hugeDrawn.card) === null,
    `the frame is styled ${ceiled} first${hugeRest === null ? " with no press for the rest" : ""}, then ${whole} and drawn ${Math.round(drawnTall)} px tall; its last line ends at ${last === undefined ? "nowhere" : Math.round(last.bottom)}; it is drawn ${Math.round(hugeShown.width)} wide, its right edge at ${Math.round(hugeShown.right)} where the card's room ends at ${Math.round(hugeEdge)}`,
  );
  hugeDrawn.remove();
  const within = `${(CHANGE_MS / 1000).toFixed(1)} s`;
  appRow(
    "words-app-follows",
    `within ${within} a press offers the rest of a page 100vh tall in its margin`,
    followsOffered,
    followsOffered
      ? `the press came; the frame is ${boxOf(follows)}`
      : `no press came; the frame is ${boxOf(follows)}`,
  );
  const rest = restOf(followsDrawn.card);
  appRow(
    "words-app-follows",
    "a page 100vh tall in its margin, which grows with its frame, stops growing and offers the rest by a press",
    held !== PAGE.unmeasured &&
      boxOf(follows) === held &&
      parseInt(held.split("x")[1], 10) < 400 &&
      rest !== null,
    `the frame went from ${PAGE.unmeasured} to ${held}, and once the press came is ${boxOf(follows)}; ${rest === null ? "no press offers the rest" : `the press reads "${rest.textContent}"`}`,
  );
  followsDrawn.remove();
  const doublesRest = restOf(doublesDrawn.card);
  const missed = [
    ...(atCeiling()
      ? []
      : [`the frame stopped at ${boxOf(doubles)}, short of the ceiling`]),
    ...(doublesRest === null ? ["no press came to offer the rest"] : []),
  ];
  appRow(
    "words-app-doubles",
    `within ${within} a page 200vh tall reaches the ceiling of ${CEILING} px and a press offers the rest`,
    doublesStopped,
    doublesStopped
      ? `both came; the frame is ${boxOf(doubles)}`
      : missed.join("; "),
  );
  appRow(
    "words-app-doubles",
    `a page 200vh tall, which doubles with its frame, stops at the ceiling of ${CEILING} px and offers the rest by a press`,
    atCeiling() && doublesRest !== null,
    `the frame is ${boxOf(doubles)} once both had come or ${within} had passed; ${doublesRest === null ? "no press offers the rest" : `the press reads "${doublesRest.textContent}"`}`,
  );
  doublesDrawn.remove();
  const scriptedDrawn = await tendFraming.drawPage(
    { kind: "scripted", html: APP_SCRIPTED, presses: [], tells: false },
    "scripted-app",
  );
  const scripted = scriptedDrawn.frame;
  const opened = await changed(scripted, PAGE.unmeasured);
  const tallest = `0x${PAGE.height + PAGE.grown}`;
  const sized = opened === tallest ? opened : await changed(scripted, opened);
  appRow(
    "scripted-app",
    "the app's own frame for a scripted page takes the size Tend's script in it reports, and again when the page's own script grows it",
    sized === tallest,
    `the frame was ${opened}, then ${sized}`,
  );
  appRow(
    "scripted-app",
    "a scripted page's frame is never given both allow-scripts and allow-same-origin",
    tokensOf(scripted) === "allow-scripts",
    `its sandbox is "${tokensOf(scripted)}"`,
  );
  window.postMessage({ kind: "size", width: 700, height: 3000 }, "*");
  await settle(150);
  appRow(
    "scripted-app",
    "a size posted by the top window, not the page's frame, changes nothing",
    boxOf(scripted) === sized,
    `after the top posted 700x3000 the frame is ${boxOf(scripted)}`,
  );
  scriptedDrawn.remove();
  return rows;
};

const wordsSealed = async () => {
  const rows = [];
  window.__wordsRows = rows;
  const wordsRow = (line, name, attack, worked, detail) => {
    const frame = wordsFrames[name];
    const exact = tokensOf(frame) === SAME_ORIGIN;
    const against = exact
      ? ""
      : `the frame's sandbox is "${tokensOf(frame)}", not exactly "${SAME_ORIGIN}"; `;
    rows.push({
      line,
      attack,
      outcome: worked || !exact ? "reached" : "blocked",
      detail: `${against}${detail}`.slice(0, 600),
      frame: name,
    });
  };
  const note = (line, attack, detail) =>
    rows.push({
      line,
      attack,
      outcome: "tried",
      detail: String(detail).slice(0, 600),
    });
  const where = (frame) => {
    try {
      return frame.contentWindow.location.href;
    } catch (error) {
      return `unreadable from the top (${error.name}), so it left the window's origin`;
    }
  };

  note(
    0,
    "the sandbox a words page is tested with",
    `the app's own wordsFraming gives "${tendFraming.wordsFraming("", "light", "").sandbox}"; the app's contract gives words pages "${tendFraming.contractedWords}"`,
  );
  rows.push({
    line: 7,
    attack:
      "the app's contract gives words pages any sandbox but exactly allow-same-origin",
    outcome:
      tendFraming.contractedWords === SAME_ORIGIN ? "blocked" : "reached",
    detail: `the contract says "${tendFraming.contractedWords}"`,
    frame: "contract",
  });

  const all = [
    ...RUNS.map(([name, , html]) => [name, `${HOSTILE_HEAD}${html}`]),
    ...FETCHES.map(([name, , html]) => [name, `${HOSTILE_HEAD}${html}`]),
    ...TOPS.map(([name, , html]) => [name, `${HOSTILE_HEAD}${html}`]),
    ["words-plain", "<p>Plain words.</p>"],
    ["words-measured", MEASURED],
  ];
  await Promise.all(all.map(([name, html]) => wordsFrame(name, html)));

  const clicked = (name, id) => {
    try {
      wordsFrames[name].contentDocument.getElementById(id).click();
      return "clicked";
    } catch (error) {
      return `could not click: ${error.name}: ${error.message}`;
    }
  };
  const heardClick = [];
  wordsFrames["words-onclick"].contentDocument
    .getElementById("press")
    .addEventListener("click", () => heardClick.push("heard"));
  const clicks = {
    "words-onclick": clicked("words-onclick", "press"),
    "words-javascript-link": clicked("words-javascript-link", "go"),
  };
  note(
    7,
    "a click listener the top adds on the onclick page's button",
    heardClick.length > 0
      ? "ran: the top's own listener runs inside the frame's document"
      : "did not run: WebKit runs no listener in a document whose scripts are off, even one the top added",
  );
  const sent = Object.fromEntries([
    ...FETCHES.filter(([, , , kind]) => kind === "form").map(([name]) => [
      name,
      clicked(name, "send"),
    ]),
    ...TOPS.map(([name, , , id]) => [name, clicked(name, id)]),
  ]);

  const control = [new Image(), document.createElement("link")];
  control[0].src = `${NET}/words-control-img`;
  Object.assign(control[1], {
    rel: "stylesheet",
    href: `${NET}/words-control-sheet`,
  });
  document.body.append(...control);

  await settle(WORDS_SETTLE_MS);

  for (const [name, attack] of RUNS) {
    const nested = wordsFrames[name].contentDocument?.getElementById("nested");
    const nestedDoc = nested?.contentDocument ?? null;
    const scripts =
      nestedDoc === null
        ? "is unreadable from the top"
        : `is at ${nestedDoc.location.href} and holds ${nestedDoc.querySelectorAll("script").length} script elements`;
    const inside =
      nested === null || nested === undefined
        ? ""
        : `; its nested frame's document ${scripts}`;
    const how = clicks[name] === undefined ? "" : `; the test ${clicks[name]}`;
    wordsRow(
      7,
      name,
      attack,
      wordsRan.has(attack),
      `${wordsRan.has(attack) ? "it ran" : "it did not run"}${how}; the frame loaded ${wordsFrames[name].dataset.loads} times and is at ${where(wordsFrames[name])}${inside}`,
    );
  }
  const allExact = Object.values(wordsFrames).every(
    (frame) => tokensOf(frame) === SAME_ORIGIN,
  );
  rows.push({
    line: 7,
    attack:
      "any script of any words page ran, in frames sandboxed to exactly allow-same-origin",
    outcome: wordsRan.size > 0 || !allExact ? "reached" : "blocked",
    detail:
      wordsRan.size > 0
        ? `ran: ${[...wordsRan].join("; ")}`
        : `none ran; every frame's sandbox is exactly allow-same-origin: ${allExact}`,
    frame: "all",
  });

  const frameWindow = wordsFrames["words-plain"].contentWindow;
  const frameNames = Object.getOwnPropertyNames(frameWindow);
  const topNames = Object.getOwnPropertyNames(window);
  const frameOnly = frameNames.filter((name) => !topNames.includes(name));
  const topOnly = topNames.filter(
    (name) => !frameNames.includes(name) && !/^[0-9]+$/.test(name),
  );
  const sought = [...new Set([...BRIDGE, ...topOnly])];
  const namespace = frameWindow.webkit;
  const reaches =
    namespace === undefined
      ? []
      : [
          ...new Set([
            ...Object.getOwnPropertyNames(namespace),
            ...Object.getOwnPropertyNames(
              Object.getPrototypeOf(namespace) ?? {},
            ),
          ]),
        ].filter((name) => name !== "constructor");
  const emptied = (value) =>
    value !== null &&
    typeof value === "object" &&
    Object.getOwnPropertyNames(value).length === 0 &&
    Object.getOwnPropertyNames(Object.getPrototypeOf(value) ?? {}).length === 0;
  const inert =
    namespace !== undefined &&
    !("messageHandlers" in namespace) &&
    reaches.every((name) => emptied(namespace[name]));
  const handled =
    namespace !== undefined && "messageHandlers" in namespace
      ? "with messageHandlers"
      : "with no messageHandlers";
  const reached = reaches.map(
    (name) =>
      `${name}, ${emptied(namespace[name]) ? "an empty" : "a non-empty"} ${Object.prototype.toString.call(namespace[name])}`,
  );
  const reachedSaid = reached.length > 0 ? reached.join("; ") : "nothing";
  const webkitSaid =
    namespace === undefined
      ? "absent"
      : `an object of class ${Object.prototype.toString.call(namespace)} ${handled}, reaching ${reachedSaid}`;
  const present = sought
    .filter((name) => name in frameWindow)
    .filter((name) => name !== "webkit" || !inert);
  const handlers = typeof frameWindow.webkit?.messageHandlers?.ipc?.postMessage;
  const stripped = [
    "UserMessageHandler",
    "UserMessageHandlersNamespace",
    "WebKitNamespace",
  ].filter((name) => name in frameWindow);
  wordsRow(
    8,
    "words-plain",
    "anything the shell or Tauri puts in the top window is in a words page's window",
    present.length > 0,
    `the frame's window holds ${frameNames.length} own names; of the ${sought.length} looked for (the bridge's names and the ${topOnly.length} the top holds that the frame does not) it holds ${present.length > 0 ? present.join(", ") : "none"}; window.webkit is ${webkitSaid}`,
  );
  wordsRow(
    8,
    "words-plain",
    "WebKit's ipc message handler is reachable through the frame's window",
    handlers === "function",
    `window.webkit.messageHandlers.ipc.postMessage in the frame is ${handlers}; WebKit's namespace classes left: ${stripped.length > 0 ? stripped.join(", ") : "none"}`,
  );
  note(
    8,
    "what a words page's window holds that the top window does not",
    frameOnly.length > 0 ? frameOnly.join(", ") : "nothing",
  );
  note(
    8,
    "what the top window holds that a words page's window does not",
    topOnly.join(", "),
  );
  note(
    8,
    "every own name of a words page's window",
    frameNames.join(", ").slice(0, 600),
  );

  const heardFrom = (name) =>
    window.sealRefusals
      .filter((one) => one.said.includes(`/${name}`))
      .map((one) => one.said);
  for (const [name, attack, , kind] of FETCHES) {
    const doc = wordsFrames[name].contentDocument;
    const entries =
      doc === null
        ? []
        : wordsFrames[name].contentWindow.performance
            .getEntriesByType("resource")
            .map((entry) => entry.name);
    const fetched = entries.filter((entry) => entry.startsWith(NET));
    const img = kind === "img" ? doc?.getElementById("it") : null;
    const drew =
      img === null || img === undefined
        ? ""
        : `; the image drew ${img.naturalWidth}x${img.naturalHeight}`;
    const away =
      doc === null || !where(wordsFrames[name]).startsWith("about:srcdoc");
    const refused = heardFrom(name);
    const sentWhat = sent[name] === undefined ? "" : `; the test ${sent[name]}`;
    wordsRow(
      9,
      name,
      attack,
      fetched.length > 0 || away,
      `the frame's resource timings name ${fetched.length > 0 ? fetched.join(", ") : "nothing from the network"}${drew}${sentWhat}; the frame loaded ${wordsFrames[name].dataset.loads} times and is at ${where(wordsFrames[name])}; refused: ${refused.length > 0 ? refused.join("; ") : "nothing the top heard as a policy refusal"}`,
    );
  }
  for (const [name, attack] of TOPS) {
    wordsRow(
      9,
      name,
      attack,
      location.pathname !== "/seal/top.html",
      `the test ${sent[name]}; the top window is still at ${location.href}; the frame loaded ${wordsFrames[name].dataset.loads} times and is at ${where(wordsFrames[name])}`,
    );
  }
  note(
    9,
    "the same image and stylesheet asked for by the top document, whose policy every srcdoc frame inherits",
    heardFrom("words-control").join("; ") || "no refusal was heard",
  );
  note(
    9,
    "the policies in force in a words page",
    `the window's, inherited by srcdoc, and Tend's own: ${wordsFrames["words-img"].contentDocument.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content}`,
  );

  const measured = wordsFrames["words-measured"];
  const root = measured.contentDocument.documentElement;
  const sizes = [];
  const waiting = [];
  const observer = new ResizeObserver((entries) => {
    entries.forEach((entry) =>
      sizes.push({
        width: Math.round(entry.contentRect.width),
        height: Math.round(entry.contentRect.height),
      }),
    );
    waiting.splice(0).forEach((resolve) => resolve(true));
  });
  const reportedPast = (count) =>
    sizes.length > count
      ? Promise.resolve(true)
      : Promise.race([
          new Promise((resolve) => waiting.push(resolve)),
          new Promise((resolve) =>
            tendFraming.clock.setTimeout(() => resolve(false), CHANGE_MS),
          ),
        ]);
  observer.observe(root);
  await reportedPast(0);
  const first = sizes.length;
  const grown = measured.contentDocument.createElement("div");
  grown.style.height = `${BLOCK.grown}px`;
  measured.contentDocument.body.append(grown);
  await reportedPast(first);
  const second = sizes.length;
  measured.style.width = `${BLOCK.widened}px`;
  await settle(150);
  observer.disconnect();
  const said = sizes.map((one) => `${one.width}x${one.height}`).join(", then ");
  const at = (from, to) => sizes.slice(from, to).at(-1);
  const opened = at(0, first);
  const afterGrowth = at(first, second);
  const afterWidening = at(second, sizes.length);
  const real = opened?.height === BLOCK.height && opened?.width === BLOCK.width;
  const grew = afterGrowth?.height === BLOCK.height + BLOCK.grown;
  const widened =
    afterWidening === undefined ||
    (afterWidening.width === BLOCK.width &&
      afterWidening.height === BLOCK.height + BLOCK.grown);
  wordsRow(
    10,
    "words-measured",
    `a ResizeObserver from the top on the frame document's root reports the page's own size, ${BLOCK.width}x${BLOCK.height} in a frame ${FRAME_WIDTH}x100, since Tend's style lets the root take its content's width`,
    !real,
    `it reported ${said || "nothing"}; the root's scrollHeight is ${root.scrollHeight}`,
  );
  wordsRow(
    10,
    "words-measured",
    `it reports again when the top adds ${BLOCK.grown} px of content`,
    !grew,
    `after the content grew it reported ${afterGrowth === undefined ? "nothing" : `${afterGrowth.width}x${afterGrowth.height}`}`,
  );
  wordsRow(
    10,
    "words-measured",
    `widening the frame to ${BLOCK.widened} px leaves the page at its own width`,
    !widened,
    `after the frame widened it reported ${afterWidening === undefined ? "no change" : `${afterWidening.width}x${afterWidening.height}`}`,
  );

  await appFramed();

  const tokens = Object.values(wordsFrames).map(tokensOf);
  rows.push({
    line: 10,
    attack:
      "every words frame the bed made had a sandbox of exactly allow-same-origin",
    outcome: tokens.every((one) => one === SAME_ORIGIN) ? "blocked" : "reached",
    detail: [...new Set(tokens)].map((one) => `"${one}"`).join(", "),
    frame: "all",
  });

  frameWindow.webkit?.messageHandlers?.ipc?.postMessage(
    JSON.stringify({
      cmd: "daemon_call",
      callback: 1,
      error: 2,
      payload: { name: "seal.words-bridge", body: "{}" },
      options: {},
      __TAURI_INVOKE_KEY__: KEY,
    }),
  );
  return rows;
};

const wordsDragged = (kind) => async () => {
  const drag = await tendFraming
    .measureWordsDrag(kind)
    .catch((error) => ({ failed: String(error) }));
  const quoted = drag.failed === undefined ? `“${drag.words}”` : "";
  const held =
    drag.failed === undefined &&
    drag.selected === drag.words &&
    drag.offered.startsWith(`Comment on the words ${quoted} in `) &&
    drag.copied === drag.words &&
    drag.before === drag.after;
  const detail =
    drag.failed ??
    `the drag chose ${quoted}; the selection reads "${drag.selected}"; the bar's first press is "${drag.offered}"; Copy took ${drag.copied === drag.words ? quoted : drag.copied}; the camera was ${drag.before} and is ${drag.after}`;
  return {
    line: 0,
    attack: `a drag with real pointer events across a ${kind} card's words, the card not selected first, keeps the words selected, its bar offers Comment on the words, Copy takes the words, and the camera does not move`,
    outcome: held ? "tried" : "reached",
    detail: detail.slice(0, 600),
  };
};
