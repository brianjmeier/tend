import "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { Profiler } from "react";

import { ScreenContext } from "../../screen/on-screen";
import { DESKTOP, type Screen } from "../../screen/screen";
import { SelectionIn } from "../selection";

import {
  PAGE_CONTRACT,
  RegionId,
  TendyId,
  type Press,
} from "../../../../../packages/protocol/src/index";
import type { PressedOn } from "../../../../../packages/view/src/index";
import {
  answered,
  fakeClient,
  type FakeClient,
  type Script,
} from "../../../../../packages/client/src/fake";
import { drawnWith } from "../../../test-support/boards";
import { wordsGiven } from "../../../test-support/words";
import { memoryNotes, type MemoryNotes } from "../../../test-support/starts";
import type { Keep } from "../../../../../packages/client/src/pairing";
import {
  FRAMES_ANSWER_MS,
  HANDLER_MARK,
  NONCE_NAME,
  type PageAnswer,
  type PageAsks,
} from "./framing";
import { pageLook } from "./page-look";
import {
  ASKS_AREA,
  designBy,
  NO_NONCE,
  NOTHING_ASKED,
  PageFrame,
  RUN_ANYWAY,
  STOPPED_LAST_TIME,
  TELL_PENDING,
  unkeptWords,
  type FramedBody,
} from "./page-frame";
import { StartNotesContext } from "../starts";
import { PressesIn } from "../presses";
import { recordedPresses } from "../../../test-support/descriptions/seen-live";
import {
  fileMarkOf,
  markOf,
  SETTLED_MS,
  startKey,
  startNotes,
  type NoteKeep,
  type Scripted,
  type StartNotes,
} from "../starts";
import { ScrollContext, type Scroll } from "../../transcript/scroll";
import type { Size } from "../../kit/measure";
import { fakeScroll } from "../../../test-support/scroll";
import { Card } from "../card";
import { CommentsGiven } from "../../../test-support/comments";
import { seqIds } from "../../../../../packages/world/src/fake";
import { FIXTURE_NOW } from "../../../../../packages/view/src/fake";
import { WordsContext, type Words } from "../../transcript/markdown";
import { FaceContext } from "../../kit/face";
import type { Face } from "../../settings/appearance";
import { NO_TENDY_REFS } from "../../transcript/tendy-refs";
import {
  ReachContext,
  WINDOW_REACH,
  type DesignScripts,
} from "../../kit/offered";

const NONCE = "8641975320";

const ON: PressedOn = {
  board: { kind: "tendy", tendy: TendyId.spelled("t-otter") },
  region: RegionId.spelled("canvas"),
};

const SHIP: Press = {
  label: "Ship it",
  tool: "pr.merge",
  input: { pr: 42 },
  open: [],
  glyph: null,
};

const scriptedHtml = (
  presses: readonly Press[],
  tells: boolean,
  html: string,
): FramedBody => ({ kind: "scripted", html, presses, tells });

const scripted = (presses: readonly Press[], tells: boolean): FramedBody =>
  scriptedHtml(
    presses,
    tells,
    "<h1>Pick</h1><script>document.title = 'picked'</script>",
  );

const windowGives = (nonce: string | null): void => {
  document
    .querySelectorAll(`meta[name="${NONCE_NAME}"]`)
    .forEach((meta) => meta.remove());
  if (nonce === null) return;
  const meta = document.createElement("meta");
  meta.setAttribute("name", NONCE_NAME);
  meta.setAttribute("content", nonce);
  document.head.append(meta);
};

afterEach(() => {
  cleanup();
  windowGives(null);
});

const notesAnswered = (): Promise<void> => act(async () => {});

const framedWith = async (
  notes: StartNotes,
  body: FramedBody,
  on: PressedOn,
  script: Script,
) => {
  const client: FakeClient = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [],
  });
  const { clock, view } = drawnWith(
    <PressesIn presses={recordedPresses(client.call).presses}>
      <StartNotesContext.Provider value={notes}>
        <PageFrame
          title="Pick"
          name="Pick"
          body={body}
          on={on}
          tendyName="Willow"
        />
      </StartNotesContext.Provider>
    </PressesIn>,
  );
  await notesAnswered();
  const frame = view.container.querySelector("iframe")!;
  return {
    client,
    clock,
    container: view.container,
    frame,
    unmount: view.unmount,
  };
};

const framed = (body: FramedBody, script: Script) =>
  framedWith(memoryNotes().notes, body, ON, script);

const answersTo = (frame: HTMLIFrameElement): PageAnswer[] => {
  const heard: PageAnswer[] = [];
  frame.contentWindow!.addEventListener("message", (event) =>
    heard.push((event as MessageEvent).data as PageAnswer),
  );
  return heard;
};

const asks = (from: Window, asked: PageAsks["asked"], id: number): void => {
  const data: PageAsks = { kind: "asks", id, asked };
  window.dispatchEvent(
    new window.MessageEvent("message", { data, source: from }),
  );
};

const scriptsOf = (srcdoc: string): readonly Element[] => [
  ...new window.DOMParser()
    .parseFromString(srcdoc, "text/html")
    .querySelectorAll("script"),
];

describe("a page in a region", () => {
  test("without scripts is sandboxed to exactly allow-same-origin and holds no script of Tend's: only its policy, the colour scheme the app is in, its base, Tend's look and a style that lets it take its own width, and its words", async () => {
    windowGives(NONCE);
    const { frame } = await framed(
      { kind: "html", html: "<h1>Invoice 1042</h1>" },
      {},
    );
    const look = pageLook("light", () => "");
    expect([
      frame.getAttribute("sandbox"),
      frame.getAttribute("srcdoc"),
    ]).toEqual([
      "allow-same-origin",
      `<meta http-equiv="Content-Security-Policy" content="${PAGE_CONTRACT.words.policy}"><meta name="color-scheme" content="light"><base target="_blank"><style>html{width:fit-content}${look}</style><h1>Invoice 1042</h1>`,
    ]);
  });

  test("with or without scripts carries Tend's look as the app's tokens are now, in the app's face, so a change of token reaches the next page drawn", async () => {
    windowGives(NONCE);
    const root = document.documentElement.style;
    root.setProperty("--color-ink", "#102030");
    root.setProperty("--color-green-wash", "#203040");
    const words = (
      await framed({ kind: "html", html: "<p class='tone-good'>Alder</p>" }, {})
    ).frame.getAttribute("srcdoc")!;
    const withScripts = (
      await framed(scripted([], false), {})
    ).frame.getAttribute("srcdoc")!;
    root.setProperty("--color-ink", "#405060");
    cleanup();
    const after = (
      await framed({ kind: "html", html: "<p>Alder</p>" }, {})
    ).frame.getAttribute("srcdoc")!;
    root.removeProperty("--color-ink");
    root.removeProperty("--color-green-wash");
    expect([
      words.includes("--ink:#102030;"),
      words.includes("--tone-good-fill:#203040;"),
      withScripts.includes("--ink:#102030;"),
      withScripts.includes("color-scheme:light"),
      after.includes("--ink:#405060;"),
    ]).toEqual([true, true, true, true, true]);
  });

  test("the same html with and without scripts is drawn in the app's face with the same colour scheme and Tend's look, and both follow a change of face", async () => {
    windowGives(NONCE);
    const html =
      "<div class='tone-good'>Alder</div><p>Birch waits on Cedar</p>";
    const drawing = (face: Face) => (
      <FaceContext.Provider value={face}>
        <PressesIn
          presses={
            recordedPresses(
              fakeClient({ live: [], reachable: true, script: {}, stream: [] })
                .call,
            ).presses
          }
        >
          <StartNotesContext.Provider value={memoryNotes().notes}>
            <PageFrame
              title="Plain"
              name="Plain"
              body={{ kind: "html", html }}
              on={ON}
              tendyName="Willow"
            />
            <PageFrame
              title="Scripted"
              name="Scripted"
              body={{ kind: "scripted", html, presses: [], tells: false }}
              on={ON}
              tendyName="Willow"
            />
          </StartNotesContext.Provider>
        </PressesIn>
      </FaceContext.Provider>
    );
    const { container, rerender } = drawnWith(drawing("dark")).view;
    await notesAnswered();
    const tokens = window.getComputedStyle(document.documentElement);
    const read = (face: Face) =>
      [...container.querySelectorAll("iframe")].map((frame) => {
        const srcdoc = frame.getAttribute("srcdoc")!;
        const scheme = new window.DOMParser()
          .parseFromString(srcdoc, "text/html")
          .querySelector('meta[name="color-scheme"]')
          ?.getAttribute("content");
        return [
          scheme,
          srcdoc.includes(
            pageLook(face, (token) => tokens.getPropertyValue(token).trim()),
          ),
        ];
      });
    const dark = read("dark");
    rerender(drawing("light"));
    expect([dark, read("light")]).toEqual([
      [
        ["dark", true],
        ["dark", true],
      ],
      [
        ["light", true],
        ["light", true],
      ],
    ]);
  });

  test("with scripts runs them under the window's nonce and the page's own policy first in its head, Tend's object the only script before its own", async () => {
    windowGives(NONCE);
    const { frame } = await framed(scripted([SHIP], false), {});
    const srcdoc = frame.getAttribute("srcdoc")!;
    const head = new window.DOMParser().parseFromString(
      srcdoc,
      "text/html",
    ).head;
    expect([
      frame.getAttribute("sandbox"),
      head.firstElementChild?.getAttribute("content"),
      scriptsOf(srcdoc).map((one) => one.getAttribute("nonce")),
      scriptsOf(srcdoc)[1]?.textContent,
    ]).toEqual([
      "allow-scripts",
      PAGE_CONTRACT.scripted.policy,
      [NONCE, NONCE],
      "document.title = 'picked'",
    ]);
    expect(scriptsOf(srcdoc)[0]?.textContent).toContain(
      `"${PAGE_CONTRACT.object}"`,
    );
  });

  test("with scripts in a window that gives no nonce shows its words only, says so, and runs nothing", async () => {
    const { container, frame } = await framed(scripted([SHIP], true), {});
    expect([
      frame.getAttribute("sandbox"),
      frame.getAttribute("srcdoc")!.includes("nonce"),
      container.textContent,
    ]).toEqual(["allow-same-origin", false, NO_NONCE]);
  });
});

