import { describe, expect, test } from "bun:test";

import {
  PAGE_FILE_BYTES,
  PAGE_PIECE_BYTES,
  type PageFile,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { RegularRead } from "../../../../packages/world/src/index";
import { pageFiles, type GivenFile, type PageFiles } from "./files";

const FOLDER = "/home/someone/work/fern";
const KEPT = "/home/someone/tend/pages";

const encoder = new TextEncoder();

const MOCK = `<!doctype html><html><head><title>Juniper sidebar</title><style>body{background:#1d3b2a;color:#f4efe6}</style></head><body><nav>Juniper</nav><script>document.body.dataset.ran="yes"</script></body></html>`;

type Taken =
  | { readonly kind: "kept"; readonly body: PageFile }
  | { readonly kind: "refused"; readonly why: string };

const reported: string[] = [];

const REPORT = (what: string): void => {
  reported.push(what);
};

const opened = async (): Promise<{
  readonly files: PageFiles;
  readonly world: ReturnType<typeof fakeWorld>["world"];
  readonly take: (folder: string, given: GivenFile) => Promise<Taken>;
}> => {
  const { world } = fakeWorld(FAKE_START);
  await world.files.createDirAll(`${FOLDER}/designs`);
  await world.files.writeAtomic(
    `${FOLDER}/designs/sidebar.html`,
    encoder.encode(MOCK),
  );
  const files = pageFiles({ files: world.files, digest: sha256 }, KEPT, REPORT);
  const named = new Set<string>();
  return {
    world,
    files,
    take: async (folder, given) => {
      const drawn = await files.drawFrom(
        folder,
        given,
        async (body) => {
          named.add(body.hash);
          return body;
        },
        () => named,
      );
      return drawn.kind === "drawn"
        ? { kind: "kept", body: drawn.answer }
        : drawn;
    },
  };
};

const sha256 = async (bytes: Uint8Array): Promise<Uint8Array> =>
  new Bun.CryptoHasher("sha256").update(bytes).digest();

const decoded = (data: string): string =>
  new TextDecoder().decode(Buffer.from(data, "base64"));

describe("a page drawn from a file is kept by its hash, outside the state document", () => {
  test("a file in the Tendy's folder is kept whole, named by its SHA-256, with its name and window", async () => {
    const { world, take } = await opened();

    const taken = await take(FOLDER, {
      kind: "file",
      file: "designs/sidebar.html",
      width: 1280,
      height: 800,
    });

    expect(taken.kind).toBe("kept");
    if (taken.kind !== "kept") return;
    expect(taken.body).toMatchObject({
      kind: "file",
      name: "sidebar.html",
      bytes: encoder.encode(MOCK).length,
      width: 1280,
      height: 800,
    });
    expect(taken.body.hash).toMatch(/^[0-9a-f]{64}$/);
    const kept = await world.files.read(`${KEPT}/${taken.body.hash}.html`);
    expect(new TextDecoder().decode(kept)).toBe(MOCK);
  });

  test("the same file drawn twice is kept once, and a path written whole inside the folder is the same file", async () => {
    const { world, take } = await opened();
    const one = await take(FOLDER, {
      kind: "file",
      file: "designs/sidebar.html",
      width: 390,
      height: 844,
    });
    const two = await take(FOLDER, {
      kind: "file",
      file: `${FOLDER}/designs/sidebar.html`,
      width: 390,
      height: 844,
    });

    expect(one).toEqual(two);
    expect(await world.files.list(KEPT)).toHaveLength(1);
  });

  test("a file outside the folder, through .. or a link, is refused with the folder it must be in", async () => {
    const { world, take } = await opened();
    await world.files.createDirAll("/home/someone/secret");
    await world.files.writeAtomic(
      "/home/someone/secret/keys.html",
      encoder.encode("<p>keys</p>"),
    );
    await world.files.symlink(
      "/home/someone/secret/keys.html",
      `${FOLDER}/linked.html`,
    );

    const climbed = await take(FOLDER, {
      kind: "file",
      file: "../../secret/keys.html",
      width: 800,
      height: 600,
    });
    const linked = await take(FOLDER, {
      kind: "file",
      file: "linked.html",
      width: 800,
      height: 600,
    });

    for (const refused of [climbed, linked]) {
      expect(refused.kind).toBe("refused");
      if (refused.kind === "refused")
        expect(refused.why).toContain(`inside your folder ${FOLDER}`);
    }
    expect(await world.files.kind(KEPT)).toEqual({ kind: "missing" });
  });

  test("a missing file, a folder and a file that is not html are each refused by name", async () => {
    const { world, take } = await opened();
    await world.files.writeAtomic(
      `${FOLDER}/designs/logo.png`,
      new Uint8Array([137, 80]),
    );
    const why = async (file: string): Promise<string> => {
      const taken = await take(FOLDER, {
        kind: "file",
        file,
        width: 800,
        height: 600,
      });
      return taken.kind === "refused" ? taken.why : "kept";
    };

    expect(await why("designs/gone.html")).toContain(
      "there is no file designs/gone.html",
    );
    expect(await why("designs")).toContain("designs is a folder");
    expect(await why("designs/logo.png")).toContain(".html");
  });

  test("a file over the most Tend reads whole is refused before it is read", async () => {
    const { world, take } = await opened();
    await world.files.writeAtomic(
      `${FOLDER}/huge.html`,
      new Uint8Array(PAGE_FILE_BYTES + 1),
    );

    const taken = await take(FOLDER, {
      kind: "file",
      file: "huge.html",
      width: 800,
      height: 600,
    });

    expect(taken.kind).toBe("refused");
    if (taken.kind === "refused")
      expect(taken.why).toContain("reads it whole into memory");
  });

  test("a kept file is read back in pieces small enough for a link's lane, which join to the whole file", async () => {
    const { files, world, take } = await opened();
    const big = `<!doctype html><body>${"<p>Juniper row</p>".repeat(20_000)}</body>`;
    await world.files.writeAtomic(`${FOLDER}/big.html`, encoder.encode(big));
    const taken = await take(FOLDER, {
      kind: "file",
      file: "big.html",
      width: 1280,
      height: 800,
    });
    if (taken.kind !== "kept") throw new Error("big.html was not kept");

    const pieces: string[] = [];
    let at = 0;
    for (;;) {
      const piece = await files.piece(taken.body.hash, at);
      if (piece.kind !== "piece") throw new Error(piece.why);
      expect(
        Buffer.from(piece.piece.data, "base64").length,
      ).toBeLessThanOrEqual(PAGE_PIECE_BYTES);
      pieces.push(piece.piece.data);
      at += Buffer.from(piece.piece.data, "base64").length;
      if (at >= piece.piece.total) break;
    }

    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.map(decoded).join("")).toBe(big);
  });

  test("a piece of a copy Tend does not keep, or past its end, is refused", async () => {
    const { files, take } = await opened();
    const taken = await take(FOLDER, {
      kind: "file",
      file: "designs/sidebar.html",
      width: 1280,
      height: 800,
    });
    if (taken.kind !== "kept") throw new Error("not kept");

    expect((await files.piece("0".repeat(64), 0)).kind).toBe("refused");
    expect((await files.piece("../../etc", 0)).kind).toBe("refused");
    expect(
      (await files.piece(taken.body.hash, taken.body.bytes + 1)).kind,
    ).toBe("refused");
  });

  test("a sweep removes every kept copy no page names, and keeps the rest", async () => {
    const { files, world, take } = await opened();
    await world.files.writeAtomic(
      `${FOLDER}/other.html`,
      encoder.encode("<p>Larch</p>"),
    );
    const kept = await take(FOLDER, {
      kind: "file",
      file: "designs/sidebar.html",
      width: 1280,
      height: 800,
    });
    const dropped = await take(FOLDER, {
      kind: "file",
      file: "other.html",
      width: 1280,
      height: 800,
    });
    if (kept.kind !== "kept" || dropped.kind !== "kept")
      throw new Error("not kept");

    await files.sweep(new Set([kept.body.hash]));

    expect(await world.files.list(KEPT)).toEqual([
      `${KEPT}/${kept.body.hash}.html`,
    ]);
  });
});

