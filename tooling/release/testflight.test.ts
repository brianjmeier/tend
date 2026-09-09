import { expect, test } from "bun:test"
import { generateKeyPairSync, verify } from "node:crypto"
import { appleToken, distributeTestFlight } from "./testflight"

const release = { app: "123", group: "group", version: "0.0.1", number: "1103", notes: "Test pairing and reconnecting." }
function apple({ existing = false, state = "READY_FOR_BETA_SUBMISSION", processing = "VALID", wrongGroup = false, failUpload = false, linkEnabled = true } = {}) {
  let uploaded = existing
  let uploads = 0
  const calls: { path: string; method: string; body?: any }[] = []
  const request = async (path: string, method = "GET", body?: unknown): Promise<any> => {
    calls.push({ path, method, body })
    if (path === "/betaGroups/group" && method === "PATCH") linkEnabled = true
    if (method !== "GET") return { data: [] }
    if (path === "/apps/123") return { data: { id: "123", attributes: { bundleId: "dev.michiadas.tend.mobile", primaryLocale: "en-US" } } }
    if (path.startsWith("/betaGroups/group?")) return { data: { id: "group", attributes: { isInternalGroup: false, publicLinkEnabled: linkEnabled, publicLink: linkEnabled ? "https://testflight.apple.com/join/ABC123" : null }, relationships: { app: { data: { id: wrongGroup ? "other" : "123" } } } } }
    if (path.startsWith("/builds?")) {
      const query = new URLSearchParams(path.split("?")[1])
      expect(query.get("filter[version]")).toBe("1103")
      expect(query.get("filter[preReleaseVersion.version]")).toBe("0.0.1")
      expect(query.get("filter[preReleaseVersion.platform]")).toBe("IOS")
      return { data: uploaded ? [{ id: "build", attributes: { processingState: processing } }] : [] }
    }
    if (path.endsWith("/buildBetaDetail")) return { data: { id: "detail", attributes: { externalBuildState: state } } }
    if (path.includes("/betaBuildLocalizations")) return { data: existing ? [{ id: "locale", attributes: { locale: "en-US" } }] : [] }
    throw new Error(`Unexpected endpoint ${path}`)
  }
  return {
    calls, get uploads() { return uploads },
    run: () => distributeTestFlight(release, request, async () => { uploads++; if (failUpload) throw new Error("upload failed"); uploaded = true }, async () => {}),
  }
}

test("a new build uploads, enables beta notifications, joins the external group and submits beta review", async () => {
  const world = apple()
  expect(await world.run()).toContain("https://testflight.apple.com/join/ABC123")
  expect(world.uploads).toBe(1)
  expect(world.calls.find(call => call.path === "/buildBetaDetails/detail" && call.method === "PATCH")?.body.data.attributes.autoNotifyEnabled).toBe(true)
  expect(world.calls.find(call => call.path === "/betaGroups/group/relationships/builds")?.body.data).toEqual([{ type: "builds", id: "build" }])
  expect(world.calls.at(-1)?.path).toBe("/betaAppReviewSubmissions")
  expect(world.calls.some(call => /appStoreVersions|reviewSubmissions|releaseRequests/.test(call.path))).toBe(false)
})

test("reruns reuse the existing build and do not resubmit pending beta review", async () => {
  const world = apple({ existing: true, state: "WAITING_FOR_BETA_REVIEW" })
  await world.run()
  expect(world.uploads).toBe(0)
  expect(world.calls.some(call => call.path === "/betaAppReviewSubmissions")).toBe(false)
  expect(world.calls.find(call => call.path === "/betaBuildLocalizations/locale")?.body.data.attributes).toEqual({ whatsNew: release.notes })
})

test("the first build can submit for beta review before its public link exists", async () => {
  const world = apple({ linkEnabled: false })
  expect(await world.run()).toContain("https://testflight.apple.com/join/ABC123")
  const submitted = world.calls.findIndex(call => call.path === "/betaAppReviewSubmissions")
  const enabled = world.calls.findIndex(call => call.path === "/betaGroups/group" && call.method === "PATCH")
  expect(submitted).toBeGreaterThan(-1)
  expect(enabled).toBeGreaterThan(submitted)
})

test("invalid Apple builds, missing compliance, wrong groups and failed uploads stop distribution", async () => {
  for (const options of [{ processing: "INVALID" }, { existing: true, state: "MISSING_EXPORT_COMPLIANCE" }, { wrongGroup: true }, { failUpload: true }]) {
    const world = apple(options)
    await expect(world.run()).rejects.toThrow()
    expect(world.calls.some(call => call.method !== "GET")).toBe(false)
  }
})

test("Apple authentication uses short-lived ES256 JWTs with a verifiable signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const key = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  const token = appleToken(key, "KEYID", "issuer", 1000)
  const [header, payload, signature] = token.split(".") as [string, string, string]
  expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEYID", typ: "JWT" })
  expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({ iss: "issuer", iat: 1000, exp: 1600, aud: "appstoreconnect-v1" })
  expect(verify("sha256", Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true)
})
