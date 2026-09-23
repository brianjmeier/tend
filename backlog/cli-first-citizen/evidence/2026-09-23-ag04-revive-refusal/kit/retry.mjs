import { helpers } from "../../2026-09-23-307-rulings/tour/lib.mjs"
/* AG-04 A18 follow-through: the session the refusal kept is back in OpenCode's store, so the same Revive loads it,
   history and all. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  await h.open("OpenCode revive")
  await shot("08-opencode-retry-before")
  await page.getByRole("button", { name: "Revive", exact: true }).click()
  await page.getByText(/You said: .*remember this/).first().waitFor({ timeout: 30_000 })
  await shot("08-opencode-retry-revived", { wait: 1500 })
  log("revived", JSON.stringify(await h.facts()), "revive button:", await page.getByRole("button", { name: "Revive", exact: true }).count())
}