describe("drawing pages from files at the same time", () => {
  test("two Tendies drawing at once each keep their copy: a sweep after one draw never takes a copy the other is about to name", async () => {
    const { files, world } = await opened();
    await world.files.writeAtomic(
      `${FOLDER}/other.html`,
      encoder.encode("<p>Larch</p>"),
    );
    const named = new Set<string>();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const drawing = (wait: Promise<void>) => async (body: { hash: string }) => {
      await wait;
      named.add(body.hash);
      return "drawn";
    };

    const first = files.drawFrom(
      FOLDER,
      { kind: "file", file: "designs/sidebar.html", width: 1280, height: 800 },
      drawing(held),
      () => named,
    );
    const second = files.drawFrom(
      FOLDER,
      { kind: "file", file: "other.html", width: 1280, height: 800 },
      drawing(Promise.resolve()),
      () => named,
    );
    for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
    release();
    const answers = await Promise.all([first, second]);

    expect(answers).toEqual([
      { kind: "drawn", answer: "drawn", outside: [] },
      { kind: "drawn", answer: "drawn", outside: [] },
    ]);
    expect((await world.files.list(KEPT)).length).toBe(2);
  });

  test("a file that is refused draws nothing and keeps nothing", async () => {
    const { files, world } = await opened();
    const drawn: string[] = [];

    const answer = await files.drawFrom(
      FOLDER,
      { kind: "file", file: "gone.html", width: 1280, height: 800 },
      async (body) => {
        drawn.push(body.hash);
        return "drawn";
      },
      () => new Set(),
    );

    expect(answer.kind).toBe("refused");
    expect(drawn).toEqual([]);
    expect(await world.files.kind(KEPT)).toEqual({ kind: "missing" });
  });
});

