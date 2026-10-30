import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readFile, readlink, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import {
  openAgentAccounts,
  CHECKING_START_OVER_MS,
  redactedSignInOutput,
  SIGN_IN_DEADLINE_MS,
  type AgentAccounts,
  type SignInSpawn,
} from "./agent-accounts"
import { driven, manualTimers, type ManualTimers } from "./test-support/manual-timers"
import type { Clock } from "../runtime/timers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { writeOwnerFile } from "../state/owner-file"
import type { Report } from "../runtime/report"

const temporary = temporaryDirectories()

const CLAUDE_URL = "https://claude.ai/oauth/authorize?code=true&state=abc"
const CODEX_URL = "https://auth.openai.com/codex/device"

const CLAUDE_SCRIPT = `#!/bin/sh
[ "$1 $2" = "auth login" ] || { echo "unexpected: $*" >&2; exit 64; }
printf 'Opening browser to sign in\\n\\033[1mBrowser did not open? Use the url below to sign in:\\033[0m\\n${CLAUDE_URL}\\n\\nPaste code here if prompted > '
IFS= read -r code
if [ "$code" = "good-code" ]; then echo '{}' > "\${CLAUDE_CONFIG_DIR:-$OWN_HOME}/.credentials.json"; echo "Login successful."; exit 0; fi
echo "Invalid code: $code" >&2
exit 1
`

const CODEX_SCRIPT = `#!/bin/sh
[ "$1 $2" = "login --device-auth" ] || { echo "unexpected: $*" >&2; exit 64; }
printf 'Follow these steps to sign in:\\n\\n1. Open this link in your browser\\n   ${CODEX_URL}\\n\\n2. Enter this one-time code (expires in 15 minutes)\\n   ABCD-12345\\n'
while [ ! -f "$TRIGGER" ]; do sleep 0.02; done
echo '{}' > "$CODEX_HOME/auth.json"
echo "Successfully logged in"
`

const STUCK_CLAUDE_SCRIPT = `#!/bin/sh
printf '${CLAUDE_URL}\\n'
exec sleep 600
`

let runtime: DaemonRuntime
let root: string
let stateDirectory: string
let fakeBin: string
let primaryCodexHome: string
let trigger: string

beforeEach(async () => {
  runtime = createDaemonRuntime()
  root = await temporary.create("tend-accounts-")
  stateDirectory = join(root, "state")
  fakeBin = join(root, "bin")
  primaryCodexHome = join(root, "home", ".codex")
  trigger = join(root, "go")
  await mkdir(stateDirectory, { recursive: true })
  await mkdir(fakeBin, { recursive: true })
  await mkdir(join(primaryCodexHome, "sessions"), { recursive: true })
})

