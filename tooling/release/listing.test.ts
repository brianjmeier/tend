import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import notes from "./app-store-notes.json";
import { appStoreListing, googlePlayListing, releaseNotes } from "./listing";

const within = <T>(files: Record<string, string>, run: (root: string) => T) => {
  const root = mkdtempSync(join(tmpdir(), "tend-listing-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
const appStore = (files: Record<string, string>) =>
  within(files, appStoreListing);
const play = (files: Record<string, string>) =>
  within(files, googlePlayListing);

// Each store's own published limit, where the store has one.
const limits = [
  [appStore, "ios/en-US/name.txt", 30, "characters"],
  [appStore, "ios/en-US/subtitle.txt", 30, "characters"],
  [appStore, "ios/en-US/description.txt", 4000, "characters"],
  [appStore, "ios/en-US/promotional-text.txt", 170, "characters"],
  [appStore, "ios/en-US/keywords.txt", 100, "bytes"],
  [appStore, "ios/review-notes.txt", 4000, "bytes"],
  [play, "android/en-US/title.txt", 30, "characters"],
  [play, "android/en-US/short-description.txt", 80, "characters"],
  [play, "android/en-US/full-description.txt", 4000, "characters"],
] as const;

test("every listing field is held to its store's own limit, in the unit that store counts", () => {
  for (const [read, path, limit, unit] of limits) {
    const longest =
      unit === "bytes" ? "é".repeat(limit / 2) : "é".repeat(limit);
    expect(JSON.stringify(read({ [path]: longest + "\n" }))).toContain(longest);
    expect(() => read({ [path]: longest + "e" })).toThrow(
      `${path} has ${limit + 1} ${unit}. Its store takes ${limit}`,
    );
  }
});

test("each file sets one named field, and a missing file sets none", () => {
  expect(appStore({})).toEqual({ version: {}, app: {}, review: {} });
  expect(play({})).toEqual({});
  expect(
    appStore({
      "ios/en-US/name.txt": "A name\n",
      "ios/en-US/subtitle.txt": "A subtitle",
      "ios/en-US/privacy-policy-url.txt": "https://tend.example/privacy\n",
      "ios/en-US/description.txt": "First line\n\nSecond line\n",
      "ios/en-US/keywords.txt": "one,two",
      "ios/en-US/promotional-text.txt": "Now",
      "ios/en-US/support-url.txt": "https://tend.example/support",
      "ios/en-US/marketing-url.txt": "https://tend.example",
      "ios/review-notes.txt": "Watch the video.",
      "ios/screenshots/iphone/01.png": "",
    }),
  ).toEqual({
    version: {
      description: "First line\n\nSecond line",
      keywords: "one,two",
      promotionalText: "Now",
      supportUrl: "https://tend.example/support",
      marketingUrl: "https://tend.example",
    },
    app: {
      name: "A name",
      subtitle: "A subtitle",
      privacyPolicyUrl: "https://tend.example/privacy",
    },
    review: { notes: "Watch the video." },
  });
  expect(
    play({
      "android/en-US/title.txt": "A title",
      "android/en-US/short-description.txt": "Short",
      "android/en-US/full-description.txt": "Full",
    }),
  ).toEqual({
    title: "A title",
    shortDescription: "Short",
    fullDescription: "Full",
  });
});

test("a blank file, a partial URL and a file no store reads are refused by name", () => {
  expect(() => appStore({ "ios/en-US/subtitle.txt": " \n" })).toThrow(
    "ios/en-US/subtitle.txt is blank",
  );
  for (const url of ["tend.example", "http://tend.example", "two https://a.b"])
    expect(() => appStore({ "ios/en-US/support-url.txt": url })).toThrow(
      "ios/en-US/support-url.txt needs one whole https URL",
    );
  for (const stray of ["ios/en-US/promo.txt", "ios/contact.txt"])
    expect(() => appStore({ [stray]: "text" })).toThrow(
      `${stray} sets no field`,
    );
  expect(() => play({ "android/en-US/name.txt": "text" })).toThrow(
    "android/en-US/name.txt sets no field",
  );
});

test("the listing and release notes in the repository fit both stores", () => {
  appStoreListing();
  googlePlayListing();
  for (const version of [...Object.keys(notes), "999.999.999"])
    expect(Array.from(releaseNotes(version)).length).toBeLessThanOrEqual(500);
  expect(releaseNotes("0.0.17")).toContain("Wi-Fi");
  expect(releaseNotes("0.2.0")).toContain("0.2.0");
  expect(releaseNotes("1.0.0", { "1.0.0": "n".repeat(500) })).toHaveLength(500);
  for (const text of ["", " ", "n".repeat(501)])
    expect(() => releaseNotes("1.0.0", { "1.0.0": text })).toThrow(
      "Release notes for 1.0.0",
    );
});
