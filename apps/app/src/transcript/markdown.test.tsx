import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { TendyId } from "../../../../packages/protocol/src/index";
import type { Act } from "../../../../packages/view/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/timers";
import { GATHER_MS, LiveWordsIn } from "./live-words";
import {
  DIALING_MACHINE,
  type MachineLink,
} from "../../../../packages/protocol/src/index";
import {
  Drawn,
  couldNotOpen,
  fileMachineOf,
  Linked,
  Markdown,
  noHostFor,
  opensFromTheDesktop,
  WordsContext,
  type FileOpened,
  type MachineFile,
  type Words,
} from "./markdown";
import { NO_TENDY_REFS, tendyRefsOf, type TendyRefs } from "./tendy-refs";

afterEach(cleanup);

type Held = {
  readonly opened: string[];
  readonly written: string[];
  readonly said: Notice[];
  readonly words: Words;
};

const held = (copy: (text: string) => Promise<void>): Held => {
  const opened: string[] = [];
  const written: string[] = [];
  const said: Notice[] = [];
  return {
    opened,
    written,
    said,
    words: {
      open: (href) => void opened.push(href),
      copy: async (text) => {
        await copy(text);
        written.push(text);
      },
      notice: (notice) => void said.push(notice),
      tendies: NO_TENDY_REFS,
      file: async () => ({ kind: "opened" }),
      machine: null,
    },
  };
};

const writes = async (): Promise<void> => {};

const md = (text: string, world: Held = held(writes)) => {
  const view = render(
    <WordsContext.Provider value={world.words}>
      <Markdown text={text} drawnIn="row" />
    </WordsContext.Provider>,
  );
  return { view, ...world };
};

const anchors = (view: {
  container: HTMLElement;
}): readonly HTMLAnchorElement[] =>
  Array.from(view.container.querySelectorAll("a"));

const codesOf = (
  container: HTMLElement,
): readonly { readonly language: string; readonly code: string }[] =>
  [...container.querySelectorAll("pre")].map((pre) => ({
    language:
      pre.parentElement?.querySelector(":scope > div > span")?.textContent ??
      "",
    code: pre.querySelector("code")?.textContent ?? "",
  }));

