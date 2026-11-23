import { expect, test } from "bun:test"
import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"

const RELAY = resolve(import.meta.dir, "..")

test("the Worker's settings name a door of its own and its code, and nothing of an account, a domain or a person", async () => {
  const { files } = realWorld()
  const settings = Bun.TOML.parse(new TextDecoder().decode(await files.read(`${RELAY}/wrangler.toml`))) as Record<string, unknown>
  expect(settings.name).toBe("tend-gardens-door")
  expect(await files.kind(resolve(RELAY, String(settings.main)))).toEqual({ kind: "file" })
  expect(Object.keys(settings).sort()).toEqual(["compatibility_date", "durable_objects", "main", "migrations", "name"])
  expect(settings.durable_objects).toEqual({ bindings: [{ name: "ROUTES", class_name: "RouteDoor" }] })
})
