import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import { linkRead } from "../../../packages/client/src/pairing";
import { pairingLinkOf } from "../../../packages/protocol/src/phone";
import { webViewTooOld } from "./start/web-view";

const page = await Bun.file(new URL("../index.html", import.meta.url)).text();

const script = await Bun.file(
  new URL("../public/web-view.js", import.meta.url),
).text();

const LINK = {
  relay: "https://relay.example",
  route: "abcdefghijklmnopqrstuvwxyz",
  code: "ABCD2345",
  seal: "abcdefghijklmnopqrstuvwxyz234567",
};

const androidAgent = (android: string, chrome: number, mobile = true) =>
  `Mozilla/5.0 (Linux; Android ${android}; Handset; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${chrome}.0.0.0 ${mobile ? "Mobile " : ""}Safari/537.36`;

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

const started = (agent: string) => {
  const { document } = new Window({ url: "http://tauri.localhost/" });
  document.body.innerHTML = '<div id="root"></div>';
  new Function("document", "navigator", script)(document, { userAgent: agent });
  return {
    said: [...document.querySelectorAll("#root h1, #root p")].map(
      (words) => words.textContent,
    ),
    tooOld: webViewTooOld(document as unknown as Document),
  };
};

const NEWER = [
  [URL, "canParse"],
  [URL, "parse"],
  [Promise, "withResolvers"],
  [AbortSignal, "any"],
] as const;

const onAnOldWebView = <T>(act: () => T): T => {
  const had = NEWER.map(([owner, name]) =>
    Object.getOwnPropertyDescriptor(owner, name)!,
  );
  NEWER.forEach(([owner, name]) => Reflect.deleteProperty(owner, name));
  try {
    return act();
  } finally {
    NEWER.forEach(([owner, name], at) =>
      Object.defineProperty(owner, name, had[at]!),
    );
  }
};

const filled = () =>
  onAnOldWebView(() => {
    started(androidAgent("13", 111));
    return {
      canParse: URL.canParse,
      parse: URL.parse,
      withResolvers: Promise.withResolvers.bind(Promise),
      any: AbortSignal.any,
    };
  });

describe("a phone whose web view is older than what the page is written for", () => {
  test("reads a pairing link once the page has started", () => {
    const read = onAnOldWebView(() => {
      started(androidAgent("13", 111));
      return linkRead(pairingLinkOf(LINK));
    });
    expect(read).toEqual({ kind: "link", link: LINK });
  });

  test("says that a link could not be read when reading it fails, and never throws", () => {
    const read = onAnOldWebView(() => linkRead(pairingLinkOf(LINK)));
    expect(read).toEqual({
      kind: "unreadable",
      why: expect.stringContaining("canParse"),
    });
  });

  test("the page runs its web view script before the app's own", () => {
    expect(page.indexOf('<script src="/web-view.js">')).toBeGreaterThan(
      page.indexOf('id="root"'),
    );
    expect(page.indexOf('<script src="/web-view.js">')).toBeLessThan(
      page.indexOf('<script type="module"'),
    );
  });
});

describe("what the page fills in answers as the web view's own does", () => {
  test("addresses", () => {
    const { canParse, parse } = filled();
    const asked: readonly (readonly [string, string?])[] = [
      ["https://relay.example/a?b#c"],
      ["/a", "https://relay.example"],
      ["/a"],
      ["http://"],
      [""],
    ];
    expect(asked.map(([url, base]) => canParse(url, base))).toEqual(
      asked.map(([url, base]) => URL.canParse(url, base)),
    );
    expect(asked.map(([url, base]) => parse(url, base)?.href)).toEqual(
      asked.map(([url, base]) => URL.parse(url, base)?.href),
    );
  });

  test("a promise with its resolvers", async () => {
    const { withResolvers } = filled();
    const kept = withResolvers<string>();
    const broken = withResolvers<string>();
    kept.resolve("kept");
    broken.reject(new Error("broken"));
    expect(await kept.promise).toBe("kept");
    await expect(broken.promise).rejects.toThrow("broken");
  });

  test("a signal over several stops with the first that stops, and with its reason", () => {
    const { any } = filled();
    const [one, other] = [new AbortController(), new AbortController()];
    const either = any([one.signal, other.signal]);
    const heard: unknown[] = [];
    either.addEventListener("abort", () => heard.push(either.reason));
    expect(either.aborted).toBe(false);
    other.abort("other");
    one.abort("one");
    expect(heard).toEqual(["other"]);
    expect(any([new AbortController().signal, one.signal]).reason).toBe("one");
    expect(any([]).aborted).toBe(false);
  });
});

describe("a web view too old to draw Tend", () => {
  test("says so, with the version it has and the way to update it, and the app does not start", () => {
    expect(started(androidAgent("13", 110))).toEqual({
      said: [
        "This phone's web view is too old for Tend",
        "Android System WebView draws Tend. This phone has version 110, and Tend needs 111 or later.",
        "Update Android System WebView in the Play Store, then open Tend again.",
        "No Play Store? Look for a system update in the phone's Settings.",
      ],
      tooOld: true,
    });
  });

  test("on Android 8 and 9, where Chrome can be the web view, names Chrome too", () => {
    expect(
      ["8.1.0", "9", "10"].map(
        (android) => started(androidAgent(android, 61)).said[2],
      ),
    ).toEqual([
      "Update Chrome and Android System WebView in the Play Store, then open Tend again.",
      "Update Chrome and Android System WebView in the Play Store, then open Tend again.",
      "Update Android System WebView in the Play Store, then open Tend again.",
    ]);
  });

  test("is dark on a phone that is dark", () => {
    const { document } = new Window({ url: "http://tauri.localhost/" });
    document.body.innerHTML = '<div id="root"></div>';
    const groundIn = (appearance: string) => {
      document.documentElement.dataset.appearance = appearance;
      new Function("document", "navigator", script)(document, {
        userAgent: androidAgent("13", 101),
      });
      const { background, color } = document.documentElement.style;
      return { background, color };
    };
    expect([groundIn("dark"), groundIn("light")]).toEqual([
      { background: "#101915", color: "#edf6ef" },
      { background: "#f4f7f4", color: "#12271f" },
    ]);
  });

  test("a tablet is called a tablet", () => {
    expect(started(androidAgent("13", 90, false)).said[0]).toBe(
      "This tablet's web view is too old for Tend",
    );
  });

  test("the lowest one supported, an iPhone and an agent with no version all start", () => {
    expect(
      [androidAgent("13", 111), androidAgent("8.0.0", 140), IPHONE, ""].map(
        started,
      ),
    ).toEqual(Array(4).fill({ said: [], tooOld: false }));
  });

  test("the script itself is written so that Android 8's first web view reads it", () => {
    expect(script).not.toMatch(
      /=>|`|\?\.|\?\?|\.\.\.|\b(?:const|let|class|async|await)\b|catch\s*\{/,
    );
  });
});