describe("markdown links", () => {
  test("named links and bare addresses keep their destinations and offer a separate card when matched", async () => {
    const pull = "https://example.test/garden/rose/pull/12";
    const ticket = "https://example.test/issue/LEAF-3";
    const destination = `${pull}?view=files#diff`;
    const bare = `${ticket}#discussion`;
    const clock = manualClock(0);
    const world = held(writes);
    const asked: string[] = [];
    const find = async (texts: readonly string[]) => {
      asked.push(...texts);
      return {
        found: [pull, ticket]
          .filter((href) => texts.includes(href))
          .map((said) => ({
            said,
            chip: { words: "done", tone: "ok" as const },
            card: `Details for ${said}`,
            url: null,
          })),
        plain: [],
      };
    };
    const view = render(
      <TimersContext.Provider value={clock}>
        <WordsContext.Provider value={world.words}>
          <LiveWordsIn find={find} access={null} draw={(card) => <p>{card}</p>}>
            <Markdown
              text={`[The change](${destination}) and ${bare}. [Jump](#details) [Email](mailto:rose@example.test) \`https://example.test/code\``}
              drawnIn="row"
            />
          </LiveWordsIn>
        </WordsContext.Provider>
      </TimersContext.Provider>,
    );
    await act(async () => clock.advance(GATHER_MS));
    expect(asked.filter((word) => /^(https?:|mailto:|#)/.test(word))).toEqual([
      pull,
      ticket,
    ]);
    expect(view.container.querySelector("a button, button a")).toBeNull();
    const cards = [...view.container.querySelectorAll("[data-live-word]")];
    expect(cards.map((chip) => chip.getAttribute("data-live-word"))).toEqual([
      pull,
      ticket,
    ]);
    fireEvent.click(cards[0]!);
    await waitFor(() =>
      expect(document.body.textContent).toContain(`Details for ${pull}`),
    );
    expect(world.opened).toEqual([]);
    fireEvent.click(view.getByRole("link", { name: "The change" }));
    fireEvent.click(view.getByRole("link", { name: bare }));
    expect(world.opened).toEqual([destination, bare]);
  });

  test("hands a web address to the shell", () => {
    const { view, opened } = md("[Tend](https://tend.dev/docs)");
    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(
      false,
    );
    expect(opened).toEqual(["https://tend.dev/docs"]);
  });

  test("hands an uppercase scheme to the shell normalised", () => {
    const { view, opened } = md("[Tend](HTTPS://tend.dev/docs)");
    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(
      false,
    );
    expect(opened).toEqual(["https://tend.dev/docs"]);
  });

  test("a web link is accent text and nothing more", () => {
    const { view } = md("[docs](https://tend.dev/docs)");
    const web = view.getByRole("link", { name: "docs" });
    expect(web.querySelector("svg")).toBeNull();
    expect(web.className).not.toContain("font-mono");
    expect(web.className).toContain("text-accent-text");
  });

  test("a machine path is a link the browser keeps, never handed to the shell", () => {
    const { view, opened } = md(
      "[worker](/home/someone/tend/src/worker.ts:42:7)",
    );
    expect(
      view.getByRole("link", { name: "worker" }).hasAttribute("data-file-link"),
    ).toBe(false);
    expect(opened).toEqual([]);
  });

  test("does not open an app route or an unsafe scheme", () => {
    const { view, opened } = md(
      "[route](/chat/settings) [unsafe](javascript:alert(1))",
    );
    expect(fireEvent.click(view.getByRole("link", { name: "route" }))).toBe(
      true,
    );
    expect(view.queryByRole("link", { name: "unsafe" })).toBeNull();
    expect(opened).toEqual([]);
  });

  test("a destination Tend will not open is drawn as its words, plain", () => {
    const { view } = md(
      "[script](javascript:void) [inline](data:text/html,hi) [bare](www.tend.dev) [named](notes.md) [docs](https://tend.dev/docs)",
    );
    expect(anchors(view).map((one) => one.textContent)).toEqual(["docs"]);
    expect(view.container.textContent).toBe("script inline bare named docs");
  });
});

describe("file links in a reply", () => {
  const linkTo = (machine: string, host: string): MachineLink => ({
    machine,
    host,
    link: { kind: "connected" },
    seen: null,
    build: null,
    start: { kind: "steady" },
    ownHandOff: { kind: "clear" },
  });
  const LINKED = [linkTo("devbox", "devbox-host"), linkTo("studio", "devbox")];

  type Filed = {
    readonly view: ReturnType<typeof render>;
    readonly asked: MachineFile[];
    readonly said: Notice[];
    readonly opened: string[];
    readonly read: { count: number };
  };

  const filed = (
    text: string,
    machine: string,
    links: readonly MachineLink[],
    answer: (target: MachineFile) => FileOpened,
  ): Filed => {
    const world = held(writes);
    const asked: MachineFile[] = [];
    const read = { count: 0 };
    const here = machine === DIALING_MACHINE;
    const words: Words = {
      ...world.words,
      file: async (target) => {
        asked.push(target);
        return answer(target);
      },
      machine: fileMachineOf(machine, here, async () => {
        read.count += 1;
        return links;
      }),
    };
    const view = render(
      <WordsContext.Provider value={words}>
        <Markdown text={text} drawnIn="row" />
      </WordsContext.Provider>,
    );
    return { view, asked, said: world.said, opened: world.opened, read };
  };

  const OPENS = (): FileOpened => ({ kind: "opened" });

  const fileLinks = (view: {
    container: HTMLElement;
  }): readonly (string | null)[] =>
    anchors(view)
      .filter((one) => one.hasAttribute("data-file-link"))
      .map((one) => one.textContent);

  test("opens an absolute file link on the machine that authored it, through that machine's ssh host", async () => {
    const { view, asked, opened } = filed(
      "[worker](/home/someone/tend/src/worker.ts:42:7)",
      "devbox",
      LINKED,
      OPENS,
    );
    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(
      false,
    );
    await waitFor(() =>
      expect(asked).toEqual([
        {
          machine: "devbox",
          host: { kind: "ssh", name: "devbox-host" },
          path: "/home/someone/tend/src/worker.ts",
          position: { kind: "column", line: 42, column: 7 },
        },
      ]),
    );
    expect(opened).toEqual([]);
  });

  test("is the machine's own ssh host, never its name, so two machines named alike open on their own hosts", async () => {
    const studio = filed("[a](/srv/a.ts)", "studio", LINKED, OPENS);
    fireEvent.click(studio.view.getByRole("link", { name: "a" }));
    await waitFor(() =>
      expect(studio.asked.map((one) => one.host)).toEqual([
        { kind: "ssh", name: "devbox" },
      ]),
    );
    cleanup();
    const devbox = filed("[a](/srv/a.ts)", "devbox", LINKED, OPENS);
    fireEvent.click(devbox.view.getByRole("link", { name: "a" }));
    await waitFor(() =>
      expect(devbox.asked.map((one) => one.host)).toEqual([
        { kind: "ssh", name: "devbox-host" },
      ]),
    );
  });

  test("this machine's files open here, with no ssh host and without asking which hosts are linked", async () => {
    const { view, asked, read } = filed(
      "[worker](/home/someone/tend/src/worker.ts:42:7)",
      DIALING_MACHINE,
      LINKED,
      OPENS,
    );
    fireEvent.click(view.getByRole("link", { name: "worker" }));
    await waitFor(() =>
      expect(asked).toEqual([
        {
          machine: DIALING_MACHINE,
          host: { kind: "here" },
          path: "/home/someone/tend/src/worker.ts",
          position: { kind: "column", line: 42, column: 7 },
        },
      ]),
    );
    expect(read.count).toBe(0);
  });

  test("a machine this one knows no ssh host for is told so, and its file is never opened here", async () => {
    const { view, asked, said } = filed(
      "[notes](/home/someone/notes.md:12)",
      "attic",
      LINKED,
      OPENS,
    );
    expect(fireEvent.click(view.getByRole("link", { name: "notes" }))).toBe(
      false,
    );
    await waitFor(() =>
      expect(said).toEqual([
        { words: noHostFor("attic", "/home/someone/notes.md"), tone: "error" },
      ]),
    );
    expect(asked).toEqual([]);
    expect(noHostFor("attic", "/home/someone/notes.md")).toBe(
      "/home/someone/notes.md is on attic, and Tend knows no ssh host that reaches attic from here",
    );
  });

  test("decodes an angle-wrapped file URL and its line fragment", async () => {
    const { view, asked } = filed(
      "[report](<file:///Users/someone/My%20Report.pdf#L12C3>)",
      DIALING_MACHINE,
      [],
      OPENS,
    );
    expect(fireEvent.click(view.getByRole("link", { name: "report" }))).toBe(
      false,
    );
    await waitFor(() =>
      expect(asked.map((one) => [one.path, one.position])).toEqual([
        [
          "/Users/someone/My Report.pdf",
          { kind: "column", line: 12, column: 3 },
        ],
      ]),
    );
  });

  test("the position comes from a :line or :line:column suffix or a #L fragment, and is none without one", async () => {
    const spelled = [
      "[a](/tmp/a.ts)",
      "[b](/tmp/b.ts:12)",
      "[c](/tmp/c.ts:12:4)",
      "[d](/tmp/d.ts#L12)",
      "[e](/tmp/e.ts#l12c4)",
      "[f](file://localhost/tmp/f.ts#L7)",
    ].join(" ");
    const { view, asked } = filed(spelled, DIALING_MACHINE, [], OPENS);
    for (const name of ["a", "b", "c", "d", "e", "f"])
      fireEvent.click(view.getByRole("link", { name }));
    await waitFor(() => expect(asked).toHaveLength(6));
    expect(asked.map((one) => [one.path, one.position])).toEqual([
      ["/tmp/a.ts", { kind: "none" }],
      ["/tmp/b.ts", { kind: "line", line: 12 }],
      ["/tmp/c.ts", { kind: "column", line: 12, column: 4 }],
      ["/tmp/d.ts", { kind: "line", line: 12 }],
      ["/tmp/e.ts", { kind: "column", line: 12, column: 4 }],
      ["/tmp/f.ts", { kind: "line", line: 7 }],
    ]);
  });

  test("an absolute path under a known root, with a position, or with an extension is a file; nothing else is", () => {
    const roots = [
      "/Users/",
      "/home/",
      "/tmp/",
      "/var/",
      "/etc/",
      "/opt/",
      "/mnt/",
      "/Volumes/",
      "/private/",
      "/root/",
      "/usr/",
      "/bin/",
      "/sbin/",
      "/lib/",
      "/lib64/",
      "/srv/",
      "/workspace/",
      "/workspaces/",
    ];
    const files = [
      ...roots.map((root, index) => `[r${index}](${root}x)`),
      "[suffix](/build/out:3)",
      "[extension](/build/out.log)",
      "[url](file:///build/out.txt)",
      "[localhost](file://localhost/build/out.txt)",
    ];
    const plain = [
      "[relative](./src/worker.ts)",
      "[bare](src/worker.ts)",
      "[route](/chat/settings)",
      "[remote](file://otherhost/home/someone/a.ts)",
      "[web](https://tend.dev/a.ts)",
      "[unsafe](javascript:alert(1))",
      "[mail](mailto:someone@example.com)",
      "[rootless](file:///build/out)",
    ];
    const { view } = filed(
      [...files, ...plain].join(" "),
      DIALING_MACHINE,
      [],
      OPENS,
    );
    expect(fileLinks(view)).toEqual([
      ...roots.map((_, index) => `r${index}`),
      "suffix",
      "extension",
      "url",
      "localhost",
    ]);
    expect(
      anchors(view)
        .filter((one) => !one.hasAttribute("data-file-link"))
        .map((one) => one.textContent),
    ).toEqual(["relative", "route", "web", "mail"]);
  });

  test("a bare path in prose is not linked; a bare file URL is, when it names a file", () => {
    const { view } = filed(
      "See /home/someone/notes.md and file:///home/someone/notes.md and file://otherhost/home/a.ts or file:///chat/settings",
      DIALING_MACHINE,
      [],
      OPENS,
    );
    expect(fileLinks(view)).toEqual(["file:///home/someone/notes.md"]);
    expect(anchors(view)).toHaveLength(1);
  });

  test("does not open an app route or an unsafe scheme as a machine file", () => {
    const { view, asked, opened } = filed(
      "[route](/chat/settings) [unsafe](javascript:alert(1))",
      DIALING_MACHINE,
      [],
      OPENS,
    );
    expect(fireEvent.click(view.getByRole("link", { name: "route" }))).toBe(
      true,
    );
    expect(view.queryByRole("link", { name: "unsafe" })).toBeNull();
    expect([asked, opened]).toEqual([[], []]);
  });

  test("a file link wears a file glyph and the mono fact voice; a web link and a Tendy's name stay as they are", () => {
    const refs = tendyRefsOf(
      [{ id: TendyId.spelled("t-moss"), name: "Moss" }],
      () => {},
    );
    const world = held(writes);
    const view = render(
      <WordsContext.Provider
        value={{
          ...world.words,
          tendies: refs,
          machine: fileMachineOf(DIALING_MACHINE, true, async () => []),
        }}
      >
        <Markdown
          text="[worker](/home/someone/tend/src/worker.ts:42) [docs](https://tend.dev/docs) `Moss`"
          drawnIn="row"
        />
      </WordsContext.Provider>,
    );
    const file = view.getByRole("link", { name: "worker" });
    expect(file.hasAttribute("data-file-link")).toBe(true);
    expect(file.querySelector("svg")).not.toBeNull();
    expect(file.className.split(" ")).toEqual(
      expect.arrayContaining(["font-mono", "text-fact", "text-accent-text"]),
    );
    const web = view.getByRole("link", { name: "docs" });
    expect(web.hasAttribute("data-file-link")).toBe(false);
    expect(web.querySelector("svg")).toBeNull();
    expect(web.className).not.toContain("font-mono");
    expect(view.container.querySelector("[data-tendy-ref]")?.textContent).toBe(
      "Moss",
    );
  });

  test("a click and a command click each ask once to open the file and navigate nowhere", async () => {
    const { view, asked, opened } = filed(
      "[worker](/home/someone/worker.ts)",
      DIALING_MACHINE,
      [],
      OPENS,
    );
    const link = view.getByRole("link", { name: "worker" });
    expect(fireEvent.click(link)).toBe(false);
    expect(fireEvent.click(link, { metaKey: true })).toBe(false);
    expect(
      fireEvent(
        link,
        new window.MouseEvent("auxclick", {
          bubbles: true,
          cancelable: true,
          button: 1,
        }),
      ),
    ).toBe(false);
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(opened).toEqual([]);
  });

  test("without the desktop shell the press says where the file opens", async () => {
    const { view, said, asked } = filed(
      "[worker](/home/someone/worker.ts:42)",
      "devbox",
      LINKED,
      () => ({ kind: "desktop" }),
    );
    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(
      false,
    );
    await waitFor(() =>
      expect(said).toEqual([
        { words: "Opens on devbox from the desktop", tone: "info" },
      ]),
    );
    expect([asked.length, opensFromTheDesktop("devbox")]).toEqual([
      1,
      "Opens on devbox from the desktop",
    ]);
  });

  test("a shell that refuses is said in its own words, one with no words names the path, and one that opens says nothing", async () => {
    const answers: FileOpened[] = [
      { kind: "refused", why: "Tend refused this file link." },
      { kind: "refused", why: "" },
      { kind: "opened" },
    ];
    const { view, said, asked } = filed(
      "[worker](/home/someone/worker.ts:42)",
      DIALING_MACHINE,
      [],
      () => answers[Math.min(asked.length, answers.length) - 1]!,
    );
    for (const _ of answers) {
      fireEvent.click(view.getByRole("link", { name: "worker" }));
      await waitFor(() => expect(asked.length).toBe(answers.indexOf(_) + 1));
    }
    await waitFor(() =>
      expect(said).toEqual([
        { words: "Tend refused this file link.", tone: "error" },
        { words: couldNotOpen("/home/someone/worker.ts"), tone: "error" },
      ]),
    );
    expect(couldNotOpen("/home/someone/worker.ts")).toBe(
      "Tend could not open /home/someone/worker.ts",
    );
  });

  test("outside a conversation no machine is known, so a path is a plain link and a bare file URL is not linked", () => {
    const { view, opened } = md(
      "[worker](/home/someone/tend/src/worker.ts:42:7) and file:///home/someone/notes.md",
    );
    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(
      true,
    );
    expect([fileLinks(view), anchors(view).length, opened]).toEqual([
      [],
      1,
      [],
    ]);
  });
});

describe("streaming markdown", () => {
  test("only changed items and new context resolve names again as a reply grows", () => {
    const lookedUp: string[] = [];
    const first = held(writes);
    const words: Words = {
      ...first.words,
      tendies: {
        ...NO_TENDY_REFS,
        find: (word) => {
          lookedUp.push(word);
          return null;
        },
      },
    };
    const show = (name: string, tail: string, context = words) => (
      <WordsContext.Provider value={context}>
        <Markdown
          text={`# Ask \`Birch\`\n\n- \`${name}\` [docs](https://tend.dev/docs)\n- ${tail}`}
          drawnIn="row"
        />
      </WordsContext.Provider>
    );
    const view = render(show("Moss", "Checking"));
    view.rerender(show("Moss", "Checking files"));
    expect(lookedUp).toEqual(["Birch", "Moss"]);
    expect(view.container.querySelector("li:last-child")?.textContent).toBe(
      "Checking files",
    );
    const tail = "Checking files\n\nDone";
    view.rerender(show("Moss", tail));
    expect(view.container.querySelector("p")?.textContent).toBe("Done");
    expect(lookedUp).toEqual(["Birch", "Moss"]);

    view.rerender(show("Fern", tail));
    expect(lookedUp).toEqual(["Birch", "Moss", "Fern"]);
    const next = held(writes);
    view.rerender(
      show("Fern", tail, {
        ...next.words,
        tendies: tendyRefsOf(
          [{ id: TendyId.spelled("t-fern"), name: "Fern" }],
          () => {},
        ),
      }),
    );
    expect(view.container.querySelector("[data-tendy-ref]")?.textContent).toBe(
      "Fern",
    );
    fireEvent.click(view.getByRole("link", { name: "docs" }));
    expect([first.opened, next.opened]).toEqual([
      [],
      ["https://tend.dev/docs"],
    ]);
  });

  test("a partial table becomes a table and a nested code fence closes in place", () => {
    const { view, words } = md("A | B\n-- |");
    const show = (text: string) =>
      view.rerender(
        <WordsContext.Provider value={words}>
          <Markdown text={text} drawnIn="row" />
        </WordsContext.Provider>,
      );
    expect(view.container.querySelector("table")).toBeNull();
    const table = "A | B\n-- | --\n1 | 2";
    show(table);
    expect(view.container.querySelector("td")?.textContent).toBe("1");
    const fold = "<details><summary>More</summary>\n- Run\n  ~~~ts\n  hello";
    show(`${table}\n\n${fold}`);
    expect(view.container.querySelector("pre")?.textContent).toBe("hello▌");
    show(`${table.replace("1 | 2", "3 | 4")}\n\n${fold}\n  ~~~\n</details>`);
    expect(view.container.querySelector("td")?.textContent).toBe("3");
    expect(view.container.querySelector("pre")?.textContent).toBe("hello");
  });

  test("unchanged lines follow the surface they move to", () => {
    const text = "one\ntwo";
    const { view, words } = md(text);
    expect(view.container.textContent).toBe("one two");
    view.rerender(
      <WordsContext.Provider value={words}>
        <Markdown text={text} drawnIn="said" />
      </WordsContext.Provider>,
    );
    expect(view.container.textContent).toBe(text);
  });
});

describe("markdown block characterization", () => {
  test("renders headings, lists, quotes, and joined paragraph lines", () => {
    const { view } = md(
      [
        "# Primary",
        "## Secondary",
        "",
        "first paragraph line",
        "second paragraph line",
        "",
        "- alpha",
        "- beta",
        "",
        "1. one",
        "2) two",
        "",
        "> quoted",
        "> together",
      ].join("\n"),
    );
    expect(
      view.getByRole("heading", { level: 4, name: "Primary" }),
    ).toBeTruthy();
    expect(
      view.getByRole("heading", { level: 4, name: "Secondary" }),
    ).toBeTruthy();
    expect(
      view.getByText("first paragraph line second paragraph line"),
    ).toBeTruthy();
    expect(view.container.querySelector("ul")?.textContent).toBe("alphabeta");
    expect(view.container.querySelector("ol")?.textContent).toBe("onetwo");
    expect(view.container.querySelector("blockquote")?.textContent).toBe(
      "quoted together",
    );
  });

  test("an indented line under a list item goes on with that item, and a line that is not indented ends the list", () => {
    const { view } = md(
      [
        "- **Reached:** the code,",
        "  its QR code and",
        "  its link",
        "- Away",
        "after the list",
      ].join("\n"),
    );
    expect([
      [...view.container.querySelectorAll("li")].map(
        (item) => item.textContent,
      ),
      view.getByText("after the list").tagName,
    ]).toEqual([["Reached: the code, its QR code and its link", "Away"], "P"]);
  });

  test("an indented code fence under a numbered step is a code block in that step, each command on its own line, and the next step keeps its number", () => {
    const { view } = md(
      [
        "1. Run this:",
        "   ```sh",
        "   bun install",
        "   bun test",
        "   ```",
        "2. Then open it",
        "after the list",
      ].join("\n"),
    );
    const steps = [...view.container.querySelectorAll("ol > li")];
    expect([
      view.container.querySelectorAll("ol").length,
      steps.length,
      steps[0]?.querySelector("code")?.textContent,
      steps[0]?.firstChild?.textContent,
      steps[1]?.textContent,
      view.getByText("after the list").tagName,
    ]).toEqual([
      1,
      2,
      "bun install\nbun test",
      "Run this:",
      "Then open it",
      "P",
    ]);
  });

  test("a line indented under a step after its code block goes on with that step, below the code", () => {
    const { view } = md(
      [
        "- Build:",
        "  ```",
        "  bun run build",
        "  ```",
        "  then look in dist",
      ].join("\n"),
    );
    const step = view.container.querySelector("li")!;
    expect([
      step.querySelector("code")?.textContent,
      step.lastChild?.textContent,
    ]).toEqual(["bun run build", "then look in dist"]);
  });

  test("a closing fence indented further than its opener still closes the code under a step, and the next step and the paragraph after are drawn as themselves", () => {
    const { view } = md(
      ["1. a", "   ```", "   x", "     ```", "2. b", "more"].join("\n"),
    );
    const steps = [...view.container.querySelectorAll("ol > li")];
    expect([
      steps.map((step) => step.firstChild?.textContent),
      codesOf(view.container),
      view.getByText("more").tagName,
    ]).toEqual([["a", "b"], [{ language: "", code: "x" }], "P"]);
  });

  test("a code block's language word sits in the block's own corner, with Copy beside it and never between it and the corner", () => {
    const { view } = md(["```ts", "const rounded = 1", "```"].join("\n"));
    const corner = view.container
      .querySelector("pre")!
      .parentElement!.querySelector(":scope > div")!;
    expect([
      corner.lastElementChild!.textContent,
      corner.firstElementChild!.textContent,
    ]).toEqual(["ts", "Copy"]);
  });

  test("a four-backtick fence under a step reads its language and closes on four backticks, and the next step follows it", () => {
    const { view } = md(
      ["1. Run:", "   ````sh", "   a", "   ````", "2. next"].join("\n"),
    );
    expect([
      [...view.container.querySelectorAll("ol > li")].map(
        (step) => step.firstChild?.textContent,
      ),
      codesOf(view.container),
    ]).toEqual([["Run:", "next"], [{ language: "sh", code: "a" }]]);
  });

  test("a four-backtick fence holds a three-backtick line as code, and closes on four", () => {
    const { view } = md(
      ["````md", "```js", "x", "```", "````", "after"].join("\n"),
    );
    expect([codesOf(view.container), view.getByText("after").tagName]).toEqual([
      [{ language: "md", code: "```js\nx\n```" }],
      "P",
    ]);
  });

  test("a tilde fence is a code block, under a step and on its own", () => {
    const under = md(
      ["1. Run:", "   ~~~sh", "   a", "   b", "   ~~~"].join("\n"),
    ).view;
    const alone = md(["~~~", "c", "~~~", "after"].join("\n")).view;
    expect([
      codesOf(under.container),
      under.container.querySelector("li")?.firstChild?.textContent,
      codesOf(alone.container),
      alone.getByText("after").tagName,
    ]).toEqual([
      [{ language: "sh", code: "a\nb" }],
      "Run:",
      [{ language: "", code: "c" }],
      "P",
    ]);
  });

  test("a fence closes only on the character it opened with", () => {
    const { view } = md(["~~~", "```", "still code"].join("\n"));
    expect([
      codesOf(view.container),
      view.container.querySelector("pre")?.textContent?.includes("▌"),
    ]).toEqual([[{ language: "", code: "```\nstill code" }], true]);
  });

  test("an indented quote under a list item ends the item and shows as a quote", () => {
    const { view } = md(["- A step", "  > a note on it"].join("\n"));
    expect([
      view.container.querySelector("li")?.textContent,
      view.container.querySelector("blockquote")?.textContent,
    ]).toEqual(["A step", "a note on it"]);
  });

  test("an indented table under a list item ends the item and shows as a table", () => {
    const { view } = md(
      [
        "- The results",
        "  | name | ran |",
        "  | --- | --- |",
        "  | relay | yes |",
      ].join("\n"),
    );
    expect([
      view.container.querySelector("li")?.textContent,
      rowsOf(view.getByRole("table")),
    ]).toEqual([
      "The results",
      [
        ["name", "ran"],
        ["relay", "yes"],
      ],
    ]);
  });

  test("a heading of any level from one to six ends the paragraph above it", () => {
    const { view } = md(["a line", "###### Six"].join("\n"));
    expect(view.getByText("a line").tagName).toBe("P");
    expect(view.getByRole("heading", { level: 4, name: "Six" })).toBeTruthy();
  });

  test("marks only an unterminated code fence as open", () => {
    const closed = md(["```ts", "const answer = 42", "```"].join("\n")).view;
    expect(closed.container.querySelector("pre")?.textContent).not.toContain(
      "▌",
    );
    expect(closed.getByText("ts")).toBeTruthy();
    expect(closed.container.querySelector("code")?.textContent).toBe(
      "const answer = 42",
    );
    cleanup();
    const open = md(["```", "still arriving"].join("\n")).view;
    expect(open.container.querySelector("pre")?.textContent).toContain("▌");
    expect(open.container.querySelector("code")?.textContent).toBe(
      "still arriving",
    );
  });

  test("renders supported inline marks and leaves incomplete marks literal", () => {
    const { view } = md("Use `code`, **strong**, *emphasis*, and **unfinished");
    expect(view.container.querySelector("code")?.textContent).toBe("code");
    expect(view.container.querySelector("strong")?.textContent).toBe("strong");
    expect(view.container.querySelector("em")?.textContent).toBe("emphasis");
    expect(view.getByText(/and \*\*unfinished/)).toBeTruthy();
  });
});

const rowsOf = (table: HTMLElement): string[][] =>
  within(table)
    .getAllByRole("row")
    .map((row) =>
      Array.from(row.querySelectorAll("th, td")).map(
        (cell) => cell.textContent ?? "",
      ),
    );

describe("markdown pipe tables", () => {
  test("wraps a long result table to the width it is given, with readable columns, and keeps it in its own scroller for the columns that cannot fit", () => {
    const { view } = md(
      [
        "| Round | Result |",
        "| --- | --- |",
        "| 4 (builder + prover) | Security-equivalent across many positions, but a long result must not widen the chat column or crush Round into letters. |",
      ].join("\n"),
    );
    const table = view.getByRole("table");
    const scroller = table.parentElement;
    expect(scroller?.className).toContain("overflow-x-auto");
    expect(scroller?.className).toContain("w-full");
    expect(table.className.split(" ")).toContain("w-full");
    expect(table.className).not.toContain("w-max");
    expect(within(table).getAllByRole("columnheader")[0]?.className).toContain(
      "min-w-[8rem]",
    );
    expect(view.container.firstElementChild?.className).toContain("max-w-full");
  });

  test("preserves the rows and columns of an agent-authored table", () => {
    const { view } = md(
      [
        "| Worker | Task | Status of the work |",
        "| --- | --- | --- |",
        "| c14eb563 | Sol review | reported, archived ✅ |",
        "| bf69ab59 | PR fix agent | reported, archived ✅ |",
      ].join("\n"),
    );
    const table = view.getByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Worker", "Task", "Status of the work"]);
    expect(rowsOf(table)).toEqual([
      ["Worker", "Task", "Status of the work"],
      ["c14eb563", "Sol review", "reported, archived ✅"],
      ["bf69ab59", "PR fix agent", "reported, archived ✅"],
    ]);
  });

  test("renders a table whose divider uses short dashes", () => {
    const { view } = md(
      [
        "| PR | Head | Note |",
        "| -- | :- | -: |",
        "| #3810 | b0393ad | |",
      ].join("\n"),
    );
    expect(rowsOf(view.getByRole("table"))).toEqual([
      ["PR", "Head", "Note"],
      ["#3810", "b0393ad", ""],
    ]);
  });

  test("does not turn ordinary prose containing pipes into a table", () => {
    const { view } = md("worker | task | status");
    expect(view.queryByRole("table")).toBeNull();
    expect(view.getByText("worker | task | status")).toBeTruthy();
  });

  test("keeps escaped and code-span pipes inside their cells", () => {
    const { view } = md(
      [
        "| Expression | Meaning |",
        "| :--- | ---: |",
        "| `left | right` | A \\| B |",
      ].join("\n"),
    );
    const cells = view.getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual([
      "left | right",
      "A | B",
    ]);
    expect(cells[1]?.className).toContain("text-right");
  });

  test("starts a table after prose without flattening its rows", () => {
    const { view } = md(
      [
        "Worker accounting:",
        "| Worker | Status |",
        "| --- | --- |",
        "| c14 | done |",
      ].join("\n"),
    );
    expect(view.getByText("Worker accounting:")).toBeTruthy();
    expect(view.getByRole("table")).toBeTruthy();
  });
});

describe("links in plain words", () => {
  const linked = (text: string) => {
    const world = held(writes);
    const tendies = tendyRefsOf(
      [{ id: TendyId.spelled("t-moss"), name: "Moss" }],
      () => {},
    );
    const view = render(
      <WordsContext.Provider value={{ ...world.words, tendies }}>
        <Linked text={text} />
      </WordsContext.Provider>,
    );
    return { view, ...world };
  };

  test("a bare address and a named one both open outside", () => {
    const { view, opened } = linked(
      "See https://tend.dev/docs, or [the plan](https://tend.dev/plan).",
    );
    expect(view.container.textContent).toBe(
      "See https://tend.dev/docs, or the plan (tend.dev).",
    );
    for (const link of view.getAllByRole("link")) fireEvent.click(link);
    expect(opened).toEqual(["https://tend.dev/docs", "https://tend.dev/plan"]);
  });

  test("a named link says which site it opens, whatever its name claims, and once when its name is that site", () => {
    const { view } = linked(
      "[github.com](https://evil.example/x) [tend.dev](https://tend.dev/docs) [sign in](https://github.com@evil.example:8443/)",
    );
    expect(view.container.textContent).toBe(
      "github.com (evil.example) tend.dev sign in (evil.example:8443)",
    );
  });

  test("a file's address, a script and Tend's own schemes are never links, even where the machine is known", () => {
    const world = held(writes);
    const text =
      "file:///Users/fern/notes.md [notes](file:///Users/fern/notes.md) javascript://x/%0aalert(1) [run](javascript:alert) data:text/html,x tauri://localhost/ mailto:fern@example.com";
    const view = render(
      <WordsContext.Provider
        value={{
          ...world.words,
          machine: fileMachineOf("studio", true, async () => []),
        }}
      >
        <Linked text={text} />
      </WordsContext.Provider>,
    );
    expect(view.container.textContent).toBe(text);
    expect(view.queryByRole("link")).toBeNull();
  });

  test("a named address may hold brackets of its own, in plain words and in Markdown", () => {
    const paris = "https://wiki.example/Paris_(Texas)";
    const text = `See [Paris](${paris}) and [one](https://tend.dev/a).`;
    for (const [draw, drawn] of [
      [linked, "See Paris (wiki.example) and one (tend.dev)."],
      [md, "See Paris and one."],
    ] as const) {
      const { view, opened } = draw(text);
      expect(view.container.textContent).toBe(drawn);
      for (const link of view.getAllByRole("link")) fireEvent.click(link);
      expect(opened).toEqual([paris, "https://tend.dev/a"]);
      cleanup();
    }
  });

  test("everything that is not a web address stays as it was written", () => {
    const text =
      "**Moss** calls `f`[0](x), [this](javascript:alert) and [that](/etc/hosts)";
    const { view } = linked(text);
    expect(view.container.textContent).toBe(text);
    expect(view.queryByRole("link")).toBeNull();
    expect(view.queryByRole("button")).toBeNull();
  });
});

describe("markdown autolinks", () => {
  test("links a bare address in assistant prose and routes the press to the shell", () => {
    const url =
      "https://linear.app/example-org/issue/EX-5077/an-image-heavy-binder-pdf-trips-the-visual-evidence";
    const { view, opened } = md(`The ticket is ${url} and it is open.`);
    const link = view.getByRole("link", { name: url });
    expect(link.getAttribute("href")).toBe(url);
    expect(anchors(view)).toHaveLength(1);
    expect(fireEvent.click(link)).toBe(false);
    expect(opened).toEqual([url]);
    expect(view.container.textContent).toBe(
      `The ticket is ${url} and it is open.`,
    );
  });

  test("normalises a mixed-case scheme before the shell sees it", () => {
    const { view, opened } = md("Try HTTPS://Tend.dev/Docs now");
    expect(
      fireEvent.click(
        view.getByRole("link", { name: "HTTPS://Tend.dev/Docs" }),
      ),
    ).toBe(false);
    expect(opened).toEqual(["https://tend.dev/Docs"]);
  });

  test("keeps queries, fragments, encoding, ports, localhost and IP hosts intact", () => {
    const cases = [
      "https://example.com/search?q=a%20b&n=2#frag",
      "http://localhost:5173/board?id=7",
      "http://127.0.0.1:8080/health",
      "http://[::1]:8080/health",
    ];
    const { view } = md(cases.join(" "));
    expect(anchors(view).map((a) => a.textContent)).toEqual(cases);
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual(cases);
  });

  test("links an internationalized domain", () => {
    const { view } = md("See https://例え.テスト/道 for the spec");
    expect(
      view
        .getByRole("link", { name: "https://例え.テスト/道" })
        .getAttribute("href"),
    ).toContain("xn--");
  });

  test("separates sentence punctuation and enclosing brackets from the destination", () => {
    const { view } = md(
      [
        "Read https://example.com/a.",
        "then (https://example.com/b),",
        "then [https://example.com/c]",
        "and https://en.wikipedia.org/wiki/Foo_(bar).",
      ].join(" "),
    );
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/a",
      "https://example.com/b",
      "https://example.com/c",
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
    expect(view.container.textContent).toContain("https://example.com/a.");
    expect(view.container.textContent).toContain("(https://example.com/b),");
  });

  test("an angle-delimited address keeps punctuation the prose would have taken", () => {
    const { view } = md("Fetch <https://example.com/a.> now");
    expect(
      view
        .getByRole("link", { name: "https://example.com/a." })
        .getAttribute("href"),
    ).toBe("https://example.com/a.");
    expect(view.container.textContent).toBe("Fetch https://example.com/a. now");
  });

  test("a bare GitHub pull request, issue, comment or review address reads as GitHub writes it, and still opens the whole address", () => {
    const pull = "https://github.com/acme/shop/pull/5139";
    const comment = `${pull}#issuecomment-7919293655`;
    const line = `https://github.com/acme/shop/pull/12#discussion_r88`;
    const review = `${pull}#pullrequestreview-41`;
    const issue = "https://github.com/acme/shop/issues/7";
    const files = `${pull}/files`;
    const { view } = md(
      `See ${pull}, ${comment}, ${line}, ${review}, ${issue} and ${files}.`,
    );
    expect(
      anchors(view).map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["acme/shop#5139", pull],
      ["acme/shop#5139 (comment)", comment],
      ["acme/shop#12 (comment)", line],
      ["acme/shop#5139 (review)", review],
      ["acme/shop#7", issue],
      [files, files],
    ]);
  });

  test("a bare name with a dot stays plain text; only an address with its own http:// or https:// is a link", () => {
    const { view } = md(
      "Call board.page, read README.md, main.rs and run.sh, try www.example.com, example.com/path or example.com:8443/status, then https://example.com/real",
    );
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/real",
    ]);
    expect(view.container.textContent).toContain(
      "Call board.page, read README.md",
    );
  });

  test("leaves filenames, versions and email addresses alone", () => {
    expect(
      anchors(
        md(
          "Edit worker.ts, run deploy.sh at 1.2.3 and write someone@example.com",
        ).view,
      ),
    ).toHaveLength(0);
  });

  test("a host under an unlisted suffix stays literal, never a shorter host", () => {
    const { view } = md("Open example.com.ar/status now");
    expect(anchors(view)).toHaveLength(0);
    expect(view.container.textContent).toContain("example.com.ar/status");
  });

  test("an address must start a word, not sit inside one", () => {
    const { view } = md("xhttps://bad and https://example.com/good");
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/good",
    ]);
    expect(view.container.textContent).toContain("xhttps://bad");
  });

  test("never autolinks an executable or data scheme", () => {
    const { view } = md(
      [
        "javascript:alert(1)",
        "<javascript:alert(1)>",
        "data:text/html,hello",
        "vbscript://x.test",
      ].join(" "),
    );
    expect(anchors(view)).toHaveLength(0);
    expect(view.container.textContent).toContain("javascript:alert(1)");
  });

  test("an explicit Markdown link keeps one anchor, never a nested one", () => {
    const { view } = md(
      "[EX-5077](https://linear.app/example-org/issue/EX-5077) is the ticket",
    );
    expect(anchors(view)).toHaveLength(1);
    expect(anchors(view)[0]?.textContent).toBe("EX-5077");
    expect(anchors(view)[0]?.querySelector("a")).toBeNull();
    expect(anchors(view)[0]?.getAttribute("href")).toBe(
      "https://linear.app/example-org/issue/EX-5077",
    );
  });

  test("inline and fenced code stay literal", () => {
    const { view } = md(
      [
        "Use `https://example.com/a` here",
        "",
        "```",
        "https://example.com/b",
        "```",
      ].join("\n"),
    );
    expect(anchors(view)).toHaveLength(0);
    expect(view.container.querySelector("code")?.textContent).toBe(
      "https://example.com/a",
    );
  });

  test("links inside bold, italic, headings, lists, quotes and tables", () => {
    const { view } = md(
      [
        "# https://example.com/heading",
        "",
        "**https://example.com/bold** and *https://example.com/italic*",
        "",
        "- https://example.com/item",
        "",
        "> https://example.com/quote",
        "",
        "| Where |",
        "| --- |",
        "| https://example.com/cell |",
      ].join("\n"),
    );
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/heading",
      "https://example.com/bold",
      "https://example.com/italic",
      "https://example.com/item",
      "https://example.com/quote",
      "https://example.com/cell",
    ]);
    expect(view.container.querySelector("strong a")).not.toBeNull();
    expect(view.container.querySelector("em a")).not.toBeNull();
  });

  test("an underscored path is one link, never emphasis", () => {
    const { view } = md("https://example.com/a_b_c and *stress* after");
    expect(
      view
        .getByRole("link", { name: "https://example.com/a_b_c" })
        .getAttribute("href"),
    ).toBe("https://example.com/a_b_c");
    expect(view.container.querySelector("em")?.textContent).toBe("stress");
  });

  test("a bare file URL stays plain prose", () => {
    expect(
      anchors(md("Wrote file:///home/someone/notes.md today").view),
    ).toHaveLength(0);
  });

  test("mailto is authored, not autolinked; the authored link opens outside Tend as a web link does", () => {
    const { view, opened } = md(
      "mailto:someone@example.com and [mail](mailto:someone@example.com)",
    );
    expect(anchors(view)).toHaveLength(1);
    expect(fireEvent.click(anchors(view)[0]!)).toBe(false);
    expect(opened).toEqual(["mailto:someone@example.com"]);
  });

  test("a scheme with nothing behind it is not yet a link", () => {
    expect(anchors(md("Ticket https:// and https:").view)).toHaveLength(0);
  });

  test("long prose keeps its text and only the final address is a link", () => {
    const text = `${"a-b.c_d/e?f=g ".repeat(4000)}https://example.com/end`;
    const { view } = md(text);
    const links = view.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("https://example.com/end");
    expect(view.container.textContent).toBe(text);
  });
});

