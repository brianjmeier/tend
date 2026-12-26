import { describe, expect, test } from "bun:test";

import {
  cdnAddressesIn,
  devOnlyIn,
  telemetryIn,
  tooNewIn,
} from "./check-built";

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

describe("a built page calls nothing the lowest web view lacks", () => {
  const app = {
    path: "page/assets/index.js",
    text: "URL.canParse(a);Promise.withResolvers();Object.groupBy(b,c)",
  };

  test("a newer call that nothing fills in is named with the file it is in", () => {
    expect(tooNewIn([app])).toEqual([
      "page/assets/index.js: Object.groupBy needs a newer web view than Tend supports",
      "page/assets/index.js: Promise.withResolvers needs a newer web view than Tend supports",
      "page/assets/index.js: URL.canParse needs a newer web view than Tend supports",
    ]);
  });

  test("one that the page's web view script fills in passes", () => {
    expect(
      tooNewIn([
        app,
        {
          path: "page/web-view.js",
          text: "if (!URL.canParse) URL.canParse = function () {}; if (!Promise.withResolvers) Promise.withResolvers = function () {};",
        },
      ]),
    ).toEqual([
      "page/assets/index.js: Object.groupBy needs a newer web view than Tend supports",
    ]);
  });
});