afterEach(async () => {
  try {
    await runtime.dispose()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const installFake = async (name: string, source: string): Promise<void> => {
  const path = join(fakeBin, name)
  await writeFile(path, source)
  await chmod(path, 0o755)
}

const OPENED = testClock({ startsAt: 0 })

const ownerWrite = (path: string, contents: string): Promise<void> => writeOwnerFile(path, contents, 0o600)

const open = (options: { extra?: Record<string, string>; timers?: ManualTimers; path?: string; clock?: Pick<Clock, "now">; spawn?: SignInSpawn; writeRegistry?: (path: string, contents: string) => Promise<void>; report?: Report } = {}): Promise<AgentAccounts> =>
  openAgentAccounts({
    spawn: options.spawn ?? ((argv, options) => Bun.spawn(argv, options)),
    writeRegistry: options.writeRegistry ?? ownerWrite,
    ...(options.report === undefined ? {} : { report: options.report }),
    randomId: testIds(0),
    stateDirectory,
    scope: runtime.scope("services"),
    launchEnvironment: launchEnvironmentOf({
      PATH: options.path ?? `${fakeBin}:/bin:/usr/bin`,
      HOME: join(root, "home"),
      TRIGGER: trigger,
      ...options.extra,
    }),
    timers: options.timers?.timers ?? testClock({ startsAt: 0 }).timers,
    clock: options.clock ?? OPENED,
  })

describe("the account registry", () => {
  test("lists each program's own home first, and never lets it be removed", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")

    expect(await accounts.list()).toEqual([
      { program: "claude-code", name: "own", state: "own", availability: [] },
      { program: "claude-code", name: "work", state: "signed-out", availability: [] },
      { program: "codex", name: "own", state: "own", availability: [] },
      { program: "pi", name: "own", state: "own", availability: [] },
    ])
    await expect(accounts.remove("claude-code", "own")).rejects.toThrow("cannot be removed")
    await expect(accounts.add("codex", "own")).rejects.toThrow("cannot be added")
  })

  test("refuses a program without accounts, a malformed name and a duplicate", async () => {
    const accounts = await open()
    await accounts.add("codex", "work")

    await expect(accounts.add("opencode", "work")).rejects.toThrow("has no accounts")
    await expect(accounts.add("codex", "has space")).rejects.toThrow("letters, digits")
    await expect(accounts.add("codex", "work")).rejects.toThrow("already exists")
  })

  test("keeps its accounts across a restart, in a private file", async () => {
    const first = await open()
    await first.add("claude-code", "work")
    await first.add("codex", "personal")

    const reopened = await open()

    expect((await reopened.list()).map((row) => `${row.program}/${row.name}`)).toEqual([
      "claude-code/own", "claude-code/work", "codex/own", "codex/personal", "pi/own",
    ])
    expect((await stat(join(stateDirectory, "accounts-v1.json"))).mode & 0o777).toBe(0o600)
    expect((await stat(join(stateDirectory, "accounts", "codex", "personal"))).mode & 0o777).toBe(0o700)
  })

  test("an add whose registry write fails answers the failure and keeps nothing, so the next add is not a duplicate", async () => {
    let failing = true
    const accounts = await open({ writeRegistry: async (path, contents) => {
      if (failing) throw new Error("the disk is full")
      await ownerWrite(path, contents)
    } })

    await expect(accounts.add("claude-code", "personal")).rejects.toThrow("the disk is full")
    expect((await accounts.list()).map((row) => `${row.program}/${row.name}`)).not.toContain("claude-code/personal")
    expect(accounts.has("claude-code", "personal")).toBe(false)

    failing = false
    await accounts.add("claude-code", "personal")
    expect(accounts.has("claude-code", "personal")).toBe(true)
    expect((await (await open()).list()).map((row) => `${row.program}/${row.name}`)).toContain("claude-code/personal")
  })

  test("a remove whose registry write fails keeps the account", async () => {
    let failing = false
    const accounts = await open({ writeRegistry: async (path, contents) => {
      if (failing) throw new Error("the disk is full")
      await ownerWrite(path, contents)
    } })
    await accounts.add("codex", "work")
    const revision = accounts.revision()

    failing = true
    await expect(accounts.remove("codex", "work")).rejects.toThrow("the disk is full")
    expect(accounts.has("codex", "work")).toBe(true)
    expect(accounts.revision()).toBe(revision)
    expect((await stat(join(stateDirectory, "accounts", "codex", "work"))).isDirectory()).toBe(true)
  })

  test("each add and remove that lands moves the revision", async () => {
    const accounts = await open()
    const opened = accounts.revision()
    await accounts.add("pi", "tend-base")
    expect(accounts.revision()).toBe(opened + 1)
    await accounts.remove("pi", "tend-base")
    expect(accounts.revision()).toBe(opened + 2)
  })

  test("at open, a home folder with no record is reported once, by program and name", async () => {
    await (await open()).add("claude-code", "work")
    await mkdir(join(stateDirectory, "accounts", "claude-code", "personal"), { recursive: true })
    const reported: string[] = []

    await open({ report: (...parts) => { reported.push(parts.map(String).join(" ")) } })

    expect(reported).toEqual(["[tend] account folder without a record: claude-code/personal; re-add it"])
  })

  test("refuses to open over a registry it cannot read rather than forgetting its accounts", async () => {
    await writeFile(join(stateDirectory, "accounts-v1.json"), JSON.stringify({ accounts: [{ program: "pi" }], exhaustion: [] }))

    await expect(open()).rejects.toThrow("not in the expected shape")
  })
})

describe("the env overlay", () => {
  test("is empty for the own home and names the account's home otherwise", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.add("codex", "work")

    expect(accounts.overlayOf("claude-code")).toEqual({})
    expect(accounts.overlayOf("pi", "own")).toEqual({})
    expect(accounts.overlayOf("claude-code", "work")).toEqual({
      CLAUDE_CONFIG_DIR: join(stateDirectory, "accounts", "claude-code", "work"),
    })
    expect(accounts.overlayOf("codex", "work")).toEqual({
      CODEX_HOME: join(stateDirectory, "accounts", "codex", "work"),
    })
    expect(() => accounts.overlayOf("codex", "missing")).toThrow("No Codex account is named")
  })

  test("a Claude account is signed in once its home holds credentials, and unknown when only the Keychain could", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.add("claude-code", "mac")
    await writeFile(join(stateDirectory, "accounts", "claude-code", "work", ".credentials.json"), "{}")
    await writeFile(join(stateDirectory, "accounts", "claude-code", "mac", ".claude.json"), JSON.stringify({ oauthAccount: {} }))

    const states = (await accounts.list()).map((row) => `${row.name}:${row.state}`)

    expect(states).toContain("work:signed-in")
    expect(states).toContain("mac:unknown")
  })
})