describe("copying a code block", () => {
  test("writes exactly the block's text through the clipboard handed in and says it copied the language", async () => {
    const { view, written, said } = md(
      "Paste this:\n\n```sql\nselect id\n  from cases\n where poc = true;\n```\n\nThen run it.",
    );
    fireEvent.click(view.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(said).toEqual([{ words: "Copied sql", tone: "info" }]),
    );
    expect(written).toEqual(["select id\n  from cases\n where poc = true;"]);
  });

  test("a block with no language says only that it copied", async () => {
    const { view, written, said } = md("```\nbun test\n```");
    fireEvent.click(view.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(said).toEqual([{ words: "Copied", tone: "info" }]),
    );
    expect(written).toEqual(["bun test"]);
  });

  test("says so when the clipboard refuses", async () => {
    const { view, said } = md(
      "```sql\nselect 1;\n```",
      held(async () => {
        throw new Error("NotAllowedError");
      }),
    );
    fireEvent.click(view.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(said).toEqual([{ words: "The clipboard refused", tone: "error" }]),
    );
  });
});

describe("Tendies named in a reply", () => {
  const MOSS = TendyId.spelled("t-moss");
  const TAYBERRY = TendyId.spelled("t-moss-tayberry");
  const SAGE_ONE = TendyId.spelled("t-sage-1");
  const SAGE_TWO = TendyId.spelled("t-sage-2");
  const ROSTER = [
    { id: MOSS, name: "Moss" },
    { id: TAYBERRY, name: "Moss Tayberry" },
    { id: SAGE_ONE, name: "sage" },
    { id: SAGE_TWO, name: "sage" },
    { id: TendyId.spelled("t-tidal"), name: "tidal" },
    { id: TendyId.spelled("t-tidal-wren"), name: "Linden" },
  ];

  const named = (text: string) => {
    const opened: Act[] = [];
    const refs: TendyRefs = tendyRefsOf(ROSTER, (act) => void opened.push(act));
    const world = held(writes);
    const view = render(
      <WordsContext.Provider value={{ ...world.words, tendies: refs }}>
        <Markdown text={text} drawnIn="row" />
      </WordsContext.Provider>,
    );
    const chips = () =>
      [...view.container.querySelectorAll("[data-tendy-ref]")].map((chip) => [
        chip.textContent,
        chip.getAttribute("title"),
        chip.getAttribute("data-tendy-ref"),
        chip.querySelector("svg") !== null,
      ]);
    return { view, opened, chips };
  };

  test("a name and an id in the words read as the Tendy's chip, its name with the users mark, and its title says it opens that garden", () => {
    const { view, chips } = named("Ask Moss, or t-moss-tayberry, to check.");
    expect(chips()).toEqual([
      ["Moss", "Open Moss's garden", "t-moss", true],
      ["Moss Tayberry", "Open Moss Tayberry's garden", "t-moss-tayberry", true],
    ]);
    expect(view.container.textContent).toBe(
      "Ask Moss, or Moss Tayberry, to check.",
    );
  });

  test("a name sits in its sentence whatever stands before or after it: the chip and what touches it, as 's, a closing mark or the quotes of a long run, never break apart, and the long run beside it still wraps", () => {
    const { view } = named(
      `Moss's board has no region "notes" left to Moss. {"to":"Moss","body":"Which bed first?"} starting the Moss, or (Moss)`,
    );
    const glued = [...view.container.querySelectorAll("[data-tendy-ref]")].map(
      (chip) =>
        chip.parentElement!.className.includes("whitespace-nowrap")
          ? chip.parentElement!.textContent
          : null,
    );
    expect(glued).toEqual(["Moss's", "Moss.", '"Moss"', "Moss,", "(Moss)"]);
    expect(view.container.textContent).toBe(
      `Moss's board has no region "notes" left to Moss. {"to":"Moss","body":"Which bed first?"} starting the Moss, or (Moss)`,
    );
    expect(named("Ask Moss,Linden now.").view.container.textContent).toBe(
      "Ask Moss,Linden now.",
    );
  });

  test("the longest name that starts at a word wins, and a name inside a longer word or in another case stays words", () => {
    const { chips, view } = named("Moss Tayberry and Mossy MOSS and Moss.");
    expect(chips().map(([name, , id]) => [name, id])).toEqual([
      ["Moss Tayberry", "t-moss-tayberry"],
      ["Moss", "t-moss"],
    ]);
    expect(view.container.textContent).toBe(
      "Moss Tayberry and Mossy MOSS and Moss.",
    );
    expect(
      named("Ask Linden, not tidal.")
        .chips()
        .map(([, , id]) => id),
    ).toEqual(["t-tidal-wren", "t-tidal"]);
  });

  test("a backticked name is the chip; a name in bold is too, and one inside a web link's words stays words", () => {
    const { chips, view } = named(
      "Run `Moss` then **t-sage-1**, see [Moss](https://example.com/moss).",
    );
    expect(chips().map(([name]) => name)).toEqual(["Moss", "sage"]);
    expect(view.getByRole("link", { name: "Moss" }).getAttribute("href")).toBe(
      "https://example.com/moss",
    );
  });

  test("a name two Tendies share stays words though each id links, and a name no Tendy has stays words", () => {
    const { chips, view } = named("sage said t-sage-2 and Fern agree.");
    expect(chips().map(([, , id]) => id)).toEqual(["t-sage-2"]);
    expect(view.container.textContent).toBe("sage said sage and Fern agree.");
  });

  test("a click on a chip and a ⌘ click both open the Tendy as a board row's click does", () => {
    const { opened, view } = named("Ask Moss and t-moss-tayberry.");
    const [first, second] = [
      ...view.container.querySelectorAll<HTMLElement>("[data-tendy-ref]"),
    ];
    fireEvent.click(first!);
    fireEvent.click(second!, { metaKey: true });
    expect(opened).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: MOSS } },
      { kind: "open", subject: { kind: "tendy", tendy: TAYBERRY } },
    ]);
  });
});

