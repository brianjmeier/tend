import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readdir, readFile, readlink, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import {
  openAgentAccounts,
  homeAccountsIn,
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
import type { ProgramStatusRun } from "./program-availability"
import { SIGN_IN_CHECK_INTERVAL_MS, type DirectoryWatch, type EntryFingerprint } from "../machines/sign-in-watch"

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

const UNANSWERED: ProgramStatusRun = async () => ({ exitCode: 2, stdout: "", stderr: "" })
const NO_WATCH: DirectoryWatch = () => () => {}
const NO_FINGERPRINT: EntryFingerprint = () => null

const open = (options: { extra?: Record<string, string>; timers?: ManualTimers; path?: string; clock?: Pick<Clock, "now">; spawn?: SignInSpawn; writeRegistry?: (path: string, contents: string) => Promise<void>; report?: Report; statusRun?: ProgramStatusRun; watch?: DirectoryWatch; fingerprint?: EntryFingerprint } = {}): Promise<AgentAccounts> =>
  openAgentAccounts({
    statusRun: options.statusRun ?? UNANSWERED,
    watch: options.watch ?? NO_WATCH,
    fingerprint: options.fingerprint ?? NO_FINGERPRINT,
    spawn: options.spawn ?? ((argv, options) => Bun.spawn(argv, options)),
    signInPrograms: {},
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
  test("lists only the homes Tend added for Claude Code and Codex, keeps Pi's own sign-in, and never lets own be added or removed", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")

    expect(await accounts.list()).toEqual([
      { program: "claude-code", name: "work", state: "signed-out", availability: [] },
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
      "claude-code/work", "codex/personal", "pi/own",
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
  test("names the account's home, and a Claude Code or Codex choice naming no account or own wears the first added one", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.add("codex", "work")

    expect(await accounts.overlayOf("claude-code")).toEqual({ CLAUDE_CONFIG_DIR: join(stateDirectory, "accounts", "claude-code", "work") })
    expect(await accounts.overlayOf("codex", "own")).toEqual({ CODEX_HOME: join(stateDirectory, "accounts", "codex", "work") })
    expect(await accounts.overlayOf("pi", "own")).toEqual({})
    expect(await accounts.overlayOf("pi")).toEqual({})
    expect(await accounts.overlayOf("claude-code", "work")).toEqual({
      CLAUDE_CONFIG_DIR: join(stateDirectory, "accounts", "claude-code", "work"),
    })
    expect(await accounts.overlayOf("codex", "work")).toEqual({
      CODEX_HOME: join(stateDirectory, "accounts", "codex", "work"),
    })
    await expect(accounts.overlayOf("codex", "missing")).rejects.toThrow("No Codex account is named")
  })

  test("with no added account, a Claude Code choice naming none refuses and points to Settings", async () => {
    const accounts = await open()

    await expect(accounts.overlayOf("claude-code")).rejects.toThrow("add a Claude Code account in Settings › Accounts")
    await expect(accounts.overlayOf("claude-code", "own")).rejects.toThrow("add a Claude Code account in Settings › Accounts")
    expect(accounts.wornAccountOf("claude-code", undefined)).toBeUndefined()
    expect(accounts.has("claude-code", undefined)).toBe(false)
    expect(accounts.has("pi", undefined)).toBe(true)
  })

  test("an unnamed choice passes over an added account that is signed out", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.add("claude-code", "spare")
    await accounts.markExhausted("claude-code", "work", { window: "signed_out", until: null })

    expect(accounts.wornAccountOf("claude-code", "own")).toBe("spare")
    expect(accounts.wornAccountOf("claude-code", "work")).toBe("work")
    expect(accounts.wornAccountOf("pi", "own")).toBe("own")
    expect(await accounts.overlayOf("claude-code")).toEqual({ CLAUDE_CONFIG_DIR: join(stateDirectory, "accounts", "claude-code", "spare") })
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

    expect(await accounts.overlayOf("pi", "tend-prs")).toEqual({ LITELLM_KEY_TAG: "tend-prs" })
    expect(await accounts.overlayOf("pi")).toEqual({})
    expect((await accounts.list()).filter((row) => row.program === "pi")).toEqual([
      { program: "pi", name: "own", state: "own", availability: [] },
      { program: "pi", name: "tend-prs", state: "tag", availability: [] },
    ])
    expect(await Bun.file(join(stateDirectory, "accounts", "pi", "tend-prs")).exists()).toBe(false)
    expect(accounts.sharesThreads("pi")).toBe(false)
    await expect(accounts.beginSignIn("pi", "tend-prs")).rejects.toThrow("needs no sign-in")
    await expect(accounts.overlayOf("pi", "missing")).rejects.toThrow("No Pi key tag is named")
  })

  test("survives a restart and is gone once removed", async () => {
    const first = await open()
    await first.add("pi", "tend-base")
    const reopened = await open()
    expect(await reopened.overlayOf("pi", "tend-base")).toEqual({ LITELLM_KEY_TAG: "tend-base" })

    await reopened.remove("pi", "tend-base")

    expect((await reopened.list()).filter((row) => row.program === "pi").map((row) => row.name)).toEqual(["own"])
  })
})

const PI_URL = "https://auth.openai.com/oauth/authorize?client_id=app&state=xyz"

const PI_SIGN_IN_SCRIPT = `#!/bin/sh
[ "$1" = "openai-codex" ] || { echo "unexpected: $*" >&2; exit 64; }
printf 'Open this address to sign in to openai-codex:\\n${PI_URL}\\nPaste the code or the address the browser landed on > '
IFS= read -r code
if [ "$code" = "good-code" ]; then echo '{"openai-codex":{"type":"oauth"}}' > "$PI_CODING_AGENT_DIR/auth.json"; echo "Signed in to openai-codex."; exit 0; fi
echo "Invalid code: $code" >&2
exit 1
`

describe("a Pi subscription home", () => {
  const primaryPiHome = (): string => join(root, "home", ".pi", "agent")
  const piHome = (): string => join(stateDirectory, "accounts", "pi", "chatgpt")

  test("pi lists its key tags and the chatgpt home together: the tag names LITELLM_KEY_TAG, the home PI_CODING_AGENT_DIR", async () => {
    const accounts = await open()
    await accounts.add("pi", "automations")
    await accounts.add("pi", "chatgpt")

    expect((await accounts.list()).filter((row) => row.program === "pi")).toEqual([
      { program: "pi", name: "own", state: "own", availability: [] },
      { program: "pi", name: "automations", state: "tag", availability: [] },
      { program: "pi", name: "chatgpt", state: "signed-out", availability: [] },
    ])
    expect(await accounts.overlayOf("pi", "automations")).toEqual({ LITELLM_KEY_TAG: "automations" })
    expect(await accounts.overlayOf("pi", "chatgpt")).toEqual({ PI_CODING_AGENT_DIR: piHome() })
    expect(await accounts.overlayOf("pi")).toEqual({})
    expect(accounts.has("pi", undefined)).toBe(true)
  })

  test("the chatgpt home links the primary's settings, extensions and permissions, and keeps its own auth.json and sessions", async () => {
    await mkdir(join(primaryPiHome(), "extensions"), { recursive: true })
    await mkdir(join(primaryPiHome(), "sessions"), { recursive: true })
    await writeFile(join(primaryPiHome(), "settings.json"), "{}\n")
    await writeFile(join(primaryPiHome(), "permissions.json"), "{}\n")
    await writeFile(join(primaryPiHome(), "auth.json"), "{\"litellm\":{}}\n")
    const accounts = await open()

    await accounts.add("pi", "chatgpt")

    for (const entry of ["extensions", "settings.json", "permissions.json"]) {
      expect(await readlink(join(piHome(), entry))).toBe(join(primaryPiHome(), entry))
    }
    expect(await Bun.file(join(piHome(), "auth.json")).exists()).toBe(false)
    expect(await Bun.file(join(piHome(), "sessions")).exists()).toBe(false)
  })

  test("signs in through pi's own login for openai-codex in its home, and once removed its home is gone and the primary's is kept", async () => {
    await installFake("tend-pi-sign-in", PI_SIGN_IN_SCRIPT)
    await mkdir(primaryPiHome(), { recursive: true })
    await writeFile(join(primaryPiHome(), "auth.json"), "{\"litellm\":{}}\n")
    const accounts = await open()
    await accounts.add("pi", "chatgpt")

    const started = await accounts.beginSignIn("pi", "chatgpt")

    expect(started.url).toBe(PI_URL)
    expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
    expect((await accounts.list()).find((row) => row.name === "chatgpt")?.state).toBe("signed-in")

    await accounts.remove("pi", "chatgpt")

    expect(await Bun.file(join(piHome(), "auth.json")).exists()).toBe(false)
    expect(await readFile(join(primaryPiHome(), "auth.json"), "utf8")).toBe("{\"litellm\":{}}\n")
    expect((await accounts.list()).filter((row) => row.program === "pi").map((row) => row.name)).toEqual(["own"])
  })

  test("pi's bearer-token check in the home saying it holds no openai-codex sign-in marks chatgpt signed out", async () => {
    await installFake("pi", "#!/bin/sh\nexit 0\n")
    const asked: string[][] = []
    const accounts = await open({
      writeRegistry: async () => {},
      statusRun: async (argv, { env }) => {
        if (env.PI_CODING_AGENT_DIR !== undefined) asked.push([...argv.slice(1), env.PI_CODING_AGENT_DIR])
        return { exitCode: 1, stdout: "", stderr: "Error: Provider \"openai-codex\" is not configured with an OAuth bearer token\n" }
      },
    })
    await accounts.add("pi", "chatgpt")
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve()

    expect(asked).toEqual([["auth", "print-bearer-token", "--provider", "openai-codex", piHome()]])
    expect(accounts.isExhausted("pi", "chatgpt")).toBe(true)
  })
})

describe("one sign-in flow for every home program", () => {
  test.each([
    { program: "claude-code", name: "work", command: "claude", script: CLAUDE_SCRIPT, url: CLAUDE_URL, credential: ".credentials.json" },
    { program: "pi", name: "chatgpt", command: "tend-pi-sign-in", script: PI_SIGN_IN_SCRIPT, url: PI_URL, credential: "auth.json" },
  ])("$program: the address goes out, the code comes back, a refused code fails, and a signed-out mark clears on sign-in", async ({ program, name, command, script, url, credential }) => {
    await installFake(command, script)
    const accounts = await open()
    await accounts.add(program, name)
    const heard: string[] = []
    accounts.onSignedIn((signedIn, account) => { heard.push(`${signedIn}/${account}`) })
    await accounts.markExhausted(program, name, { window: "signed_out", until: null })

    const refused = await accounts.beginSignIn(program, name)
    expect(refused.url).toBe(url)
    expect(await accounts.completeSignIn(refused.key, "bad-code")).toEqual({ state: "failed", detail: "Invalid code: •••" })

    const started = await accounts.beginSignIn(program, name)
    expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
    expect(await Bun.file(join(stateDirectory, "accounts", program, name, credential)).exists()).toBe(true)
    expect(accounts.isExhausted(program, name)).toBe(false)
    expect(heard).toEqual([`${program}/${name}`])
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
    expect(accounts.sharesThreads("claude-code")).toBe(true)
  })

  test("removing the account leaves the primary home's threads in place", async () => {
    const accounts = await open()
    await writeFile(join(primaryCodexHome, "sessions", "rollout.jsonl"), "{}\n")
    await accounts.add("codex", "work")

    await accounts.remove("codex", "work")

    expect(await readFile(join(primaryCodexHome, "sessions", "rollout.jsonl"), "utf8")).toBe("{}\n")
    expect(await Bun.file(join(stateDirectory, "accounts", "codex", "work", "auth.json")).exists()).toBe(false)
    expect((await accounts.list()).map((row) => `${row.program}/${row.name}`)).toEqual(["pi/own"])
  })
})

describe("a Claude Code account home", () => {
  const primaryClaude = (): string => join(root, "home", ".claude")
  const primaryState = (): string => join(root, "home", ".claude.json")
  const workHome = (): string => join(stateDirectory, "accounts", "claude-code", "work")
  const SHARED = ["CLAUDE.md", "settings.json", "agents", "skills", "commands", "hooks"]

  beforeEach(async () => {
    for (const folder of ["agents", "skills/linear", "commands", "hooks", "projects", "statsig"]) await mkdir(join(primaryClaude(), folder), { recursive: true })
    await writeFile(join(primaryClaude(), "CLAUDE.md"), "# Brian\n")
    await writeFile(join(primaryClaude(), "settings.json"), "{}\n")
    await writeFile(join(primaryClaude(), ".credentials.json"), "{\"primary\":true}\n")
    await writeFile(join(primaryClaude(), "policy-limits.json"), "{}\n")
    await writeFile(primaryState(), JSON.stringify({ oauthAccount: { email: "primary@x" }, mcpServers: { moneta: { url: "m" }, posthog: { url: "p" } } }))
  })

  test("launching on an added account shares Brian's instructions, settings, agents, skills, commands and hooks", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")

    expect(await accounts.overlayOf("claude-code", "work")).toEqual({ CLAUDE_CONFIG_DIR: workHome() })

    for (const entry of SHARED) expect(await readlink(join(workHome(), entry))).toBe(join(primaryClaude(), entry))
    expect(await readFile(join(workHome(), "CLAUDE.md"), "utf8")).toBe("# Brian\n")
    for (const own of [".credentials.json", "statsig", "policy-limits.json"]) expect(await Bun.file(join(workHome(), own)).exists()).toBe(false)
  })

  test("a conversation started on the primary or on another account resumes on this one: every account sees the same projects and session-env", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.add("claude-code", "personal")
    const thread = join("-repo", "9d4002ac-141d-4fb1-8c64-893902e677c7.jsonl")
    await mkdir(join(primaryClaude(), "projects", "-repo"), { recursive: true })
    await writeFile(join(primaryClaude(), "projects", thread), "{\"primary\":true}\n")

    await accounts.overlayOf("claude-code", "work")
    await accounts.overlayOf("claude-code", "personal")
    await writeFile(join(workHome(), "projects", "-repo", "started-on-work.jsonl"), "{}\n")

    const personal = join(stateDirectory, "accounts", "claude-code", "personal")
    for (const home of [workHome(), personal]) {
      for (const entry of ["projects", "session-env"]) expect(await readlink(join(home, entry))).toBe(join(primaryClaude(), entry))
      expect(await readFile(join(home, "projects", thread), "utf8")).toBe("{\"primary\":true}\n")
    }
    expect(await readFile(join(personal, "projects", "-repo", "started-on-work.jsonl"), "utf8")).toBe("{}\n")
    for (const own of ["sessions", "todos", "statsig", ".claude.json"]) expect(await readlink(join(personal, own)).catch(() => "private")).toBe("private")
  })

  test("an account folder holding its own projects is merged into the shared one and linked on its next launch, with nothing lost", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await rm(join(workHome(), "projects"))
    await mkdir(join(workHome(), "projects", "-repo"), { recursive: true })
    await writeFile(join(workHome(), "projects", "-repo", "only-on-work.jsonl"), "{\"work\":true}\n")
    await mkdir(join(primaryClaude(), "projects", "-repo"), { recursive: true })
    await writeFile(join(primaryClaude(), "projects", "-repo", "only-on-primary.jsonl"), "{\"primary\":true}\n")

    await accounts.overlayOf("claude-code", "work")

    expect(await readlink(join(workHome(), "projects"))).toBe(join(primaryClaude(), "projects"))
    expect(await readFile(join(primaryClaude(), "projects", "-repo", "only-on-work.jsonl"), "utf8")).toBe("{\"work\":true}\n")
    expect(await readFile(join(primaryClaude(), "projects", "-repo", "only-on-primary.jsonl"), "utf8")).toBe("{\"primary\":true}\n")
    const aside = (await readdir(workHome())).find((entry) => entry.startsWith("projects.set-aside-"))!
    expect(await readFile(join(workHome(), aside, "-repo", "only-on-work.jsonl"), "utf8")).toBe("{\"work\":true}\n")
  })

  test("a primary home with no projects yet gets one, so the first account's conversations are shared from the start", async () => {
    await rm(join(primaryClaude(), "projects"), { recursive: true })
    const accounts = await open()

    await accounts.add("claude-code", "work")

    expect(await readlink(join(workHome(), "projects"))).toBe(join(primaryClaude(), "projects"))
    expect((await stat(join(primaryClaude(), "projects"))).isDirectory()).toBe(true)
  })

  test("keeps the account's own credentials and sign-in, and merges the primary's user MCP servers into its state", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await writeFile(join(workHome(), ".credentials.json"), "{\"work\":true}\n")
    await writeFile(join(workHome(), ".claude.json"), JSON.stringify({ oauthAccount: { email: "work@x" }, projects: { "/repo": { trusted: true } }, mcpServers: { moneta: { url: "old" }, own: { url: "o" } } }))

    await accounts.overlayOf("claude-code", "work")

    expect(await readFile(join(workHome(), ".credentials.json"), "utf8")).toBe("{\"work\":true}\n")
    const state = JSON.parse(await readFile(join(workHome(), ".claude.json"), "utf8"))
    expect(state.oauthAccount).toEqual({ email: "work@x" })
    expect(state.projects).toEqual({ "/repo": { trusted: true } })
    expect(state.mcpServers).toEqual({ moneta: { url: "m" }, posthog: { url: "p" }, own: { url: "o" } })
    expect(JSON.parse(await readFile(primaryState(), "utf8")).oauthAccount).toEqual({ email: "primary@x" })
  })

  test("an account with no state yet gets the primary's MCP servers and no sign-in of the primary's", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")

    await accounts.overlayOf("claude-code", "work")

    expect(JSON.parse(await readFile(join(workHome(), ".claude.json"), "utf8"))).toEqual({ mcpServers: { moneta: { url: "m" }, posthog: { url: "p" } } })
  })

  test("an entry added to the primary home later appears in the account on its next launch", async () => {
    const accounts = await open()
    await accounts.add("claude-code", "work")
    await accounts.overlayOf("claude-code", "work")
    await mkdir(join(primaryClaude(), "output-styles"))

    await accounts.overlayOf("claude-code", "work")

    expect(await readlink(join(workHome(), "output-styles"))).toBe(join(primaryClaude(), "output-styles"))
  })

  test("an account folder made before sharing is fixed on its next launch: its empty skills and its own plugins are set aside, not deleted", async () => {
    await mkdir(join(primaryClaude(), "plugins"))
    const accounts = await open()
    await accounts.add("claude-code", "work")
    for (const entry of [...SHARED, "plugins"]) await rm(join(workHome(), entry), { recursive: true })
    await mkdir(join(workHome(), "skills"))
    await mkdir(join(workHome(), "plugins"))
    await writeFile(join(workHome(), "plugins", "installed.json"), "{}\n")

    await accounts.overlayOf("claude-code", "work")

    for (const entry of [...SHARED, "plugins"]) expect(await readlink(join(workHome(), entry))).toBe(join(primaryClaude(), entry))
    const asides = (await readdir(workHome())).filter((entry) => entry.includes(".set-aside-")).sort()
    expect(asides.map((entry) => entry.split(".set-aside-")[0])).toEqual(["plugins", "skills"])
    const pluginsAside = asides.find((entry) => entry.startsWith("plugins"))!
    expect(await readFile(join(workHome(), pluginsAside, "installed.json"), "utf8")).toBe("{}\n")
  })

  test("an adopted account runs in the primary home and nothing in it changes", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const accounts = await open({ statusRun: async () => ({ exitCode: 0, stdout: JSON.stringify({ loggedIn: true, email: "brian@theoai.ai" }), stderr: "" }) })
    await accounts.list()
    const before = await readFile(primaryState(), "utf8")

    expect(await accounts.overlayOf("claude-code", "brian@theoai.ai")).toEqual({})

    expect(await readFile(primaryState(), "utf8")).toBe(before)
    expect((await readdir(primaryClaude())).some((entry) => entry.includes(".set-aside-"))).toBe(false)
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

  test("a missing model is marked on its model alone: the key stays free, the mark survives a restart and a cleared key, one per model", async () => {
    const at = Date.parse("2026-11-13T23:00:00Z")
    const accounts = await open({ clock: { now: () => at } })
    await accounts.add("pi", "tend-prs")
    const FLASH = "litellm/fireworks/global/deepseek-v4-1-flash"
    await accounts.markExhausted("pi", "tend-prs", { window: "model_missing", until: null, model: FLASH })
    await accounts.markExhausted("pi", "tend-prs", { window: "model_missing", until: null, model: "litellm/other" })

    expect(accounts.isExhausted("pi", "tend-prs")).toBe(false)
    expect((await accounts.list()).find((row) => row.name === "tend-prs")?.exhausted).toBeUndefined()
    const reopened = await open({ clock: { now: () => at } })
    await reopened.clearExhausted("pi", "tend-prs")
    expect(reopened.exhaustedAt(new Date(at))).toEqual([
      { program: "pi", account: "tend-prs", window: "model_missing", until: null, model: FLASH },
      { program: "pi", account: "tend-prs", window: "model_missing", until: null, model: "litellm/other" },
    ])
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
      exhaustion: [{ program: "pi", credential: "own", window: "seven_day", until: "2026-11-02T00:00:00Z" }],
    }))
    const accounts = await open({ clock })
    await accounts.markExhausted("claude-code", "work", { window: "five_hour", until: "2026-10-30T11:20:00Z", kind: "individual spend limit", reason: "You've hit your individual spend limit" })

    const reopened = await open({ clock })

    expect((await reopened.list()).find((row) => row.name === "work")?.exhausted).toEqual({
      window: "five_hour", until: "2026-10-30T11:20:00Z", kind: "individual spend limit", reason: "You've hit your individual spend limit",
    })
    expect((await reopened.list()).find((row) => row.program === "pi")?.exhausted).toEqual({ window: "seven_day", until: "2026-11-02T00:00:00Z" })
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

  test("Claude: a signed-out account signs in in its own home, and the spent mark clears and tells the listener", async () => {
    await installFake("claude", CLAUDE_SCRIPT)
    const accounts = await open()
    await accounts.add("claude-code", "work")
    const heard: string[] = []
    accounts.onSignedIn((program, account) => { heard.push(`${program}/${account}`) })
    await accounts.markExhausted("claude-code", "work", { window: "signed_out", until: null })

    const started = await accounts.beginSignIn("claude-code", "work")

    expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
    expect(await Bun.file(join(stateDirectory, "accounts", "claude-code", "work", ".credentials.json")).exists()).toBe(true)
    expect(accounts.isExhausted("claude-code", "work")).toBe(false)
    expect(heard).toEqual(["claude-code/work"])
  })

  test("neither Claude Code nor Codex signs in on the machine's own sign-in", async () => {
    const accounts = await open()
    await expect(accounts.beginSignIn("claude-code", "own")).rejects.toThrow("Tend signs in only the accounts it added")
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

describe("hearing a sign-out without waiting for a turn", () => {
  const claudeStatus = (loggedIn: boolean) => ({
    exitCode: loggedIn ? 0 : 1,
    stdout: JSON.stringify({ loggedIn, authMethod: loggedIn ? "claude.ai" : "none", apiProvider: "firstParty" }, null, 2),
    stderr: "",
  })
  const flushed = async (): Promise<void> => {
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve()
  }
  const inMemory = async (): Promise<void> => {}

  test("Claude Code's status check in the account's own home marks it signed out once per expiry, and loggedIn again closes it", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const timers = manualTimers({ startsAt: 0 })
    let loggedIn = true
    const asked: { readonly argv: readonly string[]; readonly home: string | undefined }[] = []
    const accounts = await open({
      timers,
      writeRegistry: inMemory,
      statusRun: async (argv, { env }) => {
        if (env.CLAUDE_CONFIG_DIR === undefined) return claudeStatus(false)
        asked.push({ argv, home: env.CLAUDE_CONFIG_DIR })
        return claudeStatus(loggedIn)
      },
    })
    const heard: string[] = []
    accounts.onSignedOut((program, account) => { heard.push(`out ${program}/${account}`) })
    accounts.onSignedIn((program, account) => { heard.push(`in ${program}/${account}`) })
    await accounts.add("claude-code", "work")
    await flushed()

    expect(asked).toEqual([{ argv: [join(fakeBin, "claude"), "auth", "status"], home: join(stateDirectory, "accounts", "claude-code", "work") }])
    expect(accounts.isExhausted("claude-code", "work")).toBe(false)

    loggedIn = false
    await timers.advance(SIGN_IN_CHECK_INTERVAL_MS)
    await flushed()
    await timers.advance(SIGN_IN_CHECK_INTERVAL_MS)
    await flushed()

    expect(asked).toHaveLength(3)
    expect(accounts.exhaustedAt(new Date(timers.now()))).toEqual([{ program: "claude-code", account: "work", window: "signed_out", until: null }])
    expect((await accounts.list()).find((row) => row.name === "work")?.exhausted).toEqual({ window: "signed_out", until: null })
    expect(heard).toEqual(["out claude-code/work"])

    loggedIn = true
    await timers.advance(SIGN_IN_CHECK_INTERVAL_MS)
    await flushed()

    expect(accounts.isExhausted("claude-code", "work")).toBe(false)
    expect(heard).toEqual(["out claude-code/work", "in claude-code/work"])
  })

  test("a status answer it cannot read marks nothing", async () => {
    await installFake("codex", "#!/bin/sh\nexit 0\n")
    const timers = manualTimers({ startsAt: 0 })
    const accounts = await open({ timers, writeRegistry: inMemory, statusRun: async () => { throw new Error("The status command timed out.") } })
    await accounts.add("codex", "work")
    await flushed()
    await timers.advance(SIGN_IN_CHECK_INTERVAL_MS)
    await flushed()

    expect(accounts.isExhausted("codex", "work")).toBe(false)
  })

  test("Codex's login status saying Not logged in marks it signed out", async () => {
    await installFake("codex", "#!/bin/sh\nexit 0\n")
    const asked: string[][] = []
    const accounts = await open({
      writeRegistry: inMemory,
      statusRun: async (argv, { env }) => {
        if (env.CODEX_HOME !== undefined) asked.push([...argv.slice(1), env.CODEX_HOME])
        return { exitCode: 1, stdout: "Not logged in\n", stderr: "" }
      },
    })
    await accounts.add("codex", "work")
    await flushed()

    expect(asked).toEqual([["login", "status", join(stateDirectory, "accounts", "codex", "work")]])
    expect(accounts.isExhausted("codex", "work")).toBe(true)
  })

  test("a change to the home's credential file checks at once, without waiting for the next interval", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const timers = manualTimers({ startsAt: 0 })
    let fingerprint: string | null = "1"
    let loggedIn = true
    const entries = new Map<string, (name: string | null) => void>()
    const accounts = await open({
      timers,
      writeRegistry: inMemory,
      watch: (directory, onEntry) => { entries.set(directory, onEntry); return () => { entries.delete(directory) } },
      fingerprint: () => fingerprint,
      statusRun: async (_argv, { env }) => claudeStatus(env.CLAUDE_CONFIG_DIR !== undefined && loggedIn),
    })
    await accounts.add("claude-code", "work")
    await flushed()
    const home = join(stateDirectory, "accounts", "claude-code", "work")

    loggedIn = false
    fingerprint = null
    entries.get(home)!(".credentials.json")
    await flushed()

    expect(accounts.isExhausted("claude-code", "work")).toBe(true)

    await accounts.remove("claude-code", "work")
    expect(entries.has(home)).toBe(false)
  })

  test("a home's sign-in watch is left to the OS when the daemon exits, and closed when the account is removed", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const entries = new Map<string, (name: string | null) => void>()
    const closed: string[] = []
    const watch: DirectoryWatch = (directory, onEntry) => {
      entries.set(directory, onEntry)
      return () => { closed.push(directory) }
    }
    const accounts = await open({ writeRegistry: inMemory, watch })
    await accounts.add("claude-code", "work")
    await accounts.add("claude-code", "home")
    const work = join(stateDirectory, "accounts", "claude-code", "work")
    const home = join(stateDirectory, "accounts", "claude-code", "home")
    await accounts.remove("claude-code", "work")
    expect(closed).toEqual([work])
    await runtime.dispose()
    expect(entries.has(home)).toBe(true)
    expect(closed).toEqual([work])
  })
})

