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

export const releaseTag = (version: string): string => `v${version}`;

export const pinnedIn = (pin: Pin, text: string): string | null =>
  pin.pattern.exec(text)?.[2] ?? null;

export const repinned = (
  pin: Pin,
  text: string,
  version: string,
): string | null =>
  pin.pattern.test(text) ? text.replace(pin.pattern, `$1${version}$3`) : null;
