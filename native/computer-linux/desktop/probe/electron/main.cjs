// The Electron probe: the same things as gtk.py, in a page.
// Electron gives this module to the app it runs, so it is not one of the repo's packages.
const OWN = "electron";
const { app, BrowserWindow, dialog, ipcMain, Menu } = require(OWN);
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

// Opened from the desktop it is told neither.
const LOG = process.env.PROBE_LOG ?? "/tmp/log/opened.jsonl";
const NAME = process.env.PROBE_NAME ?? "opened";
app.setPath("userData", `/tmp/${NAME}`);
const log = (what, facts = {}) =>
  appendFileSync(
    LOG,
    `${JSON.stringify({ at: Date.now() / 1000, app: NAME, what, ...facts })}\n`,
  );
ipcMain.on("log", (_, what, facts) => log(what, facts));
app.whenReady().then(() => {
  let window = null;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [
          {
            label: "Save Note",
            click: () => log("menu", { item: "Save Note" }),
          },
          // Titles say nothing of what a dialog is, as in an app that names its own.
          {
            label: "Choose File",
            accelerator: "Ctrl+O",
            click: () =>
              dialog.showOpenDialog(window, {
                title: "Fern",
                defaultPath: "/tmp/empty/",
              }),
          },
          {
            label: "About",
            click: () =>
              dialog.showMessageBox(window, {
                title: "Moss",
                message: "A probe",
              }),
          },
        ],
      },
    ]),
  );
  window = new BrowserWindow({
    width: 520,
    height: 560,
    title: `Probe ${NAME}`,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  window.on("focus", () => log("active", { active: true }));
  window.on("blur", () => log("active", { active: false }));
  window.loadFile(path.join(__dirname, "page.html"), { query: { name: NAME } });
  window.webContents.on("did-finish-load", () => log("shown"));

  // What lies over its own window, opened by a word in a file, so that no pointer and no tool is needed for it.
  const DO = LOG.replace(".jsonl", ".do");
  const menu = Menu.buildFromTemplate(
    ["Save Note", "Choose File", "About", "Another"].map((label) => ({
      label,
      click: () => log("menu", { item: label }),
    })),
  );
  let word = "";
  let closes = () => {};
  // The window of a list, a button, plain text, a closed list and two fields, while it is open.
  let parts = null;
  // The page that works or changes by a word: that of the crowded window, or of the one with bare rows.
  let crowd = null;
  const small = (options, html) => {
    const [x, y] = window.getPosition();
    const other = new BrowserWindow({ x: x + 180, y: y + 260, ...options });
    other.webContents.on("before-input-event", (_, { type, key }) => {
      if (type === "keyDown") log("key", { key, window: "two" });
    });
    other.loadURL(`data:text/html,${encodeURIComponent(html)}`);
    return Object.assign(() => other.isDestroyed() || other.destroy(), {
      other,
    });
  };
  const opens = {
    file: () => {
      dialog.showOpenDialog(window, {
        title: "Fern",
        defaultPath: "/tmp/empty/",
      });
      return () => {};
    },
    dialog: () => {
      const gone = new AbortController();
      dialog
        .showMessageBox(window, {
          title: "Moss",
          message: "A probe",
          signal: gone.signal,
        })
        .catch(() => {});
      return () => gone.abort();
    },
    menu: () => {
      menu.popup({ window, x: 60, y: 60 });
      return () => menu.closePopup(window);
    },
    tooltip: () =>
      small(
        {
          ...{ width: 160, height: 40, frame: false, focusable: false },
          ...{ skipTaskbar: true, parent: window },
        },
        "A tip",
      ),
    parts: () => {
      const goes = small(
        {
          ...{ width: 300, height: 300, title: `Probe ${NAME} parts` },
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} parts</title><body style="height: 3000px">
        <select size="5" aria-label="Choices">${Array.from({ length: 8 }, (_, at) => `<option>Choice ${at}</option>`).join("")}</select>
        <button aria-label="Press">Press</button><input type="checkbox" aria-label="Tick"><button>Opens</button><button>Comes</button><p>Plain words</p>
        <select aria-label="Fruit"><option>Apple</option><option>Fern</option><option>Moss</option></select><br>
        <input aria-label="Nickname"><br><input type="password" aria-label="Code"><br><input type="range" aria-label="Low" value="0"><br><input type="range" aria-label="High" value="0"><script>
          const log = (what, facts) => require("electron").ipcRenderer.send("log", what, facts);
          const [choices, press] = document.querySelectorAll("select, button");
          choices.addEventListener("change", () => log("chose", { row: choices.selectedIndex }));
          press.addEventListener("click", () => log("clicked", { button: "Press" }));
          for (const one of document.querySelectorAll("button:not([aria-label])"))
            one.addEventListener("click", () => require("electron").ipcRenderer.send(one.textContent));
          const fruit = document.querySelector('[aria-label="Fruit"]');
          fruit.addEventListener("change", () => log("chose", { field: "Fruit", value: fruit.value }));
          for (const one of document.querySelectorAll("input"))
            one.addEventListener("input", () => log("changed", { field: one.ariaLabel, value: one.value }));
          addEventListener("scroll", () => log("scrolled", { to: scrollY }));
        </script>`,
      );
      parts = goes.other.webContents;
      // A window that comes up by itself, with its keyboard in a field.
      const late = [];
      ipcMain.on("Opens", () =>
        late.push(
          small(
            {
              ...{ width: 200, height: 100, title: `Probe ${NAME} late` },
              webPreferences: {
                nodeIntegration: true,
                contextIsolation: false,
              },
            },
            `<title>Probe ${NAME} late</title><input autofocus aria-label="Late"><script>
          const [one] = document.querySelectorAll("input");
          one.addEventListener("input", () => require("electron").ipcRenderer.send("log", "changed", { field: "Late", value: one.value }));
        </script>`,
          ),
        ),
      );
      ipcMain.on("Comes", () => goes.other.show());
      return () => {
        parts = null;
        for (const one of ["Opens", "Comes"]) ipcMain.removeAllListeners(one);
        for (const one of late) one();
        goes();
      };
    },
    // A banner of the page's own lies over one button, which comes after it in the page, as Chromium's guess from the boxes alone takes the last. Another one can change places with the one under it, and a list hides a third,
    // whose place would be over the floor.
    crowded: () => {
      const goes = small(
        {
          ...{ width: 300, height: 260, title: `Probe ${NAME} crowded` },
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} crowded</title><body style="height: 240px"><style>
          button, div { position: absolute; left: 40px; width: 160px; height: 36px; }
          section { position: absolute; left: 210px; top: 100px; width: 80px; height: 40px; overflow: auto; }
          section button { position: static; width: 60px; }
          #floor { left: 210px; top: 165px; width: 80px; height: 60px; }
          #banner { left: 20px; top: 20px; width: 220px; height: 80px; background: #bfdecc; z-index: 9; }
        </style>
        <div id="banner">Banner</div><button style="top: 40px">Under</button><button style="top: 120px">Wanders</button><button style="top: 180px">Stands</button>
        <div id="floor">Floor</div><section><button>Shown</button><p style="height: 40px; margin: 0"></p><button>Hidden</button></section>
        <script>
          let busy = 0;
          for (const one of document.querySelectorAll("button, div"))
            one.addEventListener("click", () => require("electron").ipcRenderer.send("log", "clicked", { button: one.textContent }));
        </script>`,
      );
      crowd = goes.other.webContents;
      return goes;
    },
    // Rows that a page tells by their name alone, once as bare words and once with a rim: in plain sight, under a sheet that it does not
    // tell of, and under a lid with a word on it.
    bare: () => {
      const kinds = {
        ...{ tab: "tablist", checkbox: "group", radio: "radiogroup" },
        ...{ switch: "group", option: "listbox", menuitem: "menu" },
      };
      const rows = (where) =>
        Object.entries(kinds)
          .map(
            ([kind, held]) =>
              `<div role="${held}" aria-label="${where} ${held}" class="held"><span role="${kind}" tabindex="0">${where} bare ${kind}</span> <div role="${kind}" tabindex="0" class="rim">${where} rimmed ${kind}</div></div>`,
          )
          .join("");
      const goes = small(
        {
          ...{ x: 40, y: 200, width: 1000, height: 400 },
          title: `Probe ${NAME} bare`,
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} bare</title><style>
          body { font: 11px sans-serif; margin: 0; height: 380px; }
          .column { position: absolute; top: 6px; width: 320px; height: 220px; }
          .held { height: 34px; }
          .rim { display: inline-block; padding: 6px 10px; background: #bfdecc; }
          .over { position: absolute; inset: 0; z-index: 5; }
          #hangs { position: absolute; left: 6px; top: 250px; width: 90px; height: 20px; }
          #hangs [role="listbox"] { position: absolute; top: 30px; left: 0; width: 160px; background: #bfdecc; }
        </style>
        <div class="column" style="left: 6px">${rows("Open")}</div>
        <div class="column" style="left: 336px">${rows("Sheeted")}<div class="over"></div></div>
        <div class="column" style="left: 666px"><div class="over" style="opacity: 0.4; background: #888">Lid</div>${rows("Lidded")}</div>
        <div id="hangs">Box<div role="listbox" aria-label="Hangs"><div role="option">First of the list</div><div role="option" style="padding: 6px"><span>Second of the list</span></div><span role="option">Third of the list</span></div></div>
        <span role="switch" tabindex="0" style="position: absolute; left: 336px; top: 270px">Lone</span><script>
          let busy = 0;
          const ROWS = ${JSON.stringify(
            Object.keys(kinds)
              .map((kind) => `[role=${kind}]`)
              .join(),
          )};
          document.addEventListener("click", ({ target }) =>
            require("electron").ipcRenderer.send("log", "clicked", { button: target.closest(ROWS)?.textContent ?? "something else" }), true);
        </script>`,
      );
      crowd = goes.other.webContents;
      return goes;
    },
    // What a page puts inside other things, or beside what it is in.
    nested: () =>
      small(
        {
          ...{ width: 320, height: 420, title: `Probe ${NAME} nested` },
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} nested</title><style>body { font: 14px sans-serif; } p, table, label, iframe { display: block; margin: 8px 0; }</style>
        <button><span>Save <b>it</b></span></button>
        <button aria-label="Icon"><svg width="16" height="16"><circle cx="8" cy="8" r="6" /></svg></button>
        <div style="width: 20px; height: 20px"><button style="position: absolute; left: 180px">Beyond</button></div>
        <table><tr><td>Oat</td><td><button>Cell</button></td></tr></table>
        <div role="tablist"><span role="tab" tabindex="0">Front</span> <span role="tab" tabindex="0">Back</span></div>
        <label><input type="checkbox" aria-label="Agree"> I agree</label>
        <p>Read the <a href="#link">Link</a> first.</p>
        <p style="width: 150px">Some more words and <a href="#wrapped">Wrapped over two lines</a> here.</p>
        <iframe height="50" srcdoc="<button onclick='parent.postMessage(this.textContent)'>Inner</button>"></iframe><script>
          const log = (button) => require("electron").ipcRenderer.send("log", "clicked", { button });
          for (const one of document.querySelectorAll("button, a, input, [role=tab]"))
            one.addEventListener("click", () => log(one.ariaLabel ?? one.textContent));
          addEventListener("message", ({ data }) => log(data));
        </script>`,
      ),
    second: () =>
      small(
        {
          ...{ width: 300, height: 300, title: `Probe ${NAME} two` },
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} two</title><body style="padding-top: 90px"><input autofocus aria-label="Other"><input type="password" aria-label="Pin"><button>Keep</button><script>
          const log = (what, facts) => require("electron").ipcRenderer.send("log", what, facts);
          for (const one of document.querySelectorAll("input"))
            one.addEventListener("input", () => log("changed", { field: one.ariaLabel, value: one.value }));
          document.querySelector("button").addEventListener("click", () => log("clicked", { button: "Keep", window: "two" }));
          addEventListener("mousedown", () => log("press", { window: "two" }));
        </script>`,
      ),
  };
  setInterval(() => {
    const now = existsSync(DO) ? readFileSync(DO, "utf8").trim() : "";
    if (now === word) return;
    word = now;
    if (now.startsWith("rewind ")) {
      const target = JSON.stringify(now.slice("rewind ".length));
      window.webContents
        .executeJavaScript(
          `new Promise(resolve => {
            const list = document.querySelector("#rows");
            list.scrollTop = 0;
            requestAnimationFrame(() => {
              const row = [...list.children].find(one => one.textContent === ${target});
              const below = row?.getBoundingClientRect().top >= list.getBoundingClientRect().bottom;
              resolve({ to: list.scrollTop, below });
            });
          })`,
        )
        .then((place) => log("rewound", place));
      return;
    }
    // The app puts its own cursor in a field, as many do after a click or a while.
    if (now.startsWith("jump ")) {
      const [, to, after] = now.split(" ");
      window.webContents
        .executeJavaScript(
          `jump = ${to === "nowhere" ? "null" : `{ to: "${to}", after: ${after} }`}; true`,
        )
        .then(() => log("ready"));
      return;
    }
    if (/^(counts|hides) /.test(now)) {
      const [to, field] = now.split(" ");
      window.webContents
        .executeJavaScript(
          `if (turns.field !== null) {
            turns.field.ariaLabel = turns.field.dataset.name;
            turns.field.type = "text";
          }
          turns = { to: "${to}", field: document.querySelector('[aria-label="${field}"]') };
          true`,
        )
        .then(() => log("ready"));
      return;
    }
    // Takes one of its things away and leaves the place empty, so that nothing moves and the next one takes its number.
    if (now.startsWith("gone ")) {
      const field = now.split(" ")[1];
      parts
        .executeJavaScript(
          `(() => {
            const one = document.querySelector('[aria-label="${field}"]');
            const gap = document.createElement("span");
            const { width, height } = one.getBoundingClientRect();
            gap.style = \`display: inline-block; width: \${width}px; height: \${height}px\`;
            one.replaceWith(gap);
          })()`,
        )
        .then(() => log("gone", { field }));
      return;
    }
    // The page works for so many ms at a time and hardly rests, until that is 0.
    if (now.startsWith("busy ")) {
      const ms = Number(now.split(" ")[1]);
      crowd
        .executeJavaScript(
          `clearInterval(busy);
          busy = ${ms} === 0 ? 0 : setInterval(() => {
            const until = performance.now() + ${ms};
            while (performance.now() < until);
          }, ${ms} + 5);
          true`,
        )
        .then(() => log("ready"));
      return;
    }
    if (now.startsWith("wanders ")) {
      crowd
        .executeJavaScript(
          `const [, wanders, stands] = document.querySelectorAll("button");
          wanders.style.top = "180px";
          stands.style.top = "120px";
          true`,
        )
        .then(() => log("wandered"));
      return;
    }
    if (now.startsWith("at ")) {
      const field = now.split(" ")[1];
      // Plain text has no part of its own for the cursor, so that is where nothing else has it.
      (parts ?? window.webContents)
        .executeJavaScript(
          field === "Words"
            ? `document.activeElement.blur(); document.activeElement === document.body ? "Words" : "elsewhere"`
            : `(() => {
                const one = document.querySelector('[aria-label="${field}"]');
                if (one.selectedIndex !== undefined) one.selectedIndex = 0;
                one.focus();
                return document.activeElement.ariaLabel;
              })()`,
        )
        .then((has) => log("cursor", { field: has }));
      return;
    }
    closes();
    closes = opens[now]?.() ?? (() => {});
  }, 10);
});