describe("a page drawn from a file", () => {
  const HASH = "a".repeat(64);
  const SIDEBAR: Extract<FramedBody, { readonly kind: "file" }> = {
    kind: "file",
    name: "sidebar.html",
    hash: HASH,
    html: "<!doctype html><html><head><title>Juniper</title><style>@font-face{font-family:J;src:url(data:font/woff2;base64,AAAA)}nav{background:#1d3b2a}</style></head><body><nav><a href='#orders'>Orders</a></nav><script>document.body.dataset.ran = 'yes'</script></body></html>",
    width: 1280,
    height: 800,
  };

  test("runs its own scripts under the window's nonce and its own policy, which lets data: fonts in, with no object of Tend's, no colour scheme and no look of Tend's, and its own document as its base, so a link to one of its ids moves within it", async () => {
    windowGives(NONCE);
    const { frame } = await framed(SIDEBAR, {});
    const srcdoc = frame.getAttribute("srcdoc")!;
    const head = new window.DOMParser().parseFromString(
      srcdoc,
      "text/html",
    ).head;
    expect([
      frame.getAttribute("sandbox"),
      head.firstElementChild?.getAttribute("content"),
      scriptsOf(srcdoc).map((one) => [
        one.getAttribute("nonce"),
        one.textContent,
      ]),
      srcdoc.includes(PAGE_CONTRACT.object),
      srcdoc.includes("color-scheme"),
      srcdoc.includes("--ink"),
      head.querySelector("base")?.getAttribute("href"),
      head.querySelector("base")?.hasAttribute("target"),
    ]).toEqual([
      "allow-scripts",
      PAGE_CONTRACT.file.policy,
      [[NONCE, "document.body.dataset.ran = 'yes'"]],
      false,
      false,
      false,
      "about:srcdoc",
      false,
    ]);
    expect(PAGE_CONTRACT.file.policy).toContain("font-src data:");
    expect(PAGE_CONTRACT.file.sandbox).toBe(PAGE_CONTRACT.scripted.sandbox);
  });

  test("keeps no base of its own, so a base aimed elsewhere or at another window cannot stop a link to one of its ids", async () => {
    windowGives(NONCE);
    const { frame } = await framed(
      {
        ...SIDEBAR,
        html: `<!doctype html><html><head><base href="https://juniper.example/" target="_top"></head><body><base target="_blank"><a href="#orders">Orders</a></body></html>`,
      },
      {},
    );
    const doc = new window.DOMParser().parseFromString(
      frame.getAttribute("srcdoc")!,
      "text/html",
    );
    expect(
      [...doc.querySelectorAll("base")].map((base) => [
        base.getAttribute("href"),
        base.getAttribute("target"),
      ]),
    ).toEqual([["about:srcdoc", null]]);
  });

  test("runs its inline handlers and javascript: links as written, with this, event and return false, from one script under the window's nonce, leaving no handler attribute behind", async () => {
    windowGives(NONCE);
    const { frame } = await framed(
      {
        ...SIDEBAR,
        html: `<!doctype html><html><body onload="document.body.dataset.loaded = 'yes'"><button onclick="this.dataset.pressed = event.type; return false">Switch to Larch</button><a href="javascript:document.body.dataset.went%20=%20'yes'">Help</a><map><area href="javascript:document.body.dataset.area = 'yes'"></map><svg><a xlink:href="javascript:document.body.dataset.drawn = 'yes'"><text>Leaf</text></a></svg></body></html>`,
      },
      {},
    );
    const srcdoc = frame.getAttribute("srcdoc")!;
    const doc = new window.DOMParser().parseFromString(srcdoc, "text/html");
    const scripts = scriptsOf(srcdoc);
    const moved = scripts.at(-1)!;
    const host = new window.EventTarget();
    new Function("document", "window", moved.textContent ?? "")(doc, host);
    const button = doc.querySelector("button")!;
    const pressed = new window.MouseEvent("click", { cancelable: true });
    button.dispatchEvent(pressed);
    const link = doc.querySelector("a")!;
    const followed = new window.MouseEvent("click", { cancelable: true });
    link.dispatchEvent(followed);
    for (const linked of [
      doc.querySelector("area")!,
      doc.querySelector("svg a")!,
    ])
      linked.dispatchEvent(
        new window.MouseEvent("click", { cancelable: true }),
      );
    host.dispatchEvent(new window.Event("load"));
    expect([
      srcdoc.includes("onclick="),
      srcdoc.includes("onload="),
      srcdoc.includes("javascript:"),
      moved.getAttribute("nonce"),
      button.hasAttribute(HANDLER_MARK),
      button.dataset.pressed,
      pressed.defaultPrevented,
      followed.defaultPrevented,
      doc.body.dataset.went,
      doc.body.dataset.loaded,
      doc.body.dataset.area,
      doc.body.dataset.drawn,
    ]).toEqual([
      false,
      false,
      false,
      NONCE,
      true,
      "click",
      true,
      true,
      "yes",
      "yes",
      "yes",
      "yes",
    ]);
  });

  test("is laid out in the window it was drawn for, under a band Tend draws outside the frame that says whose design it is and its file, and asks for no press", async () => {
    windowGives(NONCE);
    const { container, frame } = await framed(SIDEBAR, {});
    const holder = container.querySelector("[data-page-file]") as HTMLElement;
    const band = within(holder).getByText(designBy("Willow")).parentElement!;
    expect([
      frame.style.width,
      frame.style.height,
      holder.getAttribute("data-page-file"),
      band.textContent,
      band.contains(frame),
      holder.contains(frame),
      container.querySelectorAll("button").length,
    ]).toEqual([
      "1280px",
      "800px",
      "sidebar.html",
      `${designBy("Willow")}sidebar.html`,
      false,
      true,
      0,
    ]);
  });

  const onPhone = async (width: number) => {
    windowGives(NONCE);
    const measure = measuring();
    const shown = measuredFrame(
      {
        ...measure,
        scroll: { ...measure.scroll, place: () => ({ width: 320, height: 0 }) },
      },
      { ...SIDEBAR, width, height: 600 },
      { kind: "phone", layout: "one" },
    );
    await notesAnswered();
    return shown;
  };

  test("on a phone the whole file fits its card, with a readable credit and an Open press for the live design", async () => {
    const { container, frame } = await onPhone(800);
    const room = container.querySelector<HTMLElement>("[data-drawing-room]");
    expect(room?.dataset.scale).toBe("0.4");
    expect(boxOf(frame())).toEqual(["800px", "600px"]);
    expect(frame().closest("[inert]")).not.toBeNull();
    const band = within(container).getByText(designBy("Willow"));
    expect(band.closest("[data-drawing-scale]")).toBeNull();
    const html = frame().getAttribute("srcdoc");
    fireEvent.click(
      within(container).getByRole("button", { name: "Open Pick" }),
    );
    await notesAnswered();
    const panel = within(document.body).getByRole("dialog", { name: "Pick" });
    const full = panel.querySelector("iframe")!;
    expect(boxOf(full)).toEqual(["800px", "600px"]);
    expect(full.getAttribute("sandbox")).toBe(PAGE_CONTRACT.file.sandbox);
    expect(full.getAttribute("srcdoc")).toBe(html);
    expect(full.closest("[inert]")).toBeNull();
    expect(panel.textContent).toContain(designBy("Willow"));
    expect(panel.textContent).toContain(SIDEBAR.name);
    expect(document.querySelectorAll("[data-scripted]")).toHaveLength(1);
    fireEvent.click(
      within(panel).getByRole("button", { name: "Move and zoom" }),
    );
    expect(full.closest("[inert]")).not.toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Use design" }));
    expect(full.closest("[inert]")).toBeNull();
    expect(panel.querySelector("iframe")).toBe(full);
    fireEvent.click(within(panel).getByRole("button", { name: "Back" }));
    await notesAnswered();
    expect(frame().getAttribute("srcdoc")).toBe(html);
    expect(document.querySelector("[data-alone]")).toBeNull();
  });

  test.each([
    [280, 1],
    [400, 0.8],
  ] as const)(
    "a readable file %i pixels wide stays interactive on the card",
    async (width, scale) => {
      const { container, frame } = await onPhone(width);
      expect(
        container.querySelector<HTMLElement>("[data-drawing-room]")?.dataset
          .scale,
      ).toBe(String(scale));
      expect(frame().closest("[inert]")).toBeNull();
      expect(
        within(container).queryByRole("button", { name: "Open Pick" }),
      ).toBeNull();
      expect(frame().getAttribute("sandbox")).toBe(PAGE_CONTRACT.file.sandbox);
      expect(boxOf(frame())).toEqual([`${width}px`, "600px"]);
    },
  );

  test("Open on a phone cannot start a file that lacks the window nonce", async () => {
    const measure = measuring();
    const { container } = measuredFrame(
      {
        ...measure,
        scroll: { ...measure.scroll, place: () => ({ width: 320, height: 0 }) },
      },
      SIDEBAR,
      { kind: "phone", layout: "one" },
    );
    fireEvent.click(
      within(container).getByRole("button", { name: "Open Pick" }),
    );
    const panel = within(document.body).getByRole("dialog", { name: "Pick" });
    const frame = panel.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).not.toContain("<script");
    expect(panel.textContent).toContain(NO_NONCE);
  });

  test("in a window that gives no nonce runs nothing and says so, still under its band", async () => {
    const { container, frame } = await framed(SIDEBAR, {});
    expect([
      frame.getAttribute("sandbox"),
      frame.getAttribute("srcdoc")!.includes("<script"),
      container.textContent?.includes(NO_NONCE),
      container.textContent?.includes(designBy("Willow")),
    ]).toEqual(["", false, true, true]);
  });

  const reached = (scripts: DesignScripts, notes: StartNotes) => (
    <ReachContext.Provider value={{ ...WINDOW_REACH, designScripts: scripts }}>
      <PressesIn
        presses={
          recordedPresses(
            fakeClient({ live: [], reachable: true, script: {}, stream: [] })
              .call,
          ).presses
        }
      >
        <StartNotesContext.Provider value={notes}>
          <PageFrame
            title="Juniper"
            name="Juniper"
            body={SIDEBAR}
            on={ON}
            tendyName="Willow"
          />
        </StartNotesContext.Provider>
      </PressesIn>
    </ReachContext.Provider>
  );

  test("on a phone whose scripts are held runs no script, says why in the phone's words, and keeps no note that it is starting", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const said = "Its scripts run on the computer only.";
    const { view } = drawnWith(reached({ kind: "held", said }, held.notes));
    await notesAnswered();
    const frame = view.container.querySelector("iframe")!;
    expect([
      frame.getAttribute("sandbox"),
      frame.getAttribute("srcdoc")!.includes("<script"),
      view.container.textContent?.includes(said),
      held.kept(startKey(ON)),
    ]).toEqual(["", false, true, null]);
  });

  const designFrame = (container: HTMLElement) =>
    container.querySelector("[data-page-file] iframe")!;

  const probeFrame = () =>
    document.body.querySelector<HTMLIFrameElement>("iframe[hidden]");

  const probeSays = async (ipc: string) =>
    act(async () => {
      window.dispatchEvent(
        new window.MessageEvent("message", {
          source: probeFrame()!.contentWindow,
          data: {
            kind: "tend-frames",
            ipc,
            rtc: "undefined",
            transport: "undefined",
          },
        }),
      );
    });

  test("on a phone that checks its own frames first, draws without scripts or words while it asks, then runs the design's scripts once the check's frame says its bridge and network are gone", async () => {
    windowGives(NONCE);
    const notes = memoryNotes();
    const said = "Its scripts run on the computer only.";
    const { view } = drawnWith(reached({ kind: "checked", said }, notes.notes));
    await notesAnswered();
    const asking = [
      designFrame(view.container).getAttribute("sandbox"),
      view.container.textContent?.includes(said),
      probeFrame()?.getAttribute("sandbox"),
      probeFrame()?.getAttribute("srcdoc")?.includes("tend-frames"),
    ];
    await probeSays("undefined");
    await notesAnswered();
    expect([
      asking,
      designFrame(view.container).getAttribute("sandbox"),
      view.container.textContent?.includes(said),
      probeFrame(),
    ]).toEqual([
      ["", false, "allow-scripts", true],
      "allow-scripts",
      false,
      null,
    ]);
  });

  test("on a phone whose own frames check finds the bridge still there, holds the design's scripts and says why in the phone's words", async () => {
    windowGives(NONCE);
    const said = "Its scripts run on the computer only.";
    const { view } = drawnWith(
      reached({ kind: "checked", said }, memoryNotes().notes),
    );
    await notesAnswered();
    await probeSays("object");
    await notesAnswered();
    expect([
      designFrame(view.container).getAttribute("sandbox"),
      view.container.textContent?.includes(said),
      probeFrame(),
    ]).toEqual(["", true, null]);
  });

  test("on a phone whose own frames check hears nothing in time, draws the design without its scripts and without saying they cannot run, asks again, and runs them once a later check says sealed", async () => {
    windowGives(NONCE);
    const said = "Its scripts run on the computer only.";
    const quiet = drawnWith(
      reached({ kind: "checked", said }, memoryNotes().notes),
    );
    await notesAnswered();
    await act(async () => {
      quiet.clock.advance(FRAMES_ANSWER_MS);
    });
    await notesAnswered();
    const silent = [
      designFrame(quiet.view.container).getAttribute("sandbox"),
      quiet.view.container.textContent?.includes(said),
    ];
    const askedAgain = probeFrame() !== null;
    await probeSays("undefined");
    await notesAnswered();
    expect([
      silent,
      askedAgain,
      designFrame(quiet.view.container).getAttribute("sandbox"),
      quiet.view.container.textContent?.includes(said),
    ]).toEqual([["", false], true, "allow-scripts", false]);
  });

  test("a way of running a design's scripts the page does not know draws the design without them", async () => {
    windowGives(NONCE);
    const unknown = {
      kind: "later",
      said: "Later.",
    } as unknown as DesignScripts;
    const { view } = drawnWith(reached(unknown, memoryNotes().notes));
    await notesAnswered();
    expect([
      designFrame(view.container).getAttribute("sandbox"),
      designFrame(view.container).getAttribute("srcdoc")!.includes("<script"),
      probeFrame(),
    ]).toEqual(["", false, null]);
  });

  test("two designs on one page share one check of the phone's frames", async () => {
    windowGives(NONCE);
    const said = "Its scripts run on the computer only.";
    const notes = memoryNotes();
    const { view } = drawnWith(
      <>
        {reached({ kind: "checked", said }, notes.notes)}
        {reached({ kind: "checked", said }, notes.notes)}
      </>,
    );
    await notesAnswered();
    const probes = document.body.querySelectorAll("iframe[hidden]").length;
    await probeSays("undefined");
    await notesAnswered();
    expect([
      probes,
      [...view.container.querySelectorAll("[data-page-file] iframe")].map(
        (frame) => frame.getAttribute("sandbox"),
      ),
    ]).toEqual([1, ["allow-scripts", "allow-scripts"]]);
  });

  test("starts running its scripts once the phone says they may run, with the page still drawn and no restart", async () => {
    windowGives(NONCE);
    const notes = memoryNotes();
    const { view } = drawnWith(
      reached({ kind: "held", said: "Held for now." }, notes.notes),
    );
    await notesAnswered();
    const before = view.container
      .querySelector("iframe")!
      .getAttribute("sandbox");
    view.rerender(reached({ kind: "run" }, notes.notes));
    await notesAnswered();
    expect([
      before,
      view.container.querySelector("iframe")!.getAttribute("sandbox"),
      view.container.textContent?.includes("Held for now."),
    ]).toEqual(["", "allow-scripts", false]);
  });

  test("keeps a note keyed by its file while it starts, so one that stopped the app is shown without its scripts until the person runs it anyway", async () => {
    windowGives(NONCE);
    const running = memoryNotes();
    await framedWith(running.notes, SIDEBAR, ON, {});
    const kept = running.kept(startKey(ON));
    cleanup();
    const stopped = memoryNotes();
    stopped.keeps(startKey(ON)).write(fileMarkOf(HASH));
    const { container } = await framedWith(stopped.notes, SIDEBAR, ON, {});
    const shown = [
      container.querySelector("iframe")?.getAttribute("sandbox"),
      container.querySelector("[data-page-stopped]")?.textContent,
    ];
    fireEvent.click(container.querySelector("[data-page-stopped] button")!);
    await notesAnswered();
    expect([
      kept,
      shown,
      container.querySelector("iframe")?.getAttribute("sandbox"),
      container.querySelector("[data-page-stopped]"),
    ]).toEqual([
      fileMarkOf(HASH),
      ["", `${STOPPED_LAST_TIME}${RUN_ANYWAY}`],
      "allow-scripts",
      null,
    ]);
  });
});

