import { expect, test } from "bun:test";
import {
  baselineRef,
  followingPatch,
  mobileCode,
  nextVersion,
  oldestCandidate,
  plan,
  previousAndroidRelease,
  previousRelease,
  publicManifest,
  phoneNumberOf,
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
    release: true,
    commits: 871,
    previous: 2000,
    sha,
    baseline: base,
    onMain: true,
  };
  const candidate = plan(first);
  expect(candidate).toMatchObject({
    current: "0.0.0",
    version: "0.0.1",
    previous: "2000",
    number: "10871",
    release: true,
    repin: false,
  });
  expect(plan({ ...first, release: false, onMain: false })).toMatchObject({
    version: "0.0.1",
    repin: false,
    release: false,
  });
  const second = { ...first, current: "0.0.1", previous: 10871, commits: 872 };
  expect(plan({ ...second, release: false, onMain: false })).toMatchObject({
    version: "0.0.2",
    previous: "10871",
    number: "10872",
    release: false,
    repin: true,
  });
  expect(plan({ ...second, pinned: Array(3).fill("0.0.2") })).toMatchObject({
    version: "0.0.2",
    previous: "10871",
    number: "10872",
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
  expect(() => plan({ ...first, pinned: Array(3).fill("0.0.0") })).toThrow();
  expect(followingPatch(Array(3).fill("0.0.999"), "0.0.999")).toBe("0.1.0");
  expect(mobileCode("2099.998.0")).toBe(2100000000);
  expect(() => mobileCode("2099.998.1")).toThrow();
});

const initial: Input = {
  release: true,
  commits: 900,
  previous: 4000,
  current: "0.2.0",
  pinned: ["0.2.1", "0.2.1", "0.2.1"],
  sha,
  onMain: true,
  baseline: base,
};
test("only a new commit on main, pinned above the released version, becomes a candidate", () => {
  expect(plan(initial)).toMatchObject({
    current: "0.2.0",
    version: "0.2.1",
    release: true,
    baseline: base,
    number: "10900",
  });
  for (const patch of [
    { commits: 0 },
    { commits: Number.NaN },
    { previous: 10900 },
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
      release: false,
      pinned: Array(3).fill("0.2.0"),
      onMain: false,
    }),
  ).toMatchObject({ version: "0.2.1", release: false, repin: true });
  expect(() =>
    plan({
      ...initial,
      current: "0.2.1",
      release: false,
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

test("phone numbers grow with main and stay above every number a version gave", () => {
  const apk = (tag_name: string, name: string) => ({
    tag_name,
    draft: false,
    prerelease: false,
    assets: [{ name }],
  });
  const releases = [
    apk("v0.0.26", "Tend-10872.apk"),
    apk("v0.0.25", "Tend-2025.apk"),
  ];
  expect(phoneNumberOf(releases, "v0.0.26")).toBe(10872);
  expect(phoneNumberOf(releases, "v0.0.25")).toBe(2025);
  expect(phoneNumberOf([], "v0.0.24")).toBe(2024);
  expect(nextVersion("0.0.11")).toBe("0.0.12");
  expect(nextVersion("0.0.999")).toBe("0.1.0");
});

test("the second start is the oldest candidate still offered that came after the latest release", () => {
  const candidate = (sha8: string, commits: number | null, more = {}) => ({
    tag_name: `candidate-${sha8}`,
    name:
      commits === null ? null : `Candidate ${sha8}, commit ${commits} on main`,
    draft: false,
    prerelease: true,
    ...more,
  });
  const releases = [
    { tag_name: "v0.0.25", draft: false, prerelease: false },
    candidate("aaaaaaaa", 872),
    candidate("bbbbbbbb", 880),
    candidate("cccccccc", 905),
    candidate("dddddddd", 890),
    candidate("eeeeeeee", 860, { draft: true }),
    candidate("ffffffff", null),
    {
      tag_name: "candidate-nothex!",
      name: "Candidate nothex!, commit 875 on main",
      draft: false,
      prerelease: true,
    },
  ];
  expect(oldestCandidate(releases, 872)).toBe("candidate-bbbbbbbb");
  expect(oldestCandidate(releases, 0)).toBe("candidate-aaaaaaaa");
  expect(oldestCandidate(releases, 905)).toBeNull();
  expect(oldestCandidate([], 0)).toBeNull();
});
