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

test("installing a Home that was sent writes the page files its pages name into the pages folder, and nothing under a name Tend does not keep", async () => {
  const { world } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/bench/state", "Home install test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const hash = "c".repeat(64);
  const io = {
    ...world,
    writer,
    conversations: "/bench/conversations",
    pages: "/bench/pages",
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
          { path: `${hash}.html`, bytes: btoa("<p>Juniper</p>") },
          { path: "../escape.html", bytes: btoa("no") },
        ],
        secrets: [],
      },
      async () => {},
    );
    expect([
      new TextDecoder().decode(
        await world.files.read(`/bench/pages/${hash}.html`),
      ),
      await world.files.list("/bench/pages"),
      (await world.files.kind("/bench/escape.html")).kind,
    ]).toEqual(["<p>Juniper</p>", [`/bench/pages/${hash}.html`], "missing"]);
  } finally {
    await writer.close();
  }
});
