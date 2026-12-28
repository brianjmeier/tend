import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  cdnAddressesIn,
  devOnlyIn,
  telemetryIn,
  tooNewIn,
  type Built,
} from "./check-built";
import { pageCheck } from "./build-page";
import { REPO_ROOT } from "./toolchain";

describe("a built bundle holds no CDN address", () => {
  test("a bundle with none passes", () => {
    expect(
      cdnAddressesIn([
        {
          path: "page/index.js",
          text: 'fetch("/v1/boards"); const docs = "https://react.dev/errors"',
        },
      ]),
    ).toEqual([]);
  });

  test("each CDN address is named with the file it is in", () => {
    const found = cdnAddressesIn([
      {
        path: "seal/framing.js",
        text: 'import("https://cdn.jsdelivr.net/npm/@openuidev/devtools@0/dist/devtools.browser.js?t=1")',
      },
      {
        path: "page/index.js",
        text: 'a = "https://unpkg.com/x"; b = "//esm.sh/y"; c = "https://cdnjs.cloudflare.com/z"; d = "https://cdn.skypack.dev/w"',
      },
    ]);
    expect(found).toEqual([
      "seal/framing.js: cdn.jsdelivr.net",
      "page/index.js: unpkg.com",
      "page/index.js: esm.sh",
      "page/index.js: cdnjs.cloudflare.com",
      "page/index.js: cdn.skypack.dev",
    ]);
  });
});

describe("a built page holds nothing made only for development", () => {
  test("a file marked tend-dev-only is named", () => {
    expect(
      devOnlyIn([
        { path: "page/index.html", text: '<meta name="viewport" />' },
      ]),
    ).toEqual([]);
    expect(
      devOnlyIn([
        {
          path: "page/kit.html",
          text: '<meta name="tend-dev-only" content="the kit page" />',
        },
      ]),
    ).toEqual(["page/kit.html: tend-dev-only"]);
  });
});

describe("a built page carries no analytics client", () => {
  test("an analytics host or key is named with the file it is in", () => {
    expect(
      telemetryIn([{ path: "page/index.js", text: 'fetch("/v1/boards")' }]),
    ).toEqual([]);
    expect(
      telemetryIn([
        {
          path: "scenes/index.js",
          text: 'host = "https://abc.cloudfront.net"; key = "phc_x"',
        },
      ]),
    ).toEqual(["scenes/index.js: cloudfront.net", "scenes/index.js: phc_"]);
  });
});

const NEWER_CALLS =
  "URL.canParse(a);Promise.withResolvers();Object.groupBy(b,c)";

const FILLS =
  "if (!URL.canParse) URL.canParse = function () {}; if (!Promise.withResolvers) Promise.withResolvers = function () {};";

const loading = (...scripts: readonly string[]): string =>
  `<div id="root"></div>${scripts.map((src) => `<script src="${src}"></script>`).join("")}<script type="module" crossorigin src="/assets/index.js"></script>`;

const phonePage = (index: string, app: string): readonly Built[] => [
  { path: "index.html", text: index },
  { path: "web-view.js", text: FILLS },
  { path: "assets/index.js", text: app },
];

describe("the phone app's page calls nothing the lowest web view lacks", () => {
  test("a newer call passes only when a script the page loads fills it in", () => {
    expect(tooNewIn(phonePage(loading("/web-view.js"), NEWER_CALLS))).toEqual([
      "assets/index.js: Object.groupBy needs a newer web view than Tend supports",
    ]);
  });

  test("a script that lies beside the page and is never loaded fills in nothing", () => {
    expect(tooNewIn(phonePage(loading(), NEWER_CALLS))).toEqual([
      "assets/index.js: Object.groupBy needs a newer web view than Tend supports",
      "assets/index.js: Promise.withResolvers needs a newer web view than Tend supports",
      "assets/index.js: URL.canParse needs a newer web view than Tend supports",
    ]);
  });

  test("a set of pictures passes only under the name the lowest web view knows", () => {
    const drawing = (picture: string) =>
      tooNewIn(phonePage(loading("/web-view.js"), `style=\`${picture}\``));
    expect({
      older: drawing('-webkit-image-set(url("a.png") 1x)'),
      newer: drawing('image-set(url("a.png") 1x)'),
    }).toEqual({
      older: [],
      newer: [
        "assets/index.js: image-set needs a newer web view than Tend supports",
      ],
    });
  });
});

describe("each target gets the checks that fit it", () => {
  const inFolder = async (
    files: readonly Built[],
    checked: (folder: string) => Promise<number>,
  ): Promise<number> => {
    const folder = await mkdtemp(join(tmpdir(), "tend-built-"));
    try {
      await Promise.all(
        files.map((file) => Bun.write(join(folder, file.path), file.text)),
      );
      return await checked(folder);
    } finally {
      await rm(folder, { recursive: true });
    }
  };

  const framing = (text: string): Promise<number> =>
    inFolder([{ path: "framing.js", text }], (folder) =>
      quietly([
        process.execPath,
        "tooling/check-built.ts",
        join(folder, "framing.js"),
      ]),
    );

  const quietly = (command: readonly string[]): Promise<number> =>
    Bun.spawn([...command], {
      cwd: REPO_ROOT,
      stdout: "ignore",
      stderr: "ignore",
    }).exited;

  test("the seal's framing bundle runs in the desktop's window, so it may call what a phone's web view lacks", async () => {
    expect(await framing(NEWER_CALLS)).toBe(0);
  });

  test("the framing bundle still holds no CDN address, no telemetry and nothing dev-only", async () => {
    expect(
      await Promise.all(
        ['a = "https://esm.sh/x"', 'key = "phc_x"', '"tend-dev-only"'].map(
          framing,
        ),
      ),
    ).toEqual([1, 1, 1]);
  });

  test("the page the phone app is built from is refused when its web view script is not loaded", async () => {
    const page = (index: string) =>
      inFolder(phonePage(index, "URL.canParse(a)"), (folder) =>
        quietly(pageCheck(folder)),
      );
    expect(
      await Promise.all([page(loading("/web-view.js")), page(loading())]),
    ).toEqual([0, 1]);
  });
});
