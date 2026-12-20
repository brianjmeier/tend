import { afterEach, describe, expect, test } from "bun:test";

import { fakeClient } from "../../../packages/client/src/fake";
import { isRefused } from "../../../packages/client/src/index";
import { TendyId } from "../../../packages/protocol/src/index";
import { fixture } from "../../../packages/view/src/fake";
import { QUIET_NOTIFIER } from "./asks/alerts";
import { revealInBrowser } from "./files/downloads";
import {
  bindingsOf,
  type Bindings,
  type Heard,
  type Shell,
} from "./shell-bridge";
import { OWN_WINDOW_SIZE } from "./shell/own-window";

type Asked = {
  readonly command: string;
  readonly args: Readonly<Record<string, unknown>>;
};

type Scripted = Shell & {
  readonly asked: Asked[];
  readonly hear: (message: Heard) => void;
  readonly asking: (count: number) => Promise<void>;
};

const scripted = (answer: (asked: Asked) => unknown): Scripted => {
  const asked: Asked[] = [];
  const waiting: { readonly count: number; readonly reached: () => void }[] =
    [];
  let heard: (message: Heard) => void = () => {};
  return {
    asked,
    hear: (message) => heard(message),
    asking: (count) =>
      asked.length >= count
        ? Promise.resolve()
        : new Promise((reached) => waiting.push({ count, reached })),
    invoke: async (command, args) => {
      const one = { command, args };
      asked.push(one);
      waiting
        .filter((wait) => asked.length >= wait.count)
        .forEach((wait) => wait.reached());
      return answer(one);
    },
    lines: (listen) => {
      heard = listen;
      return { id: 7, channel: "the channel" };
    },
  };
};

const browser = (): Bindings & { readonly opened: string[] } => {
  const opened: string[] = [];
  return {
    opened,
    client: fakeClient({ reachable: true, script: {}, stream: [], live: [] }),
    outside: {
      open: (href) => void opened.push(href),
      copy: async () => {},
      file: async () => ({ kind: "opened" }),
    },
    windows: { open: async () => "the browser's window" },
    reveal: revealInBrowser,
    notifier: QUIET_NOTIFIER,
  };
};

const stops: AbortController[] = [];

const stopping = (): AbortController => {
  const stop = new AbortController();
  stops.push(stop);
  return stop;
};

afterEach(() => {
  for (const stop of stops.splice(0)) stop.abort();
});

