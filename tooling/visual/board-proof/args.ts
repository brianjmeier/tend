/** The proof script's plain data: its arguments, the three profiles, the
 *  video's size and where Chromium is. Pure, so `board-proof.test.ts` holds
 *  each to its word without a browser. */

export type ProfileName = "desk" | "ipad-land" | "ipad-port"

export type Profile = {
  readonly name: ProfileName
  readonly viewport: { readonly width: number; readonly height: number }
  /** A finger and a pen (CDP) on the iPad profiles; a mouse on the desk. */
  readonly hasTouch: boolean
  readonly isMobile: boolean
}

/** Desk 1440×1000 with a mouse; iPad landscape 1366×1024 and portrait
 *  1024×1366 with `hasTouch` and `isMobile`, as the 2026-09-23 audit ran. */
export const PROFILES: readonly Profile[] = [
  { name: "desk", viewport: { width: 1440, height: 1000 }, hasTouch: false, isMobile: false },
  { name: "ipad-land", viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: true },
  { name: "ipad-port", viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: true },
]

export const profileNamed = (name: string): Profile | undefined => PROFILES.find((profile) => profile.name === name)

export type ProofArgs = {
  readonly scenario: string
  /** The profiles to play, in order; every profile the scenario lists when `--profile` is absent. */
  readonly profiles: readonly ProfileName[] | "all"
  /** `vite build` + `vite preview` instead of the dev server. */
  readonly prod: boolean
  /** A server already serving the harness (`--base http://127.0.0.1:5173`); the script starts none. */
  readonly base: string | undefined
}

export const USAGE =
  "usage: bun tooling/visual/board-proof.mjs --scenario <name> [--profile desk|ipad-land|ipad-port]... [--prod] [--base <url>]"

/** The arguments after `bun tooling/visual/board-proof.mjs`, or the reason they do not stand. */
export const parseArgs = (argv: readonly string[]): ProofArgs | { readonly error: string } => {
  let scenario: string | undefined
  const profiles: ProfileName[] = []
  let prod = false
  let base: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    const value = (): string | { readonly error: string } => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith("--")) return { error: `${arg} takes a value\n${USAGE}` }
      index += 1
      return next
    }
    if (arg === "--scenario") {
      const got = value()
      if (typeof got !== "string") return got
      scenario = got
    } else if (arg === "--profile") {
      const got = value()
      if (typeof got !== "string") return got
      const profile = profileNamed(got)
      if (profile === undefined) return { error: `no profile named ${got}; the profiles are ${PROFILES.map((p) => p.name).join(", ")}` }
      profiles.push(profile.name)
    } else if (arg === "--prod") prod = true
    else if (arg === "--base") {
      const got = value()
      if (typeof got !== "string") return got
      base = got
    } else return { error: `unknown argument ${arg}\n${USAGE}` }
  }
  if (scenario === undefined) return { error: `--scenario is required\n${USAGE}` }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(scenario)) return { error: `a scenario is named in lower-case letters, digits and dashes, not ${scenario}` }
  if (prod && base !== undefined) return { error: "--prod builds and serves the harness itself; it cannot take --base" }
  return { scenario, profiles: profiles.length === 0 ? "all" : profiles, prod, base }
}

/** The recording's frame: the viewport scaled to at most 1080 px wide (the
 *  audit's evidence size), both sides even for the encoder. */
export const videoSize = (viewport: { readonly width: number; readonly height: number }): { readonly width: number; readonly height: number } => {
  const scale = Math.min(1, 1080 / viewport.width)
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
  return { width: even(viewport.width), height: even(viewport.height) }
}

/** The Chromium Playwright downloaded, found in a browsers directory's
 *  listing (`/opt/pw-browsers`): the newest `chromium-<revision>`. The
 *  script never installs one; `null` says none is there. */
export const findChromium = (root: string, entries: readonly string[]): string | null => {
  const revisions = entries
    .map((entry) => /^chromium-(\d+)$/.exec(entry))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ entry: match[0], revision: Number(match[1]) }))
    .sort((a, b) => b.revision - a.revision)
  const newest = revisions[0]
  return newest === undefined ? null : `${root}/${newest.entry}/chrome-linux/chrome`
}
