import { helpers } from "./lib.mjs"
/* 08 A18: OpenCode cannot load this conversation's session (its store entry is gone), so the revive refuses in
   OpenCode's words and the conversation keeps its recorded session, resting, ready for the next try. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  await h.open("OpenCode revive")
  await shot("08-opencode-resting")
  log("resting", JSON.stringify(await h.facts()))
  await page.getByRole("button", { name: "Revive", exact: true }).click()
  const toast = page.getByText(/OpenCode could not load its session/).first()
  await toast.waitFor({ timeout: 20_000 })
  await shot("08-opencode-revive-refused", { wait: 150 })
  log("refusal:", await toast.innerText())
  log("refusal box:", JSON.stringify(await toast.boundingBox()), "viewport", JSON.stringify(page.viewportSize()))
  await page.waitForTimeout(7000)
  await shot("08-opencode-after-refusal")
  log("after", JSON.stringify(await h.facts()), "revive button:", await page.getByRole("button", { name: "Revive", exact: true }).count())
}