describe("the page's entry decides once whether the shell's bridge is there", () => {
  test("a page with no shell keeps the browser's client, links, windows and its quiet notifier", () => {
    const held = browser();
    const bound = bindingsOf(null, held, () => {});
    expect([
      bound.client,
      bound.outside,
      bound.windows,
      bound.reveal,
      bound.notifier,
    ]).toEqual([
      held.client,
      held.outside,
      held.windows,
      held.reveal,
      QUIET_NOTIFIER,
    ]);
  });

  test("inside the shell, a note to the system is the shell's own notify command with its title and body, and the shell's refusal comes back to the page", async () => {
    const shell = scripted((asked) =>
      asked.args.title === "Refused"
        ? Promise.reject(new Error("a notification needs a title"))
        : null,
    );
    const { notifier } = bindingsOf(shell, browser(), () => {});
    await notifier.notify({ title: "Fixer", body: "Waiting: Which branch?" });
    const refused = await notifier.notify({ title: "Refused", body: "" }).then(
      () => "posted",
      (error: unknown) => String(error),
    );
    expect(shell.asked).toEqual([
      {
        command: "notify",
        args: { title: "Fixer", body: "Waiting: Which branch?" },
      },
      { command: "notify", args: { title: "Refused", body: "" } },
    ]);
    expect(refused).toBe("Error: a notification needs a title");
  });

  test("inside the shell, a call goes through the shell with the procedure's name and its input as JSON", async () => {
    const shell = scripted(() => ({
      kind: "answered",
      status: 200,
      body: "[]",
    }));
    const bound = bindingsOf(shell, browser(), () => {});
    expect(
      await bound.client.call("tendies.sent", {
        tendy: TendyId.spelled("t-moss"),
      }),
    ).toEqual([]);
    expect(shell.asked).toEqual([
      {
        command: "daemon_call",
        args: {
          name: "tendies.sent",
          body: JSON.stringify({ tendy: "t-moss" }),
        },
      },
    ]);
  });

  test("inside the shell, a daemon that is away is unreachable in the page's own words", async () => {
    const answer = await bindingsOf(
      scripted(() => ({ kind: "unreachable" })),
      browser(),
      () => {},
    ).client.call("tendies.sent", { tendy: TendyId.spelled("t-moss") });
    expect(isRefused(answer)).toBe(true);
    expect(answer).toMatchObject({
      kind: "unreachable",
      why: "nothing answers at the daemon's address",
    });
  });

  test("inside the shell, the data stream is the shell's: its lines are handed on, and an abort tells the shell to stop that stream", async () => {
    const shell = scripted(() => null);
    const stop = stopping();
    const seen: unknown[] = [];
    const following = bindingsOf(shell, browser(), () => {}).client.data(
      stop.signal,
      (data) => seen.push(data),
    );
    shell.hear({
      kind: "line",
      text: JSON.stringify({ kind: "whole", sequence: 0, data: fixture() }),
    });
    stop.abort();
    await shell.asking(2);
    shell.hear({ kind: "ended", ended: { kind: "stopped" } });
    await following;
    expect(seen).toEqual([fixture()]);
    expect(shell.asked).toEqual([
      {
        command: "daemon_stream",
        args: { route: { kind: "data" }, lines: "the channel" },
      },
      { command: "daemon_stream_stop", args: { stream: 7 } },
    ]);
  });

  test("inside the shell, a stream the shell itself refuses fails in the shell's words", async () => {
    const shell: Shell = {
      invoke: async () =>
        Promise.reject(new Error("Command daemon_stream not allowed")),
      lines: () => ({ id: 1, channel: null }),
    };
    const held = browser();
    const bound = bindingsOf(shell, held, () => {});
    expect(bound.client).not.toBe(held.client);
    await expect(
      bound.client.data(stopping().signal, () => {}),
    ).rejects.toThrow(
      "the data stream was refused: Command daemon_stream not allowed",
    );
  });

  test("inside the shell, a link opens through the shell and a refusal is said, never opened by the page", async () => {
    const said: string[] = [];
    const { promise: told, resolve: tell } = Promise.withResolvers<void>();
    const held = browser();
    const shell = scripted(({ args }) =>
      String(args.href).startsWith("https:")
        ? null
        : Promise.reject(
            '"file:///x" was not opened: only http, https and mailto links open in your browser',
          ),
    );
    const bound = bindingsOf(shell, held, (why) => {
      said.push(why);
      tell();
    });
    bound.outside.open("https://example.com/");
    bound.outside.open("file:///x");
    await told;
    expect(shell.asked).toEqual([
      { command: "open_outside", args: { href: "https://example.com/" } },
      { command: "open_outside", args: { href: "file:///x" } },
    ]);
    expect([held.opened, said]).toEqual([
      [],
      [
        '"file:///x" was not opened: only http, https and mailto links open in your browser',
      ],
    ]);
    expect(bound.outside.copy).toBe(held.outside.copy);
  });

  test("inside the shell, a file opens through the shell's own opener with its whole target, and a refusal comes back in the shell's words or none", async () => {
    const refusals: unknown[] = [
      "Tend refused this file link.",
      new Error("Tend could not open this file link."),
      "",
      null,
    ];
    const shell = scripted(() =>
      refusals.length === 0 ? null : Promise.reject(refusals.shift()),
    );
    const held = browser();
    const bound = bindingsOf(shell, held, () => {});
    const target = {
      machine: "devbox",
      host: { kind: "ssh", name: "devbox-host" },
      path: "/home/someone/a.ts",
      position: { kind: "line", line: 3 },
    } as const;
    const answers = [
      await bound.outside.file(target),
      await bound.outside.file(target),
      await bound.outside.file(target),
      await bound.outside.file(target),
      await bound.outside.file(target),
    ];
    expect(answers).toEqual([
      { kind: "refused", why: "Tend refused this file link." },
      { kind: "refused", why: "Tend could not open this file link." },
      { kind: "refused", why: "" },
      { kind: "refused", why: "" },
      { kind: "opened" },
    ]);
    expect(shell.asked).toEqual(
      Array.from({ length: 5 }, () => ({
        command: "open_machine_file",
        args: { target },
      })),
    );
    expect(held.opened).toEqual([]);
  });

  test("inside the shell, a tab moved to its own window is a window of the shell, titled by the tab, at the own window's size", async () => {
    const shell = scripted(() => null);
    const bound = bindingsOf(shell, browser(), () => {});
    expect(
      await bound.windows.open(
        { kind: "tendy", tendy: TendyId.spelled("t-moss") },
        "Moss",
      ),
    ).toBeNull();
    expect(shell.asked).toEqual([
      {
        command: "own_window",
        args: {
          name: "tend-board-tendy-t-moss",
          query: "board=tendy%3At-moss",
          title: "Moss",
          width: OWN_WINDOW_SIZE.width,
          height: OWN_WINDOW_SIZE.height,
        },
      },
    ]);
  });

  test("inside the shell, a window the shell refuses answers the page with the shell's words", async () => {
    const said: string[] = [];
    const shell = scripted(() =>
      Promise.reject("a window is named in plain letters, and this one is not"),
    );
    const bound = bindingsOf(shell, browser(), (why) => said.push(why));
    expect(
      await bound.windows.open(
        { kind: "tendy", tendy: TendyId.spelled("t-moss") },
        "Moss",
      ),
    ).toBe("a window is named in plain letters, and this one is not");
    expect(said).toEqual([]);
  });
});

describe("showing a downloaded file", () => {
  const LANDED = "/Users/person/Downloads/Tend/Rowan/sheet.csv";

  test("in the browser, the page tells where the file is, since a page cannot open a folder", async () => {
    expect(await revealInBrowser(LANDED)).toEqual({
      kind: "told",
      notice: {
        words: "sheet.csv is in /Users/person/Downloads/Tend/Rowan.",
        tone: "info",
      },
    });
  });

  test("inside the shell, Open asks the shell to show the landed file's folder", async () => {
    const shell = scripted(() => null);
    expect(await bindingsOf(shell, browser(), () => {}).reveal(LANDED)).toEqual(
      { kind: "shown" },
    );
    expect(shell.asked).toEqual([
      { command: "reveal_download", args: { path: LANDED } },
    ]);
  });

  test("inside the shell, a folder the shell refuses to show is told in the shell's words", async () => {
    const shell = scripted(() =>
      Promise.reject(
        "Tend shows only what it downloaded, under ~/Downloads/Tend; /etc is outside it.",
      ),
    );
    expect(
      await bindingsOf(shell, browser(), () => {}).reveal("/etc/passwd"),
    ).toEqual({
      kind: "told",
      notice: {
        words:
          "Tend shows only what it downloaded, under ~/Downloads/Tend; /etc is outside it.",
        tone: "error",
      },
    });
  });
});