describe("a Pi key tag", () => {
  test("is a credential by its name alone: Pi on it launches with LITELLM_KEY_TAG and nothing else", async () => {
    const accounts = await open()
    await accounts.add("pi", "tend-prs")

    expect(accounts.overlayOf("pi", "tend-prs")).toEqual({ LITELLM_KEY_TAG: "tend-prs" })
    expect(accounts.overlayOf("pi")).toEqual({})
    expect((await accounts.list()).filter((row) => row.program === "pi")).toEqual([
      { program: "pi", name: "own", state: "own", availability: [] },
      { program: "pi", name: "tend-prs", state: "tag", availability: [] },
    ])
    expect(await Bun.file(join(stateDirectory, "accounts", "pi", "tend-prs")).exists()).toBe(false)
    expect(accounts.sharesThreads("pi")).toBe(false)
    await expect(accounts.beginSignIn("pi", "tend-prs")).rejects.toThrow("needs no sign-in")
    expect(() => accounts.overlayOf("pi", "missing")).toThrow("No Pi key tag is named")
  })

  test("survives a restart and is gone once removed", async () => {
    const first = await open()
    await first.add("pi", "tend-base")
    const reopened = await open()
    expect(reopened.overlayOf("pi", "tend-base")).toEqual({ LITELLM_KEY_TAG: "tend-base" })

    await reopened.remove("pi", "tend-base")

    expect((await reopened.list()).filter((row) => row.program === "pi").map((row) => row.name)).toEqual(["own"])
  })
})

describe("the Codex shadow home", () => {
  test("keeps its own auth.json slot and shares threads, config and skills with the primary home", async () => {
    const accounts = await open()
    await accounts.add("codex", "work")
    const home = join(stateDirectory, "accounts", "codex", "work")

    for (const entry of ["sessions", "archived_sessions", "config.toml", "skills"]) {
      expect(await readlink(join(home, entry))).toBe(join(primaryCodexHome, entry))
    }
    expect(await Bun.file(join(home, "auth.json")).exists()).toBe(false)
    expect(accounts.sharesThreads("codex")).toBe(true)
    expect(accounts.sharesThreads("claude-code")).toBe(false)
  })

  test("removing the account leaves the primary home's threads in place", async () => {
    const accounts = await open()
    await writeFile(join(primaryCodexHome, "sessions", "rollout.jsonl"), "{}\n")
    await accounts.add("codex", "work")

    await accounts.remove("codex", "work")

    expect(await readFile(join(primaryCodexHome, "sessions", "rollout.jsonl"), "utf8")).toBe("{}\n")
    expect(await Bun.file(join(stateDirectory, "accounts", "codex", "work", "auth.json")).exists()).toBe(false)
    expect((await accounts.list()).map((row) => row.name)).toEqual(["own", "own", "own"])
  })
})

