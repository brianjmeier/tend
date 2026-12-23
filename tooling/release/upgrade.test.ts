import { expect, test } from "bun:test";
import {
  baselineRef,
  followingPatch,
  mobileCode,
  nextVersion,
  plan,
  previousAndroidRelease,
  previousRelease,
  publicManifest,
  tagOnMain,
  type Input,
  type ReleaseFeed,
} from "./upgrade";

test("the first rehearsal uses the reviewed snapshot and later ones require published tags", () => {
  expect(baselineRef("v0.0.0", false)).toMatch(/^[a-f0-9]{40}$/);
  expect(() => baselineRef("v0.0.1", false)).toThrow();
  expect(() => baselineRef("v0.0.0", true)).toThrow();
  expect(baselineRef("v0.0.1", true)).toBe("refs/tags/v0.0.1");
});

const sha = "a".repeat(40);
const base = "b".repeat(40);
test("the public series starts at 0.0.1 over the rehearsal only snapshot and keeps native builds increasing", () => {
  const first: Input = {
    current: "0.0.0",
    pinned: Array(3).fill("0.0.1"),
    tag: "v0.0.1",
    sha,
    baseline: base,
    onMain: true,
  };
  const candidate = plan(first);
  expect(candidate).toMatchObject({
    current: "0.0.0",
    version: "0.0.1",
    previous: "2000",
    number: "2001",
    release: true,
    repin: false,
  });
  expect(plan({ ...first, tag: null, onMain: false })).toMatchObject({
    version: "0.0.1",
    repin: false,
    release: false,
  });
  const second = { ...first, current: "0.0.1" };
  expect(plan({ ...second, tag: null, onMain: false })).toMatchObject({
    version: "0.0.2",
    previous: "2001",
    number: "2002",
    release: false,
    repin: true,
  });
  expect(
    plan({ ...second, pinned: Array(3).fill("0.0.2"), tag: "v0.0.2" }),
  ).toMatchObject({
    version: "0.0.2",
    previous: "2001",
    number: "2002",
    release: true,
  });
  expect(
    previousRelease(
      [{ tag_name: "v0.0.1", draft: false, prerelease: false }],
      "v0.0.0",
    ),
  ).toBe("v0.0.1");
  expect(() => plan(second)).toThrow();
  expect(() => plan({ ...first, current: "0.1.78" })).toThrow();
  expect(() =>
    plan({ ...first, pinned: Array(3).fill("0.0.0"), tag: "v0.0.0" }),
  ).toThrow();
  expect(followingPatch(Array(3).fill("0.0.999"), "0.0.999")).toBe("0.1.0");
  expect(mobileCode("2099.998.0")).toBe(2100000000);
  expect(() => mobileCode("2099.998.1")).toThrow();
});

const initial: Input = {
  tag: "v0.2.1",
  current: "0.2.0",
  pinned: ["0.2.1", "0.2.1", "0.2.1"],
  sha,
  onMain: true,
  baseline: base,
};
test("only the exact pinned forward tag on main can request release, including annotated tags resolved to their commits", () => {
  expect(plan(initial)).toMatchObject({
    current: "0.2.0",
    version: "0.2.1",
    release: true,
    baseline: base,
    number: "4001",
  });
  for (const patch of [
    { tag: "v0.2.0" },
    { tag: "v0.02.1" },
    { tag: "v0.2.1-rc" },
    { tag: "v0.2.2" },
    { tag: "v0.2.1\nfoo" },
    { pinned: ["0.2.1"] },
    { pinned: ["0.2.1", "0.2.0", "0.2.1"] },
    { current: "0.3.0" },
    { onMain: false },
    { baseline: sha },
    { baseline: "" },
  ])
    expect(() => plan({ ...initial, ...patch })).toThrow();
});

test("ordinary CI can rehearse the next patch from the same version, without giving the candidate release authority", () => {
  expect(
    plan({
      ...initial,
      tag: null,
      pinned: Array(3).fill("0.2.0"),
      onMain: false,
    }),
  ).toMatchObject({ version: "0.2.1", release: false, repin: true });
  expect(() =>
    plan({
      ...initial,
      current: "0.2.1",
      tag: null,
      pinned: Array(3).fill("0.2.0"),
    }),
  ).toThrow();
});