describe("adopting the machine's signed-in default home", () => {
  const signedInAs = (email: string | undefined) => ({
    exitCode: 0,
    stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", ...(email === undefined ? {} : { email }) }, null, 2),
    stderr: "",
  })
  const SIGNED_OUT_STATUS = { exitCode: 1, stdout: JSON.stringify({ loggedIn: false, authMethod: "none" }, null, 2), stderr: "" }
  const primaryClaude = () => join(root, "home", ".claude")

  test("with no added account, a signed-in default home is adopted under its email: listed with no own row, worn with no home variable, kept across a restart", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const homes: (string | undefined)[] = []
    const statusRun: ProgramStatusRun = async (_argv, { env }) => {
      homes.push(env.CLAUDE_CONFIG_DIR)
      return env.CLAUDE_CONFIG_DIR === undefined ? signedInAs("brian@theoai.ai") : SIGNED_OUT_STATUS
    }
    const accounts = await open({ statusRun })

    expect((await accounts.list()).map((row) => `${row.program}/${row.name}`)).toEqual(["claude-code/brian@theoai.ai", "pi/own"])
    expect(accounts.wornAccountOf("claude-code", undefined)).toBe("brian@theoai.ai")
    expect(accounts.wornAccountOf("claude-code", "own")).toBe("brian@theoai.ai")
    expect(await accounts.overlayOf("claude-code")).toEqual({})
    expect(await accounts.overlayOf("claude-code", "brian@theoai.ai")).toEqual({})
    expect(homes.every((home) => home === undefined)).toBe(true)

    const reopened = await open({ statusRun: async () => { throw new Error("not asked") } })
    expect((await reopened.list()).map((row) => row.name)).toEqual(["brian@theoai.ai", "own"])
  })

  test("the state document's migration reads the adopted account as the machine's account, and a signed-out one is passed over", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const accounts = await open({ statusRun: async (_argv, { env }) => env.CLAUDE_CONFIG_DIR === undefined ? signedInAs("brian@theoai.ai") : SIGNED_OUT_STATUS })
    await accounts.list()

    expect(await homeAccountsIn(stateDirectory, new Date(0))).toEqual({ "claude-code": ["brian@theoai.ai"] })
    await accounts.markExhausted("claude-code", "brian@theoai.ai", { window: "signed_out", until: null })
    expect(await homeAccountsIn(stateDirectory, new Date(0))).toEqual({})
  })

  test("a default home whose status names no email is adopted as default", async () => {
    await installFake("codex", "#!/bin/sh\nexit 0\n")
    const accounts = await open({ statusRun: async (argv) => argv[1] === "login" ? { exitCode: 0, stdout: "Logged in using ChatGPT\n", stderr: "" } : SIGNED_OUT_STATUS })

    expect((await accounts.list()).filter((row) => row.program === "codex").map((row) => row.name)).toEqual(["default"])
    expect(await accounts.overlayOf("codex")).toEqual({})
  })

  test("a signed-out default home adopts nothing, and once an account is added a signed-in default home is not adopted either", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    let defaultStatus = SIGNED_OUT_STATUS
    const statusRun: ProgramStatusRun = async (_argv, { env }) => env.CLAUDE_CONFIG_DIR === undefined ? defaultStatus : SIGNED_OUT_STATUS
    const accounts = await open({ statusRun })

    expect((await accounts.list()).filter((row) => row.program === "claude-code")).toEqual([])
    await expect(accounts.overlayOf("claude-code")).rejects.toThrow("add a Claude Code account in Settings › Accounts")

    await accounts.add("claude-code", "work")
    defaultStatus = signedInAs("brian@theoai.ai")
    const reopened = await open({ statusRun })

    expect((await reopened.list()).filter((row) => row.program === "claude-code").map((row) => row.name)).toEqual(["work"])
  })

  test("removing an adopted account unregisters it and leaves the default home in place", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    await mkdir(primaryClaude(), { recursive: true })
    await writeFile(join(primaryClaude(), "settings.json"), "{}")
    const accounts = await open({ statusRun: async () => signedInAs("brian@theoai.ai") })
    await accounts.list()

    await accounts.remove("claude-code", "brian@theoai.ai")

    expect(await readFile(join(primaryClaude(), "settings.json"), "utf8")).toBe("{}")
    expect(accounts.has("claude-code", "brian@theoai.ai")).toBe(false)
  })

  test("a limit marked on the machine's own sign-in moves to the adopted account", async () => {
    await installFake("claude", "#!/bin/sh\nexit 0\n")
    const first = await open()
    await first.markExhausted("claude-code", undefined, { window: "seven_day", until: "2099-01-01T00:00:00Z" })

    const accounts = await open({ statusRun: async () => signedInAs("brian@theoai.ai") })

    expect(accounts.isExhausted("claude-code", "brian@theoai.ai")).toBe(true)
    expect(accounts.exhaustedAt(new Date(0)).map((entry) => entry.account)).toEqual(["brian@theoai.ai"])
  })

  test("an adopted account signs in from the default home, with no home variable", async () => {
    await installFake("claude", CLAUDE_SCRIPT)
    await mkdir(primaryClaude(), { recursive: true })
    const accounts = await open({ extra: { OWN_HOME: primaryClaude() }, statusRun: async (argv) => argv[1] === "auth" && argv[2] === "status" ? signedInAs("brian@theoai.ai") : SIGNED_OUT_STATUS })
    await accounts.list()

    const started = await accounts.beginSignIn("claude-code", "brian@theoai.ai")

    expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
    expect(await Bun.file(join(primaryClaude(), ".credentials.json")).exists()).toBe(true)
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