describe("the exhaustion ledger", () => {
  test("holds an account exhausted until its reset, across a restart, and shows it on the row", async () => {
    let at = Date.parse("2026-09-30T12:00:00Z")
    const clock: Pick<Clock, "now"> = { now: () => at }
    const accounts = await open({ clock })
    await accounts.add("claude-code", "work")
    await accounts.markExhausted("claude-code", "work", { window: "five_hour", until: "2026-09-30T14:10:00Z" })
    await accounts.markExhausted("codex", undefined, { window: "seven_day", until: "2026-10-03T00:00:00Z" })

    const reopened = await open({ clock })

    expect(reopened.isExhausted("claude-code", "work")).toBe(true)
    expect(reopened.isExhausted("codex", "own")).toBe(true)
    expect(reopened.isExhausted("claude-code", undefined)).toBe(false)
    expect((await reopened.list()).find((row) => row.name === "work")?.exhausted)
      .toEqual({ window: "five_hour", until: "2026-09-30T14:10:00Z" })
    at = Date.parse("2026-09-30T14:10:00Z")
    expect(reopened.isExhausted("claude-code", "work")).toBe(false)
    expect(reopened.exhaustedAt(new Date(at)).map((entry) => `${entry.program}/${entry.account}`)).toEqual(["codex/own"])
  })

  test("an exhaustion with no reset holds across a restart until it is cleared", async () => {
    let at = Date.parse("2026-09-30T12:00:00Z")
    const clock: Pick<Clock, "now"> = { now: () => at }
    const accounts = await open({ clock })
    await accounts.markExhausted("pi", undefined, { window: "usage", until: null })
    at = Date.parse("2027-09-30T12:00:00Z")
    const reopened = await open({ clock })
    expect(reopened.isExhausted("pi", "own")).toBe(true)
    expect(reopened.exhaustedAt(new Date(at))).toEqual([{ program: "pi", account: "own", window: "usage", until: null }])

    await reopened.clearExhausted("pi", undefined)

    expect(reopened.isExhausted("pi", "own")).toBe(false)
    expect((await open({ clock })).isExhausted("pi", "own")).toBe(false)
  })

  test("two Pi key tags on the same provider are two credentials: one spent leaves the other free", async () => {
    const accounts = await open({ clock: { now: () => Date.parse("2026-10-28T12:00:00Z") } })
    await accounts.add("pi", "tend-base")
    await accounts.add("pi", "tend-backup")

    await accounts.markExhausted("pi", "tend-base", { window: "budget", until: "2026-10-29T00:00:00Z" })

    expect(accounts.isExhausted("pi", "tend-base")).toBe(true)
    expect(accounts.isExhausted("pi", "tend-backup")).toBe(false)
    expect(accounts.isExhausted("pi", undefined)).toBe(false)
  })

  test("keeps one mark per window: a weekly limit survives a later five-hour one, and the account is free once both pass", async () => {
    let at = Date.parse("2026-10-28T09:00:00Z")
    const clock: Pick<Clock, "now"> = { now: () => at }
    const accounts = await open({ clock })
    await accounts.add("claude-code", "work")
    await accounts.markExhausted("claude-code", "work", { window: "seven_day", until: "2026-11-02T02:00:00Z" })
    await accounts.markExhausted("claude-code", "work", { window: "five_hour", until: "2026-10-28T14:00:00Z" })
    await accounts.markExhausted("claude-code", "work", { window: "five_hour", until: "2026-10-28T15:00:00Z" })

    const reopened = await open({ clock })
    expect(reopened.exhaustedAt(new Date(at)).map((entry) => `${entry.window}:${entry.until}`)).toEqual([
      "seven_day:2026-11-02T02:00:00Z", "five_hour:2026-10-28T15:00:00Z",
    ])
    expect((await reopened.list()).find((row) => row.name === "work")?.exhausted).toEqual({ window: "seven_day", until: "2026-11-02T02:00:00Z" })
    at = Date.parse("2026-10-28T16:00:00Z")
    expect(reopened.isExhausted("claude-code", "work")).toBe(true)
    at = Date.parse("2026-11-02T02:00:00Z")
    expect(reopened.isExhausted("claude-code", "work")).toBe(false)
  })

  test("a ledger written before credentials loads; an old Pi mark on a provider is dropped, and the file is rewritten in the new shape", async () => {
    const at = Date.parse("2026-10-28T12:00:00Z")
    await writeFile(join(stateDirectory, "accounts-v1.json"), JSON.stringify({
      accounts: [{ program: "claude-code", name: "work", addedAt: "2026-10-01T00:00:00.000Z" }],
      exhaustion: [
        { program: "claude-code", account: "work", window: "five_hour", until: "2026-10-28T14:00:00Z" },
        { program: "pi", account: "litellm", window: "usage", until: null },
        { program: "pi", account: "own", window: "usage", until: null },
      ],
    }))

    const accounts = await open({ clock: { now: () => at } })

    expect(accounts.isExhausted("claude-code", "work")).toBe(true)
    expect(accounts.exhaustedAt(new Date(at)).map((entry) => `${entry.program}/${entry.account}`)).toEqual(["claude-code/work", "pi/own"])
    await accounts.add("codex", "personal")
    const written = JSON.parse(await readFile(join(stateDirectory, "accounts-v1.json"), "utf8"))
    expect(written.exhaustion).toEqual([
      { program: "claude-code", credential: "work", window: "five_hour", until: "2026-10-28T14:00:00Z" },
      { program: "pi", credential: "own", window: "usage", until: null },
    ])
  })

  test("keeps the kind of limit and the provider's reason across a restart and shows them on the row; a mark written without them still loads", async () => {
    const at = Date.parse("2026-10-30T10:11:00Z")
    const clock: Pick<Clock, "now"> = { now: () => at }
    await writeFile(join(stateDirectory, "accounts-v1.json"), JSON.stringify({
      accounts: [{ program: "claude-code", name: "work", addedAt: "2026-10-01T00:00:00.000Z" }],
      exhaustion: [{ program: "codex", credential: "own", window: "seven_day", until: "2026-11-02T00:00:00Z" }],
    }))
    const accounts = await open({ clock })
    await accounts.markExhausted("claude-code", "work", { window: "five_hour", until: "2026-10-30T11:20:00Z", kind: "individual spend limit", reason: "You've hit your individual spend limit" })

    const reopened = await open({ clock })

    expect((await reopened.list()).find((row) => row.name === "work")?.exhausted).toEqual({
      window: "five_hour", until: "2026-10-30T11:20:00Z", kind: "individual spend limit", reason: "You've hit your individual spend limit",
    })
    expect((await reopened.list()).find((row) => row.program === "codex")?.exhausted).toEqual({ window: "seven_day", until: "2026-11-02T00:00:00Z" })
  })

  test("refuses an exhaustion without a readable reset time", async () => {
    const accounts = await open()

    await expect(accounts.markExhausted("codex", "own", { window: "primary", until: "soon" })).rejects.toThrow("is not a time")
  })
})