test("a missing published baseline is allowed only at the explicit bootstrap, never after the first public tag", () => {
  expect(previousRelease([], "v0.1.77")).toBe("v0.1.77");
  const stable = { tag_name: "v0.2.1", draft: false, prerelease: false };
  expect(
    previousRelease(
      [{ ...stable, tag_name: "android-beta-17", prerelease: true }, stable],
      "v0.1.77",
    ),
  ).toBe("v0.2.1");
  expect(
    previousAndroidRelease(
      [
        {
          tag_name: "v0.2.2",
          draft: false,
          prerelease: false,
          assets: [{ name: "Tend-0.2.2-macos-arm64.app.tar.gz" }],
        },
        {
          tag_name: "v0.2.1",
          draft: false,
          prerelease: false,
          assets: [{ name: "Tend-4001.apk" }],
        },
      ],
      "v0.0.0",
    ),
  ).toEqual({ current: "v0.2.1", published: true });
  expect(
    previousAndroidRelease(
      [
        {
          tag_name: "v0.2.2",
          draft: false,
          prerelease: false,
          assets: [{ name: "latest.json" }],
        },
      ],
      "v0.0.0",
    ),
  ).toEqual({ current: "v0.0.0", published: false });
  expect(() =>
    previousRelease([{ ...stable, tag_name: "broken" }], "v0.1.77"),
  ).toThrow();
});

test("all signed architecture downloads name the same release and source commit", () => {
  const mac: ReleaseFeed = {
    version: "0.2.1",
    commit: sha,
    notes: `0.2.1+872.${sha.slice(0, 8)}.123456abcdef`,
    pub_date: "2026-12-10T00:00:00.000Z",
    platforms: {
      "darwin-aarch64": {
        url: `https://github.com/owner/tend/releases/download/candidate-${sha.slice(0, 8)}/Tend-0.2.1-macos-arm64.app.tar.gz`,
        signature: "signature",
      },
    },
  };
  const linux = { "linux-x64": "first", "linux-arm64": "second" };
  const made = publicManifest(mac, "owner/tend", plan(initial), linux);
  expect(Object.keys(made.platforms).sort()).toEqual([
    "darwin-aarch64",
    "linux-aarch64",
    "linux-x86_64",
  ]);
  expect(made.platforms["linux-x86_64"].url).toBe(
    `https://github.com/owner/tend/releases/download/candidate-${sha.slice(0, 8)}/Tend-0.2.1-linux-x64.tar.gz`,
  );
  expect(() =>
    publicManifest(mac, "owner/tend", plan(initial), {
      ...linux,
      "linux-arm64": "",
    }),
  ).toThrow();
  expect(() =>
    publicManifest(
      { ...mac, commit: base },
      "owner/tend",
      plan(initial),
      linux,
    ),
  ).toThrow();
  expect(() =>
    publicManifest(mac, "owner/another", plan(initial), linux),
  ).toThrow();
});

test("only consistent candidate pins advance to a disposable next build", () => {
  expect(followingPatch(["0.1.78", "0.1.78", "0.1.78"], "0.1.78")).toBe(
    "0.1.79",
  );
  expect(followingPatch(["0.1.999", "0.1.999", "0.1.999"], "0.1.999")).toBe(
    "0.2.0",
  );
  for (const pins of [
    ["0.1.78"],
    ["0.1.78", "0.1.78", "0.1.79"],
    ["0.1.77", "0.1.77", "0.1.77"],
  ]) {
    expect(() => followingPatch(pins, "0.1.78")).toThrow();
  }
});

test("a release tag must name its commit, which may sit below main's tip so landing during delivery spends nothing", () => {
  const TAGGED = "c".repeat(40);
  const TIP = "d".repeat(40);
  const refs = (tagAt: string, onMain: boolean, toolingMoved: boolean) => ({
    commitOf: (ref: string) =>
      ref === "refs/tags/v0.2.1^{commit}" ? tagAt : "none",
    contains: (ancestor: string, ref: string) =>
      onMain && ancestor === TAGGED && ref === "origin/main",
    same: (one: string, other: string, paths: readonly string[]) =>
      !toolingMoved &&
      one === TAGGED &&
      other === TIP &&
      paths.join() ===
        ".github/workflows/update.yml,.github/workflows/mobile-release.yml,.github/workflows/ci.yml,.github/workflows/phone-beta.yml,tooling/release",
  });
  expect(() =>
    tagOnMain(refs(TAGGED, true, false), "v0.2.1", TAGGED, TIP),
  ).not.toThrow();
  expect(() =>
    tagOnMain(refs(TAGGED, false, false), "v0.2.1", TAGGED, TIP),
  ).toThrow("on main");
  expect(() =>
    tagOnMain(refs(base, true, false), "v0.2.1", TAGGED, TIP),
  ).toThrow();
  expect(() =>
    tagOnMain(refs(TAGGED, true, true), "v0.2.1", TAGGED, TIP),
  ).toThrow(
    ".github/workflows/update.yml, .github/workflows/mobile-release.yml, .github/workflows/ci.yml, .github/workflows/phone-beta.yml, tooling/release changed on main after v0.2.1",
  );
  expect(nextVersion("0.0.11")).toBe("0.0.12");
  expect(nextVersion("0.0.999")).toBe("0.1.0");
});
