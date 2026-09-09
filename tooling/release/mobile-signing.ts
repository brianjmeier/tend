import { writeFile } from "node:fs/promises"

export function verifyIosProfile(profile: {
  devices: string[]
  allDevices: boolean
  betaReports: boolean
  development: boolean
  teams: string[]
  expiration: string
}, team: string, now = Date.now()) {
  if (profile.development) throw new Error("Development profiles cannot ship as releases")
  if (profile.devices.length || profile.allDevices || !profile.betaReports) throw new Error("TestFlight requires an App Store Connect provisioning profile")
  if (!profile.teams.includes(team)) throw new Error("Wrong Apple team")
  if (!(Date.parse(profile.expiration) > now)) throw new Error("Expired or invalid provisioning profile")
}

function plist(path: string, key: string, format: "raw" | "json", missing?: string): string {
  const result = Bun.spawnSync(["plutil", "-extract", key, format, "-o", "-", path], { stdout: "pipe", stderr: "pipe" })
  if (result.exitCode !== 0) {
    if (missing !== undefined) return missing
    throw new Error(`Missing or invalid ${key} in ${path}`)
  }
  return result.stdout.toString().trim()
}

if (import.meta.main) {
  const [command, path, info] = Bun.argv.slice(2)
  if (!path) throw new Error("Expected a signing file path")
  if (command === "keystore") {
    const encoded = process.env.ANDROID_KEYSTORE?.replace(/\s/g, "")
    if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Invalid ANDROID_KEYSTORE base64")
    await writeFile(path, Buffer.from(encoded, "base64"), { mode: 0o600, flag: "wx" })
  } else if (command === "verify-ios" && info) {
    verifyIosProfile({
      devices: JSON.parse(plist(path, "ProvisionedDevices", "json", "[]")),
      allDevices: JSON.parse(plist(path, "ProvisionsAllDevices", "raw", "false")),
      betaReports: JSON.parse(plist(path, "Entitlements", "json"))["beta-reports-active"] === true,
      development: JSON.parse(plist(path, "Entitlements", "json"))["get-task-allow"] ?? false,
      teams: JSON.parse(plist(path, "TeamIdentifier", "json")),
      expiration: plist(path, "ExpirationDate", "raw"),
    }, process.env.APPLE_DEVELOPMENT_TEAM ?? "")
    if (plist(info, "CFBundleIdentifier", "raw") !== "dev.michiadas.tend.mobile") throw new Error("Wrong iOS bundle identifier")
    const config = await Bun.file(new URL("../../native/tend-shell/tauri.ios.conf.json", import.meta.url)).json()
    if (plist(info, "CFBundleVersion", "raw") !== config.bundle.iOS.bundleVersion || plist(info, "CFBundleShortVersionString", "raw") !== config.version) throw new Error("Exported IPA version differs from the committed release identity")
    const urls = JSON.parse(plist(info, "CFBundleURLTypes", "json")) as { CFBundleURLSchemes: string[] }[]
    if (!urls.some(item => item.CFBundleURLSchemes?.includes("tend"))) throw new Error("Missing Tend URL scheme")
  } else throw new Error("Usage: mobile-signing.ts <keystore path|verify-ios profile info>")
}
