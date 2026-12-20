import { newerVersion } from "../../../packages/protocol/src/index";

export type Pin = { readonly path: string; readonly pattern: RegExp };

export const PINS: readonly Pin[] = [
  {
    path: "packages/world/src/install.ts",
    pattern: /^(export const VERSION_PIN = ")([^"]+)(")/m,
  },
  {
    path: "native/shell/Cargo.toml",
    pattern: /^(\[package\]\nname = "tend-window"\nversion = ")([^"]+)(")/m,
  },
  {
    path: "native/shell/Cargo.lock",
    pattern: /^(name = "tend-window"\nversion = ")([^"]+)(")/m,
  },
];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export const isReleaseVersion = (version: string): boolean =>
  SEMVER.test(version);

export const releaseSubject = (version: string): string =>
  `chore(release): tend ${version}`;

export const releaseTag = (version: string): string => `v${version}`;

export const pinnedIn = (pin: Pin, text: string): string | null =>
  pin.pattern.exec(text)?.[2] ?? null;

export const repinned = (
  pin: Pin,
  text: string,
  version: string,
): string | null =>
  pin.pattern.test(text) ? text.replace(pin.pattern, `$1${version}$3`) : null;

const nextPatch = (version: string): string => {
  const [, major, minor, patch] = SEMVER.exec(version)!;
  return `${major}.${minor}.${Number(patch) + 1}`;
};

export type ReleaseVersion =
  | {
      readonly kind: "version";
      readonly version: string;
      readonly bump: boolean;
    }
  | { readonly kind: "refused"; readonly why: string };

export const releaseVersion = (
  current: string,
  published: string | null,
  headSubject: string,
): ReleaseVersion => {
  if (!SEMVER.test(current))
    return {
      kind: "refused",
      why: `${PINS[0]!.path} pins version ${current}, not major.minor.patch`,
    };
  if (published !== null && !SEMVER.test(published))
    return {
      kind: "refused",
      why: `the published manifest holds version ${published}, not major.minor.patch`,
    };
  const ahead = published === null || newerVersion(current, published);
  if (headSubject === releaseSubject(current) && ahead)
    return { kind: "version", version: current, bump: false };
  return {
    kind: "version",
    version: nextPatch(ahead || published === null ? current : published),
    bump: true,
  };
};