describe("what a page's script asks", () => {
  test("is heard only from the page's own frame: the same ask from any other window shows nothing and sends nothing", async () => {
    windowGives(NONCE);
    const { client, container, frame } = await framed(scripted([SHIP], true), {
      "boards.tell": () => answered({ kind: "done", done: { sent: "canvas" } }),
    });
    const heard = answersTo(frame);
    asks(window, { kind: "press", label: "Ship it" }, 1);
    asks(window, { kind: "tell", words: "from elsewhere" }, 2);
    asks(frame.contentWindow!, { kind: "tell", words: "from the page" }, 3);
    await waitFor(() =>
      expect(container.querySelector("[data-page-told]")).not.toBeNull(),
    );
    expect([
      heard,
      container.querySelector("[data-page-asks] [data-press]") !== null,
      client.calls.map((one) => one.input),
    ]).toEqual([
      [{ kind: "answer", id: 3, refused: null }],
      false,
      [{ board: ON.board, region: ON.region, words: "from the page" }],
    ]);
  });

  test("for a declared press shows Tend's own press under the page, and nothing runs until the person clicks it", async () => {
    windowGives(NONCE);
    const { client, container, frame } = await framed(scripted([SHIP], false), {
      "boards.press": () => answered({ kind: "done", done: { merged: 42 } }),
    });
    const heard = answersTo(frame);
    asks(frame.contentWindow!, { kind: "press", label: "Ship it" }, 1);
    await waitFor(() =>
      expect(heard).toEqual([{ kind: "answer", id: 1, refused: null }]),
    );
    const shown = container.querySelector("[data-page-asks] [data-press]")!;
    expect([
      shown.querySelector("button")?.textContent,
      shown.querySelector("[data-runs]")?.textContent,
      client.calls,
    ]).toEqual(["Ship it", 'Runs pr.merge with {"pr":42}', []]);
    fireEvent.click(shown.querySelector("button")!);
    await waitFor(() =>
      expect(client.calls).toEqual([
        {
          name: "boards.press",
          input: {
            board: ON.board,
            region: ON.region,
            at: 0,
            label: "Ship it",
            tool: "pr.merge",
            input: { pr: 42 },
          },
        },
      ]),
    );
  });

  test("for a press it was not drawn with, or for words when it was drawn to send none, is refused in words, shows no press and sends nothing", async () => {
    windowGives(NONCE);
    const { client, container, frame } = await framed(
      scripted([SHIP], false),
      {},
    );
    const heard = answersTo(frame);
    asks(frame.contentWindow!, { kind: "press", label: "Close it" }, 1);
    asks(frame.contentWindow!, { kind: "tell", words: "ship it" }, 2);
    await waitFor(() => expect(heard).toHaveLength(2));
    expect(heard).toEqual([
      {
        kind: "answer",
        id: 1,
        refused:
          'The page asked for a press "Close it", and it was drawn with the presses "Ship it": nothing was shown.',
      },
      {
        kind: "answer",
        id: 2,
        refused:
          "This page was drawn without words to send its Tendy, so nothing was sent.",
      },
    ]);
    expect([
      container.querySelector("[data-page-asks] [data-press]") !== null,
      client.calls,
    ]).toEqual([false, []]);
  });

  test("to tell its Tendy something sends the words through the daemon as the page's, and shows the person what was sent", async () => {
    windowGives(NONCE);
    const { client, container, frame } = await framed(scripted([], true), {
      "boards.tell": () => answered({ kind: "done", done: { sent: "canvas" } }),
    });
    const heard = answersTo(frame);
    asks(frame.contentWindow!, { kind: "tell", words: "The second layout" }, 7);
    await waitFor(() =>
      expect(heard).toEqual([{ kind: "answer", id: 7, refused: null }]),
    );
    expect([
      client.calls,
      container.querySelector("[data-page-told]")?.textContent,
    ]).toEqual([
      [
        {
          name: "boards.tell",
          input: {
            board: ON.board,
            region: ON.region,
            words: "The second layout",
          },
        },
      ],
      "The page sent Willow, marked as written by its script: “The second layout”",
    ]);
  });

  test("to tell its Tendy something while its last words are still on their way is refused in words, and only the first is sent", async () => {
    windowGives(NONCE);
    const { client, frame } = await framed(scripted([], true), {
      "boards.tell": () =>
        answered({ kind: "done", done: { mailed: "t-otter" } }),
    });
    const heard = answersTo(frame);
    const release = client.holds();
    asks(frame.contentWindow!, { kind: "tell", words: "the first" }, 1);
    asks(frame.contentWindow!, { kind: "tell", words: "the second" }, 2);
    await waitFor(() => expect(heard).toHaveLength(1));
    expect(heard).toEqual([{ kind: "answer", id: 2, refused: TELL_PENDING }]);
    release();
    await waitFor(() => expect(heard).toHaveLength(2));
    expect([
      heard[1],
      client.calls.map(
        (one) => (one.input as { readonly words: string }).words,
      ),
    ]).toEqual([{ kind: "answer", id: 1, refused: null }, ["the first"]]);
  });

  test("to tell its Tendy something when the call fails before the daemon answers is refused in words the person sees, and the next words go through", async () => {
    windowGives(NONCE);
    const answers: (() => ReturnType<typeof answered>)[] = [
      () => {
        throw new Error("the socket closed");
      },
      () => answered({ kind: "done", done: { sent: "canvas" } }),
    ];
    const { client, container, frame } = await framed(scripted([], true), {
      "boards.tell": () => answers.shift()!(),
    });
    const heard = answersTo(frame);
    asks(frame.contentWindow!, { kind: "tell", words: "the first" }, 1);
    const failed =
      "The page's words failed before the daemon answered: the socket closed";
    await waitFor(() =>
      expect(heard).toEqual([{ kind: "answer", id: 1, refused: failed }]),
    );
    expect(
      container.querySelector("[data-page-told-refused]")?.textContent,
    ).toBe(failed);
    asks(frame.contentWindow!, { kind: "tell", words: "the second" }, 2);
    await waitFor(() => expect(heard).toHaveLength(2));
    expect([
      heard[1],
      client.calls.map(
        (one) => (one.input as { readonly words: string }).words,
      ),
      container.querySelector("[data-page-told]")?.textContent,
    ]).toEqual([
      { kind: "answer", id: 2, refused: null },
      ["the first", "the second"],
      "The page sent Willow, marked as written by its script: “the second”",
    ]);
  });

  test("to tell a Tendy that sleeps keeps the words for it, answers the page that they wait, and shows the person what they wait for", async () => {
    windowGives(NONCE);
    const { container, frame } = await framed(scripted([], true), {
      "boards.tell": () =>
        answered({
          kind: "queued",
          condition: {
            waitsFor: "t-otter to have a run on devbox",
            on: { kind: "tendy" },
          },
        }),
    });
    const heard = answersTo(frame);
    asks(frame.contentWindow!, { kind: "tell", words: "The second layout" }, 7);
    await waitFor(() =>
      expect(heard).toEqual([{ kind: "answer", id: 7, refused: null }]),
    );
    expect(container.querySelector("[data-page-told]")?.textContent).toBe(
      "The page's words wait for t-otter to have a run on devbox, and reach Willow then, marked as written by its script: “The second layout”",
    );
  });
});