describe("a fold in markdown", () => {
  test("is drawn closed as Tend's own fold: its summary's whole words beside a glyph that turns, and its blocks inside it, shown once it is opened", () => {
    const { view } = md(
      "Alder is ready.\n\n<details>\n<summary>What **Birch** waits on</summary>\n\n- Cedar\n- The second lane\n\n</details>\n\nAfter.",
    );
    const fold = view.container.querySelector("details")!;
    const summary = fold.querySelector("summary")!;
    const closed = fold.open;
    fireEvent.click(summary);
    expect([
      closed,
      summary.textContent,
      summary.querySelector("[data-glyph='chevron_r']") !== null,
      [...fold.querySelectorAll("li")].map((item) => item.textContent),
      view.container.querySelectorAll("p").length,
    ]).toEqual([
      false,
      "What Birch waits on",
      true,
      ["Cedar", "The second lane"],
      2,
    ]);
  });
});

describe("inline code in the person's own words", () => {
  test("sits on the deep paper chip, which stands apart from the bubble in both themes, while a row keeps its hover chip", () => {
    const said = render(
      <WordsContext.Provider value={held(writes).words}>
        <Markdown text="run `jam`" drawnIn="said" />
      </WordsContext.Provider>,
    );
    const row = md("run `jam`").view;
    const lookOf = (view: { container: HTMLElement }) =>
      (view.container.firstElementChild as HTMLElement).className.includes(
        "[&_[data-inline-code]]:bg-paper-deep",
      );
    expect([
      said.container.querySelector("[data-inline-code]")?.textContent,
      lookOf(said),
      lookOf(row),
    ]).toEqual(["jam", true, false]);
  });
});

test("in plain words only the quoted lines lose their mark, and a line after them keeps every letter", () => {
  const { container } = render(
    <Drawn
      text={["It stopped:", "> error: no such file", "Try again later"].join(
        "\n",
      )}
      drawn="plain"
    />,
  );
  expect(container.textContent).toBe(
    "It stopped:error: no such file\nTry again later",
  );
});
