import { expect, test } from "bun:test";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { TendyId } from "../../../../packages/protocol/src/index";
import { HOME_INSTALL, installHome, recoverHomeInstall } from "./home-install";

test("recovery ignores staging manifests and refuses invalid journal IDs before touching any folder", async () => {
  const { world } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/bench/state", "Home install test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const conversations = "/bench/conversations";
  const digest = new Bun.CryptoHasher("sha256").digest("hex");
  const io = {
    ...world,
    writer,
    conversations,
    pages: "/bench/pages",
    holdingPages: <T>(work: () => Promise<T>): Promise<T> => work(),
    report: () => {},
  };
  try {
    const foreign = "/bench/private";
    const candidate = conversations + "/t-candidate";
    await world.files.createDirAll(foreign);
    await world.files.createDirAll(candidate);
    const note = conversations + "/.moving-untrusted/manifest.json";
    await world.files.writePrivate(
      note,
      new TextEncoder().encode(JSON.stringify([{ id: "../private", digest }])),
    );
    await recoverHomeInstall(io);
    expect((await world.files.kind(note)).kind).toBe("file");
    for (const id of [
      "t-x/../../private",
      "t-../private",
      "/bench/private",
      "t-x\\..\\private",
      "t-x\0",
    ]) {
      await writer.commit(
        () =>
          new Map([
            [
              HOME_INSTALL,
              [
                { id: "t-candidate", digest },
                { id, digest },
              ],
            ],
          ]),
      );
      await expect(recoverHomeInstall(io)).rejects.toThrow("Unrecognized");
      expect((await world.files.kind(foreign)).kind).toBe("folder");
      expect((await world.files.kind(candidate)).kind).toBe("folder");
    }
  } finally {
    await writer.close();
  }
});

test("installing a Home that was sent writes the page files its pages name into the pages folder while the sweep is held, and nothing under a name Tend does not keep or whose bytes are not its hash", async () => {
  const { world } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/bench/state", "Home install test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const page = "<p>Juniper</p>";
  const hash = new Bun.CryptoHasher("sha256").update(page).digest("hex");
  const held: string[] = [];
  let holding = false;
  const io = {
    ...world,
    writer,
    conversations: "/bench/conversations",
    pages: "/bench/pages",
    holdingPages: async <T>(work: () => Promise<T>): Promise<T> => {
      holding = true;
      try {
        return await work();
      } finally {
        holding = false;
      }
    },
    report: () => {},
  };
  const home = TendyId.spelled("t-fern");
  try {
    await installHome(
      io,
      home,
      {
        gardens: [],
        record: { id: home, name: "Fern" },
        from: "the shed",
        at: { epoch: 1, by: "the shed", generation: 1 },
        parts: [],
        files: [],
        pages: [
          { path: `${hash}.html`, bytes: btoa(page) },
          { path: `${"e".repeat(64)}.html`, bytes: btoa("<p>forged</p>") },
          { path: "../escape.html", bytes: btoa("no") },
        ],
        secrets: [],
      },
      async () => {
        held.push(
          holding &&
            (await world.files.kind(`/bench/pages/${hash}.html`)).kind ===
              "file"
            ? "committed while held, after the page was written"
            : "committed unheld",
        );
      },
    );
    expect([
      new TextDecoder().decode(
        await world.files.read(`/bench/pages/${hash}.html`),
      ),
      await world.files.list("/bench/pages"),
      (await world.files.kind("/bench/escape.html")).kind,
      held,
    ]).toEqual([
      page,
      [`/bench/pages/${hash}.html`],
      "missing",
      ["committed while held, after the page was written"],
    ]);
  } finally {
    await writer.close();
  }
});