describe("the place for Tend's press under a page", () => {
  test("is there before anything is asked whenever the page declares a press, and showing a press in it changes neither that place nor the frame", async () => {
    windowGives(NONCE);
    const { container, frame } = await framed(scripted([SHIP], false), {});
    const area = container.querySelector("[data-page-asks]");
    const before = [area?.className, area?.textContent, frame.className];
    asks(frame.contentWindow!, { kind: "press", label: "Ship it" }, 1);
    await waitFor(() =>
      expect(
        container.querySelector("[data-page-asks] [data-press]"),
      ).not.toBeNull(),
    );
    expect(before).toEqual([ASKS_AREA, NOTHING_ASKED, frame.className]);
    expect([
      container.querySelector("[data-page-asks]") === area,
      area?.className,
      frame.className,
    ]).toEqual([true, ASKS_AREA, before[2]]);
    expect(
      ["flex-none", "h-32", "overflow-y-auto"].map((one) =>
        ASKS_AREA.split(" ").includes(one),
      ),
    ).toEqual([true, true, true]);
  });

  test("is not there for a page that declares no press and sends no words", async () => {
    windowGives(NONCE);
    const { container } = await framed(scripted([], false), {});
    expect(container.querySelector("[data-page-asks]")).toBeNull();
  });
});