describe("a credential's declared reset", () => {
  const BUDGET_AT_MIDNIGHT_UTC = [{ kind: "scheduled" as const, window: "budget", at: "00:00", zone: "UTC" }]

  test("a key tag keeps the reset it declares across a restart, shows it on its row, and can clear it", async () => {
    const accounts = await open()
    await accounts.add("pi", "tend-base")

    const row = await accounts.schedule("pi", "tend-base", BUDGET_AT_MIDNIGHT_UTC)

    expect(row).toMatchObject({ program: "pi", name: "tend-base", availability: BUDGET_AT_MIDNIGHT_UTC })
    const reopened = await open()
    expect(reopened.availabilityOf("pi", "tend-base")).toEqual(BUDGET_AT_MIDNIGHT_UTC)
    expect((await reopened.list()).find((each) => each.name === "tend-base")?.availability).toEqual(BUDGET_AT_MIDNIGHT_UTC)
    expect(reopened.availabilityOf("pi", undefined)).toEqual([])
    await reopened.schedule("pi", "tend-base", [])
    expect((await open()).availabilityOf("pi", "tend-base")).toEqual([])
  })

  test("a registry written before declared resets loads with none", async () => {
    await writeFile(join(stateDirectory, "accounts-v1.json"), JSON.stringify({
      accounts: [{ program: "pi", name: "tend-base", addedAt: "2026-10-01T00:00:00.000Z" }],
      exhaustion: [],
    }))
    expect((await open()).availabilityOf("pi", "tend-base")).toEqual([])
  })

  test("refuses a reset that is not a time of day, a zone that is not a zone, and a credential that is not there", async () => {
    const accounts = await open()
    await accounts.add("pi", "tend-base")
    await expect(accounts.schedule("pi", "tend-base", [{ kind: "scheduled", window: "budget", at: "24:00", zone: "UTC" }])).rejects.toThrow("HH:MM")
    await expect(accounts.schedule("pi", "tend-base", [{ kind: "scheduled", window: "budget", at: "00:00", zone: "Mars/Olympus" }])).rejects.toThrow("Mars/Olympus")
    await expect(accounts.schedule("pi", "tend-backup", BUDGET_AT_MIDNIGHT_UTC)).rejects.toThrow("tend-backup")
    await expect(accounts.schedule("pi", "own", BUDGET_AT_MIDNIGHT_UTC)).rejects.toThrow("own")
  })
})

