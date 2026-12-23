// The Electron probe: the same things as gtk.py, in a page.
// Electron gives this module to the app it runs, so it is not one of the repo's packages.
const OWN = "electron";
const { app, BrowserWindow, dialog, ipcMain, Menu } = require(OWN);
const { appendFileSync } = require("node:fs");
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
});