const SPINS: Scripted = {
  kind: "scripted",
  html: "<p>Spinning</p><script>for (;;) {}</script>",
  presses: [],
  tells: false,
};

const ELSEWHERE: PressedOn = {
  board: { kind: "tendy", tendy: TendyId.spelled("t-heron") },
  region: RegionId.spelled("canvas"),
};

const stoppedBefore = (on: PressedOn, body: Scripted): MemoryNotes => {
  const held = memoryNotes();
  held.keeps(startKey(on)).write(markOf(body));
  return held;
};

const answeredLater = (
  held: MemoryNotes,
): {
  readonly keeps: (key: string) => NoteKeep;
  readonly answer: () => void;
} => {
  const waiting: (() => void)[] = [];
  const keeps = (key: string): NoteKeep => {
    const keep = held.keeps(key);
    return {
      ...keep,
      write: (text) => {
        const written = keep.write(text);
        return new Promise((resolve) => waiting.push(() => resolve(written)));
      },
    };
  };
  return {
    keeps,
    answer: () => waiting.splice(0).forEach((answer) => answer()),
  };
};

describe("a scripted page that may stop the app", () => {
  test("puts its frame in the page only once the store has answered that it kept the note, and clears it once the frame has loaded and the app has lived on for the settling time", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const answering = answeredLater(held);
    const { clock, container } = await framedWith(
      startNotes(answering.keeps),
      SPINS,
      ON,
      {},
    );
    const unanswered = [
      document.querySelectorAll("iframe").length,
      held.kept(startKey(ON)),
    ];
    answering.answer();
    await notesAnswered();
    const frame = container.querySelector("iframe")!;
    fireEvent.load(frame);
    clock.advance(SETTLED_MS - 1);
    const settling = held.kept(startKey(ON));
    clock.advance(1);
    expect([
      unanswered,
      settling,
      held.kept(startKey(ON)),
      frame.hasAttribute("data-scripted"),
    ]).toEqual([[0, markOf(SPINS)], markOf(SPINS), null, true]);
  });

  test("taken off the board before the store has answered never puts its frame in the page, and leaves no note", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const answering = answeredLater(held);
    const { unmount } = await framedWith(
      startNotes(answering.keeps),
      SPINS,
      ON,
      {},
    );
    unmount();
    answering.answer();
    await notesAnswered();
    expect([
      document.querySelectorAll("iframe").length,
      held.kept(startKey(ON)),
    ]).toEqual([0, null]);
  });

  test("whose note is still kept from its last start is shown with its words only, says its script stopped the app, and runs only from the person's press, which keeps the note again", async () => {
    windowGives(NONCE);
    const held = stoppedBefore(ON, SPINS);
    const { container, clock } = await framedWith(held.notes, SPINS, ON, {});
    const shown = [
      container.querySelector("iframe")?.getAttribute("sandbox"),
      container.querySelector("[data-scripted]") !== null,
      container.querySelector("[data-page-stopped]")?.textContent,
      container.querySelector("[data-page-stopped] button svg") !== null,
    ];
    clock.advance(SETTLED_MS * 10);
    const stillKept = held.kept(startKey(ON));
    fireEvent.click(container.querySelector("[data-page-stopped] button")!);
    await notesAnswered();
    const ran = container.querySelector("[data-scripted]");
    expect([
      shown,
      stillKept,
      ran?.getAttribute("sandbox"),
      container.querySelector("[data-page-stopped]") !== null,
      held.kept(startKey(ON)),
    ]).toEqual([
      ["allow-same-origin", false, `${STOPPED_LAST_TIME}${RUN_ANYWAY}`, true],
      markOf(SPINS),
      "allow-scripts",
      false,
      markOf(SPINS),
    ]);
  });

  test("run anyway that stops the app again is held again: the launch after it froze shows the page stopped once more", async () => {
    windowGives(NONCE);
    const held = stoppedBefore(ON, SPINS);
    const { container } = await framedWith(held.notes, SPINS, ON, {});
    fireEvent.click(container.querySelector("[data-page-stopped] button")!);
    await notesAnswered();
    const next = await framedWith(held.relaunched(), SPINS, ON, {});
    expect([
      container.querySelector("[data-scripted]") !== null,
      next.container.querySelector("[data-page-stopped]")?.textContent,
      next.container.querySelector("[data-scripted]") !== null,
    ]).toEqual([true, `${STOPPED_LAST_TIME}${RUN_ANYWAY}`, false]);
  });

  test("redrawn with other content in that region, or the same content in another Tendy's region, gets a fresh chance and runs", async () => {
    windowGives(NONCE);
    const redrawn: Scripted = {
      ...SPINS,
      html: "<p>Fixed</p><script>document.title = 'fixed'</script>",
    };
    const here = await framedWith(
      stoppedBefore(ON, SPINS).notes,
      redrawn,
      ON,
      {},
    );
    const elsewhere = await framedWith(
      stoppedBefore(ON, SPINS).notes,
      SPINS,
      ELSEWHERE,
      {},
    );
    expect([
      here.frame.getAttribute("sandbox"),
      elsewhere.frame.getAttribute("sandbox"),
      here.container.querySelector("[data-page-stopped]") !== null,
      elsewhere.container.querySelector("[data-page-stopped]") !== null,
    ]).toEqual(["allow-scripts", "allow-scripts", false, false]);
  });

  test("taken off the board before it settles leaves no note, since the app lived to take it off", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const { unmount } = await framedWith(held.notes, SPINS, ON, {});
    const noted = held.kept(startKey(ON));
    unmount();
    expect([noted, held.kept(startKey(ON))]).toEqual([markOf(SPINS), null]);
  });

  test("whose note cannot be kept still runs, and says that a stop would repeat when the app opens", async () => {
    windowGives(NONCE);
    const refusing = (): Keep => ({
      read: () => null,
      write: () => ({ kind: "refused", why: "The quota has been exceeded." }),
      clear: () => {},
    });
    const { container } = await framedWith(startNotes(refusing), SPINS, ON, {});
    expect([
      container.querySelector("[data-scripted]")?.getAttribute("sandbox"),
      container.querySelector('[role="alert"]')?.textContent,
    ]).toEqual(["allow-scripts", unkeptWords("The quota has been exceeded.")]);
  });

  test("opened again in a second pane of this window while the first is still settling runs in both, and neither says its script stopped the app", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const first = await framedWith(held.notes, SPINS, ON, {});
    fireEvent.load(first.frame);
    first.clock.advance(SETTLED_MS - 1);
    const second = await framedWith(held.notes, SPINS, ON, {});
    expect([
      first.frame.getAttribute("sandbox"),
      second.frame.getAttribute("sandbox"),
      first.container.querySelector("[data-page-stopped]") !== null,
      second.container.querySelector("[data-page-stopped]") !== null,
    ]).toEqual(["allow-scripts", "allow-scripts", false, false]);
  });

  test("with a note left by an earlier launch stops in the first pane this window opens, and in a second pane too, since this window wrote nothing", async () => {
    windowGives(NONCE);
    const held = stoppedBefore(ON, SPINS);
    const first = await framedWith(held.notes, SPINS, ON, {});
    const second = await framedWith(held.notes, SPINS, ON, {});
    expect([
      first.container.querySelector("[data-page-stopped]")?.textContent,
      second.container.querySelector("[data-page-stopped]")?.textContent,
      first.container.querySelector("[data-scripted]") !== null,
      second.container.querySelector("[data-scripted]") !== null,
    ]).toEqual([
      `${STOPPED_LAST_TIME}${RUN_ANYWAY}`,
      `${STOPPED_LAST_TIME}${RUN_ANYWAY}`,
      false,
      false,
    ]);
  });

  test("closed in one of two panes before the other has settled keeps the note the other still relies on, so a launch after that pane freezes stops the page", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const closing = await framedWith(held.notes, SPINS, ON, {});
    await framedWith(held.notes, SPINS, ON, {});
    fireEvent.load(closing.frame);
    closing.unmount();
    const next = await framedWith(held.relaunched(), SPINS, ON, {});
    expect([
      next.container.querySelector("[data-page-stopped]")?.textContent,
      next.container.querySelector("[data-scripted]") !== null,
    ]).toEqual([`${STOPPED_LAST_TIME}${RUN_ANYWAY}`, false]);
  });

  test("settled in both of two panes leaves no note, so the next launch runs it", async () => {
    windowGives(NONCE);
    const held = memoryNotes();
    const first = await framedWith(held.notes, SPINS, ON, {});
    const second = await framedWith(held.notes, SPINS, ON, {});
    fireEvent.load(first.frame);
    fireEvent.load(second.frame);
    first.clock.advance(SETTLED_MS);
    second.clock.advance(SETTLED_MS);
    const next = await framedWith(held.relaunched(), SPINS, ON, {});
    expect([
      next.container.querySelector("[data-page-stopped]") !== null,
      next.frame.getAttribute("sandbox"),
    ]).toEqual([false, "allow-scripts"]);
  });
});

