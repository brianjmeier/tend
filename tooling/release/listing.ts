import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import notes from "./app-store-notes.json";

const shipped = resolve(import.meta.dir, "../../native/store");

type Rule = { limit: number; unit: "characters" | "bytes" } | "url";
type Files<Field extends string> = Record<Field, readonly [string, Rule]>;
type Texts<Field extends string> = Partial<Record<Field, string>>;
const characters = (limit: number): Rule => ({ limit, unit: "characters" });
const bytes = (limit: number): Rule => ({ limit, unit: "bytes" });

// The names on the left are the store's own. A limit is the one its store
// publishes: Apple counts keywords and review notes in bytes.
// https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information
// https://support.google.com/googleplay/android-developer/answer/9859152
const appStore = {
  version: {
    description: ["ios/en-US/description.txt", characters(4000)],
    keywords: ["ios/en-US/keywords.txt", bytes(100)],
    promotionalText: ["ios/en-US/promotional-text.txt", characters(170)],
    supportUrl: ["ios/en-US/support-url.txt", "url"],
    marketingUrl: ["ios/en-US/marketing-url.txt", "url"],
  },
  app: {
    name: ["ios/en-US/name.txt", characters(30)],
    subtitle: ["ios/en-US/subtitle.txt", characters(30)],
    privacyPolicyUrl: ["ios/en-US/privacy-policy-url.txt", "url"],
  },
  review: { notes: ["ios/review-notes.txt", bytes(4000)] },
} satisfies Record<string, Files<string>>;
const googlePlay = {
  title: ["android/en-US/title.txt", characters(30)],
  shortDescription: ["android/en-US/short-description.txt", characters(80)],
  fullDescription: ["android/en-US/full-description.txt", characters(4000)],
} satisfies Files<string>;

const checked = (path: string, text: string, rule: Rule) => {
  if (!text) throw new Error(path + " is blank. Remove it to send nothing.");
  if (rule === "url") {
    if (!/^https:\/\/\S+$/.test(text) || !URL.canParse(text))
      throw new Error(path + " needs one whole https URL");
    return text;
  }
  const size =
    rule.unit === "bytes" ? Buffer.byteLength(text) : Array.from(text).length;
  if (size > rule.limit)
    throw new Error(
      `${path} has ${size} ${rule.unit}. Its store takes ${rule.limit}.`,
    );
  return text;
};

// A field whose file is missing is left out, so nothing is sent for it and the
// text the store already holds stays.
const read = <Field extends string>(root: string, files: Files<Field>) => {
  const texts: Texts<Field> = {};
  for (const field in files) {
    const [path, rule] = files[field];
    const file = resolve(root, path);
    if (existsSync(file))
      texts[field] = checked(path, readFileSync(file, "utf8").trim(), rule);
  }
  return texts;
};

// A misspelled name would otherwise send nothing without a word.
const refuseStrays = (root: string, known: readonly string[]) => {
  for (const folder of new Set(known.map((path) => dirname(path)))) {
    if (!existsSync(resolve(root, folder))) continue;
    for (const entry of readdirSync(resolve(root, folder), {
      withFileTypes: true,
    })) {
      const path = folder + "/" + entry.name;
      if (entry.isFile() && !known.includes(path))
        throw new Error(
          `${path} sets no field. The store reads ${known.join(", ")}.`,
        );
    }
  }
};
const pathsOf = (files: Files<string>) =>
  Object.values(files).map(([path]) => path);

export const appStoreListing = (root = shipped) => {
  refuseStrays(root, Object.values(appStore).flatMap(pathsOf));
  return {
    version: read(root, appStore.version),
    app: read(root, appStore.app),
    review: read(root, appStore.review),
  };
};

export const googlePlayListing = (root = shipped) => {
  refuseStrays(root, pathsOf(googlePlay));
  return read(root, googlePlay);
};

// Both stores show the same notes, so they fit Google Play's limit, the shorter
// one. The App Store takes 4000 characters.
// https://support.google.com/googleplay/android-developer/answer/9859348
const NOTES_LIMIT = 500;
export const releaseNotes = (
  version: string,
  written: Record<string, string> = notes,
) => {
  const text =
    written[version] ??
    `This update keeps pairing and conversations compatible with Tend ${version} on your computer. Update both devices to use the same version.`;
  if (!text.trim() || Array.from(text).length > NOTES_LIMIT)
    throw new Error(
      `Release notes for ${version} need 1 to ${NOTES_LIMIT} characters`,
    );
  return text;
};