describe("signing in", () => {
  test("Claude: reads the address off the output, feeds the code to stdin, and the account is signed in", async () => {
    await installFake("claude", CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")

    const started = await accounts.beginSignIn("claude-code", "work")

    expect(started.url).toBe(CLAUDE_URL)
    expect(accounts.signInStatus(started.key)).toEqual({ state: "pending" })
    expect(await accounts.completeSignIn(started.key, " good-code \n")).toEqual({ state: "signed-in" })
    expect((await accounts.list()).find((row) => row.name === "work")?.state).toBe("signed-in")
  })

  test("Claude: the own account signs in with the launch environment unchanged, and the spent mark clears and tells the listener", async () => {
    await installFake("claude", CLAUDE_SCRIPT.replace("exit 64; }\n", `exit 64; }\n[ -z "$CLAUDE_CONFIG_DIR" ] || { echo "config dir leaked: $CLAUDE_CONFIG_DIR" >&2; exit 65; }\n`))
    const primary = join(root, "home", ".claude")
    await mkdir(primary, { recursive: true })
    const accounts = await open({ extra: { OWN_HOME: primary } })
    const heard: string[] = []
    accounts.onSignedIn((program, account) => { heard.push(`${program}/${account}`) })
    await accounts.markExhausted("claude-code", undefined, { window: "signed_out", until: null })

    const started = await accounts.beginSignIn("claude-code", "own")

    expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
    expect(await Bun.file(join(primary, ".credentials.json")).exists()).toBe(true)
    expect(accounts.isExhausted("claude-code", undefined)).toBe(false)
    expect(heard).toEqual(["claude-code/own"])
  })

  test("Codex: its own account still signs in only from Codex itself", async () => {
    const accounts = await open()
    await expect(accounts.beginSignIn("codex", "own")).rejects.toThrow("Tend signs in only the accounts it added")
  })

  test("Claude: a refused code is reported without the code in it", async () => {
    await installFake("claude", CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    const verdict = await accounts.completeSignIn(started.key, "secret-code")

    expect(verdict.state).toBe("failed")
    expect(JSON.stringify(verdict)).not.toContain("secret-code")
    await expect(accounts.completeSignIn(started.key, "good-code")).rejects.toThrow("already ended")
  })

  test("Claude: a refusal that names an address or a token reaches the UI with neither in it", async () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ3b3JrIn0.c2lnbmF0dXJlLXZhbHVl"
    await installFake("claude", CLAUDE_SCRIPT.replace('echo "Invalid code: $code" >&2', `echo "Invalid code $code for https://claude.ai/oauth/callback?state=abc (session ${jwt})" >&2`))
    const accounts = await open()
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    const verdict = await accounts.completeSignIn(started.key, "secret-code")

    expect(verdict).toEqual({ state: "failed", detail: expect.stringContaining("Invalid code ••• for ••• (session •••)") })
    expect(JSON.stringify(verdict)).not.toContain("claude.ai")
    expect(JSON.stringify(verdict)).not.toContain("eyJ")
  })

  test("Codex: offers the device address and code, then completes on its own", async () => {
    await installFake("codex", CODEX_SCRIPT)
    const accounts = await open()
    await accounts.add("codex", "work")

    const started = await accounts.beginSignIn("codex", "work")

    expect(started).toMatchObject({ url: CODEX_URL, userCode: "ABCD-12345" })
    await expect(accounts.completeSignIn(started.key, "anything")).rejects.toThrow("on its own")
    await writeFile(trigger, "")
    expect(await accounts.signInSettled(started.key)).toEqual({ state: "signed-in" })
    expect(accounts.signInStatus(started.key)).toEqual({ state: "signed-in" })
    expect((await accounts.list()).find((row) => row.program === "codex" && row.name === "work")?.state).toBe("signed-in")
  })

  test("a second sign-in for the same account replaces the first", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")
    const first = await accounts.beginSignIn("claude-code", "work")

    const second = await accounts.beginSignIn("claude-code", "work")

    expect(await accounts.signInSettled(first.key)).toEqual({ state: "failed", detail: "A newer sign-in replaced this one." })
    expect(accounts.signInStatus(second.key)).toEqual({ state: "pending" })
  })

  test("the pending sign-in of an account is the one begun, until it ends; another account has none", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")
    expect(await accounts.pendingSignIn("claude-code", "work")).toBeNull()
    const started = await accounts.beginSignIn("claude-code", "work")
    expect(await accounts.pendingSignIn("claude-code", "work")).toEqual(started)
    expect(await accounts.pendingSignIn("claude-code", "other")).toBeNull()
    await accounts.remove("claude-code", "work")
    expect(await accounts.pendingSignIn("claude-code", "work")).toBeNull()
  })

  test("clearing a signed-out mark tells the listeners, whoever cleared it; clearing another window's mark or none does not", async () => {
    const accounts = await open()
    const heard: string[] = []
    accounts.onSignedOutCleared((program, account) => { heard.push(`${program}/${account}`) })
    await accounts.markExhausted("claude-code", undefined, { window: "five_hour", until: "2099-01-01T00:00:00Z" })
    await accounts.clearExhausted("claude-code", undefined)
    await accounts.clearExhausted("claude-code", undefined)
    expect(heard).toEqual([])
    await accounts.markExhausted("claude-code", undefined, { window: "signed_out", until: null })
    await accounts.clearExhausted("claude-code", undefined)
    expect(heard).toEqual(["claude-code/own"])
  })

  test("a sign-in not finished within ten minutes is stopped", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const exited = Promise.withResolvers<number>()
    let output!: ReadableStreamDefaultController<Uint8Array>
    const accounts = await open({ timers: clock, spawn: () => ({
      stdout: new ReadableStream({ start(controller) {
        output = controller
        controller.enqueue(new TextEncoder().encode(CLAUDE_URL + "\n"))
      } }),
      stderr: new ReadableStream({ start(controller) { controller.close() } }),
      stdin: { write: () => 0, flush: () => 0, end: () => 0 },
      exited: exited.promise,
      kill: () => { output.close(); exited.resolve(143) },
    }) })
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    expect(clock.pending()).toContain(SIGN_IN_DEADLINE_MS)
    expect(await driven(clock, accounts.signInSettled(started.key))).toEqual({
      state: "failed",
      detail: "The Claude Code sign-in was not finished within 10 minutes.",
    })
  })

  const silentClaude = () => {
    const written: string[] = []
    const signals: string[] = []
    const exited = Promise.withResolvers<number>()
    let output!: ReadableStreamDefaultController<Uint8Array>
    let errors!: ReadableStreamDefaultController<Uint8Array>
    const spawn: SignInSpawn = () => ({
      stdout: new ReadableStream({ start(controller) {
        output = controller
        controller.enqueue(new TextEncoder().encode(CLAUDE_URL + "\nPaste code here if prompted > "))
      } }),
      stderr: new ReadableStream({ start(controller) { errors = controller } }),
      stdin: { write: (text: string) => { written.push(text); return 0 }, flush: () => 0, end: () => 0 },
      exited: exited.promise,
      kill: (signal?: number | NodeJS.Signals) => {
        signals.push(String(signal ?? "SIGTERM"))
        output.close()
        errors.close()
        exited.resolve(143)
      },
    })
    const say = (text: string) => errors.enqueue(new TextEncoder().encode(text))
    const exit = (code: number) => { output.close(); errors.close(); exited.resolve(code) }
    return { spawn, written, signals, say, exit }
  }

  test("Claude: a code that gets no answer turns the sign-in to checking, then offers a start over; a second code hears it is still checking", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const child = silentClaude()
    const accounts = await open({ timers: clock, spawn: child.spawn })
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    const answered = accounts.completeSignIn(started.key, "copied-from-another-page")

    expect(child.written).toEqual(["copied-from-another-page\n"])
    expect(accounts.signInStatus(started.key)).toEqual({ state: "checking", startOver: false })
    await expect(accounts.completeSignIn(started.key, "second-code")).rejects.toThrow(
      "This sign-in is still checking its first code; press Start over for a new link.",
    )
    expect(clock.pending()).toContain(CHECKING_START_OVER_MS)
    expect(await driven(clock, answered)).toEqual({ state: "checking", startOver: true })
    expect(accounts.signInStatus(started.key)).toEqual({ state: "checking", startOver: true })
    await expect(accounts.completeSignIn(started.key, "third-code")).rejects.toThrow("still checking its first code")
  })

  test("Claude: a rejection Claude prints after the code settles the sign-in failed with Claude's own words, even while the child stays", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const child = silentClaude()
    const accounts = await open({ spawn: child.spawn })
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    const answered = accounts.completeSignIn(started.key, "stale-code")
    child.say("OAuth error: Invalid authorization code\n")

    expect(await answered).toEqual({ state: "failed", detail: "OAuth error: Invalid authorization code" })
    expect(child.signals.length).toBeGreaterThan(0)
  })

  test("Claude: a child that prints a rejection and exits 1 settles failed with that text", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const child = silentClaude()
    const accounts = await open({ spawn: child.spawn })
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    const answered = accounts.completeSignIn(started.key, "stale-code")
    child.say("That code was not accepted\n")
    child.exit(1)

    expect(await answered).toEqual({ state: "failed", detail: "That code was not accepted" })
  })

  test("Claude: starting over while a code is checking stops that child and offers a new run under a new key", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const child = silentClaude()
    const fresh = silentClaude()
    const children = [child, fresh]
    const accounts = await open({ spawn: (argv, options) => children.shift()!.spawn(argv, options) })
    await accounts.add("claude-code", "work")
    const first = await accounts.beginSignIn("claude-code", "work")
    void accounts.completeSignIn(first.key, "copied-from-another-page")

    const restarted = await accounts.beginSignIn("claude-code", "work")

    expect(child.signals[0]).toBe("SIGTERM")
    expect(await accounts.signInSettled(first.key)).toEqual({ state: "failed", detail: "A newer sign-in replaced this one." })
    expect(restarted.key).not.toBe(first.key)
    expect(accounts.signInStatus(restarted.key)).toEqual({ state: "pending" })
  })

  test("the daemon's drain stops a pending sign-in", async () => {
    await installFake("claude", STUCK_CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")
    const started = await accounts.beginSignIn("claude-code", "work")

    await runtime.dispose()

    expect(await accounts.signInSettled(started.key)).toEqual({ state: "failed", detail: "The daemon stopped before the sign-in finished." })
    await expect(accounts.beginSignIn("claude-code", "work")).rejects.toThrow("closed")
  })

  test("refuses the own home, an unknown account and a program that is not installed", async () => {
    const accounts = await open({ path: fakeBin })
    await accounts.add("codex", "work")

    await expect(accounts.beginSignIn("codex", "own")).rejects.toThrow("your own home")
    await expect(accounts.beginSignIn("codex", "missing")).rejects.toThrow("No Codex account")
    await expect(accounts.beginSignIn("codex", "work")).rejects.toThrow("Codex is not installed")
  })

  test("a program that exits without an address refuses the sign-in", async () => {
    await installFake("codex", "#!/bin/sh\necho 'Error: already logged in' >&2\nexit 1\n")
    const accounts = await open()
    await accounts.add("codex", "work")

    await expect(accounts.beginSignIn("codex", "work")).rejects.toThrow("did not offer a sign-in address: Error: already logged in")
  })
})

describe("redactedSignInOutput", () => {
  test.each([
    ["the code the person typed", "Invalid code: 4f9-secret", "Invalid code: •••"],
    ["an address", "Open https://auth.openai.com/codex/device?user_code=ABCD to continue", "Open ••• to continue"],
    ["a token shaped like a JWT", "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ3b3JrIn0.c2ln failed", "Bearer ••• failed"],
    ["words that are none of these", "Login failed: network unreachable.", "Login failed: network unreachable."],
  ])("hides %s", (_what, text, shown) => {
    expect(redactedSignInOutput(text, "4f9-secret")).toBe(shown)
  })

  test("an empty code hides nothing but addresses and tokens", () => {
    expect(redactedSignInOutput("no code at http://localhost:54545/callback", "")).toBe("no code at •••")
  })
})