describe("a file that is not one plain file inside the folder when it is read", () => {
  const readSeeing = async (
    seen: Exclude<RegularRead, { readonly kind: "read" }>,
  ): Promise<string> => {
    const { world } = await opened();
    const files = pageFiles(
      {
        files: { ...world.files, readRegular: async () => seen },
        digest: sha256,
      },
      KEPT,
      REPORT,
    );
    const drawn = await files.drawFrom(
      FOLDER,
      { kind: "file", file: "designs/sidebar.html", width: 800, height: 600 },
      async () => "drawn",
      () => new Set(),
    );
    expect(await world.files.kind(KEPT)).toEqual({ kind: "missing" });
    return drawn.kind === "refused" ? drawn.why : "drawn";
  };

  test("turned into a link between the check and the read is refused, and nothing is kept", async () => {
    expect(await readSeeing({ kind: "link" })).toContain(
      "turned into a link as Tend read it",
    );
  });

  test("with a second name elsewhere, or not a regular file, is refused, and nothing is kept", async () => {
    expect([
      await readSeeing({ kind: "named twice" }),
      await readSeeing({ kind: "special" }),
    ]).toEqual([
      "designs/sidebar.html has a second name elsewhere, so Tend cannot tell it is only in your folder: draw a page from a copy of it",
      "designs/sidebar.html is not a regular file: draw a page from an .html file",
    ]);
  });
});

describe("a sweep that fails", () => {
  test("is reported and the draw still answers", async () => {
    const { world } = await opened();
    reported.length = 0;
    const files = pageFiles(
      {
        files: {
          ...world.files,
          list: async () => {
            throw new Error("the disk went away");
          },
        },
        digest: sha256,
      },
      KEPT,
      REPORT,
    );
    const drawn = await files.drawFrom(
      FOLDER,
      { kind: "file", file: "designs/sidebar.html", width: 800, height: 600 },
      async () => "drawn",
      () => new Set(),
    );
    expect([drawn, reported]).toEqual([
      { kind: "drawn", answer: "drawn", outside: [] },
      ["sweeping page files no page names"],
    ]);
  });
});

test("a file that asks for addresses outside it is still drawn, and the draw names them, since none of them ever loads", async () => {
  const { world, files } = await opened();
  await world.files.writeAtomic(
    `${FOLDER}/fonts.html`,
    encoder.encode(
      `<link rel="stylesheet" href="https://fonts.example/juniper.css"><img src="logo.png"><img src="data:image/png;base64,AA">`,
    ),
  );
  const drawn = await files.drawFrom(
    FOLDER,
    { kind: "file", file: "fonts.html", width: 800, height: 600 },
    async () => "drawn",
    () => new Set(),
  );
  expect(drawn).toEqual({
    kind: "drawn",
    answer: "drawn",
    outside: ["https://fonts.example/juniper.css", "logo.png"],
  });
});