type Measuring = {
  readonly scroll: Scroll;
  readonly roots: HTMLElement[];
  readonly reads: (size: Size) => void;
};

const measuring = (): Measuring => {
  const read = { size: { width: 0, height: 0 } };
  const watchers = new Set<() => void>();
  const roots: HTMLElement[] = [];
  const scroll: Scroll = {
    ...fakeScroll(),
    size: () => read.size,
    resized: (element, changed) => {
      roots.push(element);
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
  };
  return {
    scroll,
    roots,
    reads: (size) =>
      act(() => {
        read.size = size;
        watchers.forEach((changed) => changed());
      }),
  };
};

const measuredFrame = (
  measure: Measuring,
  body: FramedBody,
  screen: Screen = DESKTOP,
  opened: string[] = [],
) => {
  const WordsGiven = wordsGiven(opened);
  const client = fakeClient({
    live: [],
    reachable: true,
    script: {},
    stream: [],
  });
  const drawn = { commits: 0 };
  const drawing = (shown: FramedBody) => (
    <ScreenContext.Provider value={screen}>
      <SelectionIn platform="mac">
        <Profiler id="page-frame" onRender={() => (drawn.commits += 1)}>
          <ScrollContext.Provider value={measure.scroll}>
            <PressesIn presses={recordedPresses(client.call).presses}>
              <StartNotesContext.Provider value={memoryNotes().notes}>
                <WordsGiven>
                  <PageFrame
                    title="Pick"
                    name="Pick"
                    body={shown}
                    on={ON}
                    tendyName="Willow"
                  />
                </WordsGiven>
              </StartNotesContext.Provider>
            </PressesIn>
          </ScrollContext.Provider>
        </Profiler>
      </SelectionIn>
    </ScreenContext.Provider>
  );
  const { container, rerender } = drawnWith(drawing(body)).view;
  const frame = (): HTMLIFrameElement => container.querySelector("iframe")!;
  return {
    frame,
    container,
    commits: () => drawn.commits,
    redraw: (shown: FramedBody) => rerender(drawing(shown)),
  };
};

const boxOf = (frame: HTMLIFrameElement): readonly string[] => [
  frame.style.width,
  frame.style.height,
];

const runsTo = (frame: HTMLIFrameElement, width: number, room: number): void =>
  void Object.defineProperties(frame.contentDocument!.documentElement, {
    scrollWidth: { value: width, configurable: true },
    clientWidth: { value: room, configurable: true },
  });

const boxAt = (top: number, width: number) => ({
  left: 0,
  top,
  width,
  height: 32,
});

const boxes = (
  inside: Document,
  sizes: readonly {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  }[],
): void =>
  [...inside.querySelectorAll("summary")].forEach((summary, at) => {
    const size = sizes[at]!;
    summary.getBoundingClientRect = () =>
      ({
        ...size,
        right: size.left + size.width,
        bottom: size.top + size.height,
        x: size.left,
        y: size.top,
        toJSON: () => size,
      }) as DOMRect;
  });

const sizes = (from: Window, width: number, height: number): void =>
  act(() => {
    window.dispatchEvent(
      new window.MessageEvent("message", {
        data: { kind: "size", width, height },
        source: from,
      }),
    );
  });

describe("a page's frame", () => {
  test("without scripts fills its card's room and is as tall as the app reads its document's root from outside, once loaded and again as the page grows, in whole pixels; past the room it is as wide as its root scrolls, and narrows back no more while it shows that page", () => {
    const measure = measuring();
    const { frame } = measuredFrame(measure, {
      kind: "html",
      html: "<svg width='1400' height='250'></svg>",
    });
    const before = boxOf(frame());
    fireEvent.load(frame());
    measure.reads({ width: 694, height: 250.2 });
    const loaded = boxOf(frame());
    runsTo(frame(), 1408.4, 694);
    measure.reads({ width: 694, height: 900 });
    const wide = boxOf(frame());
    runsTo(frame(), 1408, 1408);
    measure.reads({ width: 1408, height: 900 });
    expect([
      before,
      frame().className.split(" ").includes("min-w-full"),
      measure.roots.includes(frame().contentDocument!.documentElement),
      loaded,
      wide,
      boxOf(frame()),
    ]).toEqual([
      ["0px", "160px"],
      true,
      true,
      ["0px", "251px"],
      ["1409px", "900px"],
      ["1409px", "900px"],
    ]);
  });

  test("without scripts a page of empty blocks, which Tend's look leaves no width, is measured by its height, and a read with no height is not a measure", () => {
    const measure = measuring();
    const { frame } = measuredFrame(measure, {
      kind: "html",
      html: "<div style='height: 100vh'></div>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 300, height: 0 });
    const unread = boxOf(frame());
    measure.reads({ width: 0, height: 176 });
    expect([unread, boxOf(frame())]).toEqual([
      ["0px", "160px"],
      ["0px", "176px"],
    ]);
  });

  test("without scripts a page taller than 4,000 px is drawn to its last line, so its card is as tall as its page and the canvas pans to its end, and no press says there is more", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<p>Long</p>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 600, height: 12000.4 });
    expect([
      boxOf(frame()),
      within(container).queryAllByRole("button").length,
    ]).toEqual([["0px", "12001px"], 0]);
  });

  test("without scripts a page that grows with its own frame, as one 100vh tall in a margin does, is held where it was once it grows past its frame by the same height twice, and the rest is reached one part a press", () => {
    const measure = measuring();
    const { frame, container, commits } = measuredFrame(measure, {
      kind: "html",
      html: "<div style='height: 100vh'></div>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 300, height: 176 });
    measure.reads({ width: 300, height: 192 });
    measure.reads({ width: 300, height: 192 });
    const held = commits();
    measure.reads({ width: 300, height: 192 });
    const still = [boxOf(frame()), commits() - held];
    fireEvent.click(
      within(container).getByRole("button", { name: "Show the rest of Pick" }),
    );
    const shown = boxOf(frame());
    measure.reads({ width: 300, height: 208 });
    expect([
      still,
      shown,
      boxOf(frame()),
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([[["0px", "176px"], 0], ["0px", "192px"], ["0px", "192px"], 1]);
  });

  test("without scripts a page whose reads double each time, as one 200vh tall does, is held at the ceiling of 40,000 px after the read that passes it, with a press under it for the rest", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<div style='height: 200vh'></div>",
    });
    fireEvent.load(frame());
    const doubled = Array.from(
      { length: 9 },
      (_, n) => 160 * 2 ** (n + 1) + 16,
    );
    const seen = doubled.map((height) => {
      measure.reads({ width: 300, height });
      return boxOf(frame())[1];
    });
    expect([
      seen.slice(-3),
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([["20496px", "40000px", "40000px"], 1]);
  });

  test("without scripts a page that grows by the height of its first frame each read is still held at once by the equal steps, far under the ceiling", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<p>Rows</p>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 300, height: 320 });
    measure.reads({ width: 300, height: 480 });
    expect([
      boxOf(frame()),
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([["0px", "320px"], 1]);
  });

  test("without scripts a page 100,000 px tall is drawn a ceiling of 40,000 px at a time, each press shows at most one ceiling more, and the last press brings its last line into the card", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<p>Long</p>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 600, height: 100000 });
    const pressed = Array.from({ length: 3 }, () => {
      const box = boxOf(frame())[1];
      const rest = within(container).queryByRole("button", {
        name: "Show the rest of Pick",
      });
      if (rest !== null) fireEvent.click(rest);
      return [box, rest !== null];
    });
    expect(pressed).toEqual([
      ["40000px", true],
      ["80000px", true],
      ["100000px", false],
    ]);
  });

  test("never shrinks while it shows the same page, and a rewritten page keeps the last size until it is first read, so a page rewritten smaller shrinks once and its card never jumps back to the size it starts at", () => {
    const measure = measuring();
    const { frame, redraw } = measuredFrame(measure, {
      kind: "html",
      html: "<p>One</p>",
    });
    fireEvent.load(frame());
    measure.reads({ width: 300, height: 900 });
    measure.reads({ width: 200, height: 400 });
    const settled = boxOf(frame());
    redraw({ kind: "html", html: "<p>Two</p>" });
    const redrawn = boxOf(frame());
    measure.reads({ width: 200, height: 100 });
    fireEvent.load(frame());
    const rewritten = boxOf(frame());
    measure.reads({ width: 150, height: 50 });
    expect([settled, redrawn, rewritten, boxOf(frame())]).toEqual([
      ["0px", "900px"],
      ["0px", "900px"],
      ["0px", "100px"],
      ["0px", "100px"],
    ]);
  });

  test("without scripts takes neither the pointer nor a place in the Tab order, so neither a click nor the keys reach a link in it until its card can be selected", () => {
    const { frame } = measuredFrame(measuring(), {
      kind: "html",
      html: "<a href='https://example.test'>Read more</a>",
    });
    expect([
      frame().className.split(" ").includes("pointer-events-none"),
      frame().getAttribute("tabindex"),
    ]).toEqual([true, "-1"]);
  });

  test("without scripts in a selected card still takes neither the pointer nor a place in the Tab order, so the focus stays on the card, where M comments on it and Esc clears it", () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {},
      stream: [],
    });
    const { container } = drawnWith(
      <CommentsGiven
        call={client.call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={[]}
        now={FIXTURE_NOW}
      >
        <Card
          tendy={TendyId.spelled("t-otter")}
          about={{ kind: "part", name: "Pick" }}
          name="Pick"
          proposals={[]}
          erases={null}
          as="div"
          look=""
          marks={{}}
        >
          <PressesIn presses={recordedPresses(client.call).presses}>
            <StartNotesContext.Provider value={memoryNotes().notes}>
              <PageFrame
                title="Pick"
                name="Pick"
                body={{
                  kind: "html",
                  html: "<p><a href='https://example.test/read'>Read</a></p>",
                }}
                on={ON}
                tendyName="Willow"
              />
            </StartNotesContext.Provider>
          </PressesIn>
        </Card>
      </CommentsGiven>,
    ).view;
    const card = container.querySelector<HTMLElement>("[data-card]")!;
    fireEvent.click(card);
    const frame = container.querySelector("iframe")!;
    fireEvent.load(frame);
    const taken = [
      card.hasAttribute("data-selected"),
      frame.className.split(" ").includes("pointer-events-none"),
      frame.getAttribute("tabindex"),
    ];
    fireEvent.keyDown(card, { key: "m" });
    const commenting = within(card).queryAllByRole("textbox", {
      name: "Comment",
    }).length;
    fireEvent.keyDown(card, { key: "Escape" });
    expect([taken, commenting, card.hasAttribute("data-selected")]).toEqual([
      [true, true, "-1"],
      1,
      false,
    ]);
  });

  test("without scripts has a press over each fold's summary, named by its words, that opens the fold with one press, by pointer or by keyboard, and closes it with the next, whether its card is selected or not", () => {
    const { frame, container } = measuredFrame(measuring(), {
      kind: "html",
      html: "<p>Alder</p><details><summary>Birch</summary><p>Cedar</p></details><details open><summary>Rowan</summary><p>Ash</p></details>",
    });
    const inside = frame().contentDocument!;
    inside.body.innerHTML =
      "<p>Alder</p><details><summary>Birch</summary><p>Cedar</p></details><details open><summary>Rowan</summary><p>Ash</p></details>";
    boxes(inside, [boxAt(20, 300), boxAt(60, 300)]);
    fireEvent.load(frame());
    const presses = within(container).getAllByRole("button");
    const folds = [...inside.querySelectorAll("details")];
    const before = presses.map((press) => [
      press.getAttribute("aria-label"),
      press.getAttribute("aria-expanded"),
      press.getAttribute("type"),
    ]);
    fireEvent.click(presses[0]!);
    const opened = [
      folds[0]!.open,
      within(container)
        .getAllByRole("button")[0]!
        .getAttribute("aria-expanded"),
    ];
    fireEvent.click(within(container).getAllByRole("button")[1]!);
    expect([before, opened, folds[1]!.open]).toEqual([
      [
        ["Birch", "false", "button"],
        ["Rowan", "true", "button"],
      ],
      [true, "true"],
      false,
    ]);
  });

  test("without scripts follows the page down after a press that closes a fold, and a page that shrinks by itself is still held where it was", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<details open><summary>Alder</summary><p>Birch</p></details>",
    });
    const inside = frame().contentDocument!;
    inside.body.innerHTML =
      "<details open><summary>Alder</summary><p>Birch</p></details>";
    boxes(inside, [boxAt(0, 300)]);
    fireEvent.load(frame());
    measure.reads({ width: 300, height: 500 });
    measure.reads({ width: 300, height: 400 });
    const held = boxOf(frame());
    fireEvent.click(within(container).getByRole("button", { name: "Alder" }));
    measure.reads({ width: 300, height: 120 });
    const closed = boxOf(frame());
    measure.reads({ width: 300, height: 80 });
    expect([held, closed, boxOf(frame())]).toEqual([
      ["0px", "500px"],
      ["0px", "120px"],
      ["0px", "120px"],
    ]);
  });

  test("without scripts gives no press to a summary that is hidden, has no size or is larger than its frame, and moves its presses when the page's width changes with its height the same", () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(measure, {
      kind: "html",
      html: "<details><summary>Alder</summary></details>",
    });
    const inside = frame().contentDocument!;
    inside.body.innerHTML =
      "<details><summary>Alder</summary></details><details><summary>Birch</summary></details><details><summary>Cedar</summary></details><details><summary style='visibility:hidden'>Rowan</summary></details>";
    boxes(inside, [
      boxAt(0, 300),
      { left: 0, top: 40, width: 0, height: 0 },
      { left: 0, top: 0, width: 50_000, height: 50_000 },
      boxAt(80, 300),
    ]);
    fireEvent.load(frame());
    measure.reads({ width: 600, height: 200 });
    const named = within(container)
      .getAllByRole("button")
      .map((press) => press.getAttribute("aria-label"));
    boxes(inside, [
      boxAt(0, 500),
      { left: 0, top: 40, width: 0, height: 0 },
      { left: 0, top: 0, width: 50_000, height: 50_000 },
      boxAt(80, 500),
    ]);
    measure.reads({ width: 800, height: 200 });
    expect([
      named,
      within(container).getByRole("button", { name: "Alder" }).style.width,
    ]).toEqual([["Alder"], "500px"]);
  });

  test("draws an svg that gives a viewBox and no width, or a width in percent, at its viewBox's width, never shrunk to its card's room; an svg's own width and an svg inside another stay as written", async () => {
    const html =
      "<svg viewBox='0 0 620 400'></svg><svg viewBox='0,0,300,100' width='100%'></svg><svg viewBox='0 0 900 300' width='240'></svg><svg viewBox='0 0 50 50'><svg viewBox='0 0 10 10'></svg></svg><svg viewBox='none'></svg>";
    const widthsIn = (root: ParentNode) =>
      [...root.querySelectorAll("svg")].map((svg) => svg.getAttribute("width"));
    const words = measuredFrame(measuring(), { kind: "html", html });
    words.frame().contentDocument!.body.innerHTML = html;
    fireEvent.load(words.frame());
    const drawn = widthsIn(words.frame().contentDocument!);
    cleanup();
    windowGives(NONCE);
    const ran = measuredFrame(measuring(), scriptedHtml([], false, html));
    await notesAnswered();
    const scriptedWidths = widthsIn(
      new window.DOMParser().parseFromString(
        ran.frame().getAttribute("srcdoc")!,
        "text/html",
      ),
    );
    expect([drawn, scriptedWidths]).toEqual([
      ["620", "300", "240", "50", null, null],
      ["620", "300", "240", "50", null, null],
    ]);
  });

  test("without scripts in a selected card puts the words of its page on the clipboard from the card's bar, and says so, or says what was not copied with the clipboard's own reason whole; an unselected card offers no copy", async () => {
    const copied: string[] = [];
    const said: unknown[] = [];
    const refusing = { now: false };
    const words: Words = {
      open: () => {},
      copy: async (text) =>
        refusing.now
          ? Promise.reject(new Error("The document is not focused."))
          : void copied.push(text),
      file: async () => ({ kind: "opened" }),
      notice: (notice) => void said.push(notice),
      tendies: NO_TENDY_REFS,
      machine: null,
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {},
      stream: [],
    });
    const { container } = drawnWith(
      <CommentsGiven
        call={client.call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={[]}
        now={FIXTURE_NOW}
      >
        <WordsContext.Provider value={words}>
          <Card
            tendy={TendyId.spelled("t-otter")}
            about={{ kind: "part", name: "Seeds" }}
            name="Seeds"
            proposals={[]}
            erases={null}
            as="div"
            look=""
            marks={{}}
          >
            <PressesIn presses={recordedPresses(client.call).presses}>
              <StartNotesContext.Provider value={memoryNotes().notes}>
                <PageFrame
                  title="Seeds, by Willow"
                  name="Seeds"
                  body={{
                    kind: "html",
                    html: "<h1>Seeds</h1><p>Sow in <b>spring</b>.</p>",
                  }}
                  on={ON}
                  tendyName="Willow"
                />
              </StartNotesContext.Provider>
            </PressesIn>
          </Card>
        </WordsContext.Provider>
      </CommentsGiven>,
    ).view;
    const card = container.querySelector<HTMLElement>("[data-card]")!;
    fireEvent.load(container.querySelector("iframe")!);
    const unselected = within(card).queryAllByRole("button", {
      name: "Copy the words of Seeds",
    }).length;
    fireEvent.click(card);
    fireEvent.click(
      within(card).getByRole("button", { name: "Copy the words of Seeds" }),
    );
    await waitFor(() => expect(said.length).toBe(1));
    refusing.now = true;
    fireEvent.click(
      within(card).getByRole("button", { name: "Copy the words of Seeds" }),
    );
    await waitFor(() => expect(said.length).toBe(2));
    expect([unselected, copied, said]).toEqual([
      0,
      ["Seeds\nSow in spring."],
      [
        { words: "Copied the words of Seeds", tone: "info" },
        {
          words:
            "The words of Seeds were not copied: The document is not focused.",
          tone: "error",
        },
      ],
    ]);
  });

  test("with scripts is drawn no more once its page grows with its frame: after the size as far past the frame as the one before, ten more such sizes its page posts change nothing until the person shows the rest", async () => {
    windowGives(NONCE);
    const { frame, commits, container } = measuredFrame(
      measuring(),
      scripted([], false),
    );
    await notesAnswered();
    sizes(frame().contentWindow!, 800, 5000);
    sizes(frame().contentWindow!, 801, 9840);
    sizes(frame().contentWindow!, 801, 9840);
    const held = commits();
    Array.from({ length: 10 }, () => sizes(frame().contentWindow!, 801, 9840));
    expect([
      boxOf(frame()),
      commits() - held,
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([["800px", "5000px"], 0, 1]);
  });

  test("with scripts a height its page posts of itself is only a wish: 1e9 is held at the ceiling of 40,000 px, with a press under it for the rest", async () => {
    windowGives(NONCE);
    const { frame, container } = measuredFrame(
      measuring(),
      scripted([], false),
    );
    await notesAnswered();
    sizes(frame().contentWindow!, 700, 1e9);
    expect([
      boxOf(frame()),
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([["700px", "40000px"], 1]);
  });

  test("with scripts a page that posts a larger height every time, never by the same step, is held at the ceiling of 40,000 px and grows no more until the person shows the rest", async () => {
    windowGives(NONCE);
    const { frame, container } = measuredFrame(
      measuring(),
      scripted([], false),
    );
    await notesAnswered();
    Array.from(
      { length: 200 },
      (_, n) => 200 + (n + 1) * 300 + (n * (n + 1)) / 2,
    ).forEach((height) => sizes(frame().contentWindow!, 700, height));
    expect([
      boxOf(frame()),
      within(container).queryAllByRole("button", {
        name: "Show the rest of Pick",
      }).length,
    ]).toEqual([["700px", "40000px"], 1]);
  });

  test("with scripts takes the size Tend's own script in it reports, only from its own frame's window: as wide as its page where the page runs past its frame, filling its card's room otherwise, and as tall as its page", async () => {
    windowGives(NONCE);
    const { frame } = measuredFrame(measuring(), scripted([], false));
    await notesAnswered();
    sizes(window, 500, 1200);
    const elsewhere = boxOf(frame());
    sizes(frame().contentWindow!, 0, 1200);
    const own = boxOf(frame());
    sizes(frame().contentWindow!, 9000.5, 9000);
    const script = scriptsOf(frame().getAttribute("srcdoc")!)[0]!.textContent!;
    expect([
      elsewhere,
      own,
      boxOf(frame()),
      script.includes(
        "width: root.scrollWidth > root.clientWidth ? root.scrollWidth : 0",
      ),
      frame().className.split(" ").includes("min-w-full"),
      frame().className.split(" ").includes("pointer-events-none"),
    ]).toEqual([
      ["0px", "160px"],
      ["0px", "1200px"],
      ["9001px", "9000px"],
      true,
      true,
      false,
    ]);
  });

  test("on a phone a page of words drawn wider than the screen stands whole on its card, and a press on it opens it alone", async () => {
    const measure = measuring();
    const { frame, container } = measuredFrame(
      {
        ...measure,
        scroll: {
          ...measure.scroll,
          place: () => ({ width: 360, height: 0 }),
        },
      },
      { kind: "html", html: "<p>Birch waits on Cedar</p>" },
      { kind: "phone", layout: "one" },
    );
    const opens = () =>
      within(container).queryByRole("button", { name: "Open Pick" });
    fireEvent.load(frame());
    measure.reads({ width: 360, height: 251 });
    const narrow = opens();
    runsTo(frame(), 900, 360);
    measure.reads({ width: 900, height: 600 });
    const room = container.querySelector<HTMLElement>("[data-drawing-room]")!;
    const scale = room.dataset.scale;
    fireEvent.click(opens()!);
    expect([
      narrow,
      scale,
      within(document.body)
        .getByRole("dialog", { name: "Pick" })
        .querySelector("iframe") !== null,
    ]).toEqual([null, "0.4", true]);
  });

  test("on a phone a link in a page of words opened alone opens with one press, though its card was never picked", async () => {
    const measure = measuring();
    const opened: string[] = [];
    const { frame, container } = measuredFrame(
      {
        ...measure,
        scroll: { ...measure.scroll, place: () => ({ width: 360, height: 0 }) },
      },
      { kind: "html", html: "<p>Birch waits on Cedar</p>" },
      { kind: "phone", layout: "one" },
      opened,
    );
    fireEvent.load(frame());
    runsTo(frame(), 900, 360);
    measure.reads({ width: 900, height: 600 });
    fireEvent.click(
      within(container).getByRole("button", { name: "Open Pick" }),
    );
    const alone = document.querySelector<HTMLIFrameElement>(
      "[data-alone] iframe",
    )!;
    fireEvent.load(alone);
    const link = alone.contentDocument!.createElement("a");
    link.setAttribute("href", "https://example.test/read");
    alone.contentDocument!.elementFromPoint = () => link as never;
    alone.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    fireEvent.click(alone.parentElement!);
    expect(opened).toEqual(["https://example.test/read"]);
  });

  test("a link in a page of words on a card nobody picked opens nothing", () => {
    const opened: string[] = [];
    const { frame } = measuredFrame(
      measuring(),
      { kind: "html", html: "<p>Birch waits on Cedar</p>" },
      DESKTOP,
      opened,
    );
    fireEvent.load(frame());
    const link = frame().contentDocument!.createElement("a");
    link.setAttribute("href", "https://example.test/read");
    frame().contentDocument!.elementFromPoint = () => link as never;
    frame().getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    fireEvent.click(frame().parentElement!);
    expect(opened).toEqual([]);
  });

  test("without scripts keeps its words to the reading width of 720 px when a drawing in it makes the frame wider, and nothing in it scrolls sideways", () => {
    const { frame } = measuredFrame(measuring(), {
      kind: "html",
      html: "<p>Birch waits on Cedar</p>",
    });
    const srcdoc = frame().getAttribute("srcdoc")!;
    expect([
      srcdoc.includes("max-width:720px}"),
      srcdoc.includes("webkit-scrollbar"),
      frame().contentDocument!.documentElement.style.getPropertyValue("--room"),
    ]).toEqual([true, false, ""]);
  });
});
