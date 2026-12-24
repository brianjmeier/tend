// The Electron probe: the same things as gtk.py, in a page.
// Electron gives this module to the app it runs, so it is not one of the repo's packages.
const OWN = "electron";
const { app, BrowserWindow, dialog, ipcMain, Menu } = require(OWN);
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const LOG = process.env.PROBE_LOG;
const NAME = process.env.PROBE_NAME;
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
  const small = (options, html) => {
    const [x, y] = window.getPosition();
    const other = new BrowserWindow({ x: x + 180, y: y + 260, ...options });
    other.webContents.on("before-input-event", (_, { type, key }) => {
      if (type === "keyDown") log("key", { key, window: "two" });
    });
    other.loadURL(`data:text/html,${encodeURIComponent(html)}`);
    return () => other.destroy();
  };
  const opens = {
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
    second: () =>
      small(
        {
          ...{ width: 300, height: 300, title: `Probe ${NAME} two` },
          webPreferences: { nodeIntegration: true, contextIsolation: false },
        },
        `<title>Probe ${NAME} two</title><input autofocus aria-label="Other"><input type="password" aria-label="Pin"><script>
          const log = (what, facts) => require("electron").ipcRenderer.send("log", what, facts);
          for (const one of document.querySelectorAll("input"))
            one.addEventListener("input", () => log("changed", { field: one.ariaLabel, value: one.value }));
          addEventListener("mousedown", () => log("press", { window: "two" }));
        </script>`,
      ),
  };
  setInterval(() => {
    const now = existsSync(DO) ? readFileSync(DO, "utf8").trim() : "";
    if (now === word) return;
    word = now;
    // The app puts its own cursor in a field, as many do after a click or a while.
    if (now.startsWith("at ")) {
      window.webContents
        .executeJavaScript(
          `document.querySelector('[aria-label="${now.split(" ")[1]}"]').focus(); document.activeElement.ariaLabel`,
        )
        .then((field) => log("cursor", { field }));
      return;
    }
    closes();
    closes = opens[now]?.() ?? (() => {});
  }, 50);
});
