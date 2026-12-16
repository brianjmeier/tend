import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { z } from "zod"

const script = resolve(import.meta.dir, "mac-identity.sh")
const name = "Developer ID Application: Example (TEST123456)"
const digest = "0123456789ABCDEF0123456789ABCDEF01234567"
const valid = `  1) ${digest} "${name}"`

function probe(identities: string) {
  const root = mkdtempSync(join(tmpdir(), "tend-identity-"))
  try {
    const bin = join(root, "bin")
    mkdirSync(bin)
    const exe = (command: string, body: string) => writeFileSync(join(bin, command), "#!/bin/bash\n" + body, { mode: 0o700 })
    exe("base64", "cat")
    exe("security", `
      [[ -z "\${APPLE_CERTIFICATE-}" && -z "\${APPLE_CERTIFICATE_PASSWORD-}" ]] || exit 82
      echo "$1" >> "$RUNNER_TEMP/calls"
      case "$1" in
        create-keychain) touch "$4" ;;
        list-keychains) [[ "$4" = "-s" ]] && touch "$RUNNER_TEMP/listed" || echo '    "/tmp/login.keychain-db"' ;;
        find-identity) [[ -f "$RUNNER_TEMP/listed" ]] || exit 1; echo "$IDENTITIES" ;;
      esac`)
    exe("codesign", 'echo "codesign $*" >> "$RUNNER_TEMP/calls"')
    const result = Bun.spawnSync(["bash", "-ec", 'source "$1"; mac_identity; sign_mac sample', "check", script], {
      cwd: root,
      env: {
        PATH: bin + ":/usr/bin:/bin", RUNNER_TEMP: root, GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted",
        APPLE_SIGNING_IDENTITY: name, APPLE_CERTIFICATE: "private-fixture", APPLE_CERTIFICATE_PASSWORD: "fixture-password", IDENTITIES: identities,
      },
    })
    const calls = Bun.file(join(root, "calls")).size ? readFileSync(join(root, "calls"), "utf8") : ""
    const output = result.stdout.toString() + result.stderr.toString()
    expect(output).not.toMatch(/fixture-password|private-fixture/)
    return { code: result.exitCode, calls, output }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("Mac signing makes the keychain searchable, signs by fingerprint and cleans up", () => {
  const result = probe(valid)
  expect(result.code, result.output).toBe(0)
  expect(result.calls).toContain("set-keychain-settings")
  expect(result.calls).toContain("--sign " + digest + " sample")
  expect(result.calls).toContain("delete-keychain")
})

test("Mac signing fails closed for absent, wrong or ambiguous identities", () => {
  for (const identities of ["", valid.replace("Example", "Another"), valid + "\n" + valid]) {
    const result = probe(identities)
    expect(result.code).not.toBe(0)
    expect(result.calls).not.toContain("codesign")
    expect(result.calls).toContain("delete-keychain")
  }
})

test("the hosted signing check only signs its fixed sample on owner-dispatched protected main", async () => {
  const source = await Bun.file(resolve(import.meta.dir, "../../.github/workflows/mac-signing.yml")).text()
  const workflow = z.object({ on: z.record(z.string(), z.unknown()), jobs: z.object({ probe: z.object({ environment: z.string(), if: z.string() }) }) }).parse(Bun.YAML.parse(source))
  expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"])
  expect(workflow.jobs.probe.environment).toBe("release")
  for (const condition of ["github.ref == 'refs/heads/main'", "github.ref_protected", "github.actor_id == github.repository_owner_id", "github.triggering_actor == github.repository_owner"]) {
    expect(workflow.jobs.probe.if).toContain(condition)
  }
  expect([...source.matchAll(/secrets\.([A-Z_]+)/g)].map(m => m[1])).toEqual(["APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD"])
  expect(source).not.toMatch(/upload-artifact|secrets: inherit|notarytool|id-token: write|contents: write|inputs:/)
  expect(source).toContain("sign_mac")
})

test("the notarization key stays out of signing tools and is only written when notarization starts", async () => {
  const steps = await Bun.file(resolve(import.meta.dir, "notarize.sh")).text()
  const hidden = steps.indexOf("export -n APPLE_API_PRIVATE_KEY")
  expect(hidden).toBeGreaterThan(0)
  expect(hidden).toBeLessThan(steps.indexOf("build=$(jq"))
  expect(steps.indexOf('> "$key"')).toBeGreaterThan(steps.indexOf("ditto -c"))
  expect(steps.indexOf("unset APPLE_API_PRIVATE_KEY")).toBeLessThan(steps.indexOf("xcrun notarytool submit"))
})
