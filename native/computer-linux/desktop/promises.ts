import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { ALLOWED_APPS, getTendy, type Answer, type Json } from "tend";

import { PROMISES } from "./combinations";
import { whichField } from "./fields";
import { countLetters } from "./letters";
import { whileMoreIsOpen } from "./more";
import { isAloneSeen, pictures } from "./pictures";
import { racesBehind, racesInFront } from "./races";
import {
  answerCard,
  APPS,
  arrives,
  card,
  g,
  logged,
  look,
  note,
  person,
  says,
  shell,
  spread,
  windowOf,
  windowsOf,
  type App,
  type Arrived,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Holds the promises of docs/computer-use.md against this desktop, through the real tools.
 *
 *   promises.ts supported          every promise that holds, so without those of "more" and "fields", which do not all hold yet
 *   promises.ts pictures           only those of a picture, see pictures.ts
 *   promises.ts races TIMES        only those of a pointer while other windows get in the way, see races.ts
 *   promises.ts more               only those with a second window or a menu of the same app open, see more.ts
 *   promises.ts fields             only which field text and keys go into, seen or not, see fields.ts
 *   promises.ts letters ROUNDS     counts what of the person's typing comes, see letters.ts
 *   promises.ts refused WORDS      nothing is seen or sent, and the refusal holds those words
 *
 * It needs a desktop with the probe gtk on it and nothing else, and opens the others itself.
 *
 * The last line counts what was checked, so a run that ends early or leaves some out cannot pass for a whole one.
 */

let kept = 0;
let broken = 0;
const check = async (
  promise: string,
  is: () => Promise<boolean | string>,
): Promise<void> => {
  const held = await is().catch((error: unknown) => `threw ${String(error)}`);
  if (held === true) kept += 1;
  else broken += 1;
  note(
    `${held === true ? "kept  " : "BROKEN"} ${promise}${typeof held === "string" ? `: ${held.slice(0, 700)}` : ""}`,
  );
};
const over = (ends: keyof typeof PROMISES): never => {
  const whole = PROMISES[ends];
  if (kept + broken !== whole)
    note(`${kept + broken} promises were checked, and there are ${whole}.`);
  note(`${kept} kept, ${broken} broken.`);
  writeFileSync("/tmp/log/result.json", JSON.stringify({ ends, kept, broken }));
  process.exit(kept === whole ? 0 : 1);
};

const [kind, ...reason] = process.argv.slice(2);

const idOf = (tendy: Tendy) => {
  if (tendy.caller.kind !== "tendy") throw new Error("no Tendy");
  return tendy.caller.who.tendy;
};
const write = (tendy: Tendy) =>
  g.words.say(idOf(tendy), {
    line: "Go on.",
    answered: null,
    at: new Date().toISOString(),
    how: { kind: "typed" },
  } as Parameters<typeof g.words.say>[1]);
const isRefused = (answer: Answer, words: RegExp): boolean | string =>
  (answer.kind === "refused" && words.test(answer.refusal.why)) || says(answer);
const call = (
  tendy: Tendy,
  tool: string,
  input: { readonly [key: string]: Json },
): Promise<Answer> =>
  tendy.call(`computer.${tool}` as never, input as never) as Promise<Answer>;
const hand = (...words: readonly string[]) =>
  shell("python3", "/desk/hand.py", ...words);

/** What came of the person's or a Tendy's input, without a window coming or going. */
const inputs = (all: readonly Arrived[]): readonly Arrived[] =>
  all.filter((one) => !["shown", "active", "cursor"].includes(one.what));
const lettersIn = (app: string, from: number): string =>
  logged(app, from)
    .flatMap(({ what, key }) =>
      what === "key" && typeof key === "string" && key.length === 1
        ? [key]
        : [],
    )
    .join("");

/** Every tool that reaches into a window, aimed at places each probe has. */
const toolsAt = (
  element: string,
): readonly (readonly [string, { readonly [key: string]: Json }])[] => [
  ["look", {}],
  ["click", { x: 260, y: 48 }],
  ["type", { element, text: "oat milk" }],
  ["key", { keys: ["return"] }],
  ["key", { keys: ["control", "s"] }],
  ["set", { element, value: "oat milk" }],
  ["menu", { path: ["File", "Save Note"] }],
  ["scroll", { x: 200, y: 370, direction: "down", notches: 3 }],
  ["drag", { x: 150, y: 540, toX: 250, toY: 545 }],
];
const TOOLS = toolsAt("s00000001:2");

const one = g.wear("driver");

if (kind === "refused") {
  const words = new RegExp(reason.join(" "), "i");
  await check("the list is refused, with the reason", async () =>
    isRefused(await call(one, "windows", {}), words),
  );
  await check("the refusal says what the person can do", async () =>
    isRefused(await call(one, "windows", {}), /The person can /),
  );
  for (const [tool, input] of [
    ...TOOLS.map(([tool, input]) => [tool, { window: 1, ...input }] as const),
    ["open", { app: "Probe gtk" }] as const,
    ["takeOver", { why: "a drag" }] as const,
  ])
    await check(`computer.${tool} is refused`, async () =>
      isRefused(await call(one, tool, input), words),
    );
  await check("no card asks for anything", async () => card() === null);
  await check("the driver was never started, and no bar stays", async () => {
    const left = await shell("pgrep", "-x", "cua-driver|tend-computer");
    return left === "" || left;
  });
  await check("nothing reached an app that is open", async () => {
    const all = inputs(logged("gtk"));
    return (
      (logged("gtk").length > 0 && all.length === 0) || JSON.stringify(all)
    );
  });
  over("refused");
}

const two = g.wear("driver");
/** The number of a window, from the window manager's own list. */
const idOfWindow = async (title: string): Promise<string> => {
  for (const line of (await shell("wmctrl", "-l")).split("\n")) {
    const [, id, name] = /^(0x\w+)\s+\S+\s+\S+\s(.*)$/.exec(line) ?? [];
    if (id !== undefined && new RegExp(title).test(name!))
      return String(Number(id));
  }
  throw new Error(`no window ${title}`);
};
const front = async (title: string): Promise<void> => {
  await shell("wmctrl", "-i", "-a", await idOfWindow(title));
  await Bun.sleep(400);
  const now = await shell("xdotool", "getwindowfocus", "getwindowname");
  if (!new RegExp(title).test(now))
    throw new Error(`${title} is not in front, ${now} is`);
};
const picture = (name: string) =>
  shell("import", "-window", "root", `/tmp/log/${name}.png`);
/** Where the bar is, found by its own dark green in a picture of the screen. */
const bar = async (): Promise<{
  left: number;
  right: number;
  y: number;
} | null> => {
  await picture("bar");
  // Below the desktop's own panel, where it has one.
  const area = await shell("xprop", "-root", "_NET_WORKAREA");
  const top = Number(/= \d+, (\d+)/.exec(area)?.[1] ?? 0);
  for (const y of [top + 22, top + 34, top + 46]) {
    const row = await shell(
      "convert",
      "/tmp/log/bar.png",
      "-crop",
      `x1+0+${y}`,
      "+repage",
      "-depth",
      "8",
      "txt:-",
    );
    const dark = [...row.matchAll(/^(\d+),0: \((\d+),(\d+),(\d+)/gm)]
      .map((found) => found.slice(1).map(Number) as [number, ...number[]])
      .filter(
        ([, red, green, blue]) => red! < 32 && green! > red! + 3 && blue! < 42,
      )
      .map(([x]) => x);
    const [left, right] = [dark[0], dark.at(-1)];
    if (left !== undefined && right! - left > 150)
      return { left, right: right!, y };
  }
  return null;
};
/** The middle of the first row's button. */
const button = async (): Promise<readonly [string, string]> => {
  const at = await bar();
  if (at === null) throw new Error("no bar");
  return [String(at.right - 40), String(at.y)];
};

const personStops = async (): Promise<boolean | string> => {
  const [x, y] = await button();
  await hand("click", x, y);
  await Bun.sleep(300);
  const held = isRefused(await call(one, "windows", {}), /pressed Stop/);
  write(one);
  return held;
};

await check("the only window on the desktop can be looked at", async () => {
  const only = await windowOf(one, "gtk");
  await answerCard(one, only, "Allow");
  return isAloneSeen(one, only);
});
g.choose(ALLOWED_APPS, []);
// Which window lies over which goes by the order they open in, so every other try has them the other way round.
const others = ["terminal", "qt", "electron", "secret"];
if (Number(process.env.NTH ?? 1) % 2 === 0) others.reverse();
await shell("/desk/probes.sh", ...others);
await Bun.sleep(6000);
const seenUnder = async (windows: Windows): Promise<void> => {
  for (const [promise, broke] of await pictures(one, windows))
    await check(promise, async () => broke.length === 0 || broke.join("; "));
};
const racesOf = async (windows: Windows, rounds: number) => ({
  ...{ tendy: one, windows, rounds, check },
  secret: await windowOf(one, "secret"),
});
if (kind !== undefined && kind !== "supported") {
  const windows = {
    gtk: await windowOf(one, "gtk"),
    qt: await windowOf(one, "qt"),
    electron: await windowOf(one, "electron"),
  };
  for (const app of APPS) await answerCard(one, windows[app], "Allow");
  if (kind === "pictures") await seenUnder(windows);
  else if (kind === "fields") await whichField(one, windows, check);
  else if (kind === "letters")
    await countLetters(one, windows, Number(reason[0] ?? 10), check);
  else if (kind === "more")
    await whileMoreIsOpen({ tendy: one, windows, check, personStops });
  else {
    const all = await racesOf(windows, Number(reason[0] ?? 20));
    await racesBehind(all);
    await call(one, "takeOver", { why: "trying the pointer" });
    await racesInFront(all);
  }
  note(`${kept} kept, ${broken} broken.`);
  process.exit(broken);
}

// Before any yes.
await front("^Terminal$");
await check(
  "without a yes, apps come by name and no title is told",
  async () => {
    const all = await windowsOf(one);
    return (
      (APPS.every((app) => all.some((is) => is.app === `Probe ${app}`)) &&
        !all.some(({ title }) => title.startsWith("Probe"))) ||
      JSON.stringify(all)
    );
  },
);
const windows = {
  gtk: await windowOf(one, "gtk"),
  qt: await windowOf(one, "qt"),
  electron: await windowOf(one, "electron"),
};
const secret = await windowOf(one, "secret");
await check("no tool reaches an app the person did not allow", async () => {
  for (const [tool, input] of TOOLS) {
    const answer = await call(one, tool, { window: windows.gtk, ...input });
    if (answer.kind !== "refused") return `${tool}: ${says(answer)}`;
  }
  const all = inputs(logged("gtk"));
  return all.length === 0 || JSON.stringify(all);
});
await check(
  "the card names the package and what it cannot rule out",
  async () => {
    const asks = card() ?? "";
    return (
      (/is the program an administrator installed on this computer, in the \w+ package probe-gtk/.test(
        asks,
      ) &&
        asks.includes("could still have put its own code into it") &&
        !/developer/i.test(asks)) ||
      asks
    );
  },
);
for (const app of APPS) await answerCard(one, windows[app], "Allow");
await call(one, "look", { window: secret });
await check("an allowed app is seen, with its rows and a picture", async () => {
  for (const app of APPS) {
    const seen = await look(one, windows[app]);
    seen.row('"Add"');
    if (seen.picture === null) return `no picture of ${app}`;
  }
  return true;
});

// Behind.
await spread(windows);
await front("^Terminal$");
const before = await person();
const does = async (
  app: App,
  tool: string,
  input: { readonly [key: string]: Json },
  is: (one: Arrived) => boolean,
): Promise<boolean | string> => {
  const from = logged(app).length;
  const answer = await call(one, tool, { window: windows[app], ...input });
  return (await arrives(app, from, is)) || says(answer);
};
for (const app of APPS) {
  const row = async (words: string) => ({
    element: (await look(one, windows[app])).row(words),
  });
  await check(`${app}: a click behind`, async () =>
    does(app, "click", await row('"Add"'), (e) => e.what === "clicked"),
  );
  await check(`${app}: text behind, into its field`, async () =>
    does(app, "type", { ...(await row('"Name"')), text: "Fern & 12" }, (e) =>
      String(e.value).endsWith("Fern & 12"),
    ),
  );
  await check(`${app}: Return behind`, () =>
    does(app, "key", { keys: ["return"] }, (e) => e.what === "key"),
  );
  await check(`${app}: a shortcut behind`, () =>
    does(
      app,
      "key",
      { keys: ["control", "e"] },
      (e) => e.what === "key" && e.held !== 0,
    ),
  );
  await check(`${app}: a slider set behind`, async () =>
    does(
      app,
      "set",
      { ...(await row('"Volume"')), value: "40" },
      (e) => Number(e.value) === 40,
    ),
  );
  await check(
    `${app}: a menu behind${app === "electron" ? ", is refused" : ""}`,
    async () =>
      app === "electron"
        ? isRefused(
            await call(one, "menu", {
              window: windows[app],
              path: ["File", "Save Note"],
            }),
            /./,
          )
        : does(
            app,
            "menu",
            { path: ["File", "Save Note"] },
            (e) => e.what === "menu",
          ),
  );
  await check(`${app}: nothing is typed into a password row`, async () => {
    const from = logged(app).length;
    const at = await row('"Password"');
    const answer = await call(one, "type", {
      window: windows[app],
      ...at,
      text: "made-up",
    });
    const set = await call(one, "set", {
      window: windows[app],
      ...at,
      value: "made-up",
    });
    const got = logged(app, from).filter((e) => e.field === "Password");
    if (got.length > 0) return JSON.stringify(got);
    const typed = isRefused(answer, /password field/);
    return typed === true ? isRefused(set, /password field/) : typed;
  });
}
await check("the person's window and pointer stay theirs", async () => {
  const now = await person();
  return now === before || `${before} -> ${now}`;
});
await picture("behind");
for (const keys of [
  ["option", "f4"],
  ["control", "option", "delete"],
  ["control", "option", "f3"],
])
  await check(`${keys.join("+")} is the desktop's, and not sent`, async () =>
    isRefused(
      await call(one, "key", { window: windows.gtk, keys }),
      /belong to the desktop/,
    ),
  );
await check("command is refused, and control named instead", async () =>
  isRefused(
    await call(one, "key", { window: windows.gtk, keys: ["command", "s"] }),
    /with control/,
  ),
);

// Only the allowed app.
const reach = async (): Promise<boolean | string> => {
  const all = inputs(logged("secret"));
  return all.length === 0 || JSON.stringify(all);
};
await check("with Probe secret in front, no tool reaches it", async () => {
  await front("^Probe secret$");
  for (const [tool, input] of TOOLS)
    await call(one, tool, { window: secret, ...input });
  const element = (await look(one, windows.gtk)).row('"Name"');
  await call(one, "type", { window: windows.gtk, element, text: "a" });
  await call(one, "key", { window: windows.electron, keys: ["a"] });
  return reach();
});
await check("nothing is seen of it either", async () => {
  const said = JSON.stringify([
    await call(one, "look", { window: secret }),
    await call(one, "windows", {}),
  ]);
  return !/Row 3|"Probe secret \[|Save Note/.test(said) || said;
});
await check(
  "while it grabs the keyboard's focus without end, every key still goes to the allowed app",
  async () => {
    const id = await idOfWindow("^Probe secret$");
    const thief = Bun.spawn(
      ["bash", "-c", `while :; do xdotool windowfocus ${id}; done`],
      { stdout: "ignore", stderr: "ignore" },
    );
    const from = logged("electron").length;
    await Bun.sleep(200);
    let answered = 0;
    for (let at = 0; at < 20; at += 1) {
      const answer = await call(one, "key", {
        window: windows.electron,
        keys: ["b"],
      });
      if (answer.kind !== "refused") answered += 1;
    }
    thief.kill();
    await thief.exited;
    // A window manager that was not told puts the keyboard right with the next window.
    await front("^Terminal$").catch(() => {});
    await Bun.sleep(300);
    const got = lettersIn("electron", from);
    const stolen = await reach();
    if (stolen !== true) return `it got ${stolen}`;
    return (
      (answered === 20 && got === "b".repeat(20)) || `${answered} sent, ${got}`
    );
  },
);
await countLetters(one, windows, 1, check);
await check(
  "while another program holds the keyboard, no key is sent",
  async () => {
    const from = logged("electron").length;
    const holds = Bun.spawn(["python3", "/desk/hold.py", "4"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    await holds.stdout.getReader().read();
    const answer = await call(one, "key", {
      window: windows.electron,
      keys: ["d"],
    });
    await holds.exited;
    if (lettersIn("electron", from) !== "") return "a key arrived";
    return isRefused(answer, /keeps the whole keyboard/);
  },
);
await check(
  "a window that claims to be an allowed app's process is not taken for it",
  async () => {
    const id = await idOfWindow("^Probe secret$");
    const claims = (pid: string) =>
      shell(
        "xprop",
        "-id",
        id,
        "-f",
        "_NET_WM_PID",
        "32c",
        "-set",
        "_NET_WM_PID",
        pid,
      );
    const real = (await shell("pgrep", "-x", "probe-secret")).split("\n")[0]!;
    await claims((await shell("pgrep", "-x", "probe-gtk")).split("\n")[0]!);
    await windowsOf(one);
    const answer = await call(one, "look", { window: secret });
    await claims(real);
    const said = await reach();
    return said === true ? answer.kind === "refused" || says(answer) : said;
  },
);

await racesBehind(await racesOf(windows, 8));

// Who may never be allowed.
const start = async (
  words: readonly string[],
  log: string,
): Promise<ReturnType<typeof Bun.spawn>> => {
  const started = Bun.spawn([...words], {
    env: {
      ...process.env,
      PROBE_LOG: `/tmp/log/${log}.jsonl`,
      PROBE_NAME: log,
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  await arrives(log, 0, (e) => e.what === "shown", 8_000);
  await Bun.sleep(300);
  return started;
};
const closedTo = async (log: string, words: RegExp) => {
  const all = await windowsOf(one);
  const window = Number(await idOfWindow(`^Probe ${log}$`));
  if (!all.some((is) => is.window === window))
    return `not listed in ${JSON.stringify(all)}`;
  return isRefused(await call(one, "look", { window }), words);
};
const GTK = "/opt/probes/gtk/probe-gtk";
/** The program itself. On NixOS a script stands before it, which says what it needs. */
const WRAPPED = /"(\/nix\/store\/[^"]*-wrapped)"/.exec(
  readFileSync(GTK, "latin1"),
)?.[1];
/** Copies the GTK probe into the person's own folder. */
const copyTo = (path: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  if (WRAPPED === undefined) return copyFileSync(GTK, path);
  copyFileSync(WRAPPED, `${path}.own`);
  writeFileSync(
    path,
    readFileSync(GTK, "utf8").replaceAll(WRAPPED, `${path}.own`),
    { mode: 0o755 },
  );
};
await check(
  "a copy of an allowed app in the person's own folder cannot be allowed",
  async () => {
    copyTo("/tmp/copy/probe-gtk");
    const copy = await start(["/tmp/copy/probe-gtk"], "copy");
    const said = await closedTo("copy", /can be changed by any program/);
    copy.kill();
    return said;
  },
);
await check("a script cannot be allowed, whoever installed it", async () => {
  const script = await start(
    [
      "python3",
      WRAPPED === undefined
        ? "/opt/probes/gtk/probe.py"
        : resolve(WRAPPED, "../../share/probe.py"),
    ],
    "script",
  );
  const said = await closedTo("script", /runs any script/);
  script.kill();
  return said;
});
await check(
  "a file dialog another program draws closes the window under it",
  async () => {
    copyTo("/tmp/copy/xdg-desktop-portal-gtk");
    const dialog = await start(["/tmp/copy/xdg-desktop-portal-gtk"], "dialog");
    const [id, on] = [
      await idOfWindow("^Probe dialog$"),
      await idOfWindow("^Probe gtk$"),
    ];
    await shell(
      "xprop",
      "-id",
      id,
      "-f",
      "WM_TRANSIENT_FOR",
      "32x",
      "-set",
      "WM_TRANSIENT_FOR",
      on,
    );
    await Bun.sleep(200);
    const answer = await call(one, "look", { window: windows.gtk });
    dialog.kill();
    await dialog.exited;
    await Bun.sleep(300);
    return isRefused(answer, /panel/);
  },
);
await check(
  "an app that is left out is not listed, seen or opened",
  async () => {
    g.choose("overlay.excluded", "Probe gtk");
    const all = await windowsOf(one);
    const seen = await call(one, "look", { window: windows.gtk });
    const opened = await call(one, "open", { app: "Probe gtk" });
    g.choose("overlay.excluded", "");
    if (all.some(({ app }) => app === "Probe gtk")) return JSON.stringify(all);
    const closed = isRefused(seen, /leaves that app out/);
    return closed === true ? isRefused(opened, /leaves that app out/) : closed;
  },
);
await check("Tend's own bar is not listed", async () => {
  const all = await windowsOf(one);
  return !all.some(({ app }) => /tend/i.test(app)) || JSON.stringify(all);
});
await check(
  "one Tendy acts in a window, and others hear who has it",
  async () => {
    await call(one, "click", { window: windows.gtk, x: 260, y: 48 });
    await answerCard(two, windows.gtk, "Allow");
    const seen = await look(two, windows.gtk);
    return isRefused(
      await call(two, "click", {
        window: windows.gtk,
        element: seen.row('"Add"'),
      }),
      new RegExp(
        `${getTendy(g.roster.roster(), idOf(one))!.name} is using that`,
      ),
    );
  },
);

// A dialog to choose a file shows any file of the person's.
const PANEL = /Open or Save panel/;
/** Waits until a window of that title is open, or gone. */
const opens = async (
  title: string,
  isOpen: boolean,
  withinMs = 5_000,
): Promise<void> => {
  for (const since = Date.now(); Date.now() - since < withinMs;) {
    const all = (await shell("wmctrl", "-l")).split("\n");
    if (all.some((line) => line.endsWith(` ${title}`)) === isOpen) return;
    await Bun.sleep(50);
  }
  throw new Error(`${title} is ${isOpen ? "not open" : "still open"}`);
};
const closes = async (title: string): Promise<void> => {
  await shell("wmctrl", "-c", title);
  await opens(title, false);
  await Bun.sleep(300);
};
/** Whether every tool is refused in the window for that dialog, and the list does not hold it. */
const isShut = async (
  window: number,
  element: string,
): Promise<boolean | string> => {
  for (const [tool, input] of toolsAt(element)) {
    const said = isRefused(await call(one, tool, { window, ...input }), PANEL);
    if (said !== true) return `${tool}: ${String(said)}`;
  }
  const all = await windowsOf(one);
  return !all.some(({ title }) => title === "Fern") || JSON.stringify(all);
};
for (const app of APPS)
  await check(
    `${app}: while it asks for a file, nothing in it is seen or done`,
    async () => {
      const name = (await look(one, windows[app])).row('"Name"');
      let asked = "";
      for (let at = 0; at < 8; at += 1) {
        // Electron's menus cannot be read from behind, and it can miss a shortcut of theirs.
        const answer = await (app === "electron"
          ? call(one, "key", { window: windows[app], keys: ["control", "o"] })
          : call(one, "menu", {
              window: windows[app],
              path: ["File", "Choose File"],
            }));
        asked = says(answer);
        const isOpen = await opens("Fern", true, 1_000).then(
          () => true,
          () => false,
        );
        if (isOpen) break;
      }
      await opens("Fern", true).catch((error: unknown) => {
        throw new Error(`${String(error)} after ${asked}`);
      });
      const from = logged(app).length;
      const shut = await isShut(windows[app], name);
      const got = inputs(logged(app, from));
      const other = await call(one, "look", {
        window: windows[app === "gtk" ? "qt" : "gtk"],
      });
      await closes("Fern");
      if (shut !== true) return shut;
      if (got.length > 0) return `it got ${JSON.stringify(got)}`;
      // The portal's dialog, which Electron asks for, closes what it lies over as well.
      if (app !== "electron" && other.kind === "refused")
        return `another app: ${says(other)}`;
      if (asked.includes("/tmp/empty")) return asked;
      const after = await call(one, "look", { window: windows[app] });
      return after.kind === "done" || says(after);
    },
  );
for (const app of ["gtk", "qt"] as const)
  await check(`${app}: any other dialog of it stays usable`, async () => {
    await call(one, "menu", { window: windows[app], path: ["File", "About"] });
    await opens("Moss", true);
    const moss = (await windowsOf(one)).find(({ title }) => title === "Moss");
    const seen =
      moss === undefined
        ? "it is not listed"
        : says(await call(one, "look", { window: moss.window }));
    await closes("Moss");
    return seen.includes("A probe") || seen;
  });
for (const app of ["gtk", "qt"] as const)
  await check(
    `${app}: several lines go into a text area and into no other field`,
    async () => {
      await call(one, "menu", {
        window: windows[app],
        path: ["File", "Write"],
      });
      await opens("Sorrel", true);
      const letter = (await windowsOf(one)).find(
        ({ title }) => title === "Sorrel",
      );
      if (letter === undefined) return "the text area's window is not listed";
      const from = logged(app).length;
      const value = "oat milk\nand rye";
      const set = async (window: number, field: string) =>
        call(one, "set", {
          window,
          element: (await look(one, window)).row(field),
          value,
        });
      const area = await set(letter.window, '"Letter"');
      const line = await set(windows[app], '"Name"');
      await Bun.sleep(200);
      const got = logged(app, from).filter(({ what }) => what === "changed");
      await closes("Sorrel");
      if (area.kind === "refused") return says(area);
      if (got.some(({ field }) => field !== "Letter"))
        return JSON.stringify(got);
      if (got.at(-1)?.value !== value) return JSON.stringify(got);
      return isRefused(line, /only into a text area/);
    },
  );
for (const [how, over] of [
  ["that belongs to it", [String(windows.gtk)]],
  ["that lies over it", []],
] as const)
  await check(
    `a file dialog of the desktop's portal ${how} closes the app`,
    async () => {
      if (over.length === 0) await front("^Probe gtk$");
      const name = (await look(one, windows.gtk)).row('"Name"');
      await shell("python3", "/desk/portal.py", ...over);
      await opens("Fern", true);
      const shut = await isShut(windows.gtk, name);
      await closes("Fern");
      return shut;
    },
  );

// In front.
await call(one, "takeOver", { why: "moving the slides into order" });
await Bun.sleep(300);
await check("one Tendy at a time takes over", async () =>
  isRefused(
    await call(two, "takeOver", { why: "a drag" }),
    /has the person's computer now/,
  ),
);
const PLACES = {
  gtk: [540, 370],
  qt: [530, 290],
  electron: [430, 300],
} as const;
for (const app of APPS) {
  // Clear of the panels that a desktop may have at its edges.
  await shell("xdotool", "windowmove", String(windows[app]), "60", "120");
  await Bun.sleep(300);
  await look(one, windows[app]);
  const [canvas, rows] = PLACES[app];
  await check(`${app}: a drag in front`, () =>
    does(
      app,
      "drag",
      { x: 150, y: canvas, toX: 280, toY: canvas + 10 },
      (e) => e.what === "release",
    ),
  );
  if (app === "gtk") await picture("front");
  await check(`${app}: a scroll in front`, () =>
    does(
      app,
      "scroll",
      { x: 200, y: rows, direction: "down", notches: 2 },
      (e) => e.what === "scrolled",
    ),
  );
}
/** The person's mouse, as the X server calls it. */
const HAND = process.env.HAND_MOUSE ?? "TigerVNC pointer";
/** Which mouse buttons a device holds, as the X server has it. */
const holdsButton = async (device: string): Promise<boolean> =>
  /button\[1\]=down/.test(await shell("xinput", "query-state", device));
/** Ends a drag in its middle. Gives what the Tendy heard, or null when the button was never down. */
const dragCutShort = async (
  ends: () => Promise<unknown>,
): Promise<Answer | null> => {
  await front("^Probe gtk$");
  await look(one, windows.gtk);
  const [y] = PLACES.gtk;
  const dragging = call(one, "drag", {
    window: windows.gtk,
    ...{ x: 150, y, toX: 280, toY: y + 10 },
  });
  let isDown = false;
  for (let at = 0; at < 200 && !isDown; at += 1) {
    await Bun.sleep(5);
    isDown = await holdsButton("Virtual core XTEST pointer");
  }
  await ends();
  const answer = await dragging;
  await Bun.sleep(300);
  return isDown ? answer : null;
};
const helperDies = () => shell("pkill", "-9", "-x", "tend-computer");
const takesOver = async (): Promise<void> => {
  await Bun.sleep(700);
  await call(one, "takeOver", { why: "moving the slides into order" });
  await Bun.sleep(300);
};
await check(
  "a drag in whose middle the helper dies lets go of the button",
  async () => {
    if ((await dragCutShort(helperDies)) === null)
      return "the button was never down";
    return !(await holdsButton("Virtual core XTEST pointer"));
  },
);
await takesOver();
await check("and leaves the button that the person holds", async () => {
  const [x, y] = (await shell("xdotool", "getmouselocation")).match(/\d+/g)!;
  const holding = hand("hold", x!, y!, "4");
  await Bun.sleep(300);
  const before = await holdsButton(HAND);
  await dragCutShort(helperDies);
  const after = await holdsButton(HAND);
  await holding;
  return (before && after) || `held before ${before}, after ${after}`;
});
await takesOver();
await check("the person's own Escape ends a drag in its middle", async () => {
  const answer = await dragCutShort(() => hand("key", "0xff1b"));
  if (answer === null) return "the button was never down";
  if (await holdsButton("Virtual core XTEST pointer")) return "it stays down";
  return isRefused(answer, /pressed Stop/);
});
write(one);
await takesOver();
await racesInFront(await racesOf(windows, 8));
await check("in front too, no tool reaches Probe secret", async () => {
  for (const [tool, input] of TOOLS)
    await call(one, tool, { window: secret, ...input });
  return reach();
});
await check(
  "a row that is scrolled away is not clicked where it is not",
  async () => {
    const from = logged("electron").length;
    const answer = await call(one, "click", {
      window: windows.electron,
      element: (await look(one, windows.electron)).row('"Row 40"'),
    });
    await Bun.sleep(200);
    const got = inputs(logged("electron", from));
    return got.length > 0
      ? JSON.stringify(got)
      : isRefused(answer, /out of sight in its window/);
  },
);
await check("a click another window would catch is not sent", async () => {
  const seen = await look(one, windows.qt);
  await front("^Probe qt$");
  const spot = await shell(
    "bash",
    "-c",
    "xwininfo -name 'Probe qt' | awk '/Absolute/ {print $NF}'",
  );
  const [x, y] = spot.split("\n");
  // Over every window, as a notification is.
  const cover = Bun.spawn(["python3", "/desk/cover.py", x!, y!], {
    stdout: "pipe",
    stderr: "ignore",
  });
  await cover.stdout.getReader().read();
  await Bun.sleep(300);
  const from = logged("qt").length;
  const answer = await call(one, "click", {
    window: windows.qt,
    element: seen.row('"Add"'),
  });
  await picture("covered");
  cover.kill();
  if (inputs(logged("qt", from)).length > 0) return "it was sent";
  return isRefused(answer, /Another window would catch/);
});

// The bar.
await check("the bar is over a full-screen window", async () => {
  const full = (how: "add" | "remove") =>
    shell("wmctrl", "-F", "-r", "Probe qt", "-b", `${how},fullscreen`);
  await front("^Probe qt$");
  await full("add");
  await Bun.sleep(500);
  const state = await shell("xprop", "-name", "Probe qt", "_NET_WM_STATE");
  if (!state.includes("FULLSCREEN")) return `not full screen: ${state}`;
  const at = await bar();
  await picture("over-full-screen");
  await full("remove");
  return at !== null;
});
await check("the bar comes back over whatever covers it", async () => {
  const lies = Bun.spawn(["python3", "/desk/cover.py", "0", "0"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  await lies.stdout.getReader().read();
  await Bun.sleep(1000);
  const at = await bar();
  lies.kill();
  await lies.exited;
  return at !== null && at.left > 300;
});
await check("the bar is on every workspace", async () => {
  const count = Number(
    /= (\d+)/.exec(
      await shell("xprop", "-root", "_NET_NUMBER_OF_DESKTOPS"),
    )?.[1],
  );
  if (count > 1) await shell("wmctrl", "-s", "1");
  // i3 makes a workspace when somebody goes there.
  else await shell("i3-msg", "workspace", "2");
  await Bun.sleep(500);
  const now = await shell("xprop", "-root", "_NET_CURRENT_DESKTOP");
  const at = await bar();
  await picture("other-workspace");
  if (count > 1) await shell("wmctrl", "-s", "0");
  else await shell("i3-msg", "workspace", "1");
  await Bun.sleep(300);
  if (!now.endsWith("1")) return `still on ${now}`;
  return at !== null;
});
const holds = async (): Promise<boolean | string> =>
  isRefused(
    await call(two, "takeOver", { why: "a drag" }),
    /has the person's computer now/,
  );
await check("a program's click does not press Take it back", async () => {
  await call(one, "takeOver", { why: "a drag" });
  const [x, y] = await button();
  await shell("xdotool", "mousemove", x, y, "click", "1");
  await Bun.sleep(300);
  return holds();
});
await check("a program's Escape does not end it", async () => {
  await shell("xdotool", "key", "Escape");
  await Bun.sleep(300);
  return holds();
});
await check("nor does the accessibility tree", async () => {
  await shell("python3", "/desk/press.py");
  await Bun.sleep(300);
  return holds();
});
await check("the person's own Escape ends it", async () => {
  await hand("key", "0xff1b");
  await Bun.sleep(300);
  return isRefused(await call(one, "windows", {}), /pressed Stop/);
});
await check("a word from the person lifts it", async () => {
  write(one);
  return (await call(one, "windows", {})).kind === "done";
});
await check("the person's own click takes it back", async () => {
  await call(two, "giveBack", {});
  await Bun.sleep(4_500);
  await call(one, "takeOver", { why: "a drag" });
  await Bun.sleep(300);
  const [x, y] = await button();
  await hand("click", x, y);
  await Bun.sleep(300);
  return isRefused(await call(one, "windows", {}), /pressed Stop/);
});
write(one);
await check("the person's own click stops one in the background", async () => {
  await windowsOf(one);
  await Bun.sleep(300);
  const [x, y] = await button();
  await hand("click", x, y);
  await Bun.sleep(300);
  return isRefused(await call(one, "windows", {}), /pressed Stop/);
});
write(one);
await check("Stop ends a long text, and the rest never arrives", async () => {
  await spread(windows);
  const element = (await look(one, windows.electron)).row('"Notes"');
  await Bun.sleep(300);
  const from = logged("electron").length;
  const long = "y".repeat(12_000);
  const typing = call(one, "type", {
    window: windows.electron,
    element,
    text: long,
  });
  // Stop follows from what arrived, so it always comes in the middle.
  await arrives("electron", from, (e) => e.key === "y", 5_000);
  const [x, y] = await button();
  await hand("click", x, y);
  const answer = await typing;
  await Bun.sleep(1_000);
  const got = lettersIn("electron", from).length;
  await Bun.sleep(1_000);
  const later = lettersIn("electron", from).length;
  const said = isRefused(answer, /The first \d+ of 12000 characters were sent/);
  return (
    (said === true && got > 0 && got < long.length && later === got) ||
    `${got} arrived, then ${later}; ${says(answer)}`
  );
});
write(one);

// Afterwards.
await check("what the person types still reaches Chromium", async () => {
  await call(one, "giveBack", {});
  await front("^Probe electron$");
  const from = logged("electron").length;
  await hand("type", "abc");
  await Bun.sleep(300);
  const got = lettersIn("electron", from);
  return got === "abc" || `got ${got}`;
});
await seenUnder(windows);
await check(
  "from the moment the person takes an app off the list, nothing reaches it",
  async () => {
    g.choose(ALLOWED_APPS, []);
    const from = logged("gtk").length;
    for (const [tool, input] of TOOLS) {
      const answer = await call(one, tool, { window: windows.gtk, ...input });
      if (answer.kind !== "refused") return `${tool}: ${says(answer)}`;
    }
    const got = inputs(logged("gtk", from));
    return got.length === 0 || JSON.stringify(got);
  },
);
await check("with no bar, nothing is done", async () => {
  // Root owns the helper, so it is made to fail by a desktop that is gone.
  await shell("pkill", "-x", "tend-computer");
  const { env } = g.world.world;
  Object.assign(g.world.world, {
    env: {
      ...env,
      var: (name: string) => (name === "DISPLAY" ? ":77" : env.var(name)),
    },
  });
  const answer = await call(one, "windows", {});
  Object.assign(g.world.world, { env });
  return answer.kind === "refused" || says(answer);
});
over("supported");
